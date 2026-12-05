/**
 * @module @reticulum/core/src/transport/transport.js
 * @description Central packet router for a Reticulum node.
 *
 * Routes packets emitted by Interfaces, maintains path and announce tables,
 * and drives Link/Channel establishment. microReticulum's `Transport` covers
 * the same responsibilities for embedded targets and is a useful behavioral
 * cross-reference.
 */
/**
 * Thrown when an identity cannot be recalled or solicited for a destination hash.
 */
export class UnknownIdentityError extends Error {
    /**
     * @param {Uint8Array} destinationHash
     * @param {string} [message]
     */
    constructor(destinationHash: Uint8Array, message?: string);
    /** @type {Uint8Array} */
    destinationHash: Uint8Array;
}
/**
 * The central network router for the Reticulum node.
 * Routes packets emitted by Interfaces.
 */
export class TransportCore extends EventTarget {
    /**
     * The well-known `path?` request destination app name (§7.1). Every node
     * resolves its dest_hash identically: `6b9f66014d9853faab220fba47d02761`.
     */
    static PATH_REQUEST_APP_NAME: string;
    /**
     * Lazily computes and caches the well-known `rnstransport.path.request`
     * destination hash. Every node resolves this identically via the PLAIN
     * recipe (§1.4.3, identity == None) — verified constant
     * `6b9f66014d9853faab220fba47d02761`.
     *
     * @returns {Promise<Uint8Array>}
     * @private
     */
    private static _pathRequestDestHashCached;
    /**
     * Minimum interval in seconds between *automated* path re-requests for the
     * same destination. User-initiated {@link requestPath} calls are not gated
     * — the reference implementations apply the same discipline only in their
     * automated rediscovery paths.
     */
    static PATH_REQUEST_MIN_INTERVAL_SECS: number;
    /**
     * Seconds after which a `path?`-request timestamp is forgotten. Bounds the
     * waiting-request exemption window for held announces.
     */
    static PATH_REQUEST_GATE_TIMEOUT_SECS: number;
    /**
     * Whether stamps on announces and path requests are checked and validated
     * (`Transport.STAMPS_ENABLED`, upstream 1.6.0 default: on). Checking never
     * rejects traffic — it parses/verifies and records stamp metadata.
     */
    static STAMPS_ENABLED: boolean;
    /**
     * Whether announce and path-request stamp requirements are enforced
     * (`Transport.STAMPS_ENFORCED`, upstream default: on since 1.6.2).
     * Unstamped or under-stamped announces and path requests are dropped when
     * true.
     */
    static STAMPS_ENFORCED: boolean;
    /**
     * Whether link-request stamp requirements are enforced
     * (`Transport.LR_STAMPS_ENFORCED`, upstream default: on since 1.6.2).
     * Under-stamped link requests are rejected when true.
     */
    static LR_STAMPS_ENFORCED: boolean;
    /**
     * Whether announces emitted by this instance carry destination stamps
     * (`Transport.STAMP_DESTINATIONS`, upstream default: on since 1.6.1).
     * First announce per destination mines a one-shot 25.0-value stamp
     * (`DESTINATION_VALUE`), which is reused for every subsequent announce.
     */
    static STAMP_DESTINATIONS: boolean;
    /**
     * Whether path requests emitted by this instance carry stamps
     * (`Transport.STAMP_PRS`, upstream default: on since 1.6.1).
     */
    static STAMP_PATH_REQUESTS: boolean;
    /**
     * Whether link requests emitted by this instance are stamped
     * (`Transport.STAMP_LRS`, upstream default: on). A stamp is only produced
     * when the destination announced a link cost (or
     * {@link TransportCore.ALWAYS_STAMP_LINK_REQUESTS} is set).
     */
    static STAMP_LINK_REQUESTS: boolean;
    /**
     * Stamp link requests even when the destination announced no cost
     * (`Transport.ALWAYS_STAMP_LRS`, upstream default: on since 1.6.2).
     */
    static ALWAYS_STAMP_LINK_REQUESTS: boolean;
    /**
     * Whether a non-path-response announce whose whole-second timebase is not
     * newer than the destination's last emission is deferred (RNS 1.6.2,
     * Python `Destination._announce`: deferred once by 2.5 s, dropped if still
     * the same second). Transit relays order path table replacements by the
     * timebase, so a same-second announce is useless airtime.
     */
    static THROTTLE_TIMEBASE_ANNOUNCES: boolean;
    /**
     * Required link request stamp cost when a destination announced none
     * (`Transport.LR_COST`).
     */
    static LR_COST: number;
    /**
     * Global hard cap on signalled link request costs, separate from the
     * detached-stamp cost cap (`Transport.LINK_COST_CAP` = 40).
     */
    static LINK_COST_CAP: number;
    /**
     * Default required announce stamp cost when no interface- or
     * destination-specific value applies (`Transport.DESTINATION_COST`).
     */
    static DESTINATION_COST: number;
    /**
     * Target stamp value for emitted announces (`Transport.DESTINATION_VALUE`).
     */
    static DESTINATION_VALUE: number;
    /**
     * Required path request stamp cost (`Transport.PR_COST`).
     */
    static PR_COST: number;
    /**
     * Target stamp value for emitted path requests (`Transport.PR_VALUE`).
     */
    static PR_VALUE: number;
    /** Seconds before an in-flight link request stamp job gives up
     * (`Transport.LINK_STAMP_TIMEOUT`). */
    static LINK_STAMP_TIMEOUT: number;
    /** Seconds before an in-flight path request stamp job gives up
     * (`Transport.PR_STAMP_TIMEOUT`). */
    static PR_STAMP_TIMEOUT: number;
    /**
     * Whether links we initiate propose the next-hop interface's hardware MTU
     * for discovery (`RNS.Reticulum.LINK_MTU_DISCOVERY`, upstream default: on).
     * With discovery on, a link to a destination whose path egresses through an
     * interface with a known `hwMtu` signals that MTU in the LINKREQUEST; the
     * responder adopts it and echoes it in the LRPROOF. Off, links always
     * signal the protocol MTU (500).
     */
    static LINK_MTU_DISCOVERY: boolean;
    /**
     * Creates an empty transport core with no interfaces, links or routes.
     * @param {Object} [options]
     * @param {import("./identity-cache.js").IdentityCache} [options.caches] -
     *   Instance-scoped identity/ratchet/receipt caches (work doc #37). Defaults
     *   to a cache aliasing the deprecated class-level static maps, so behavior
     *   is unchanged for existing callers and the static APIs keep observing
     *   the same state during migration. Pass a fresh `IdentityCache` for hard
     *   isolation between `Reticulum` instances in one process.
     */
    constructor({ caches }?: {
        caches?: IdentityCache | undefined;
    });
    /**
     * Instance-scoped caches (work doc #37): learned peer identities,
     * announced ratchets and outstanding proof receipts. Dependent packages
     * reach these through the {@link import("../core/reticulum.js").Reticulum}
     * instance they already hold (`rns.transport.recallIdentity(…)`) instead
     * of the deprecated class-level statics.
     * @type {import("./identity-cache.js").IdentityCache}
     */
    caches: import("./identity-cache.js").IdentityCache;
    interfaces: Set<any>;
    localDestinations: Map<any, any>;
    activeLinks: Map<any, any>;
    routingTable: RoutingTable;
    defaultInterface: import("../interfaces/base.js").Interface | null;
    /**
     * Selective persistence coordinator (#16). Set by `Reticulum` after it
     * constructs the adapter-backed Persistor; stays null when persistence is
     * disabled. `sendPacket` notifies it whenever we transmit to a real
     * (non-link) destination so the peer is remembered across restarts.
     * @type {import("../storage/persistor.js").Persistor|null}
     */
    persistor: import("../storage/persistor.js").Persistor | null;
    /** @type {Set<string>} */
    discoveryPrTags: Set<string>;
    /** @type {number} */
    maxPrTags: number;
    /** @type {Set<string>} */
    packetHashlist: Set<string>;
    /** @type {Set<string>} */
    packetHashlistPrev: Set<string>;
    hashlistMaxsize: number;
    /** @type {Map<string, number>} */
    pathRequests: Map<string, number>;
    /** @type {Map<string, number>} */
    inflightPathRequests: Map<string, number>;
    /** @type {Map<string, Promise<import("../core/identity.js").Identity>>} */
    _inflightIdentitySolicitations: Map<string, Promise<import("../core/identity.js").Identity>>;
    /** @type {ReturnType<typeof setInterval>|null} */
    _sweepTimer: ReturnType<typeof setInterval> | null;
    /**
     * Attaches an interface that emits "packet" events.
     * @param {import("../interfaces/base.js").Interface} iface
     * @param {boolean} isDefault
     */
    addInterface(iface: import("../interfaces/base.js").Interface, isDefault?: boolean): void;
    /**
     * Detaches an interface, releases its writer and purges its routes.
     * @param {import("../interfaces/base.js").Interface} iface
     */
    removeInterface(iface: import("../interfaces/base.js").Interface): void;
    /**
     * Re-sorts the interface set by nominal bitrate, highest first (matching
     * `Transport::prioritize_interfaces` in microReticulum).
     *
     * Because outbound routing is path-table driven (a packet goes out the
     * interface its path was learned through), this sort does **not** change
     * *which* interface carries a given routed packet. It governs **iteration
     * order**: PLAIN/GROUP broadcasts and any "first available" walk now visit
     * higher-bitrate interfaces first. The genuine per-bitrate behaviours
     * (link timeouts, announce rate limiting) build on this and are tracked as
     * Phase 2 of work doc #20.
     *
     * Interfaces with a missing/non-numeric/zero bitrate sort last instead of
     * aborting the sort, so a single misbehaving interface cannot leave the
     * whole set unsorted.
     */
    prioritizeInterfaces(): void;
    /**
     * Registers an active link keyed by its destination hash.
     * @param {Uint8Array} destinationHash
     * @param {import("./link.js").Link} link
     */
    addLink(destinationHash: Uint8Array, link: import("./link.js").Link): void;
    /**
     * Removes a previously registered link.
     * @param {Uint8Array} destinationHash
     */
    removeLink(destinationHash: Uint8Array): void;
    /**
     * Binds a local destination so inbound packets for it are delivered locally.
     * @param {import("../core/destination.js").Destination} destination
     */
    bindLocalDestination(destination: import("../core/destination.js").Destination): void;
    /**
     * Removes a previously bound local destination.
     * @param {import("../core/destination.js").Destination} destination
     */
    unbindLocalDestination(destination: import("../core/destination.js").Destination): void;
    /**
     * Caches or refreshes a learned peer identity (the former
     * `Destination.remember`, now instance-scoped). Dependent packages should call this through the
     * `Reticulum` instance (`rns.transport.rememberIdentity(…)`) instead of the
     * deprecated static so a fragmented install (two physical core copies)
     * still shares one state.
     * @param {Uint8Array} packetHash
     * @param {Uint8Array} destinationHash
     * @param {Uint8Array} publicKey
     * @param {Uint8Array|null} [appData]
     * @param {Uint8Array|null} [stamp] RNS 1.6.0 announce stamp, when valid.
     * @param {number|null} [stampValue] The stamp's fractional value.
     * @param {number|null} [linkCost] The announced link request stamp cost.
     * @returns {Promise<void>}
     */
    rememberIdentity(packetHash: Uint8Array, destinationHash: Uint8Array, publicKey: Uint8Array, appData?: Uint8Array | null, stamp?: Uint8Array | null, stampValue?: number | null, linkCost?: number | null): Promise<void>;
    /**
     * Recalls a learned identity by destination or identity hash
     * (the former `Destination.recall`, now instance-scoped).
     * @param {Uint8Array} targetHash
     * @param {boolean} [fromIdentityHash] Match on identity hash instead of
     *   destination hash.
     * @returns {Promise<import("../core/identity.js").Identity|null>}
     */
    recallIdentity(targetHash: Uint8Array, fromIdentityHash?: boolean): Promise<import("../core/identity.js").Identity | null>;
    /**
     * Recalls a learned identity by destination hash. If the identity is not yet
     * known, it sends a path request and awaits the destination's announce event
     * up to timeoutMs before attempting to recall again.
     *
     * @param {Uint8Array} destinationHash
     * @param {number} [timeoutMs=30000]
     * @returns {Promise<import("../core/identity.js").Identity>}
     * @throws {UnknownIdentityError} when the identity is not known and cannot be solicited within timeout.
     */
    recallOrSolicitIdentity(destinationHash: Uint8Array, timeoutMs?: number): Promise<import("../core/identity.js").Identity>;
    /**
     * Caches an announced ratchet public key for a destination
     * (the former `Destination.rememberRatchet`, now instance-scoped).
     * @param {Uint8Array} destinationHash
     * @param {Uint8Array} ratchet
     * @returns {void}
     */
    rememberRatchet(destinationHash: Uint8Array, ratchet: Uint8Array): void;
    /**
     * Recalls the newest non-expired ratchet public key for a destination
     * (the former `Destination.recallRatchet`, now instance-scoped), or
     * `null`.
     * @param {Uint8Array} destinationHash
     * @returns {Uint8Array|null}
     */
    recallRatchet(destinationHash: Uint8Array): Uint8Array | null;
    /**
     * Registers an outstanding proof receipt so an inbound PROOF can find it
     * (the former `PacketReceipt.track`, now instance-scoped).
     * @param {import("../core/packet_receipt.js").PacketReceipt} receipt
     * @returns {void}
     */
    trackReceipt(receipt: import("../core/packet_receipt.js").PacketReceipt): void;
    /**
     * Looks up an outstanding receipt by the 16-byte `dest_hash` of an inbound
     * PROOF (the former `PacketReceipt.find`, now instance-scoped).
     * @param {Uint8Array} proofDestHash
     * @returns {import("../core/packet_receipt.js").PacketReceipt|null}
     */
    findReceipt(proofDestHash: Uint8Array): import("../core/packet_receipt.js").PacketReceipt | null;
    /**
     * Dispatches an inbound packet to the matching local destination or link,
     * or drops it if no route exists.
     * @param {import("../core/packet.js").Packet} packet
     * @param {import("../interfaces/base.js").Interface} receivingInterface
     * @private
     */
    private _routeIncomingPacket;
    /**
     * Validates and ingests an ANNOUNCE packet (SPEC.md §4.5).
     *
     * Delegates the body parse, Ed25519 signature verification and destination
     * hash recomputation to {@link Identity.validateAnnounce} (steps 1-3), then
     * performs the public-key collision rejection (step 4) and caches the
     * identity / app_data / ratchet (step 6). Forged or malformed announces are
     * dropped silently; a validated announce is also dispatched as an `announce`
     * event for application-layer handlers (§4.4 name_hash filtering, contact
     * list population, etc.).
     *
     * @param {import("../core/packet.js").Packet} packet
     * @param {import("../interfaces/base.js").Interface|null} receivingInterface
     *   Interface the announce arrived on; recorded as the outbound interface
     *   for the learned path.
     * @private
     */
    private _handleAnnounce;
    /**
     * Resolves an inbound regular PROOF packet (§6.5) against the outstanding
     * {@link PacketReceipt} tracked for the proved outbound DATA packet.
     *
     * The PROOF's `dest_hash` is the 16-byte truncation of the proved packet's
     * hash; the receipt is looked up by that key, then the proof body is
     * length-dispatched (96 B explicit / 64 B implicit) and the Ed25519
     * signature verified. On success the receipt is marked delivered and its
     * callback fired; otherwise the proof is dropped silently (no NACK, §6.5.5).
     *
     * @param {import("../core/packet.js").Packet} packet
     * @private
     */
    private _handleProof;
    _pathRequestDestHash(): Promise<Uint8Array<ArrayBufferLike>>;
    /**
     * Recalls the last-heard announce stamp value for a destination
     * (Python `Identity.recall_stamp_value`), or `null` when unknown or the
     * announce carried no stamp.
     * @param {Uint8Array} destinationHash
     * @returns {Promise<number|null>}
     */
    recallStampValue(destinationHash: Uint8Array): Promise<number | null>;
    /**
     * Recalls the link request stamp cost a destination announced
     * (Python `Identity.recall_link_cost`), or `null` when it announced none.
     * Callers planning outbound link requests mine a stamp meeting this cost.
     * @param {Uint8Array} destinationHash
     * @returns {Promise<number|null>}
     */
    recallLinkCost(destinationHash: Uint8Array): Promise<number | null>;
    /**
     * Recalls the app_data of the last-heard announce for a destination, or
     * `null` when it is unknown or the announce carried none. RFed reads a
     * node's stamp cost, protocol version and backup flag from here (RFed §2,
     * §4.2), as LXMF reads a stamp cost from an announce.
     *
     * @param {Uint8Array} destinationHash
     * @returns {Promise<Uint8Array|null>}
     */
    recallAnnounceAppData(destinationHash: Uint8Array): Promise<Uint8Array | null>;
    /**
     * The transport instance identity hash used for the `transport_id` slot of
     * emitted path requests. Python's `Transport.identity` is a persisted node
     * identity; ours is an ephemeral per-instance value — on a leaf node the
     * slot is only consulted by transport nodes for path invalidation, so
     * stability across restarts is not load-bearing. Persisted transport
     * identities can be injected here once identity lifecycle lands in core.
     * @type {Uint8Array|null}
     */
    _transportIdentityHash: Uint8Array | null;
    get transportIdentityHash(): Uint8Array<ArrayBufferLike>;
    /**
     * Per-material cache of emitted path request stamps (Python
     * `Transport.pr_stamp_cache`), keyed by hex(`dest_hash ‖ tag`).
     * @type {Map<string, Uint8Array>}
     */
    prStampCache: Map<string, Uint8Array>;
    /**
     * Returns the cached path request stamp for a material, or generates one at
     * `PR_VALUE` (Python `Transport.stamp_path_request`: `generate_stamp(
     * material, stamp_cost=PR_VALUE, expand_rounds=0,
     * size=Identity.STAMPLENGTH)`). Mining runs through the installed stamp
     * engine, off the calling thread. Stamps are one-shot per path request tag,
     * so the cache only helps retries of the same tag.
     * @param {Uint8Array} destinationHash
     * @param {Uint8Array} tag
     * @returns {Promise<Uint8Array|null>} 14-byte stamp, or null on failure.
     */
    stampPathRequest(destinationHash: Uint8Array, tag: Uint8Array): Promise<Uint8Array | null>;
    /**
     * Sends a `path?` request for a destination we have no route to (§7.1).
     *
     * RNS 1.6.0 form: `target_dest_hash(16) || transport_id(16) || tag(16)`
     * (48 bytes) — path requests always carry the requesting transport's id
     * from this version on. When `STAMP_PATH_REQUESTS` is on, a 16-byte stamp
     * extension (`[0xC1][0x00] ‖ stamp(14)`) mined at `PR_VALUE` is appended
     * (64 bytes). The tag makes the request unique enough for relay dedup
     * (§7.2.2); a fresh random tag is drawn per request so re-requests for the
     * same destination aren't suppressed as duplicates.
     *
     * Not rate-limited per se; automated callers should use
     * {@link requestPathAuto}, which enforces the `PATH_REQUEST_MIN_INTERVAL_SECS` minimum
     * interval per destination.
     *
     * @param {Uint8Array} destinationHash - 16-byte destination to discover.
     */
    requestPath(destinationHash: Uint8Array): Promise<void>;
    /**
     * Automated path (re-)request with the reference implementations' rediscovery
     * discipline: skipped entirely while a usable path is already known, and
     * rate-limited to one request per {@link TransportCore.PATH_REQUEST_MIN_INTERVAL_SECS}
     * seconds per destination. Use for machine-triggered re-discovery (link
     * failures, delivery retries); user-initiated discovery uses
     * {@link requestPath} directly.
     *
     * @param {Uint8Array} destinationHash - 16-byte destination to discover.
     * @returns {Promise<boolean>} Whether a request was actually sent.
     */
    requestPathAuto(destinationHash: Uint8Array): Promise<boolean>;
    /**
     * Handles an inbound `path?` request (§7.2) for the leaf minimum (branch 1):
     *
     *   - parse `target_dest_hash` and `tag_bytes` (length-detected per §7.2.1);
     *   - drop tagless requests;
     *   - dedup on `(target, tag)` so retransmits don't storm (§7.2.2);
     *   - if the target is one of our own local destinations, answer with a
     *     path-response announce (§7.2.4).
     *
     * Transport-mode branches (answer on behalf of a remote destination via the
     * path table, recursive discovery) are out of scope for a leaf.
     *
     * @param {import("../core/packet.js").Packet} packet
     * @param {import("../interfaces/base.js").Interface|null} receivingInterface
     * @private
     */
    private _handlePathRequest;
    /**
     * @param {import("../core/packet.js").Packet} packet
     * @param {import("../interfaces/base.js").Interface|null} sourceInterface
     */
    broadcast(packet: import("../core/packet.js").Packet, sourceInterface?: import("../interfaces/base.js").Interface | null): void;
    /**
     * Sends a packet toward its destination (§Transport.outbound).
     *
     * For routable destination types (SINGLE / LINK) with a known path, the
     * packet is sent on the interface the path was learned through. When the
     * destination is more than one hop away it is inserted into transport:
     * rewritten to HEADER_2 with `transport_type = TRANSPORT` and the next hop's
     * address as the transportId, so transit nodes can carry it hop-by-hop. A
     * one-hop destination is transmitted as-is. PLAIN/GROUP destinations and
     * anything with no known path fall back to the default interface (the leaf
     * broadcast fallback).
     *
     * The packet hash / receipt are computed from the logical (HEADER_1) packet
     * before any transport rewriting, so the PROOF returning over the reverse
     * path resolves against the right hash.
     *
     * @param {import("../core/packet.js").Packet} packet
     * @param {Uint8Array|null} [linkId] When set, hand the packet to the named
     *   active link instead of routing by destination.
     * @returns {Promise<import("../core/packet_receipt.js").PacketReceipt|null>}
     *   The tracked proof receipt for an opportunistic CTX_NONE DATA packet
     *   (awaitable via {@link import("../core/packet_receipt.js").PacketReceipt#whenSettled}),
     *   or `null` for any other packet (link DATA, announces, …).
     */
    sendPacket(packet: import("../core/packet.js").Packet, linkId?: Uint8Array | null): Promise<import("../core/packet_receipt.js").PacketReceipt | null>;
    /**
     * Writes a packet to an interface's outbound framer.
     * @param {import("../interfaces/base.js").Interface|null} iface
     * @param {import("../core/packet.js").Packet} packet
     * @private
     */
    private _transmit;
    /**
     * Whether a path is currently known for the destination.
     * @param {Uint8Array} destinationHash
     * @returns {boolean}
     */
    hasPath(destinationHash: Uint8Array): boolean;
    /**
     * The hop count to the destination, or `null` if no path is known.
     * @param {Uint8Array} destinationHash
     * @returns {number|null}
     */
    hopsTo(destinationHash: Uint8Array): number | null;
    /**
     * The 16-byte address of the next transport hop toward the destination, or
     * `null` if no path is known. This is the value placed into HEADER_2 when
     * sending.
     * @param {Uint8Array} destinationHash
     * @returns {Uint8Array|null}
     */
    nextHop(destinationHash: Uint8Array): Uint8Array | null;
    /**
     * The hardware MTU of the interface the path to the destination egresses
     * through (Python `Transport.next_hop_interface_hw_mtu`), or `null` when no
     * usable path or no interface MTU is known. Only interfaces that
     * autoconfigure their MTU (or carry a fixed one, e.g. RNode's 508) expose a
     * value — matching Python's `AUTOCONFIGURE_MTU or FIXED_MTU` gate.
     * @param {Uint8Array} destinationHash
     * @returns {number|null}
     */
    nextHopHwMtu(destinationHash: Uint8Array): number | null;
    /**
     * The bitrate-adaptive proof timeout for a single hop toward the
     * destination, in seconds.
     * `MTU * (8 / next_hop_bitrate) + DEFAULT_PER_HOP_TIMEOUT_SECS`, falling back to
     * `DEFAULT_PER_HOP_TIMEOUT_SECS` when the route or its interface bitrate is
     * unknown. Used as the proof-wait timeout for an outbound DATA packet.
     * @param {Uint8Array} destinationHash
     * @returns {number} seconds
     */
    firstHopTimeout(destinationHash: Uint8Array): number;
    /**
     * The link-establishment timeout for a destination, in seconds. Combines
     * {@link firstHopTimeout} with a per-hop term: `first_hop_timeout +
     * DEFAULT_PER_HOP_TIMEOUT_SECS * max(1, hops)`, so a slow or multi-hop path gets
     * a proportionally longer handshake wait.
     * @param {Uint8Array} destinationHash
     * @returns {number} seconds
     */
    establishmentTimeout(destinationHash: Uint8Array): number;
    /**
     * Extra slack (seconds) to allow for a link proof transiting a given
     * interface: `(8 / bitrate) * MTU`. Returns 0 when the interface bitrate is
     * unknown.
     * @param {import("../interfaces/base.js").Interface|null} iface
     * @returns {number}
     */
    extraLinkProofTimeout(iface: import("../interfaces/base.js").Interface | null): number;
    /**
     * The bitrate of the slowest currently-online interface, in bits/s, or
     * `null` when no online interface reports a usable bitrate.
     *
     * The reference implementations cache this from their transport jobs loop;
     * JS has no jobs loop on the leaf path, so this is computed on read by
     * iterating the live interface set — cheap (the set is walked by
     * {@link prioritizeInterfaces} already) and never stale. Add/remove and
     * online transitions are already reflected through `addInterface` /
     * `removeInterface` / the `closed` event wiring, so no extra listeners are
     * needed.
     * @returns {number|null}
     */
    get lowestInterfaceBitrate(): number | null;
    /**
     * A full round trip for an MTU on the slowest currently-online interface,
     * plus per-hop grace:
     * `2 * (MTU * 8 / max(lowest_bitrate, MINIMUM_BITRATE)) +
     * DEFAULT_PER_HOP_TIMEOUT_SECS`, or `0` when no online interface bitrate is known.
     *
     * Used where the relevant medium isn't a single known next hop but "whatever
     * the network can reach us over" — most notably path-request / discovery
     * deadlines. Complements the next-hop-based {@link firstHopTimeout}.
     * @returns {number} seconds
     */
    mediumPathTimeout(): number;
    /**
     * Marks the path to a destination responsive — a proof/link just succeeded.
     * No-op if no route is known.
     * @param {Uint8Array} destinationHash
     * @returns {boolean}
     */
    markPathResponsive(destinationHash: Uint8Array): boolean;
    /**
     * Marks the path to a destination unresponsive — a proof/link timed out.
     * Subsequent announce ingestion will try an alternative path via the
     * `pathIsUnresponsive` gate.
     * @param {Uint8Array} destinationHash
     * @returns {boolean}
     */
    markPathUnresponsive(destinationHash: Uint8Array): boolean;
    /**
     * Resets the path state to unknown.
     * @param {Uint8Array} destinationHash
     * @returns {boolean}
     */
    markPathUnknown(destinationHash: Uint8Array): boolean;
    /**
     * Whether the path was marked unresponsive by a failed attempt.
     * @param {Uint8Array} destinationHash
     * @returns {boolean}
     */
    pathIsUnresponsive(destinationHash: Uint8Array): boolean;
    /**
     * Forgets the path to a destination, e.g. on link teardown.
     * @param {Uint8Array} destinationHash
     * @returns {boolean}
     */
    expirePath(destinationHash: Uint8Array): boolean;
    /**
     * Rewrites the hop count of a known path, used by link path-rebalancing at
     * the terminus. Leaves the next hop, interface and liveness state untouched.
     * @param {Uint8Array} destinationHash
     * @param {number} hops
     * @returns {boolean}
     */
    setPathHops(destinationHash: Uint8Array, hops: number): boolean;
    /**
     * Register an aspect-filtered announce handler.
     *
     * Convenience wrapper around the standard EventTarget API that filters
     * announces by destination aspect. Only emits callbacks for announces
     * matching the given `app.aspect`.
     *
     * @param {string} app - App name (e.g., "rfed")
     * @param {string} aspect - Aspect string (e.g., "node")
     * @param {Function} callback - Called with announce event detail
     * @returns {Function} Unsubscribe function
     *
     * @example
     * ```js
     * const unsubscribe = rns.transport.onAnnounce("rfed", "node", (detail) => {
     *   console.log("RFed peer announce:", toHex(detail.destinationHash));
     * });
     * // Later: unsubscribe();
     * ```
     */
    onAnnounce(app: string, aspect: string, callback: Function): Function;
    /**
     * Returns true when an inbound non-announce packet is a duplicate we've
     * already seen (§Transport.packet_filter, two-set dedup ring). Bypasses contexts that legitimately recur or are dedup'd elsewhere
     * (KEEPALIVE, the RESOURCE / RESOURCE_REQ / RESOURCE_PRF / CACHE_REQUEST /
     * CHANNEL flows). A fresh hash is remembered, and the ring rotates (prev ←
     * current) once {@link packetHashlist} exceeds {@link hashlistMaxsize}/2.
     * @param {Packet} packet
     * @returns {Promise<boolean>} `true` = drop as duplicate.
     * @private
     */
    /**
     * One round of the maintenance sweep: releases **one** held announce per
     * interface (the interface itself enforces the release interval and
     * quiet-frequency gate) and re-injects it into the normal inbound pipeline
     * — the hop count increments again on re-entry, and a re-latched burst
     * simply re-holds it. Also culls `path?`-request timestamps older than
     * {@link TransportCore.PATH_REQUEST_GATE_TIMEOUT_SECS}.
     *
     * Exposed as a method so embedders and tests can drive it deterministically;
     * {@link _ensureSweep} schedules it on a 5 s interval (the reference
     * implementations' interface-jobs cadence).
     * @private
     */
    private _sweepTick;
    /** Whether any attached interface currently holds announces. @private */
    private _hasHeldAnnounces;
    /**
     * Lazily starts the 5 s maintenance sweep ({@link _sweepTick}) while there
     * is held-announce draining or path-request bookkeeping to do; the tick
     * stops the timer again once idle. The timer is detached (`unref`) where
     * the platform supports it — the reference implementations run these jobs
     * as daemons that never keep the process alive on their own.
     * @private
     */
    private _ensureSweep;
    /**
     * §Transport.packet_filter: drop a non-announce packet whose hash we've
     * already seen (two-set dedup ring, swapping current for previous once
     * {@link packetHashlist} exceeds {@link hashlistMaxsize}/2). Announces are
     * exempt — their replay protection is the RoutingTable random_blob check —
     * as are contexts that legitimately recur or carry their own sequencing
     * (resource / channel / keepalive flows).
     *
     * @param {import("../core/packet.js").Packet} packet
     * @returns {Promise<boolean>}
     * @private
     */
    private _isDuplicate;
}
import { RoutingTable } from "./router.js";
import { IdentityCache } from "./identity-cache.js";
