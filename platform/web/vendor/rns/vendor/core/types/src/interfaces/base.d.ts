/**
 * @module @reticulum/core/src/interfaces/base.js
 * @description Interface abstract base class
 */
/**
 * Abstract base class for all RNS interfaces.
 * @extends EventTarget
 */
export class Interface extends EventTarget {
    /**
     * Returns a JSON Schema (draft-07) describing the options accepted by this
     * interface's constructor, for dynamically-generated setup UIs.
     *
     * The base schema declares the options common to every interface (`name`,
     * `ifacSize`). Subclasses extend it with their own options via
     * `super.getConfigurationSchema()` + spread, and intentionally omit
     * internal-only options (e.g. an adopted socket).
     * @returns {Record<string, any>} A JSON Schema object.
     */
    static getConfigurationSchema(): Record<string, any>;
    /**
     * Rolling-sample cap for the announce/PR frequency deques (48 samples,
     * shared across announce and PR tracking).
     * @type {number}
     */
    static FREQ_SAMPLES: number;
    /**
     * Seconds after which an unanswered announce sample decays out of the
     * deque (`AR_FREQ_DECAY = 1/AR_MINFREQ_HZ` = 10 s).
     * @type {number}
     */
    static ANNOUNCE_FREQ_DECAY: number;
    /**
     * Seconds after which a PR sample decays (`PR_FREQ_DECAY` = 10 s).
     * @type {number}
     */
    static PR_FREQ_DECAY: number;
    /**
     * Interface age in seconds below which the stricter "new interface"
     * burst thresholds apply (`IC_NEW_TIME_SECS` = 2 h).
     * @type {number}
     */
    static IC_NEW_TIME_SECS: number;
    /** Announce burst threshold for new interfaces, Hz (`IC_BURST_FREQ_NEW`). */
    static IC_BURST_FREQ_NEW: number;
    /** Announce burst threshold for established interfaces, Hz (`IC_BURST_FREQ`). */
    static IC_BURST_FREQ: number;
    /** Path-request burst threshold for new interfaces, Hz (`IC_PR_BURST_FREQ_NEW`). */
    static IC_PR_BURST_FREQ_NEW: number;
    /** Path-request burst threshold for established interfaces, Hz (`IC_PR_BURST_FREQ`). */
    static IC_PR_BURST_FREQ: number;
    /**
     * Quiet evaluations required to unlatch a PR burst after the hold
     * (`ic_pr_burst_cooldown` = 3; any above-threshold evaluation resets it).
     * Anti-flapping hysteresis added upstream in "Improved PR ingress
     * limiter" — the announce limiter has no cooldown.
     * @type {number}
     */
    static IC_PR_BURST_COOLDOWN_SECS: number;
    /** Seconds a burst stays latched after activation (`IC_BURST_HOLD_SECS`). */
    static IC_BURST_HOLD_SECS: number;
    /** Seconds before held announces may release after a burst (`IC_BURST_PENALTY_SECS`). */
    static IC_BURST_PENALTY_SECS: number;
    /**
     * Seconds between held-announce releases once draining
     * (`IC_HELD_RELEASE_INTERVAL_SECS`).
     * @type {number}
     */
    static IC_HELD_RELEASE_INTERVAL_SECS: number;
    /**
     * Maximum held announces buffered per interface while an announce burst
     * is latched (`MAX_HELD_ANNOUNCES`). A held table at this size silently
     * drops further announces for destinations not already held.
     * @type {number}
     */
    static MAX_HELD_ANNOUNCES: number;
    /**
     * Minimum deque samples before a frequency is reported
     * (`IC_DEQUE_MIN_SAMPLE` = 2 — i.e. > 2 samples).
     * @type {number}
     */
    static IC_DEQUE_MIN_SAMPLE: number;
    /**
     * Minimal structural shape of the host transport handle stored in the
     * `socket` field below. Concrete interfaces refine it per platform — a
     * `node:net` socket in `@reticulum/node`, a standard `WebSocket` in the
     * WebSocket client interface — while shared send paths rely only on the
     * members listed here. All members are optional because not every host
     * handle provides them.
     * @typedef {object} InterfaceSocket
     * @property {boolean} [writable] Whether the handle currently accepts writes.
     * @property {(data: string, cb?: (err?: Error | null) => void) => unknown} [write]
     *     Write data out; `cb` fires once the data is handed to the host.
     * @property {() => void} [close] Graceful close.
     * @property {() => void} [destroy] Immediate teardown.
     */
    /**
     * The underlying host transport handle (platform socket), when this
     * interface is backed by a stream-oriented connection.
     * @type {InterfaceSocket | null}
     */
    socket: {
        /**
         * Whether the handle currently accepts writes.
         */
        writable?: boolean | undefined;
        /**
         * Write data out; `cb` fires once the data is handed to the host.
         */
        write?: ((data: string, cb?: (err?: Error | null) => void) => unknown) | undefined;
        /**
         * Graceful close.
         */
        close?: (() => void) | undefined;
        /**
         * Immediate teardown.
         */
        destroy?: (() => void) | undefined;
    } | null;
    /** @type {WritableStreamDefaultWriter | null} */
    _packetWriter: WritableStreamDefaultWriter | null;
    /**
     * The name of the interface.
     * @type {string}
     */
    name: string;
    /**
     * Whether this interface is the initiator (the outbound dialer). Only
     * initiators reconnect; adopted/server-spawned sockets never do.
     * @type {boolean}
     */
    initiator: boolean;
    /**
     * Whether the interface is currently open/online.
     * @type {boolean}
     */
    online: boolean;
    /**
     * Nominal physical bitrate of this interface in bits per second
     * (default 62500). Each interface overrides this with its medium's rate.
     *
     * Used by `TransportCore.prioritizeInterfaces()` to order the interface set
     * highest-bitrate-first; the per-bitrate link-timeout and
     * announce-rate-limit behaviours that also build on it are tracked as
     * Phase 2 of work doc #20. Configured bitrates below
     * {@link Reticulum.MINIMUM_BITRATE} are ignored.
     * @type {number}
     */
    bitrate: number;
    /**
     * Total bytes received on this interface. Counted as the deserialized RNS
     * packet length, so it reflects the on-the-wire RNS payload, not framing
     * overhead. Apps derive a transfer rate by sampling this counter over time.
     * @type {number}
     */
    rxb: number;
    /**
     * Total bytes transmitted on this interface.
     * @type {number}
     */
    txb: number;
    /**
     * Epoch milliseconds when the interface was constructed.
     * @type {number}
     */
    created: number;
    /**
     * Per-interface path preference weight (default 0 via
     * `Reticulum.defaultGravity`). When the same announce reaches this node
     * over multiple interfaces, the path table prefers the entry learned via
     * the higher-gravity interface (e.g. a wired backbone over a slow radio
     * link). `null` means "no preference" — {@link import("../core/reticulum.js").Reticulum}
     * substitutes its `defaultGravity` at `addInterface` time.
     * @type {number|null}
     */
    gravity: number | null;
    /**
     * Whether the hardware MTU is autoconfigured from the nominal bitrate by
     * {@link optimiseMtu} (matching the Python reference's `AUTOCONFIGURE_MTU`).
     * Off on the base class; transport-grade interfaces (Local, TCP, Backbone)
     * opt in.
     * @type {boolean}
     */
    autoconfigureMtu: boolean;
    /**
     * The hardware MTU of this interface in bytes — the largest frame the
     * medium can carry in one piece (`HW_MTU` in the reference
     * implementations; `None`/`null` means unbounded/unknown).
     *
     * Unlike the Python reference (a class-level constant re-`optimise`d per
     * instance), this is an instance field set by {@link optimiseMtu} or the
     * subclass constructor; interfaces with a fixed medium MTU initialize it
     * directly (e.g. RNode's 508).
     * @type {number|null}
     */
    hwMtu: number | null;
    /**
     * Autoconfigures {@link hwMtu} from the nominal {@link bitrate} when
     * {@link autoconfigureMtu} is set, using the reference implementations'
     * bitrate→MTU table (faster media amortize framing overhead over larger
     * frames). With autoconfiguration off this is a no-op — a subclass that
     * set a fixed `hwMtu` keeps it.
     *
     * Called by interface constructors and by the node setup once the
     * configured bitrate is known (the Python reference calls `optimise_mtu()`
     * from `Reticulum._add_interface` and per-connection spawn sites).
     * @returns {void}
     */
    optimiseMtu(): void;
    /**
     * Whether ingress burst control is enabled on this interface. Disabling
     * makes {@link shouldIngressLimit} and {@link shouldIngressLimitPr} always
     * return `false`.
     * @type {boolean}
     */
    ingressControl: boolean;
    /** @type {number} */
    icNewTime: number;
    /** @type {number} */
    icBurstFreqNew: number;
    /** @type {number} */
    icBurstFreq: number;
    /** @type {number} */
    icPrBurstFreqNew: number;
    /** @type {number} */
    icPrBurstFreq: number;
    /** @type {number} */
    icBurstHold: number;
    /** @type {number} */
    icBurstPenalty: number;
    /** @type {number} */
    icHeldReleaseInterval: number;
    /** @type {number} */
    icMaxHeldAnnounces: number;
    /** @type {number} */
    arFreqDecay: number;
    /** @type {number} */
    prFreqDecay: number;
    /** Incoming-announce timestamp ring (seconds). @type {number[]} */
    iaFreqDeque: number[];
    /** Outgoing-announce timestamp ring (seconds). @type {number[]} */
    oaFreqDeque: number[];
    /** Incoming path-request timestamp ring (seconds). @type {number[]} */
    ipFreqDeque: number[];
    /** Outgoing path-request timestamp ring (seconds). @type {number[]} */
    opFreqDeque: number[];
    /** @type {boolean} */
    icBurstActive: boolean;
    /** @type {number} */
    icBurstActivated: number;
    /** @type {boolean} */
    icPrBurstActive: boolean;
    /** @type {number} */
    icPrBurstActivated: number;
    /** Remaining quiet evaluations before a latched PR burst unlatches. */
    icPrBurstCooldown: number;
    /** Earliest held-announce release time (seconds); set on burst activation. */
    icHeldRelease: number;
    /** Times an announce burst has latched on this interface. */
    announceBurstCount: number;
    /** Times a `path?` burst has latched on this interface. */
    prBurstCount: number;
    /** Unique-tag path requests dropped while a PR burst was latched. */
    prBurstDrops: number;
    /** Held announces released back into the inbound pipeline. */
    heldAnnounceReleases: number;
    /** Announces dropped (not held) because the held table was at its cap. */
    heldAnnounceDrops: number;
    /**
     * Required path request stamp cost enforced for traffic arriving on this
     * interface (Python `Interface.pr_cost`). `null` falls back to the
     * transport default `PR_COST` (15.8). RNS 1.6.0 stamping.
     * @type {number|null}
     */
    prCost: number | null;
    /** Generic protocol violations: malformed packets, bad signatures, etc. */
    protocolViolations: number;
    /** IFAC-specific violations: missing/invalid/short IFAC fields. */
    ifacViolations: number;
    /** Inbound packet-filter (dedup) hits. */
    packetFilterHits: number;
    /**
     * Announces held while an ingress burst is latched, keyed by destination
     * hash hex. Drained by {@link processHeldAnnounces} on the transport
     * sweep.
     * @type {Map<string, import("../core/packet.js").Packet>}
     */
    heldAnnounces: Map<string, import("../core/packet.js").Packet>;
    /**
     * Applies node-global ingress-control overrides to this interface (the
     * reference implementations apply node-level `ic_*` defaults to every
     * interface — there is no per-interface config for these). Only keys
     * present in `overrides` are assigned; absent keys keep the class
     * constants. Called by
     * {@link import("../core/reticulum.js").Reticulum#addInterface} when the
     * node was constructed with an `ingressControl` config block. These are
     * deliberately **not** constructor options / interface schema properties:
     * they scope to the whole node.
     *
     * @param {Partial<IngressControlConfig>} overrides
     */
    applyIngressConfig(overrides: Partial<IngressControlConfig>): void;
    /**
     * Buffers an announce for delayed processing while an ingress burst is
     * latched. Announces at or beyond `PATHFINDER_M - 1` (127) hops are
     * dropped rather than held; a destination already in the table always
     * replaces its entry (newest emission wins); beyond
     * {@link icMaxHeldAnnounces} distinct destinations, new ones are silently
     * dropped.
     *
     * @param {import("../core/packet.js").Packet} packet Validated announce.
     */
    holdAnnounce(packet: import("../core/packet.js").Packet): void;
    /**
     * Releases one held announce if conditions allow: at most one announce per
     * {@link icHeldReleaseInterval}, never before {@link icHeldRelease}, and
     * only while the incoming announce frequency is back below the burst
     * threshold. Selection prefers the lowest hop count (nearest destinations
     * converge first). The caller re-injects the returned packet into the
     * normal inbound pipeline.
     *
     * @returns {import("../core/packet.js").Packet|null} The announce to
     *   re-inject, or `null` when nothing is releasable.
     */
    processHeldAnnounces(): import("../core/packet.js").Packet | null;
    /**
     * Age of this interface in seconds.
     * @returns {number}
     */
    age(): number;
    /**
     * Records an inbound announce into {@link iaFreqDeque}. Spawned interfaces
     * propagate the sample to their parent so bursts are detected at the medium
     * level.
     * @param {boolean} [fromSpawned] Internal: true when called on a parent.
     */
    receivedAnnounce(fromSpawned?: boolean): void;
    /**
     * Records an outbound announce into {@link oaFreqDeque}; counted by
     * `TransportCore.broadcast` at the transmit chokepoint, and surfaced as
     * {@link outgoingAnnounceFrequency} for the future announce-rate-table
     * work (#31 step 6).
     * @param {boolean} [fromSpawned] Internal: true when called on a parent.
     */
    sentAnnounce(fromSpawned?: boolean): void;
    /**
     * Records an inbound `path?` request into {@link ipFreqDeque}. Spawned
     * interfaces propagate to their parent.
     * @param {boolean} [fromSpawned] Internal: true when called on a parent.
     */
    receivedPathRequest(fromSpawned?: boolean): void;
    /**
     * Records an outbound `path?` request into {@link opFreqDeque}; consumed by
     * egress PR limiting (work doc #31 step 4).
     * @param {boolean} [fromSpawned] Internal: true when called on a parent.
     */
    sentPathRequest(fromSpawned?: boolean): void;
    /**
     * Incoming announce rate in Hz over the current sample window. Returns 0
     * with fewer than {@link Interface.IC_DEQUE_MIN_SAMPLE}+1 samples; a sample
     * older than {@link arFreqDecay} decays out of the window.
     * @returns {number}
     */
    incomingAnnounceFrequency(): number;
    /**
     * Incoming `path?` request rate in Hz. Same sampling rules as
     * {@link incomingAnnounceFrequency}, with the PR decay window.
     * @returns {number}
     */
    incomingPrFrequency(): number;
    /**
     * Outgoing announce rate in Hz. Needs more than one sample.
     * @returns {number}
     */
    outgoingAnnounceFrequency(): number;
    /**
     * Outgoing `path?` request rate in Hz. Needs more than one sample.
     * @returns {number}
     */
    outgoingPrFrequency(): number;
    /**
     * Records a generic protocol violation on this interface: malformed
     * packets, invalid announce signatures, tagless / oversized path requests,
     * undecodable MTU signalling, inbound processing exceptions. Increments
     * {@link protocolViolations}, logs at DEBUG, and returns `null` so it
     * chains as the `return` value at every drop site.
     *
     * @param {string|null} [description] Optional human-readable detail.
     * @returns {null}
     */
    protocolViolation(description?: string | null): null;
    /**
     * Records an IFAC (interface authentication code) violation on this
     * interface: missing IFAC flag, insufficient packet size for the IFAC
     * field, or an IFAC that fails re-verification. Increments
     * {@link ifacViolations}, logs at DEBUG, returns `null`.
     *
     * @param {string|null} [description]
     * @returns {null}
     */
    ifacViolation(description?: string | null): null;
    /**
     * Records a packet-filter (dedup) hit on this interface: an inbound
     * non-announce packet whose hash is already in the dedup ring. Increments
     * {@link packetFilterHits}, returns `null`.
     *
     * @returns {null}
     */
    packetFilterHit(): null;
    /**
     * Whether announce ingress should be limited right now. Latches a burst
     * when the incoming announce frequency exceeds the threshold for the
     * interface's age — stricter ({@link icBurstFreqNew}) during the first
     * {@link icNewTime} seconds. Once latched, stays limiting for at least
     * {@link icBurstHold} seconds and until the frequency drops back below the
     * threshold; the call that
     * unlatches still reports `true` (mirroring the Python reference: the
     * next packet after it flows normally).
     *
     * Consumers: held-announce buffering for unknown destinations (work doc
     * #31 step 3). The announce frequency side effects (latching plus arming
     * {@link icHeldRelease} with the {@link icBurstPenalty}) keep the state
     * correct when the announce-rate-table work lands.
     *
     * @returns {boolean}
     */
    shouldIngressLimit(): boolean;
    /**
     * Whether `path?` request ingress should be limited right now (including
     * cooldown hysteresis). Latches when the incoming PR frequency exceeds the
     * age-dependent threshold ({@link icPrBurstFreqNew} during the first
     * {@link icNewTime} seconds, {@link icPrBurstFreq} after). Once latched,
     * stays limiting for at least {@link icBurstHold} seconds; after the hold,
     * unlatching takes {@link Interface.IC_PR_BURST_COOLDOWN_SECS}+1 consecutive
     * below-threshold evaluations — any above-threshold evaluation resets the
     * cooldown (anti-flapping at the boundary). Consumers: `TransportCore`
     * drops unique-tag path requests while a burst is latched (work doc #31
     * step 2 — the inline-processing equivalent of an ingress-limited
     * traffic-class demotion).
     *
     * @returns {boolean}
     */
    shouldIngressLimitPr(): boolean;
    /**
     * Shared network name enabling IFAC (`ifac_netname`). When set together
     * with {@link ifacNetkey} (or alone), packets on this interface are
     * authenticated and obfuscated. Both endpoints must share the same value.
     * @type {string|null}
     */
    ifacNetname: string | null;
    /**
     * Shared passphrase enabling IFAC (`ifac_netkey`). See {@link ifacNetname}.
     * @type {string|null}
     */
    ifacNetkey: string | null;
    /**
     * IFAC field size in bytes. When a network name / passphrase is set this
     * auto-defaults to {@link DEFAULT_IFAC_SIZE}; 0 with no shared secret
     * disables IFAC entirely.
     * @type {number}
     */
    ifacSize: number;
    /**
     * Per-interface default IFAC size (bytes) when IFAC is enabled but no
     * explicit `ifacSize` was given. Subclasses override (16 for
     * Auto/Backbone, 8 for AX.25 in the reference implementations); the base
     * default of 16 matches the common case.
     * @type {number}
     */
    DEFAULT_IFAC_SIZE: number;
    /**
     * Derived IFAC Ed25519 identity (only its signing ability is used).
     * Populated lazily by {@link _ensureIfacMaterial}; `null` while IFAC is
     * disabled or before first use.
     * @type {import("../core/identity.js").Identity|null}
     */
    ifacIdentity: import("../core/identity.js").Identity | null;
    /**
     * Derived 64-byte IFAC key (HKDF over {@link import("../core/ifac.js").IFAC_SALT}).
     * @type {Uint8Array|null}
     */
    ifacKey: Uint8Array | null;
    /**
     * IFAC signature of `fullHash(ifacKey)`, published in the discovery
     * announce. @type {Uint8Array|null}
     */
    ifacSignature: Uint8Array | null;
    /**
     * Memoised {@link _ensureIfacMaterial} promise so the HKDF derivation runs
     * at most once per interface.
     * @type {Promise<boolean>|null}
     * @private
     */
    private _ifacMaterialPromise;
    /**
     * Whether IFAC is enabled on this interface (a shared secret is configured).
     * @returns {boolean}
     */
    get ifacEnabled(): boolean;
    /**
     * Whether this interface is currently open/online.
     * @type {boolean}
     */
    get isOpen(): boolean;
    /**
     * The readable stream of incoming data.
     * @type {ReadableStream | null}
     */
    get readable(): ReadableStream | null;
    /**
     * The writable stream of outgoing data.
     * @type {WritableStream | null}
     */
    get writable(): WritableStream | null;
    /**
     * Establishes the connection.
     * @returns {Promise<void>}
     */
    connect(): Promise<void>;
    /**
     * Dials the peer and sets up the RNS streams, resolving once connected and
     * dispatching `connected`. Implemented by reconnect-capable client
     * subclasses; used both for the initial connection and each reconnect
     * attempt by the shared {@link Interface._runReconnectLoop}.
     * @returns {Promise<void>}
     * @protected
     */
    protected _establishConnection(): Promise<void>;
    /**
     * Closes the connection.
     * @returns {Promise<void>}
     */
    disconnect(): Promise<void>;
    /**
     * Optional hook invoked by {@link import("../transport/transport.js").TransportCore#addInterface}
     * with the transport that owns this interface, right after the interface is
     * attached.
     *
     * The base implementation is a no-op. Interfaces that spawn sub-interfaces
     * dynamically — notably {@link AutoInterface}, which discovers peers and
     * spawns one per peer — override it to remember the transport so the spawned
     * peers can be auto-registered without a separate `Reticulum` global (the
     * reference implementations use their global Transport registry for this).
     *
     * Overriders should also register any peers spawned before the transport was
     * attached, so the `addInterface`/`connect` call order doesn't matter.
     * @param {import("../transport/transport.js").TransportCore} _transport
     */
    attachTransport(_transport: import("../transport/transport.js").TransportCore): void;
    /**
     * Derives and caches the IFAC key/identity/signature from the configured
     * {@link ifacNetname} / {@link ifacNetkey}. No-op (resolves `false`) when
     * IFAC is disabled. Memoised so the HKDF + Ed25519 key load runs at most
     * once.
     * @returns {Promise<boolean>} `true` if IFAC material is available.
     * @protected
     */
    protected _ensureIfacMaterial(): Promise<boolean>;
    /**
     * Seals raw (un-IFACed) wire bytes for transmit. No-op passthrough when
     * IFAC is disabled; otherwise derives the IFAC material on first use, then
     * signs, sets the `ifac_flag`, inserts the IFAC field and XOR-masks the
     * packet. Subclasses/interfaces call this at the chokepoint where a packet
     * is serialised to bytes, just before framing.
     * @param {Uint8Array} raw Serialised, unsealed wire bytes.
     * @returns {Promise<Uint8Array>} The bytes to put on the medium.
     * @protected
     */
    protected _sealRaw(raw: Uint8Array): Promise<Uint8Array>;
    /**
     * Verifies and unseals inbound raw wire bytes.
     *
     * Enforces the flag-presence rules: an IFAC-enabled interface drops a
     * flag-clear packet, and a plain interface drops a flag-set packet — both
     * return `null` (silent drop). For an IFAC interface it then unmasks,
     * strips the IFAC and verifies it by re-signing; a mismatch also yields
     * `null`. Subclasses/interfaces call this at the chokepoint where a frame
     * has been unframed to bytes, just before `Packet.deserialize`.
     * @param {Uint8Array} raw Sealed or plain wire bytes straight off the medium.
     * @returns {Promise<Uint8Array|null>} The unsealed bytes, or `null` to drop.
     * @protected
     */
    protected _openRaw(raw: Uint8Array): Promise<Uint8Array | null>;
    /**
     * Sends bytes wrapped in KISS framing
     * @param {import("../core/packet.js").Packet} packet
     */
    send(packet: import("../core/packet.js").Packet): Promise<void>;
    /**
     * Records an outbound packet against {@link txb}. Subclasses (or the
     * interface's outbound stream `write` callback) call this at the point a
     * packet is handed to the medium — the single chokepoint where every
     * transmitted packet passes, whether sent via {@link send}, the transport
     * router, or a broadcast.
     *
     * RNodeInterface overrides its own counting (it measures the IFAC-inclusive
     * wire payload) and does not call this.
     * @param {import("../core/packet.js").Packet} packet
     * @protected
     */
    protected _recordOutbound(packet: import("../core/packet.js").Packet): void;
    /**
     * Counts an inbound packet against {@link rxb} and dispatches the `"packet"`
     * event, the single inbound chokepoint each interface's read loop funnels
     * through.
     *
     * Uses the deserialized packet's cached raw bytes when available (set by
     * `Packet.deserialize`), avoiding a re-serialize. RNodeInterface dispatches
     * its own packets (it counts the IFAC-inclusive payload) and does not call
     * this.
     * @param {import("../core/packet.js").Packet} packet
     * @protected
     */
    protected _dispatchPacket(packet: import("../core/packet.js").Packet): void;
    /**
     * Returns a snapshot of traffic and link statistics for this interface, for
     * observability and UIs.
     *
     * Subclasses that carry medium-specific telemetry (notably
     * {@link import("./rnode.js").RNodeInterface}, which exposes RNode airtime,
     * channel load and signal quality) override this to extend the snapshot.
     * @returns {InterfaceStats}
     */
    getStats(): InterfaceStats;
    /**
     * Whether automatic reconnection is enabled for this initiator interface.
     * @type {boolean}
     */
    autoReconnect: boolean;
    /**
     * Seconds to wait between reconnection attempts.
     * @type {number}
     */
    reconnectWait: number;
    /**
     * Maximum reconnection attempts per drop. `Infinity` retries forever.
     * @type {number}
     */
    maxReconnectTries: number;
    /**
     * Per-dial connect timeout in seconds.
     * @type {number}
     */
    connectTimeout: number;
    /**
     * Permanent stop signal read by the reconnect loop. Set by `disconnect()`.
     * @type {boolean}
     */
    detached: boolean;
    /**
     * Single-flight guard: only one reconnect loop runs at a time.
     * @type {boolean}
     * @protected
     */
    protected _reconnecting: boolean;
    /**
     * Reconnect attempt counter for the current drop episode. Reset to 0 at the
     * start of each {@link Interface._runReconnectLoop} run.
     * @type {number}
     * @protected
     */
    protected _reconnectAttempts: number;
    /**
     * AbortController for the current reconnect wait, so `disconnect()` can
     * cancel an in-flight backoff immediately.
     * @type {AbortController | null}
     * @protected
     */
    protected _reconnectAbort: AbortController | null;
    /**
     * Whether a terminal `closed` event has already been dispatched for the
     * current connection episode (dedupe guard).
     * @type {boolean}
     * @protected
     */
    protected _closed: boolean;
    /**
     * Initializes shared reconnect state from constructor options. Called by
     * client interface subclasses (TCP, WebSocket) that support reconnection.
     *
     * Subclasses must also set {@link Interface.initiator}: `true` for an
     * outbound dialer, `false` for an adopted/server-spawned socket.
     * @param {ReconnectOptions} options
     * @protected
     */
    protected _initReconnectState(options: ReconnectOptions): void;
    /**
     * Signals the reconnect loop to stop and cancels any in-flight backoff.
     * Client subclasses call this at the top of their `disconnect()`.
     * @protected
     */
    protected _cancelReconnect(): void;
    /**
     * Dispatches a terminal `closed` event exactly once per connection episode.
     * @protected
     */
    protected _dispatchClosed(): void;
    /**
     * Called when the underlying connection drops (the inbound stream ends or
     * errors). For an initiator with auto-reconnect enabled and not deliberately
     * detached, dispatches `disconnected` and kicks off the reconnect loop;
     * otherwise dispatches a terminal `closed` event — matching the Python
     * reference, which reconnects the initiator on any termination and tears
     * down (non-reconnecting) everyone else.
     * @protected
     */
    protected _handleConnectionLost(): void;
    /**
     * Runs the single-flight reconnect loop. Repeatedly waits `reconnectWait`
     * seconds then attempts to re-establish the connection via the subclass
     * `_establishConnection()` hook, until it succeeds, the interface is
     * detached, or `maxReconnectTries` is exceeded (terminal `closed`).
     *
     * Each attempt fires a `reconnecting` event with the upcoming attempt
     * number, the wait, and the cap, for observability. A successful reconnect
     * fires `connected` (via `_establishConnection`).
     * @protected
     */
    protected _runReconnectLoop(): Promise<void>;
    /**
     * Resolves after `ms`, or immediately if `signal` aborts. Used so
     * `disconnect()` can cancel an in-flight reconnect backoff at once.
     * @param {number} ms
     * @param {AbortSignal} signal
     * @returns {Promise<void>}
     * @protected
     */
    protected _sleepInterruptible(ms: number, signal: AbortSignal): Promise<void>;
}
/**
 * Shared reconnect options accepted by client interfaces.
 */
