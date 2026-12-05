/**
 * Server-side generator invoked to produce a RESPONSE value
 * (PROTOCOL-SPEC.md §11.2). The value it returns is msgpacked as element [1]
 * of `[request_id, response]`; returning `null`/`undefined` suppresses the
 * response.
 *
 * @callback RequestGenerator
 * @param {string} path - The registered path string.
 * @param {any} data - The application value from envelope element [2]
 *   (`null` for plain GETs, a `dict` for NomadNet form posts, a `list` for
 *   LXMF `/get` rounds, opaque `Uint8Array` blobs, …).
 * @param {Uint8Array} requestId - 16-byte truncated hash of the REQUEST packet.
 * @param {import("./identity.js").Identity|null} remoteIdentity - The
 *   requester's long-term identity, set iff they called `link.identify()`.
 * @param {number} requestTime - The requester's timestamp (envelope [0]).
 * @param {import("../transport/link.js").Link} link - The link the REQUEST
 *   arrived on; lets destination-scoped services correlate the link (e.g. an
 *   LXMF propagation node flagging peer-sync transfers for admission
 *   control).
 * @returns {Promise<any>|any}
 */
/**
 * A registered REQUEST handler (PROTOCOL-SPEC.md §11.3, §11.4).
 *
 * @typedef {object} RequestHandler
 * @property {string} path
 * @property {RequestGenerator} responseGenerator
 * @property {Allow} allow
 * @property {Uint8Array[]} allowedList
 * @property {boolean} autoCompress
 */
/**
 * Builds the 10-byte announce `random_hash` (SPEC.md §4.1):
 *
 * ```
 * random_hash = get_random_hash()[:5] + int(time.time()).to_bytes(5, "big")
 * ```
 *
 * The trailing 5 bytes are a big-endian uint40 of Unix seconds. Transit relays
 * read `random_hash[5:10]` via `timebase_from_random_blob` for path-table
 * replacement ordering (§4.5 step 6.3): only newer-emitted announces can
 * refresh a cached path. Emitting 10 fully-random bytes (the microReticulum
 * bug, §9.10) makes announces appear "far-future" and freezes the path table
 * against fresher entries from real-timestamped peers.
 *
 * @param {Uint8Array} randomBytes - Fresh random bytes; only the first 5 are used.
 * @param {number} timestampSec - Unix seconds to embed in the trailing 5 bytes.
 * @returns {Uint8Array} 10-byte announce `random_hash`.
 */
export function createAnnounceRandomHash(randomBytes: Uint8Array, timestampSec: number): Uint8Array;
export type Direction = number;
export namespace Direction {
    let IN: number;
    let OUT: number;
}
/**
 * Authorization modes for a registered REQUEST handler (PROTOCOL-SPEC.md §11.4).
 *
 * Mirrors `RNS.Destination.ALLOW_NONE/ALLOW_ALL/ALLOW_LIST`. The mode is
 * enforced server-side by `Link._authorizeRequest` against the requester's
 * long-term identity (established on the link via `link.identify()`).
 */
export type Allow = number;
/**
 * Authorization modes for a registered REQUEST handler (PROTOCOL-SPEC.md §11.4).
 *
 * Mirrors `RNS.Destination.ALLOW_NONE/ALLOW_ALL/ALLOW_LIST`. The mode is
 * enforced server-side by `Link._authorizeRequest` against the requester's
 * long-term identity (established on the link via `link.identify()`).
 */
export namespace Allow {
    let NONE: number;
    let ALL: number;
    let LIST: number;
}
/**
 * An identity learned from a validated announce, cached in a transport's
 * instance-scoped `IdentityCache` (the JS analog of microReticulum's
 * `Persistence::IdentityEntry`).
 *
 * @typedef {Object} KnownDestination
 * @property {number} timestamp Unix seconds of the last validated announce.
 * @property {Uint8Array} packetHash Hash of the last validated announce packet.
 * @property {Uint8Array} publicKey The 64-byte public key (X25519 ‖ Ed25519).
 * @property {Uint8Array|null} appData App-specific announce metadata, if any.
 * @property {Uint8Array|null} [stamp] RNS 1.6.0 announce stamp, when the
 *   announce carried a valid 14-byte stamp in its extension payload.
 * @property {number|null} [stampValue] The stamp's achieved fractional value.
 * @property {number|null} [linkCost] The signalled link request stamp cost
 *   (`lr_cost`); callers planning outbound links recall this via
 *   `Transport.recallLinkCost`.
 */
