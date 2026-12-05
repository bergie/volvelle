/**
 * Returns true if a packet on a Link must NOT be Token-encrypted.
 *
 * Mirrors the Python reference's `pack()` for a HEADER_1 packet whose
 * destination is a
 * Link (LINKS.md §6.7.1, §6.5). The not-encrypted branches are:
 *   - LINKREQUEST (handled separately, never reaches this predicate on a live link)
 *   - packet_type PROOF with context NONE         (regular link DATA proof)
 *   - packet_type PROOF with context RESOURCE_PRF (resource proof)
 *   - context RESOURCE    (resource parts encrypt themselves)
 *   - context KEEPALIVE
 *   - context CACHE_REQUEST
 * Everything else (LRRTT, LINKCLOSE, LINKIDENTIFY, RESOURCE_ADV/REQ/HMU/ICL/RCL,
 * CHANNEL, REQUEST, RESPONSE, NONE DATA) is Token-encrypted.
 *
 * @param {number} packetType
 * @param {number} contextByte
 * @returns {boolean}
 */
export function isLinkPacketUnencrypted(packetType: number, contextByte: number): boolean;
/**
 * Derives the 16-byte link_id from a serialized LINKREQUEST packet.
 *
 * `link_id = truncated_hash(low_flags || dest_hash || context || body)` with the
 * trailing MTU-discovery signalling bytes (if present) stripped before hashing,
 * so the id is invariant under signalling changes.
 *
 * @param {Packet} packet - a LINKREQUEST packet with `raw` populated
 * @returns {Promise<Uint8Array>}
 */
export function linkIdFromLrPacket(packet: Packet): Promise<Uint8Array>;
export type LinkStatus = number;
export namespace LinkStatus {
    let PENDING: number;
    let HANDSHAKE: number;
    let ACTIVE: number;
    let STALE: number;
    let CLOSED: number;
}
export type LinkTeardownReason = number;
export namespace LinkTeardownReason {
    let TIMEOUT: number;
    let INITIATOR_CLOSED: number;
    let DESTINATION_CLOSED: number;
}
/**
 * A response marker for §11 request handlers: answer with a Resource that
 * carries the raw payload bytes plus separate response metadata (§10.4 `x`
 * flag). This is the JS form of the reference implementation's
 * file-with-metadata response, where the reply payload and its metadata
 * travel as one Resource transfer.
 *
 * The payload is transferred via the §10 Resource pipeline (even when it
 * would fit a single packet), optionally bz2-compressed, and the metadata is
 * delivered to the requester through the `onMetadata` option of
 * {@link Link.request}.
 */
export class ResourceResponse {
    /**
     * @param {Uint8Array} data - Raw response payload bytes.
     * @param {any} [metadata] - msgpack-encodable response metadata (max
     *   16 MiB-1 packed).
     */
    constructor(data: Uint8Array, metadata?: any);
    data: Uint8Array<ArrayBufferLike>;
    metadata: any;
}
/**
 * An ephemeral encrypted channel between two destinations.
 *
 * A Link is established through a LINKREQUEST/LRPROOF handshake which derives
 * shared session keys; once ACTIVE, application packets are Token-encrypted
 * over the link. Provides inbound sequencing, keepalive/watchdog handling,
 * link identification, and resource advertisement transport.
 *
 * Construct via {@link Link.initiate} or {@link Link.accept}; do not call the
 * constructor directly.
 */