export type ReconnectOptions = {
    autoReconnect?: boolean | undefined;
    reconnectWait?: number | undefined;
    maxReconnectTries?: number | null | undefined;
    connectTimeout?: number | undefined;
};
/**
 * Node-global ingress-control overrides accepted by the {@link Reticulum}
 * constructor's `ingressControl` config block (camelCase forms of the
 * node-level `ic_*` options, which apply to every interface — there is no
 * per-interface form of these).
 */
export type IngressControlConfig = {
    /**
     * Seconds a latched burst stays active
     * (default 15).
     */
    icBurstHold?: number | undefined;
    /**
     * Announce burst threshold in Hz for
     * interfaces younger than `icNewTime` (default 3).
     */
    icBurstFreqNew?: number | undefined;
    /**
     * Announce burst threshold in Hz for
     * established interfaces (default 10).
     */
    icBurstFreq?: number | undefined;
    /**
     * Path-request burst threshold in Hz
     * for new interfaces (default 3).
     */
    icPrBurstFreqNew?: number | undefined;
    /**
     * Path-request burst threshold in Hz for
     * established interfaces (default 8).
     */
    icPrBurstFreq?: number | undefined;
    /**
     * Interface age in seconds below which the
     * "new" thresholds apply (default 7200).
     */
    icNewTime?: number | undefined;
    /**
     * Seconds before held announces may
     * release after an announce burst (default 15).
     */
    icBurstPenalty?: number | undefined;
    /**
     * Seconds between held-announce
     * releases (default 5).
     */
    icHeldReleaseInterval?: number | undefined;
    /**
     * Maximum held announces per
     * interface while a burst is latched (default 256).
     */
    icMaxHeldAnnounces?: number | undefined;
};
/**
 * An interface `error` event: a {@link CustomEvent} carrying an `Error`.
 */