/**
 * Dispatched on a {@link Destination} each time one of its announces actually
 * goes on air — after the announce packet has been handed to the interface
 * layer for broadcast. Covers manual `announce()` calls, `path?` answers and
 * periodic re-announce ticks alike; announces that were dropped before
 * broadcast (failed transmission, stale in-flight straggler) do not emit it.
 *
 * @event Destination#announced
 * @type {CustomEvent}
 * @property {Object} detail
 * @property {Uint8Array} detail.destinationHash This destination's hash.
 * @property {number} detail.contextByte The announce packet's context byte
 *   (`NONE` for regular/periodic announces, `PATH_RESPONSE` for `path?`
 *   answers).
 */
/**
 * Represents a Reticulum destination — an addressable endpoint that can
 * announce, receive packets, encrypt/decrypt, and establish Links.
 * @extends EventTarget
 */
export class Destination extends EventTarget {
    /**
     * Default ratchet rotation interval (Destination.RATCHET_INTERVAL = 30 min).
     * A destination with ratchets enabled rotates its key at most this often.
     */
    static RATCHET_INTERVAL_MS: number;
    /** Maximum number of retained ratchet keys for decryption tolerance. */
    static MAX_RATCHETS: number;
    /**
     * How long a learned peer ratchet stays valid, in milliseconds (default 30
     * days). Mirrors `RNS.Identity.RATCHET_EXPIRY`. Past this a peer ratchet is
     * dropped and the long-term key is used until a fresh announce arrives.
     */
    static RATCHET_EXPIRY_MS: number;
    /**
     * Default periodic re-announce interval. There is no protocol-mandated
     * default for application destinations — the reference implementations'
     * transport-internal management announce cadences (2 h) and
     * interface-discovery cadences (6 h) are not what end-user destinations
     * announce at.
     * PROTOCOL-SPEC.md §9.7 recommends 30–60 min for a desktop client and notes
     * Sideband emits roughly every 30 min; 30 min keeps cached mesh paths fresh
     * against transit-relay TTLs without dominating airtime.
     */
    static DEFAULT_ANNOUNCE_INTERVAL_MS: number;
    /**
     * Floor below which a requested interval is clamped. PROTOCOL-SPEC.md §9.7:
     * "AVOID < 60 s — short intervals trigger ingress rate limiting (§4.5 step
     * 8) and burn ratchet-ring slots without benefit". Sub-minute intervals are
     * clamped to this value with a warning rather than rejected outright.
     */
    static MIN_ANNOUNCE_INTERVAL_MS: number;
    /**
     * Seconds a path-response announce payload stays reusable for retransmitted
     * `path?` requests with the same tag.
     * @type {number}
     */
    static PR_TAG_WINDOW_SECS: number;
    /**
     * Static factory for creating a destination.
     * @param {string} name
     * @param {Direction} direction
     * @param {DestType} type
     * @param {Identity|null} identity
     * @param {import("../core/reticulum.js").Reticulum|null} interfaceLayer - An object that manages destinations and dispatches link requests.
     * @returns {Promise<Destination>}
     */
    static create(name: string, direction: Direction, type: DestType, identity?: Identity | null, interfaceLayer?: import("../core/reticulum.js").Reticulum | null): Promise<Destination>;
    /**
     * Creates an IN destination.
     * @param {string} name
     * @param {DestType} type
     * @param {Identity|null} identity
     * @param {import("../core/reticulum.js").Reticulum|null} interfaceLayer - An object that manages destinations and dispatches link requests.
     * @returns {Promise<Destination>}
     */
    static IN(name: string, type: DestType, identity?: Identity | null, interfaceLayer?: import("../core/reticulum.js").Reticulum | null): Promise<Destination>;
    /**
     * Creates an OUT destination.
     * @param {string} name
     * @param {DestType} type
     * @param {Identity|null} identity
     * @param {import("../core/reticulum.js").Reticulum|null} interfaceLayer - An object that manages destinations and dispatches link requests.
     * @returns {Promise<Destination>}
     */
    static OUT(name: string, type: DestType, identity?: Identity | null, interfaceLayer?: import("../core/reticulum.js").Reticulum | null): Promise<Destination>;
    /**
     * Creates an OUT destination from a known destination hash (work document
     * #34) — dialing a peer whose destination hash the application learned
     * through its own channels (e.g. an `rns://` URL) instead of from a stored
     * {@link Identity}.
     *
     * The peer's public key is required to verify the LRPROOF during link
     * establishment (it is not carried on the wire, so a link request alone
     * cannot authenticate the responder), so the identity is hydrated from the
     * transport's known-destinations cache; when unknown, a path request is
     * sent and the peer's announce awaited — its announce carries the public
     * key that proves the peer's identity during the link proof phase.
     *
     * @param {string} name
     * @param {Uint8Array} destinationHash 16-byte destination hash.
     * @param {import("../core/reticulum.js").Reticulum|null} interfaceLayer - An object that manages destinations and dispatches link requests.
     * @param {number} [timeoutMs=30000] How long to await the peer's announce
     *   when the identity is not cached.
     * @returns {Promise<Destination>}
     * @throws {TypeError} when `destinationHash` is not a 16-byte Uint8Array.
     * @throws {Error} when no `interfaceLayer` is bound.
     * @throws {import("../transport/transport.js").UnknownIdentityError} when
     *   the peer's identity is unknown and cannot be solicited in time.
     * @throws {Error} when the recalled identity does not hash to
     *   `destinationHash` under `name` (wrong app name for that hash?).
     */
    static recalled(name: string, destinationHash: Uint8Array, interfaceLayer?: import("../core/reticulum.js").Reticulum | null, timeoutMs?: number): Promise<Destination>;
    /**
     * Creates a SINGLE destination.
     * @param {string} name
     * @param {Direction} direction
     * @param {Identity|null} identity
     * @returns {Promise<Destination>}
     */
    static SINGLE(name: string, direction: Direction, identity?: Identity | null): Promise<Destination>;
    /**
     * Creates a GROUP destination.
     * @param {string} name
     * @param {Direction} direction
     * @param {Identity|null} identity
     * @returns {Promise<Destination>}
     */
    static GROUP(name: string, direction: Direction, identity?: Identity | null): Promise<Destination>;
    /**
     * Creates a PLAIN destination.
     * @param {string} name
     * @param {Direction} direction
     * @returns {Promise<Destination>}
     */
    static PLAIN(name: string, direction: Direction): Promise<Destination>;
    /**
     * Caches a learned identity into an explicit map (work doc #37). Called by
     * `TransportCore.rememberIdentity` with its instance-scoped cache.
     *
     * @param {Map<string, KnownDestination>} knownDestinations
     * @param {Uint8Array} packetHash
     * @param {Uint8Array} destinationHash
     * @param {Uint8Array} publicKey
     * @param {Uint8Array|null} appData
     * @param {Uint8Array|null} [stamp] RNS 1.6.0 announce stamp, when valid.
     * @param {number|null} [stampValue] The stamp's fractional value.
     * @param {number|null} [linkCost] The announced link request stamp cost.
     */
    static rememberInto(knownDestinations: Map<string, KnownDestination>, packetHash: Uint8Array, destinationHash: Uint8Array, publicKey: Uint8Array, appData?: Uint8Array | null, stamp?: Uint8Array | null, stampValue?: number | null, linkCost?: number | null): Promise<void>;
    /**
     * Recalls a learned identity from an explicit map (work doc #37). Called by
     * `TransportCore.recallIdentity` with its instance-scoped cache.
     *
     * @param {Map<string, KnownDestination>} knownDestinations
     * @param {Uint8Array} targetHash
     * @param {boolean} fromIdentityHash
     * @returns {Promise<Identity|null>}
     */
    static recallFrom(knownDestinations: Map<string, KnownDestination>, targetHash: Uint8Array, fromIdentityHash?: boolean): Promise<Identity | null>;
    /**
     * Caches an announced ratchet public key into an explicit map (work doc
     * #37). Called by `TransportCore.rememberRatchet` with its instance-scoped
     * cache.
     *
     * @param {Map<string, {ratchet: Uint8Array, received: number}>} knownRatchets
     * @param {Uint8Array} destinationHash
     * @param {Uint8Array} ratchet - 32-byte ratchet X25519 public key.
     */
    static rememberRatchetInto(knownRatchets: Map<string, {
        ratchet: Uint8Array;
        received: number;
    }>, destinationHash: Uint8Array, ratchet: Uint8Array): void;
    /**
     * Recalls the newest non-expired ratchet public key from an explicit map
     * (work doc #37). Called by `TransportCore.recallRatchet` with its
     * instance-scoped cache.
     *
     * @param {Map<string, {ratchet: Uint8Array, received: number}>} knownRatchets
     * @param {Uint8Array} destinationHash
     * @returns {Uint8Array|null}
     */
    static recallRatchetFrom(knownRatchets: Map<string, {
        ratchet: Uint8Array;
        received: number;
    }>, destinationHash: Uint8Array): Uint8Array | null;
    /**
     * Drops expired and obsolete peer ratchets from a known-ratchets map. Called
     * once at startup after persistence hydration (mirrors
     * `RNS.Identity._clean_ratchets`): an entry is removed when it is past
     * {@link Destination.RATCHET_EXPIRY_MS} or its destination is no longer in
     * `knownDestinations` (the peer was forgotten).
     *
     * @param {Map<string, {ratchet: Uint8Array, received: number}>} knownRatchets
     *   The ratchet map to clean (a transport's instance cache).
     * @param {Map<string, KnownDestination>} knownDestinations The
     *   corresponding identity map.
     * @returns {number} the number of entries removed.
     */
    static cleanKnownRatchets(knownRatchets: Map<string, {
        ratchet: Uint8Array;
        received: number;
    }>, knownDestinations: Map<string, KnownDestination>): number;
    /**
     * Low-level constructor. Prefer the static factories (`Destination.IN`,
     * `Destination.OUT`, etc.) which also compute the destination hashes.
     * @param {string} name - The application name.
     * @param {Direction} direction - The direction of this destination.
     * @param {DestType} type - The type of this destination.
     * @param {Identity|null} identity - The identity associated with this destination.
     * @param {import("../core/reticulum.js").Reticulum|null} interfaceLayer - An object that manages destinations and dispatches link requests.
     */
    constructor(name: string, direction: Direction, type: DestType, identity?: Identity | null, interfaceLayer?: import("../core/reticulum.js").Reticulum | null);
    name: string;
    direction: number;
    type: number;
    identity: Identity | null;
    interfaceLayer: import("../core/reticulum.js").Reticulum | null;
    /**
     * @type {Uint8Array|null}
     */
    destinationHash: Uint8Array | null;
    /**
     * @type {Uint8Array|null}
     */
    nameHash: Uint8Array | null;
    /**
     * Registered REQUEST handlers keyed by hex(`SHA-256(path)[:16]`)
     * (PROTOCOL-SPEC.md §11.3). The path string itself is never sent on the
     * wire — only its 16-byte truncated hash — so a client must already know
     * the path to fetch the resource at it.
     * @type {Map<string, RequestHandler>}
     */
    requestHandlers: Map<string, RequestHandler>;
    /**
     * Per-destination `app_data` override (§4.5). When set it takes precedence
     * over `identity.appData` in announces, so destinations sharing an identity
     * (e.g. `lxmf.delivery` and `lxmf.propagation`) can each advertise their
     * own app_data.
     * @type {Uint8Array|null}
     */
    appData: Uint8Array | null;
    ratchetsEnabled: boolean;
    /** @type {{privateKey: Uint8Array, publicKey: Uint8Array}[]|null} */
    ratchets: {
        privateKey: Uint8Array;
        publicKey: Uint8Array;
    }[] | null;
    latestRatchetTime: number;
    ratchetInterval: number;
    /** @type {Uint8Array|null} */
    _stamp: Uint8Array | null;
    _stampValue: number | null;
    /** @type {number|null} */
    _stampTargetValue: number | null;
    /** In-flight generation promise — Python `stamp_generation_lock`.
     * @type {Promise<void>|null} */
    _stampGeneration: Promise<void> | null;
    /** @type {number|null} */
    _linkCost: number | null;
    /** @type {ReturnType<typeof setInterval>|null} */
    _announceTimer: ReturnType<typeof setInterval> | null;
    _announceIntervalMs: number;
    _announceGeneration: number;
    /** @type {Map<string, {time: number, announceData: Uint8Array, hasRatchet: boolean}>} */
    pathResponses: Map<string, {
        time: number;
        announceData: Uint8Array;
        hasRatchet: boolean;
    }>;
    /**
     * The whole-second timebase of the last announce this destination
     * emitted (`Destination.announce_timebase`): transit relays order path
     * table replacements by it, so a second announce in the same second
     * carries no new information. RNS 1.6.2 defers such an emission once
     * and drops it if it is still the same second after the wait.
     * @type {number}
     */
    announceTimebase: number;
    /** @type {boolean} Whether a timebase-deferred announce is already waiting. */
    _timebaseDeferredWaiting: boolean;
    /**
     * Broadcasts an Announce packet advertising this destination's public key,
     * name hash and signed metadata so peers can learn and remember it.
     *
     * Emits with `context = NONE` (a regular periodic announce). Use
     * {@link announcePathResponse} to answer a `path?` request.
     *
     * @fires Destination#announced
     */
    announce(): Promise<void>;
    /**
     * Broadcasts a **path-response** announce — identical body to a regular
     * announce (§4.1) but with the outer packet's context byte set to
     * `PATH_RESPONSE = 0x0B` (§7.2.4). Emitted in answer to an inbound `path?`
     * request so the requester can learn a route back to us. The announce body
     * validates identically under §4.5; only the context byte distinguishes it.
     *
     * When called with the requesting PR's `tag`, the signed announce payload
     * is cached for {@link PR_TAG_WINDOW_SECS} seconds and retransmissions with the
     * same tag reuse it — a path-response cache keeps PR floods from forcing a
     * fresh signature (and ratchet rotation) per retransmitted request.
     *
     * @param {Uint8Array|null} [tag] The `path?` request tag that triggered
     *   this response, when known.
     * @fires Destination#announced
     */
    announcePathResponse(tag?: Uint8Array | null): Promise<void>;
    /**
     * Whether the periodic re-announce loop is currently running.
     * @returns {boolean}
     */
    isAnnouncing(): boolean;
    /**
     * The active re-announce interval in milliseconds. This is the default
     * ({@link DEFAULT_ANNOUNCE_INTERVAL_MS}) until {@link startAnnouncing} is
     * called with an explicit `intervalMs`, after which it reflects the
     * (clamped) requested value.
     * @returns {number}
     */
    get announceIntervalMs(): number;
    /**
     * Starts periodically re-announcing this destination so cached mesh paths
     * stay fresh (PROTOCOL-SPEC.md §7.5 / §9.7 — "non-optional": without it,
     * transit relays evict the path within minutes and peers can no longer
     * reach you).
     *
     * The first announce fires immediately (so the destination becomes
     * reachable as soon as the loop starts), then repeats every `intervalMs`.
     * Each tick emits an announce (context NONE); a failed tick is logged and
     * does not stop the loop. An announce whose cadence is superseded while it
     * is mid-flight (restart/stop) is dropped before broadcasting, so updating
     * the cadence never emits a straggler.
     *
     * Calling this while the loop is already running updates the cadence: the
     * existing timer is cleared and a new one armed at the (possibly new)
     * interval, without emitting an extra immediate announce.
     *
     * `intervalMs` defaults to {@link DEFAULT_ANNOUNCE_INTERVAL_MS} and is
     * clamped to {@link MIN_ANNOUNCE_INTERVAL_MS} (sub-minute intervals trigger
     * ingress rate limiting and waste airtime — §9.7).
     *
     * @param {Object} [options]
     * @param {number} [options.intervalMs] Cadence in ms (clamped to the floor).
     * @returns {void}
     * @fires Destination#announced
     */
    startAnnouncing(options?: {
        intervalMs?: number | undefined;
    }): void;
    /**
     * Stops the periodic re-announce loop started by {@link startAnnouncing}.
     * Safe to call when not running (no-op).
     */
    stopAnnouncing(): void;
    /**
     * One periodic-announce tick. Errors are caught and logged so a transient
     * failure (e.g. no interface attached yet) doesn't tear down the loop.
     * @private
     */
    private _scheduledAnnounce;
    /**
     * The stamp material this destination's announce stamp proves work against
     * (Python `Destination.stamp_material`):
     * `dest_hash ‖ public_key ‖ name_hash`.
     * @returns {Promise<Uint8Array>} 90 bytes.
     */
    stampMaterial(): Promise<Uint8Array>;
    /**
     * Extension-payload flag byte (Python `Destination.get_ext_flags`).
     * Reserved for future extension formats; always 0x00 in 1.6.0.
     * @returns {number}
     */
    getExtFlags(): number;
    /**
     * The effective announce stamp emission target (Python
     * `Destination.target_value`): the operator-configured target floored at
     * `Transport.DESTINATION_VALUE` and capped at `STAMP_COST_CAP`.
     * @returns {number}
     */
    get stampTargetValue(): number;
    /**
     * Sets the target stamp value for this destination's announces (Python
     * `Destination.set_value`). Clamped to `[Transport.DESTINATION_VALUE,
     * STAMP_COST_CAP]`.
     * @param {number} value
     */
    setStampValue(value: number): void;
    /**
     * Sets the required link request stamp cost signalled in announces (Python
     * `Destination.set_link_cost`). Zero disables link request stamping for
     * this destination. Clamped to `[0, Transport.LINK_COST_CAP]`.
     * @param {number} cost
     */
    setLinkCost(cost: number): void;
    /**
     * The announced link request stamp cost (Python `Destination.get_link_cost`):
     * the destination-specific cost, or the transport default `LR_COST` when
     * none was set. Clamped to `[0, STAMP_COST_CAP]`.
     * @returns {number}
     */
    getLinkCost(): number;
    /**
     * Ensures this destination holds an announce stamp meeting the effective
     * target (Python `Destination._await_stamp`). One-shot: the stamp is
     * generated once and reused verbatim on every announce. Generation is
     * skipped entirely while `Transport.STAMP_DESTINATIONS` is off.
     *
     * Restart tolerance mirrors the Python reference: before mining, the
     * owning Reticulum's persistor is consulted for a persisted stamp
     * (`Stamps.load_destination_stamp`); a freshly mined stamp is stored back
     * (`store_destination_stamp`). Without a storage adapter — or on a bare
     * test layer without a persistor — the stamp stays memory-only.
     *
     * Mining dispatches through the installed stamp engine
     * (`generateStamp(material, cost, { expandRounds: 0, size })` — Python
     * passes `expand_rounds=0, size=Identity.STAMPLENGTH`), so the proof-of-work
     * search runs off the calling thread; only the fractional value lookup
     * (`Stamps.stamp_value` parity) executes here. The `expandRounds: 0` is
     * load-bearing: omitting it would mine against a 3000-round workblock no
     * validator accepts.
     *
     * Concurrent callers share one generation (Python `stamp_generation_lock`):
     * the periodic re-announce loop racing a direct announce must not
     * double-mine a multi-minute proof-of-work.
     *
     * @returns {Promise<boolean>} Whether a usable stamp is held.
     */
    ensureStamp(): Promise<boolean>;
    /**
     * Loads, or mines and persists, the announce stamp — Python
     * `Destination._await_stamp`'s locked body. Runs under the
     * {@link Destination#ensureStamp} generation gate so only one search is
     * ever in flight.
     * @returns {Promise<void>}
     * @private
     */
    private _generateStamp;
    /**
     * The owning Reticulum's persistor, when one is wired (real stacks pass
     * the `Reticulum` instance as `interfaceLayer`). Null on bare test layers —
     * stamps then run memory-only, as before persistence landed.
     * @returns {import("../storage/persistor.js").Persistor|null}
     * @private
     */
    private _stampPersistor;
    /**
     * Builds the RNS 1.6.0 announce extension payload when stamping is on:
     * `[0xC1 marker][flags][14-byte stamp][cost mantissa][cost anchor]`.
     * @returns {Promise<Uint8Array|null>} 18 bytes, or null when
     *   `STAMP_DESTINATIONS` is off (or stamp generation failed).
     * @private
     */
    private _extPayloadForAnnounce;
    /**
     * Builds and broadcasts an announce packet with the given context byte.
     * Shared by {@link announce} (NONE) and {@link announcePathResponse}
     * (PATH_RESPONSE).
     *
     * The periodic loop passes the generation token active when its tick fired;
     * if the cadence has since been restarted or stopped, the in-flight announce
     * aborts right before broadcasting so restart/stop never emit a straggler.
     * Direct ({@link announce} / {@link announcePathResponse}) callers omit it
     * and always emit.
     *
     * A tagged PATH_RESPONSE consults the {@link pathResponses} cache first and
     * reuses the cached payload when the tag was answered within
     * {@link Destination.PR_TAG_WINDOW_SECS} seconds — the defence against PR floods
     * forcing a fresh signature (and ratchet rotation) per retransmission.
     * Generation from scratch otherwise, and a
     * fresh tagged response is cached.
     *
     * @param {number} contextByte
     * @param {number} [generation] Generation token (periodic path only).
     * @param {Uint8Array|null} [tag] The `path?` request tag for PATH_RESPONSE.
     * @private
     */
    private _emitAnnounce;
    /**
     * Drops {@link pathResponses} entries older than
     * {@link Destination.PR_TAG_WINDOW_SECS} seconds (a stale-entry sweep).
     * @private
     */
    private _prunePathResponses;
    /**
     * Enables forward-secrecy ratchets on this destination (§7.4).
     *
     * The owned ratchet private-key ring is persisted (signed by this
     * destination's identity) so a restart can still decrypt messages encrypted
     * to prior ratchets. On the first run (no persisted ring) an initial key is
     * generated immediately; otherwise the persisted ring is loaded and a fresh
     * key is rotated on the next announce. Inbound packets are decrypted
     * against the private ring before the long-term key.
     *
     * @returns {Promise<void>}
     */
    enableRatchets(): Promise<void>;
    /**
     * Rotates the ratchet ring when the interval has elapsed
     * (Destination.RATCHET_INTERVAL), inserting the newest key at index 0 and
     * capping the ring to {@link Destination.MAX_RATCHETS}. Pass `force` to
     * generate a key unconditionally (used for the initial key). The rotated
     * ring is persisted (signed by the identity) so a restart retains the
     * private keys.
     *
     * No-op when ratchets are not enabled.
     *
     * @param {boolean} [force=false]
     * @returns {Promise<void>}
     */
    rotateRatchets(force?: boolean): Promise<void>;
    /**
     * The current (newest) ratchet public key for inclusion in announces, or an
     * empty array when ratchets are disabled. Rotates first if due.
     *
     * @returns {Promise<Uint8Array>}
     * @private
     */
    private _currentRatchetForAnnounce;
    /**
     * The backing storage adapter when one is bound (via the Reticulum interface
     * layer), else null — ratchets then run memory-only (no restart tolerance).
     *
     * @returns {import("../storage/storage.js").StorageAdapter|null}
     * @private
     */
    private _ratchetStorage;
    /**
     * Encodes the owned ratchet ring into the persisted (signed) blob, mirroring
     * `RNS.Destination._persist_ratchets`: the signature is computed over the
     * msgpack-packed ring, then both are wrapped in a second msgpack map.
     *
     * Layout: `msgpack({ signature: Ed25519_sign(packedRing), ratchets: packedRing })`
     * where `packedRing = msgpack([[priv32, pub32], ...])`.
     *
     * @returns {Promise<Uint8Array>}
     * @private
     */
    private _encodeOwnedRatchets;
    /**
     * Loads and validates the persisted owned ratchet ring for this destination.
     * On success hydrates `this.ratchets` (newest first) and returns true; on any
     * failure (absent / corrupt / bad signature) leaves `this.ratchets` untouched
     * and returns false.
     *
     * @returns {Promise<boolean>}
     * @private
     */
    private _loadOwnedRatchets;
    /**
     * Persists the current owned ratchet ring (signed). Failures are logged and
     * swallowed: the in-memory ring still works, only restart-tolerance is lost.
     *
     * @returns {Promise<void>}
     * @private
     */
    private _persistOwnedRatchets;
    /**
     * Computes the nameHash and destinationHash.
     * @private
     */
    private _computeHashes;
    /**
     * Gets the salt for key derivation: the destination hash itself.
     * @returns {Uint8Array}
     */
    getSalt(): Uint8Array;
    /**
     * Initiates an encrypted link to this remote (OUT) destination.
     *
     * Delegates to `Link.initiate`, which generates the ephemeral keypair, builds
     * and sends the LINKREQUEST, registers the link with the transport, and
     * transitions to HANDSHAKE. This method then awaits `Link.whenActive()` so
     * that the returned link is fully established (LRPROOF validated, session
     * keys derived) and ready to carry application DATA — e.g. it is safe to call
     * `link.identify(...)` immediately on the resolved value.
     *
     * @returns {Promise<import('../transport/link.js').Link>}
     */
    createLink(): Promise<import("../transport/link.js").Link>;
    /**
     * Handles incoming packets routed to this destination.
     * @param {import('./packet.js').Packet} packet
     * @param {import("../interfaces/base.js").Interface} receivingInterface
     */
    receive(packet: import("./packet.js").Packet, receivingInterface: import("../interfaces/base.js").Interface): Promise<void>;
    /**
     * Accepts an incoming LINKREQUEST and returns the established {@link Link},
     * or `null` when the request was malformed (bad payload size, unusable
     * ephemeral keys) — mirroring the Python reference's validate_request.
     * @param {import('./packet.js').Packet} packet
     * @param {import('../interfaces/base.js').Interface | null} [receivingInterface]
     * @returns {Promise<import("../transport/link.js").Link|null>}
     */
    acceptLink(packet: import("./packet.js").Packet, receivingInterface?: import("../interfaces/base.js").Interface | null): Promise<import("../transport/link.js").Link | null>;
    /**
     * Registers a server-side REQUEST handler for a path string
     * (PROTOCOL-SPEC.md §11.3, §11.4).
     *
     * The path is hashed to `SHA-256(path)[:16]` and stored keyed by that hash;
     * the path string itself never appears on the wire. When a REQUEST arrives
     * on a Link whose responder destination is this one, `Link._handleRequest`
     * looks the handler up by the path hash, enforces the `allow` mode, and
     * invokes `responseGenerator` to produce the response value.
     *
     * @param {string} path - Opaque path token (e.g. `"/page/index.mu"`).
     * @param {object} options
     * @param {RequestGenerator} options.responseGenerator - Produces the response value.
     * @param {Allow} [options.allow=Allow.ALL] - Authorization mode.
     * @param {Uint8Array[]} [options.allowedList=[]] - Identity hashes permitted under `Allow.LIST`.
     * @param {boolean} [options.autoCompress=false] - Hint for the (future) Resource response path.
     * @returns {Promise<Uint8Array>} the 16-byte path hash the handler is keyed under.
     */
    registerRequestHandler(path: string, options: {
        responseGenerator: RequestGenerator;
        allow?: number | undefined;
        allowedList?: Uint8Array<ArrayBufferLike>[] | undefined;
        autoCompress?: boolean | undefined;
    }): Promise<Uint8Array>;
    /**
     * Removes a previously registered REQUEST handler.
     * @param {string} path
     * @returns {Promise<boolean>} true if a handler was removed.
     */
    removeRequestHandler(path: string): Promise<boolean>;
    /**
     * Decrypts (where applicable) and dispatches an inbound DATA packet
     * as a `data` event.
     *
     * For a CTX_NONE DATA packet addressed to a SINGLE destination we hold the
     * private key for, this also emits the regular PROOF receipt (§6.5) so the
     * sender's `PacketReceipt` resolves — without it the sender retransmits
     * indefinitely (and, on a link, the KEEPALIVE budget is exhausted).
     * @param {import('./packet.js').Packet} packet
     * @private
     */
    private _handleData;
    /**
     * Builds and sends the regular PROOF for a received DATA packet (§6.5).
     *
     *   packet_hash = SHA-256(get_hashable_part(packet))   (32 bytes)
     *   signature   = Ed25519_sign(packet_hash)            (64 bytes)
     *   proof_data  = implicit (signature) | explicit (packet_hash || signature)
     *
     * The PROOF is a `packet_type = PROOF (3)`, `context = NONE (0x00)` packet
     * addressed to `dest_hash = packet_hash[:16]` (the synthetic ProofDestination).
     * Upstream defaults to the 64-byte implicit form (`use_implicit_proof = True`).
     *
     * @param {import('./packet.js').Packet} packet
     * @private
     */
    private _provePacket;
    /**
     * Responds to an incoming LINKREQUEST by accepting the link.
     *
     * Delegates to `Link.accept`, which derives the link_id, generates the
     * responder ephemeral key, derives the session keys, builds and sends the
     * LRPROOF, and registers the link with the transport.
     *
     * @param {import('../core/packet.js').Packet} requestPacket
     * @param {import('../interfaces/base.js').Interface | null} [receivingInterface] -
     *   Interface the LINKREQUEST arrived on; captured as the link's return
     *   path (`Link.attachedInterface`). Callers should pass what they got from
     *   the `link_request` event (its `detail.receivingInterface` field).
     * @returns {Promise<import('../transport/link.js').Link|null>} The
     *   half-established link, or `null` when the request was malformed.
     */
    respondToLinkRequest(requestPacket: import("../core/packet.js").Packet, receivingInterface?: import("../interfaces/base.js").Interface | null): Promise<import("../transport/link.js").Link | null>;
    /**
     * Encrypts data for this destination's identity.
     * @param {Uint8Array} data
     * @return {Promise<Uint8Array>}
     */
    encrypt(data: Uint8Array): Promise<Uint8Array>;
    /**
     * The cache maps this destination reads (ratchets) from: the transport's
     * instance-scoped caches of the attached interface layer (work doc #37).
     * Standalone destinations (no layer) have no learned ratchets — `encrypt`
     * falls back to the long-term key, matching a destination that never heard
     * an announce.
     * @returns {{knownRatchets: Map<string, {ratchet: Uint8Array, received: number}>}|null}
     * @private
     */
    private _cacheMaps;
    /**
     * Decrypts data that was encrypted for this destination's identity.
     *
     * Tries each owned ratchet private key (newest first) before the long-term
     * key (§7.4), so messages encrypted to a just-rotated ratchet still decrypt.
     * Returns `null` when decryption fails (wrong recipient / unknown key).
     *
     * @param {Uint8Array} data
     * @returns {Promise<Uint8Array|null>}
     */
    decrypt(data: Uint8Array): Promise<Uint8Array | null>;
    /**
     * Encrypts the packet payload for this destination and sends it via the
     * bound transport.
     * @param {Packet} packet
     * @returns {Promise<import("./packet_receipt.js").PacketReceipt|null>}
     *   The proof receipt tracked by the transport for an opportunistic
     *   CTX_NONE DATA packet (observable via `whenSettled()`), or `null` for
     *   any other packet shape.
     */
    send(packet: Packet): Promise<import("./packet_receipt.js").PacketReceipt | null>;
}
/**
 * Server-side generator invoked to produce a RESPONSE value
 * (PROTOCOL-SPEC.md §11.2). The value it returns is msgpacked as element [1]
 * of `[request_id, response]`; returning `null`/`undefined` suppresses the
 * response.
 */