export class Link extends EventTarget {
    /** Combined size of the two initiator ephemeral public keys (X25519 + Ed25519). */
    static EC_PUBLIC_KEY_SIZE: number;
    /** Size of the optional MTU/mode signalling trailer on LINKREQUEST/LRPROOF. */
    static SIGNALLING_SIZE: number;
    /** Default link mode (the only enabled mode in upstream RNS). */
    static MODE_AES256_CBC: number;
    /** Default Reticulum MTU when MTU discovery is disabled or unavailable. */
    static DEFAULT_MTU: number;
    static KEEPALIVE_MAX_SECS: number;
    static KEEPALIVE_MIN_SECS: number;
    static KEEPALIVE_MAX_RTT_SECS: number;
    static STALE_FACTOR: number;
    /**
     * Multiplier on measured RTT used when computing the default REQUEST
     * response timeout (PROTOCOL-SPEC.md §11.5). Mirrors
     * `RNS.Link.TRAFFIC_TIMEOUT_FACTOR` — verify against upstream if precise
     * timeout parity matters.
     */
    static TRAFFIC_TIMEOUT_FACTOR: number;
    /**
     * Whether the link terminus corrects its path-table hop estimate when a
     * link handshake's packets traverse a different hop count than expected
     * (`RNS.Transport.ALLOW_LINK_PATH_REBALANCE`). Default on, matching upstream.
     */
    static ALLOW_LINK_PATH_REBALANCE: boolean;
    /**
     * Response-side grace term for the default REQUEST timeout
     * (PROTOCOL-SPEC.md §11.5). Mirrors
     * `RNS.Resource.RESPONSE_MAX_GRACE_TIME` — the same caveat applies.
     */
    static RESPONSE_MAX_GRACE_TIME_SECS: number;
    /** Fixed multiplier on the response grace term (PROTOCOL-SPEC.md §11.5). */
    static RESPONSE_GRACE_FACTOR: number;
    /**
     * Cap on remembered failed split-resource transfers (§10.3). Entries are
     * only added when a segment fails and are never individually pruned —
     * without a cap a peer that keeps failing cheap split transfers grows the
     * set for the lifetime of the link. FIFO beyond the cap, matching the
     * `discoveryPrTags` dedup ring.
     */
    static MAX_FAILED_SPLIT_RESOURCES: number;
    /**
     * Initiator side: establish a new link to `destination`.
     *
     * Generates fresh ephemeral X25519 + Ed25519 keypairs, builds and sends the
     * LINKREQUEST (dest_type=SINGLE, addressed to the responder's destination
     * hash), derives the link_id from the serialized packet, registers the link
     * with the transport, and transitions to HANDSHAKE. The link becomes ACTIVE
     * once the responder's LRPROOF is validated.
     *
     * @param {import("../core/destination.js").Destination} destination - OUT destination whose identity is the responder's.
     * @param {import("../transport/transport.js").TransportCore} transport
     * @returns {Promise<Link>}
     */
    static initiate(destination: import("../core/destination.js").Destination, transport: import("../transport/transport.js").TransportCore): Promise<Link>;
    /**
     * Responder side: accept an incoming LINKREQUEST and complete the handshake
     * up to LRPROOF.
     *
     * Derives the link_id, extracts the initiator's ephemeral keys, derives the
     * session keys, builds and sends the LRPROOF signed with the destination's
     * long-term identity key, registers the link with the transport, and
     * transitions to HANDSHAKE. The link becomes ACTIVE once the initiator's
     * LRRTT arrives.
     *
     * @param {import("../core/destination.js").Destination} destination - IN destination whose identity is this node's.
     * @param {import("../transport/transport.js").TransportCore} transport
     * @param {Packet} requestPacket - The incoming LINKREQUEST (with `raw` populated).
     * @param {import("../interfaces/base.js").Interface | null} [receivingInterface] -
     *   The interface the LINKREQUEST arrived on. Captured as the link's return
     *   path ({@link Link.attachedInterface}), so responder→initiator traffic
     *   flows back over it regardless of the node's default interface. Matches
     *   the reference's `link.attached_interface = packet.receiving_interface`.
     * @returns {Promise<Link|null>} The half-established link, or `null` when
     *   the request was malformed — mirroring the Python reference's
     *   `Link.validate_request`, which rejects any payload size other than
     *   exactly 64 bytes (keys) or 67 bytes (keys + MTU signalling) and
     *   converts every exception during validation into a dropped request.
     */
    static accept(destination: import("../core/destination.js").Destination, transport: import("../transport/transport.js").TransportCore, requestPacket: Packet, receivingInterface?: import("../interfaces/base.js").Interface | null): Promise<Link | null>;
    /**
     * Packs the 3-byte MTU/mode signalling trailer.
     * @param {number} mtu
     * @param {number} mode
     * @returns {Uint8Array}
     */
    static signallingBytes(mtu: number, mode: number): Uint8Array;
    /**
     * Reads the signalled MTU from a LINKREQUEST payload (Python
     * `Link.mtu_from_lr_packet`): `null` when the payload carries no MTU/mode
     * signalling trailer.
     * @param {Packet} packet - The LINKREQUEST packet (payload populated).
     * @returns {number|null}
     */
    static mtuFromLrPacket(packet: Packet): number | null;
    /**
     * Reads the link mode from a LINKREQUEST payload (Python
     * `Link.mode_from_lr_packet`): the default AES-256-CBC mode when the
     * payload carries no signalling trailer.
     * @param {Packet} packet - The LINKREQUEST packet (payload populated).
     * @returns {number}
     */
    static modeFromLrPacket(packet: Packet): number;
    /**
     * Responder-side link MTU clamp, matching the Python `Transport.inbound`
     * branch for link requests to local destinations: before the destination
     * (and the Link it accepts) adopts the LINKREQUEST's signalled MTU, it is
     * clamped to what the receiving interface can actually carry — the
     * interface's `hwMtu` when it reports one, and the trailer is stripped
     * entirely when it reports no hardware MTU at all. (Python transport nodes
     * additionally clamp on onward relay hops; the JS node is leaf-only, so
     * this responder clamp is the single application point.)
     *
     * Mutates `packet.payload` in place — a same-size trailer rewrite when
     * clamping, a trailer strip when the interface has no MTU — matching the
     * reference's `packet.data` rewrite. The link_id is unaffected: it is
     * derived from the header flags plus the 64 key bytes, with any trailer
     * stripped by length either way.
     * @param {Packet} requestPacket - The inbound LINKREQUEST.
     * @param {import("../interfaces/base.js").Interface|null} receivingInterface -
     *   Interface the request arrived on (`null` = no MTU support).
     * @returns {void}
     */
    static clampLrMtu(requestPacket: Packet, receivingInterface: import("../interfaces/base.js").Interface | null): void;
    /**
     * Extracts the 32-byte resource_hash from a RESOURCE_REQ body for routing.
     * Body shape (§10.5): `exhausted(1) ‖ [last_map_hash(4) if exhausted] ‖ resource_hash(32) ‖ …`.
     * @param {Uint8Array} body
     * @returns {Uint8Array}
     * @private
     */
    private static _resourceHashFromRequest;
    /**
     * Low-level constructor. Prefer the `Link.initiate` / `Link.accept` factories.
     *
     * @param {object} opts
     * @param {import("../core/destination.js").Destination} opts.destination
     * @param {Uint8Array} opts.linkId
     * @param {import("../transport/transport.js").TransportCore} opts.transport
     * @param {boolean} opts.initiator
     * @param {CryptoKey} opts.ephemeralX25519Priv - This side's ephemeral X25519 private key.
     * @param {Uint8Array} [opts.ephemeralX25519Pub] - This side's ephemeral X25519 public key (raw 32 bytes).
     * @param {CryptoKey} [opts.ephemeralEd25519Priv] - Initiator's fresh ephemeral Ed25519 private key (link-proof signing).
     * @param {Uint8Array} [opts.peerX25519Pub] - Peer's ephemeral X25519 public key (raw 32 bytes).
     * @param {Uint8Array} [opts.peerEd25519Pub] - Peer's ephemeral Ed25519 public key (raw 32 bytes).
     *   Responder-only: the initiator's link-proof signing pub, captured from the
     *   LINKREQUEST body so the responder can verify initiator-signed link proofs (§6.5).
     * @param {number} [opts.mtu]
     * @param {number} [opts.mode]
     */
    constructor(opts: {
        destination: import("../core/destination.js").Destination;
        linkId: Uint8Array;
        transport: import("../transport/transport.js").TransportCore;
        initiator: boolean;
        ephemeralX25519Priv: CryptoKey;
        ephemeralX25519Pub?: Uint8Array<ArrayBufferLike> | undefined;
        ephemeralEd25519Priv?: CryptoKey | undefined;
        peerX25519Pub?: Uint8Array<ArrayBufferLike> | undefined;
        peerEd25519Pub?: Uint8Array<ArrayBufferLike> | undefined;
        mtu?: number | undefined;
        mode?: number | undefined;
    });
    /** @type {number} */
    mode: number;
    /** @type {number} */
    rtt: number;
    /** @type {number} */
    keepaliveInterval: number;
    /**
     * Wall-clock ms of the last keepalive *sent* on this link. Purely an
     * egress-cadence guard: unlike {@link Link#lastInboundTime} it
     * never counts toward liveness — a keepalive we *sent* proves nothing about
     * the peer still being there. Gating pings on it also prevents a ping storm
     * while a pong is in flight or lost.
     * @type {number}
     */
    lastKeepaliveTime: number;
    /** @type {number} */
    staleTime: number;
    /** @type {Token|null} */
    token: Token | null;
    /** @type {Uint8Array|null} */
    derivedKey: Uint8Array | null;
    /** @type {number} */
    mtu: number;
    /** @type {number} */
    teardownReason: number;
    /**
     * Wall-clock time (ms) at which the LINKREQUEST was sent (initiator) or
     * received (responder). Used to measure RTT.
     * @type {number}
     */
    requestTimeMs: number;
    /** @type {boolean|null} */
    stampStatus: boolean | null;
    /** @type {number|null} */
    stampCost: number | null;
    /** @type {ReturnType<typeof setInterval> | null} */
    _watchdogTimer: ReturnType<typeof setInterval> | null;
    /** @type {ReturnType<typeof setTimeout> | null} */
    _establishmentTimer: ReturnType<typeof setTimeout> | null;
    /** @type {Promise<void>} */
    _rxQueue: Promise<void>;
    /** Pending outgoing resource payloads keyed by hex hash (RESOURCE_ADV/REQ). */
    pendingResources: Map<any, any>;
    /**
     * Initiator-side pending REQUESTs keyed by hex(request_id)
     * (PROTOCOL-SPEC.md §11.5). Each entry resolves/rejects its returned Promise
     * when the matching RESPONSE arrives or the timeout fires.
     *
     * `handedOut` tracks whether `request()` has returned the response promise
     * to a caller yet. Between registering the entry and returning the promise,
     * `request()` is still awaiting the transmit — during that window nobody
     * holds the promise, so settling it with a rejection would surface as an
     * unhandled rejection and crash the process. Unheld entries are settled
     * quietly instead (see `_failPendingRequest`), and `request()` rethrows the
     * recorded error once the transmit settles.
     * @type {Map<string, {resolve: Function, reject: Function, onMetadata: ((metadata: any) => void)|undefined, onProgress: ((info: any) => void)|undefined, timer: ReturnType<typeof setTimeout>, handedOut: boolean, settledQuietly: boolean, settleError: Error|null, settledSignal: Promise<undefined>, signalSettled: ((value: undefined) => void)|undefined}>}
     */
    pendingRequests: Map<string, {
        resolve: Function;
        reject: Function;
        onMetadata: ((metadata: any) => void) | undefined;
        onProgress: ((info: any) => void) | undefined;
        timer: ReturnType<typeof setTimeout>;
        handedOut: boolean;
        settledQuietly: boolean;
        settleError: Error | null;
        settledSignal: Promise<undefined>;
        signalSettled: ((value: undefined) => void) | undefined;
    }>;
    /**
     * Outgoing Resources (this side is the sender) keyed by hex(resource.hash)
     * — PROTOCOL-SPEC.md §10. Driven by `Resource.advertise` and fulfilled by
     * inbound RESOURCE_REQ / RESOURCE_PRF / RESOURCE_RCL.
     * @type {Map<string, import("../core/resource.js").Resource>}
     */
    outgoingResources: Map<string, import("../core/resource.js").Resource>;
    /**
     * Incoming Resources (this side is the receiver) keyed by hex(resource.hash).
     * Populated from RESOURCE_ADV; parts are routed by map_hash matching.
     * @type {Map<string, import("../core/resource.js").Resource>}
     */
    incomingResources: Map<string, import("../core/resource.js").Resource>;
    /**
     * Split-resource assemblers (§10.3) keyed by hex(originalHash) — the first
     * segment's hash that ties all segments of one logical transfer together.
     * @type {Map<string, import("../core/resource.js").SplitResourceAssembler>}
     */
    splitResources: Map<string, import("../core/resource.js").SplitResourceAssembler>;
    /**
     * Original hashes of split resources that failed mid-transfer; late
     * segments for these are rejected instead of restarting an assembler.
     * @type {Set<string>}
     */
    failedSplitResources: Set<string>;
    /**
     * Injected bz2 module (PROTOCOL-SPEC.md §10.2 step 2). The library never
     * imports a compression dependency; the application assigns this if it wants
     * Resource compression. When unset, compressed advertisements cannot be
     * decompressed locally and sender-side compression is skipped.
     * @type {import("../core/resource.js").Bzip2 | undefined}
     */
    bz2: import("../core/resource.js").Bzip2 | undefined;
    /**
     * Cap on advertised Resource size accepted inbound (§10.4 bomb defense).
     * Applications may lower this; `null` keeps the {@link Resource} default.
     * @type {number | undefined}
     */
    maxResourceSize: number | undefined;
    /**
     * Lazy `Channel` for reliable typed message exchange over this link
     * (matching the Python reference's Link). Created on first {@link getChannel} call or
     * on the first inbound CHANNEL packet; shut down when the link closes.
     * @type {Channel | null}
     * @private
     */
    private _channel;
    destination: import("../core/destination.js").Destination;
    linkId: Uint8Array<ArrayBufferLike>;
    transport: TransportCore;
    initiator: boolean;
    ephemeralX25519Priv: CryptoKey;
    ephemeralX25519Pub: Uint8Array<ArrayBufferLike> | undefined;
    ephemeralEd25519Priv: CryptoKey | null;
    peerX25519Pub: Uint8Array<ArrayBufferLike> | null;
    peerEd25519Pub: Uint8Array<ArrayBufferLike> | null;
    lastInboundTime: number;
    _status: number;
    /** Cached verify-only CryptoKey imported from {@link peerEd25519Pub} (responder). */
    _peerEd25519Key: CryptoKey | null;
    /** Outbound CTX_NONE DATA packet hashes (hex → bytes) awaiting a link PROOF (§6.5). */
    _pendingLinkProofs: Map<any, any>;
    /**
     * Hop count the link was initiated expecting (`Link.expected_hops`). Set
     * from `hopsTo(destination)` on the initiator and from the LINKREQUEST hop
     * count on the responder. `null` until then. The terminus rebalance
     * corrects both this and the path table if the real hop count differs.
     * @type {number|null}
     */
    expectedHops: number | null;
    /** Epoch ms of the last path-rebalance, or `null` if none (`Link.rebalanced`). */
    rebalanced: number | null;
    /**
     * The interface this link's traffic flows over — the interface the
     * LINKREQUEST arrived on (responder) or the LRPROOF arrived on
     * (initiator). Mirrors the Python reference's `Link.attached_interface`.
     *
     * The transport's {@link TransportCore.sendPacket} routes LINK-destination
     * packets (LRPROOF, link DATA, keepalives, teardown) over this interface
     * when no routing-table entry exists for the link id — the link's return
     * path is its arrival interface for the link's lifetime, independent of
     * which interface happens to be the node's default.
     * @type {import("../interfaces/base.js").Interface | null}
     */
    attachedInterface: import("../interfaces/base.js").Interface | null;
    /**
     * The request window the most recently concluded incoming transfer on
     * this link had adapted to (Python `Link.last_resource_window`). New
     * incoming transfers seed their window from it, so repeated transfers
     * over one link — repeated peer syncs, repeated client fetches — resume
     * at the earned throughput instead of re-learning it from 4 parts per
     * round-trip every time.
     * @type {number|null}
     */
    lastResourceWindow: number | null;
    /**
     * Transitions the link to a new status, emitting `statuschange`.
     * @param {LinkStatus} newStatus
     */
    set status(newStatus: LinkStatus);
    /**
     * The current link status.
     * @returns {LinkStatus}
     */
    get status(): LinkStatus;
    /**
     * Maximum plaintext bytes that fit in a single link DATA packet after
     * Token encryption and the HEADER_1 framing are applied
     * (PROTOCOL-SPEC.md §11.1, §5.2).
     *
     * The on-wire form of a link DATA packet is:
     *
     * ```
     * flags(1) hops(1) dest_hash(16) context(1)   iv(16) aes_ct hmac(32)
     * \---------------------- 19 ----------------/  \------ 48 ------/
     * ```
     *
     * PKCS#7 padding always adds 1–16 bytes (a full block when the plaintext is
     * itself a block multiple), so the largest plaintext `P` whose ciphertext
     * fits the remaining budget is the largest block-multiple ciphertext ≤
     * `(mtu − 67)` minus one byte. At the default `mtu = 500` this yields the
     * spec-pinned `MDU = 431` (wire packet 499 B, verified against RNS).
     *
     * @returns {number}
     */
    get mdu(): number;
    /**
     * The reliable typed-message `Channel` for this link (the Python
     * reference's Link carries one lazily). Lazily created on first access (or on the first inbound
     * CHANNEL packet). Returns the same instance for the lifetime of the link.
     *
     * Register message classes with `channel.registerMessageType(...)` and
     * receive with `channel.addMessageHandler(cb)`; send with
     * `channel.send(message)`.
     *
     * @returns {Channel}
     */
    getChannel(): Channel;
    /**
     * The default `whenActive` wait: the bitrate-adaptive establishment timeout
     * ({@link import("./transport.js").TransportCore.establishmentTimeout}) when
     * a transport and destination are available, else 15 s (establishment wait =
     * first-hop timeout + per-hop grace × hops).
     * @returns {number} milliseconds
     * @private
     */
    private _defaultEstablishmentTimeoutMs;
    /**
     * Arms the establishment expiry (Python `Link.establishment_timeout`
     * parity): if the handshake has not completed within the transport's
     * establishment timeout, the link is closed locally with TIMEOUT. Without
     * this, handshake-phase links that never complete stay registered in the
     * transport's activeLinks forever — every failed establishment leaks the
     * link object and its ephemeral key material. Both sides arm it: the
     * initiator waiting for the LRPROOF and the responder waiting for the
     * LRRTT. No LINKCLOSE is sent — the peer never confirmed the handshake,
     * and the reference only closes locally on establishment timeout.
     * @returns {void}
     * @private
     */
    private _armEstablishmentTimeout;
    /** @private */
    private _clearEstablishmentTimeout;
    /**
     * Resolves once the Link reaches ACTIVE status (immediately if it already
     * is). Callers that obtain a Link reference before the handshake finishes —
     * e.g. right after `Destination.createLink()` resolves — should `await`
     * this before sending application data, since the session token is only
     * derived once the handshake completes.
     *
     * Mirrors the gating the LXMF router applies in its outbound processing
     * before sending DIRECT messages.
     *
     * @param {number} [timeoutMs] - How long to wait for the handshake.
     *   Defaults to the bitrate-adaptive establishment timeout
     *   ({@link import("./transport.js").TransportCore.establishmentTimeout});
     *   falls back to 15 s when no transport/destination is available.
     * @returns {Promise<Link>}
     */
    whenActive(timeoutMs?: number): Promise<Link>;
    /**
     * Derives the link session keys from the peer's ephemeral X25519 public key.
     *
     *   shared       = X25519(my_ephemeral_priv, peer_ephemeral_pub)
     *   session_key  = HKDF(shared, salt=link_id, info="", L=64)
     *
     * @param {Uint8Array} peerX25519PubBytes
     * @returns {Promise<void>}
     * @private
     */
    private _deriveKeys;
    /**
     * Builds the wire-ready outbound packet for a logical link packet: re-addresses
     * it to `link_id`, Token-encrypts the payload unless it's in the
     * not-encrypted set (§6.7.1), and populates `raw` so the packet hash is
     * computable before transmission.
     *
     * Factored out of {@link send} so the REQUEST path can derive `request_id`
     * from the encrypted packet bytes and register its pending entry BEFORE the
     * packet goes on the wire (avoiding a lost-response race).
     *
     * @param {Packet} packet
     * @returns {Promise<Packet>}
     * @private
     */
    private _prepareOutboundPacket;
    /**
     * Sends a packet on the link. The packet is re-addressed to `link_id` and
     * Token-encrypted unless it is in the not-encrypted set (§6.7.1). Returns the
     * wire-ready outbound packet.
     *
     * @param {Packet} packet
     * @returns {Promise<Packet>}
     */
    send(packet: Packet): Promise<Packet>;
    /**
     * Sends an already-built packet without re-addressing/encrypting. Used for
     * the LINKREQUEST (addressed to the responder's destination hash, not link_id).
     * @param {Packet} packet
     * @private
     */
    private _sendRaw;
    /**
     * Responder: builds and sends the LRPROOF.
     *
     *   signed_data = link_id || responder_X25519 || responder_Ed25519 || signalling
     *   proof_data  = signature(64) || responder_X25519(32) || signalling(3)
     *
     * Signed with the destination's long-term identity key.
     * @private
     */
    private _sendLRProof;
    /**
     * Initiator: validate the responder's LRPROOF, derive session keys, send
     * LRRTT, and transition to ACTIVE.
     * @param {Packet} packet
     * @param {import("../interfaces/base.js").Interface | null} [receivingInterface] -
     *   Interface the LRPROOF arrived on; captured as {@link Link.attachedInterface}
     *   once validated (reference `Link.py` sets `attached_interface` at proof
     *   validation), so initiator→responder traffic returns over it.
     * @private
     */
    private _handleLRPROOF;
    /**
     * Initiator: send the RTT packet. Body is `umsgpack.packb(rtt_seconds)` (a
     * 9-byte msgpack float64), Token-encrypted with the link session key.
     * @private
     */
    private _sendLRRTT;
    /**
     * Responder: process the initiator's LRRTT, settle RTT, transition to ACTIVE
     * (matching the Python reference's Link). This is the only path that fires `established` on
     * the responder side.
     * @param {Packet} packet
     * @private
     */
    private _handleLRRTT;
    /**
     * Returns the Ed25519 private key used to sign link DATA proofs.
     * Responder signs with its long-term identity key; initiator signs with its
     * fresh ephemeral Ed25519 key (LINKS.md §6.5.1).
     * @returns {Promise<CryptoKey>}
     * @private
     */
    private _linkSigningKey;
    /**
     * Emits the 96-byte explicit-form PROOF for a DATA packet we just received.
     *   proof_data = packet_hash(32) || signature(64)
     * Addressed to link_id, unencrypted. Always explicit on links (§6.5.2).
     * @param {Packet} packet
     * @private
     */
    private _provePacket;
    /**
     * Validates an inbound link DATA proof (§6.5) and resolves the matching
     * outbound packet.
     *
     * Link proofs are **always explicit** (96 B: `packet_hash(32) ||
     * signature(64)`), addressed to `link_id`, `context = NONE`. The signature is
     * verified with the peer's link-proof signing public key — the responder's
     * long-term identity key (initiator side) or the initiator's ephemeral
     * Ed25519 pub (responder side). On success the tracked packet is cleared and
     * a `proof` event dispatched; bad signatures / lengths are dropped.
     *
     * @param {import("../core/packet.js").Packet} packet
     * @private
     */
    private _handleLinkProof;
    /**
     * Verifies a link-proof Ed25519 signature over `packetHash` using the peer's
     * signing public key.
     *
     * - Initiator verifies with the responder's long-term identity key
     *   (`destination.identity`), which signed the proof.
     * - Responder verifies with the initiator's ephemeral Ed25519 pub, captured
     *   from the LINKREQUEST body (§6.5: "the link's ephemeral Ed25519 keypair
     *   on the initiator side").
     *
     * @param {Uint8Array} signature
     * @param {Uint8Array} packetHash
     * @returns {Promise<boolean>}
     * @private
     */
    private _verifyLinkProof;
    /**
     * Sends a KEEPALIVE packet. Ping body is 0xFF, pong is 0xFE. KEEPALIVE bodies
     * are NOT Token-encrypted (§6.7.1).
     * @param {boolean} isPing
     * @private
     */
    private _sendKeepalive;
    /**
     * Builds and sends the LINKCLOSE packet (encrypted body = link_id), without
     * touching the status. Shared by the graceful {@link Link#teardown} and
     * the watchdog's stale teardown.
     * @returns {Promise<void>}
     * @private
     */
    private _sendLinkClose;
    /**
     * Cleanly tears down the link by sending a LINKCLOSE whose encrypted body is
     * the link_id, then transitioning to CLOSED locally.
     */
    teardown(): Promise<void>;
    /**
     * Receiver side of LINKCLOSE: decrypt, verify body equals link_id, close.
     * @param {Packet} packet
     * @private
     */
    private _handleLinkClose;
    /**
     * Initiator: prove which long-term identity owns this link to the responder.
     *
     * Must be called AFTER the link is ACTIVE and BEFORE sending any application
     * DATA. This is load-bearing for Python-LXMF interop: the Python LXMRouter
     * does not install its link-data listener until it has processed
     * LINKIDENTIFY, so a DATA/RESOURCE sent before LINKIDENTIFY is silently
     * dropped on the Python side. Wire body (link-encrypted):
     *
     *   public_key(64) || signature(64)
     *
     * where `signature = identity.sign(link_id || public_key)`, matching the
     * Python reference.
     *
     * @param {import("../core/identity.js").Identity} identity - The initiator's long-term identity.
     */
    identify(identity: import("../core/identity.js").Identity): Promise<void>;
    /**
     * Responder: verify an initiator's LINKIDENTIFY and record the remote identity.
     *
     * Body = public_key(64) || signature(64), where signature is over
     * `link_id || public_key`. The whole packet is link-encrypted.
     * @param {Packet} packet
     * @private
     */
    private _handleIdentify;
    remoteIdentity: Identity | undefined;
    /**
     * Initiator: send a REQUEST over the link and await the RESPONSE
     * (PROTOCOL-SPEC.md §11.1, §11.5).
     *
     * Packs the msgpack envelope `[timestamp, path_hash, data]` (single pack —
     * `data` is encoded directly, NOT pre-msgpacked), dispatches by size, and
     * returns a Promise that resolves with the response value when the server's
     * matching RESPONSE arrives.
     *
     * For a single-packet REQUEST the `request_id` the server echoes back is
     * `SHA-256(packet.get_hashable_part())[:16]` — the truncated hash of the
     * *encrypted wire packet*, computed identically on both sides. It is NOT
     * random and NOT a hash of the plaintext envelope.
     *
     * @param {string} path - Opaque path token (e.g. `"/page/index.mu"`).
     * @param {any} [data=null] - Application value for envelope element [2]
     *   (`null` for plain GETs, an object for NomadNet form posts, an array for
     *   LXMF `/get` rounds, a `Uint8Array` for opaque blobs …). Passed to msgpack
     *   directly — do NOT pre-pack it.
     * @param {object} [options]
     * @param {number} [options.timeout] - Response timeout in ms (defaults to
     *   `rtt * TRAFFIC_TIMEOUT_FACTOR + RESPONSE_MAX_GRACE_TIME_SECS * 1.125`).
     * @param {(metadata: any) => void} [options.onMetadata] - Called with the
     *   decoded response metadata when the responder answers with a
     *   metadata-carrying Resource (§10.4 `x` flag). Invoked before the
     *   returned Promise resolves, so callers observe it as soon as the
     *   response is available.
     * @param {(info: { direction: "request"|"response", loaded: number, total: number, segmentIndex: number, segmentTotal: number }) => void} [options.onProgress]
     *   - Transfer progress for Resource-backed request/response bodies
     *   - `direction` tells whether the bytes flow away from (request
     *     upload) or towards (response download) the caller. `loaded` /
     *     `total` are approximate logical byte counts for the current
     *     segment; `segmentIndex` / `segmentTotal` let callers aggregate
     *     split transfers.
     * @returns {Promise<any>} The decoded RESPONSE value.
     */
    request(path: string, data?: any, options?: {
        timeout?: number | undefined;
        onMetadata?: ((metadata: any) => void) | undefined;
        onProgress?: ((info: {
            direction: "request" | "response";
            loaded: number;
            total: number;
            segmentIndex: number;
            segmentTotal: number;
        }) => void) | undefined;
    }): Promise<any>;
    /**
     * Registers a pending REQUEST entry keyed by hex request_id and returns the
     * response promise the caller awaits plus the entry itself. Registered
     * BEFORE transmit so a same-tick (loopback) response still finds its entry.
     *
     * The caller must set `entry.handedOut = true` once it returns `promise` to
     * its caller; until then the entry is settled quietly instead of rejected
     * (see `_failPendingRequest`) so no rejection is ever created without a
     * holder.
     * @param {string} requestIdHex
     * @param {string} path
     * @param {number} timeoutMs
     * @param {(metadata: any) => void} [onMetadata]
     * @param {(info: any) => void} [onProgress]
     * @returns {{ promise: Promise<any>, entry: {resolve: Function, reject: Function, onMetadata: ((metadata: any) => void)|undefined, onProgress: ((info: any) => void)|undefined, timer: ReturnType<typeof setTimeout>, handedOut: boolean, settledQuietly: boolean, settleError: Error|null, settledSignal: Promise<undefined>, signalSettled: ((value: undefined) => void)|undefined}}}
     * @private
     */
    private _registerPendingRequest;
    /**
     * Settles and removes a pending REQUEST entry with an error.
     *
     * When the response promise has been handed out to a caller, it is rejected
     * with `error` (the caller observes the failure). When it has NOT —
     * `request()` is still awaiting the transmit, so nobody holds the promise —
     * rejecting it would surface as an unhandled rejection and crash the
     * process under Node's default `--unhandled-rejections=throw`. The entry is
     * then settled quietly instead, and `error` is recorded so `request()` can
     * rethrow it to the caller once the transmit settles.
     * @param {string} requestIdHex
     * @param {Error} error
     * @returns {void}
     * @private
     */
    private _failPendingRequest;
    /**
     * Removes a pending REQUEST entry after a synchronous `request()` failure
     * (e.g. the transport refusing to send because the link is gone). The entry
     * was registered before transmit so a same-tick loopback response finds it;
     * if the transmit itself throws, the caller gets the thrown error and never
     * sees `responsePromise`, so the entry's timeout timer would later reject a
     * promise nobody holds — an unhandled rejection that crashes the process
     * (Node's default `--unhandled-rejections=throw`). The promise is settled
     * with `undefined` (never observed) rather than rejected for that reason.
     * @param {string} requestIdHex
     * @returns {void}
     * @private
     */
    private _discardPendingRequest;
    /**
     * Default REQUEST response timeout (PROTOCOL-SPEC.md §11.5):
     * `rtt * traffic_timeout_factor + RESPONSE_MAX_GRACE_TIME_SECS * 1.125`.
     * @returns {number} milliseconds.
     * @private
     */
    private _defaultRequestTimeoutMs;
    /**
     * Responder: dispatch an inbound REQUEST to the registered handler and send
     * the RESPONSE (PROTOCOL-SPEC.md §11.2).
     *
     * `originalPacket` is the as-received (still-encrypted-raw) packet used to
     * compute the request_id; `decrypted` carries the decoded plaintext payload.
     *
     * @param {Packet} originalPacket
     * @param {Packet} decrypted
     * @private
     */
    private _handleRequest;
    /**
     * Responder: dispatch a §11.1 REQUEST whose body arrived via a §10 Resource
     * transfer. The assembled `resource.data` is the same `[time, path_hash,
     * data]` msgpack envelope; the `request_id` is carried in the Resource
     * advertisement's `q` field (the plaintext-hash form, §11.1).
     * @param {import("../core/resource.js").Resource} resource
     * @returns {Promise<void>}
     * @private
     */
    private _handleResourceRequest;
    /**
     * Shared REQUEST dispatch: handler lookup, authorization, generator
     * invocation, and RESPONSE send. Used by both the single-packet and
     * Resource-backed REQUEST paths.
     * @param {Uint8Array} pathHash
     * @param {any} data
     * @param {Uint8Array} requestId
     * @param {number} requestTime
     * @returns {Promise<void>}
     * @private
     */
    private _dispatchRequest;
    /**
     * Sends a RESPONSE packet (§11.2). Single-packet form only for now; oversized
     * responses require the §10 Resource path (advertisement flag `p`,
     * `is_response = True`).
     * @param {any} response
     * @param {Uint8Array} requestId
     * @param {boolean} autoCompress
     * @private
     */
    private _sendResponse;
    /**
     * Initiator: correlate an inbound RESPONSE with a pending REQUEST (§11.2).
     *
     * Decodes the msgpack `[request_id, response]` envelope, verifies element [0]
     * matches a tracked outbound REQUEST, and resolves that request's Promise.
     * Mismatched / spurious responses are dropped — the security note in §11.2
     * makes the id check mandatory.
     * @param {Packet} decrypted
     * @private
     */
    private _handleResponse;
    /**
     * Initiator: a §11.2 RESPONSE whose body arrived via a §10 Resource
     * transfer.
     *
     * Two response shapes exist on the wire:
     *
     * 1. Envelope form: the assembled `resource.data` is the msgpack envelope
     *    `[request_id, response]`. Used by oversized non-file responses on
     *    both sides.
     * 2. File-with-metadata form (§10.4 `x` flag): the raw payload bytes ride
     *    `resource.data` with no envelope, the request id travels in the
     *    advertisement `q` field, and the decoded metadata is attached to the
     *    Resource. rngit's `/git/fetch` bundle responses use this shape.
     *
     * @param {import("../core/resource.js").Resource} resource
     * @returns {Promise<void>}
     * @private
     */
    private _handleResourceResponse;
    /**
     * Resolves a pending REQUEST with a decoded RESPONSE value, enforcing the
     * §11.2 request_id match. Unknown / spurious responses are dropped.
     * @param {Uint8Array} requestId
     * @param {any} response
     * @returns {Promise<void>}
     * @private
     */
    private _resolveResponse;
    /**
     * Enforces a handler's `allow` mode against the link's remote identity (§11.4).
     *
     * Uses the raw `Allow` enum values from `Destination` (0x00/0x01/0x02) rather
     * than importing the enum, to avoid a link.js ↔ destination.js import cycle.
     *
     * @param {{allow: number, allowedList: Uint8Array[]}} handler
     * @returns {boolean}
     * @private
     */
    private _authorizeRequest;
    /**
     * Rejects every pending REQUEST with `reason`. Called from the CLOSED status
     * transition so callers awaiting `link.request()` don't hang.
     * @param {string} reason
     * @private
     */
    private _rejectPendingRequests;
    /**
     * Registers an outgoing Resource (sender side) keyed by hex(resource.hash).
     * @param {import("../core/resource.js").Resource} resource
     * @internal
     */
    _registerOutgoingResource(resource: import("../core/resource.js").Resource): void;
    /**
     * Removes an outgoing Resource registration (e.g. a split resource
     * advancing to its next segment, keyed by the previous segment's hash).
     * @param {Uint8Array} hash
     * @internal
     */
    _unregisterOutgoingResource(hash: Uint8Array): void;
    /**
     * Removes an incoming Resource registration.
     * @param {Uint8Array} hash
     * @internal
     */
    _unregisterIncomingResource(hash: Uint8Array): void;
    /**
     * Registers an incoming Resource (receiver side) keyed by hex(resource.hash).
     * @param {import("../core/resource.js").Resource} resource
     * @internal
     */
    _registerIncomingResource(resource: import("../core/resource.js").Resource): void;
    /**
     * Routes a completed (or split-assembled) Resource to the §11 machinery or
     * the generic `resource` event, depending on its flags.
     *
     * @param {import("../core/resource.js").Resource} resource
     * @param {import("../core/packet.js").Packet} packet - The advertisement
     *   packet (or final-segment advertisement) that initiated the transfer.
     * @private
     */
    private _routeAssembledResource;
    /**
     * Feeds a completed segment of a split Resource into its assembler. When
     * the final segment completes, the reassembled synthetic Resource is
     * routed like a single-segment one; a failed segment fails the whole
     * transfer and rejects any pending REQUEST awaiting it.
     *
     * @param {import("../core/resource.js").Resource} segment
     * @param {import("../core/packet.js").Packet} packet
     * @returns {Promise<void>}
     * @private
     */
    private _trackSplitSegment;
    /**
     * Routes an inbound RESOURCE part to the incoming resource whose hashmap
     * claims it (§10.6). Parts carry no resource id, so matching is by map_hash.
     * @param {Uint8Array} chunk
     * @returns {Promise<void>}
     * @private
     */
    private _routeResourcePart;
    /**
     * Queues and processes an inbound packet addressed to this link.
     * @param {Packet} packet
     * @param {import("../interfaces/base.js").Interface | null} [receivingInterface] -
     *   Interface the packet arrived on. On the initiator side the LRPROOF's
     *   arrival interface becomes {@link Link.attachedInterface} (the reference
     *   sets `attached_interface` at proof validation), pinning the return
     *   path for the rest of the link's lifetime.
     */
    receive(packet: Packet, receivingInterface?: import("../interfaces/base.js").Interface | null): Promise<void>;
    /**
     * Handles a single inbound packet after handshake completion: verifies
     * proofs, decrypts Token-encrypted packets, and dispatches by context.
     * @param {Packet} packet
     * @param {import("../interfaces/base.js").Interface | null} [receivingInterface]
     * @private
     */
    private _processPacket;
    /**
     * Starts the 1-second watchdog timer that monitors link liveness.
     * @private
     */
    private _startWatchdog;
    /**
     * Stops the watchdog timer.
     * @private
     */
    private _stopWatchdog;
    /**
     * Periodic watchdog tick: tears down stale links and sends initiator keepalives.
     * @private
     */
    private _watchdogJob;
    /**
     * Recomputes the keepalive and stale intervals from the measured RTT.
     * @private
     */
    private _updateKeepalive;
}
import { Packet } from "../core/packet.js";
import { Token } from "../crypto/token.js";
import { TransportCore } from "./transport.js";
import { Channel } from "./channel.js";
import { Identity } from "../core/identity.js";