export type ErrorEvent = CustomEvent<Error>;
/**
 * An interface `packet` event: a {@link CustomEvent} carrying a received
 * {@link Packet}.
 */
export type PacketEvent = CustomEvent<{
    packet: import("../core/packet.js").Packet;
}>;
/**
 * Snapshot of an interface's identity and byte counters (returned by
 * {@link Interface#getStats}), mirroring the Python reference's stats fields.
 */
export type InterfaceStats = {
    /**
     * - Human-readable interface name.
     */
    name: string;
    /**
     * - Whether the interface is currently connected.
     */
    online: boolean;
    /**
     * - Nominal physical bitrate in bits/s.
     */
    bitrate: number;
    /**
     * - Per-interface path preference weight
     * (`Interface.gravity`); higher = preferred when the same announce is heard
     * on multiple interfaces. `null` until `Reticulum.addInterface` applies the
     * default.
     */
    gravity: number | null;
    /**
     * - Total bytes received (post-framing RNS packet
     * bytes). Apps derive a transfer rate by sampling this over time.
     */
    rxb: number;
    /**
     * - Total bytes transmitted.
     */
    txb: number;
    /**
     * - Epoch milliseconds when the interface was
     * constructed.
     */
    created: number;
    /**
     * - Live incoming-announce rate
     * in Hz. 0 with too few samples.
     */
    incomingAnnounceFrequency: number;
    /**
     * - Live outgoing-announce rate
     * in Hz.
     */
    outgoingAnnounceFrequency: number;
    /**
     * - Live incoming `path?` request
     * rate in Hz.
     */
    incomingPrFrequency: number;
    /**
     * - Live outgoing `path?` request
     * rate in Hz.
     */
    outgoingPrFrequency: number;
    /**
     * - Whether an announce ingress burst
     * is latched.
     */
    announceBurstActive: boolean;
    /**
     * - When the current announce burst
     * latched, epoch seconds (0 = never).
     */
    announceBurstActivated: number;
    /**
     * - Times an announce burst has latched.
     */
    announceBurstCount: number;
    /**
     * - Whether a `path?` ingress burst is
     * latched.
     */
    prBurstActive: boolean;
    /**
     * - When the current PR burst latched,
     * epoch seconds (0 = never).
     */
    prBurstActivated: number;
    /**
     * - Times a PR burst has latched.
     */
    prBurstCount: number;
    /**
     * - Unique-tag path requests dropped while a
     * PR burst was latched (the inline-processing equivalent of an
     * ingress-limited queue-drop counter).
     */
    prBurstDrops: number;
    /**
     * - Announces currently held awaiting
     * release.
     */
    heldAnnounces: number;
    /**
     * - Held announces released back into
     * the inbound pipeline so far.
     */
    heldAnnounceReleases: number;
    /**
     * - Announces dropped because the held
     * table was at its cap when they arrived.
     */
    heldAnnounceDrops: number;
    /**
     * - Generic protocol violations
     * (RNS 1.5.0): malformed packets, bad signatures,
     * tagless/oversized path requests, etc.
     */
    protocolViolations: number;
    /**
     * - IFAC-specific violations (RNS 1.5.0):
     * missing/invalid/short IFAC fields.
     */
    ifacViolations: number;
    /**
     * - Inbound packet-filter (dedup) hits
     * (RNS 1.5.0).
     */
    packetFilterHits: number;
};
/**
 * `detail` payload of an interface `reconnecting` event.
 */
export type ReconnectingEventDetail = {
    /**
     * - The upcoming attempt number (1-based).
     */
    attempt: number;
    /**
     * - Seconds waited before this attempt.
     */
    waitSeconds: number;
    /**
     * - The configured attempt cap (`Infinity` for
     * unlimited).
     */
    maxTries: number;
};
/**
 * An interface `reconnecting` event: a {@link CustomEvent} whose `detail` is a
 * {@link ReconnectingEventDetail}.
 */
export type ReconnectingEvent = CustomEvent<ReconnectingEventDetail>;
/**
 * Shared reconnect options accepted by client interfaces.
 * @typedef {Object} ReconnectOptions
 * @property {boolean} [autoReconnect]
 * @property {number} [reconnectWait]
 * @property {number|null} [maxReconnectTries]
 * @property {number} [connectTimeout]
 */
/**
 * Returns the JSON Schema properties for the shared reconnect options, for
 * client interface schemas to spread in.
 * @returns {Record<string, any>}
 */
export function reconnectSchemaProperties(): Record<string, any>;