export type RequestGenerator = (path: string, data: any, requestId: Uint8Array, remoteIdentity: import("./identity.js").Identity | null, requestTime: number, link: import("../transport/link.js").Link) => Promise<any> | any;
/**
 * A registered REQUEST handler (PROTOCOL-SPEC.md §11.3, §11.4).
 */
export type RequestHandler = {
    path: string;
    responseGenerator: RequestGenerator;
    allow: Allow;
    allowedList: Uint8Array[];
    autoCompress: boolean;
};
/**
 * An identity learned from a validated announce, cached in a transport's
 * instance-scoped `IdentityCache` (the JS analog of microReticulum's
 * `Persistence::IdentityEntry`).
 */
export type KnownDestination = {
    /**
     * Unix seconds of the last validated announce.
     */
    timestamp: number;
    /**
     * Hash of the last validated announce packet.
     */
    packetHash: Uint8Array;
    /**
     * The 64-byte public key (X25519 ‖ Ed25519).
     */
    publicKey: Uint8Array;
    /**
     * App-specific announce metadata, if any.
     */
    appData: Uint8Array | null;
    /**
     * RNS 1.6.0 announce stamp, when the
     * announce carried a valid 14-byte stamp in its extension payload.
     */
    stamp?: Uint8Array<ArrayBufferLike> | null | undefined;
    /**
     * The stamp's achieved fractional value.
     */
    stampValue?: number | null | undefined;
    /**
     * The signalled link request stamp cost
     * (`lr_cost`); callers planning outbound links recall this via
     * `Transport.recallLinkCost`.
     */
    linkCost?: number | null | undefined;
};
import { Identity } from "./identity.js";
import { Packet } from "./packet.js";
import { DestType } from "./packet.js";
