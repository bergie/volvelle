/**
 * Status of a {@link Resource} transfer, mirroring `RNS.ResourceStatus`
 * (NONE → QUEUED → ADVERTISED → TRANSFERRING → COMPLETE, plus the failure
 * states FAILED/CORRUPT/REJECTED).
 */
export type ResourceStatus = number;
/**
 * Status of a {@link Resource} transfer, mirroring `RNS.ResourceStatus`
 * (NONE → QUEUED → ADVERTISED → TRANSFERRING → COMPLETE, plus the failure
 * states FAILED/CORRUPT/REJECTED).
 */
export namespace ResourceStatus {
    let NONE: number;
    let QUEUED: number;
    let ADVERTISED: number;
    let TRANSFERRING: number;
    let ASSEMBLING: number;
    let AWAITING_PROOF: number;
    let COMPLETE: number;
    let FAILED: number;
    let CORRUPT: number;
    let REJECTED: number;
}
/**
 * Minimal bzip2 compressor/decompressor duck-type for Resource compression.
 * @typedef {object} Bzip2
 * @property {(data: Uint8Array) => Uint8Array} compress
 * @property {(data: Uint8Array, outputLen: number) => Uint8Array} decompress
 */
/**
 * A Reticulum Resource — a fragmented transfer riding on top of an ACTIVE Link.
 *
 * Construct with `data` for the sender side (then `await resource.advertise()`);
 * or via {@link Resource.accept} on the receiver side. Both sides emit
 * `progress` / `complete` / `failed` events, and expose `whenComplete()` for
 * promise-based consumers.
 */
export class Resource extends EventTarget {
    /**
     * Size of the throwaway random prefix prepended to the wire body (§10.2
     * step 3). Distinct from the advertisement `r` field.
     */
    static RANDOM_HASH_SIZE: number;
    /** `RNS.Reticulum.IFAC_MIN_SIZE` — reserved IFAC bytes when computing SDU. */
    static IFAC_MIN_SIZE: number;
    /**
     * `RNS.Packet.HEADER_MAXSIZE` — worst-case header after relay HEADER_1→HEADER_2
     * conversion: flags(1) + hops(1) + transport_id(16) + dest_hash(16) + context(1).
     */
    static HEADER_MAX_SIZE: number;
    /** Initial receiver request window (§10.10). */
    static WINDOW: number;
    /** Floor the request window shrinks to under losses (§10.10). */
    static WINDOW_MIN: number;
    /** Request-window ceiling on slow links (§10.10). */
    static WINDOW_MAX_SLOW: number;
    /** Request-window ceiling on very slow links (§10.10). */
    static WINDOW_MAX_VERY_SLOW: number;
    /** Request-window ceiling on fast links (§10.10). */
    static WINDOW_MAX_FAST: number;
    /** How far the window may drift above the floor before the floor creeps. */
    static WINDOW_FLEXIBILITY: number;
    /** Consecutive fast windows before the ceiling escalates to fast. */
    static FAST_RATE_THRESHOLD: number;
    /** Consecutive very-slow windows before the ceiling drops to very slow. */
    static VERY_SLOW_RATE_THRESHOLD: number;
    /** Window rate (bytes/s) considered fast enough for the large window. */
    static RATE_FAST: number;
    /** Window rate (bytes/s) considered very slow. */
    static RATE_VERY_SLOW: number;
    /** Collision-guard span uses the slow-link window cap (§10.10). */
    static HASHMAP_FIXED_OVERHEAD: number;
    /** Cap on advertised transfer/logical size at accept time (§10.4 bomb defense). */
    static DEFAULT_MAX_SIZE: number;
    /**
     * Absolute cap on the advertised part count `n` at accept time. Defends
     * against a single RESOURCE_ADV that advertises a tiny `t` but a huge `n`:
     * the receiver allocates `new Array(n).fill(null)` for the parts, so an
     * unbounded `n` is a one-packet OOM. Set generously enough that any
     * legitimate transfer up to {@link DEFAULT_MAX_SIZE} at the minimum MTU
     * (219 → sdu 183 → ~183k parts for 32 MiB) still fits, with headroom.
     */
    static DEFAULT_MAX_PARTS: number;
    /** Max encodable metadata size: 3-byte length prefix limits it to 16 MiB-1. */
    static METADATA_MAX_SIZE: number;
    /**
     * Logical bytes per Resource segment (§10.3). Larger payloads are split
     * into `l` sequentially-advertised segments tied together by the first
     * segment's hash (`o`). Segment 1 counts the metadata prefix toward its
     * budget, so its payload share is smaller by the prefix length.
     */
    static MAX_EFFICIENT_SIZE: number;
    /** Sanity ceiling on an advertised total segment count `l`. */
    static DEFAULT_MAX_SEGMENTS: number;
    /**
     * Ceiling on the reassembled logical size of a split Resource — the
     * per-segment `t`/`d` caps bound each transfer, this bounds their sum.
     */
    static DEFAULT_MAX_TOTAL_SIZE: number;
    /**
     * Watchdog constants mirroring the Python reference's `Resource`
     * (`MAX_RETRIES`, `PART_TIMEOUT_FACTOR`, `PER_RETRY_DELAY`,
     * `SENDER_GRACE_TIME`, `PROCESSING_GRACE`, `RETRY_GRACE_TIME`,
     * `PROOF_TIMEOUT_FACTOR`). The JS watchdog ticks from the link's 1 Hz
     * watchdog instead of a per-resource thread; the semantics — bounded
     * stalls, bounded retries, then a failing cancel that drops the transfer
     * buffers — are the same.
     */
    static MAX_RETRIES: number;
    /** Multiplier on the expected part-transfer time before a receiver retry. */
    static PART_TIMEOUT_FACTOR: number;
    /** Extra per-retry wait (seconds), applied cumulatively (receiver). */
    static PER_RETRY_DELAY: number;
    /** Sender grace over the whole request window (seconds). */
    static SENDER_GRACE_TIME: number;
    /** Grace over the advertisement timeout (seconds). */
    static PROCESSING_GRACE: number;
    /** Grace over the part-stall timeout (seconds). */
    static RETRY_GRACE_TIME: number;
    /** Multiplier on RTT when waiting for the final proof (vs a full req/resp). */
    static PROOF_TIMEOUT_FACTOR: number;
    /**
     * Accepts an inbound RESOURCE_ADV and prepares to receive parts (§10.4/§10.5).
     *
     * @param {import("../transport/link.js").Link} link
     * @param {import("./packet.js").Packet} advertisementPacket
     * @param {object} [options]
     * @param {Bzip2} [options.bz2]
     * @param {number} [options.maxSize] - Reject advertisements whose `t` or `d`
     *   exceeds this (§10.4 bomb defense). Defaults to 32 MiB.
     * @param {number} [options.maxParts] - Reject advertisements whose part count
     *   `n` exceeds this. Defaults to {@link Resource.DEFAULT_MAX_PARTS}.
     * @param {number} [options.maxSegments] - Reject split advertisements whose
     *   total segment count `l` exceeds this. Defaults to
     *   {@link Resource.DEFAULT_MAX_SEGMENTS}.
     * @returns {Promise<Resource|null>} null if the advertisement was rejected.
     */
    static accept(link: import("../transport/link.js").Link, advertisementPacket: import("./packet.js").Packet, options?: {
        bz2?: Bzip2 | undefined;
        maxSize?: number | undefined;
        maxParts?: number | undefined;
        maxSegments?: number | undefined;
    }): Promise<Resource | null>;
    /**
     * Splits a concatenated hashmap fragment into its 4-byte map_hashes.
     * @param {Uint8Array} fragment
     * @returns {Uint8Array[]}
     * @private
     */
    private static _splitHashmap;
    /**
     * Emits a RESOURCE_RCL rejection for a resource hash.
     * @param {import("../transport/link.js").Link} link
     * @param {Uint8Array} resourceHash
     * @returns {Promise<void>}
     * @internal
     */
    static _sendReject(link: import("../transport/link.js").Link, resourceHash: Uint8Array): Promise<void>;
    /**
     * @param {Object} options
     * @param {Uint8Array|undefined} [options.data] - Sender-side payload.
     * @param {any} [options.metadata] - Sender-side response metadata (§10.4
     *   `x` flag). Encoded as msgpack and prepended to the payload as
     *   `3-byte BE size ‖ packed metadata` before hashing/compression, matching
     *   the reference implementation's file-with-metadata transfers. Receivers
     *   expose the decoded value as {@link Resource.metadata} and strip it from
     *   {@link Resource.data}.
     * @param {import("../transport/link.js").Link|undefined} [options.link]
     * @param {boolean} [options.autoCompress=true]
     * @param {Uint8Array} [options.originalHash]
     * @param {Uint8Array} [options.requestId] - Associated REQUEST id (§11).
     * @param {boolean} [options.isRequest=false] - This Resource is a REQUEST body.
     * @param {boolean} [options.isResponse=false] - This Resource is a RESPONSE body.
     * @param {boolean} [options.appFlag=false] - RNS 1.6.0 application signalling
     *   carried in the advertisement flags byte (bit 6).
     * @param {Bzip2} [options.bz2] - Injected bz2 module; never imported by the library.
     */
    constructor(options?: {
        data?: Uint8Array | undefined;
        metadata?: any;
        link?: import("../transport/link.js").Link | undefined;
        autoCompress?: boolean | undefined;
        originalHash?: Uint8Array<ArrayBufferLike> | undefined;
        requestId?: Uint8Array<ArrayBufferLike> | undefined;
        isRequest?: boolean | undefined;
        isResponse?: boolean | undefined;
        appFlag?: boolean | undefined;
        bz2?: Bzip2 | undefined;
    });
    /** Receiver request window during a transfer. */
    window: number;
    /** Ceiling the request window grows toward (fast links earn the large one). */
    windowMax: number;
    /** Floor the request window shrinks to under losses. */
    windowMin: number;
    /** How far the window may drift above the floor before the floor creeps. */
    windowFlexibility: number;
    /** Consecutive fast windows observed (escalates the ceiling). */
    fastRateRounds: number;
    /** Consecutive very-slow windows observed (drops the ceiling). */
    verySlowRateRounds: number;
    /** Epoch ms the current window's RESOURCE_REQ went out. */
    reqSentAt: number;
    /** Part bytes received within the current window. */
    reqWindowRxd: number;
    data: Uint8Array<ArrayBufferLike> | undefined;
    /**
     * Response metadata: the decoded value on the receiver (after assembly),
     * or the caller-supplied value on the sender.
     * @type {any}
     */
    metadata: any;
    hasMetadata: boolean;
    /**
     * Sender-side `3-byte BE size ‖ msgpack(metadata)` prefix (§10.4). The
     * prefix is part of the hashed/compressed/encrypted blob on the wire.
     * @type {Uint8Array|undefined}
     */
    metadataPrefix: Uint8Array | undefined;
    /** @type {import("../transport/link.js").Link} */
    link: import("../transport/link.js").Link;
    autoCompress: boolean;
    originalHash: Uint8Array<ArrayBufferLike> | undefined;
    requestId: Uint8Array<ArrayBufferLike> | undefined;
    isRequest: boolean;
    isResponse: boolean;
    appFlag: boolean;
    /** @type {Bzip2|undefined} */
    bz2: Bzip2 | undefined;
    status: number;
    /** @type {(Uint8Array|null)[]} */
    parts: (Uint8Array | null)[];
    /** @type {Uint8Array[]} */ hashmap: Uint8Array[];
    receivedCount: number;
    totalParts: number;
    totalSize: number;
    size: number;
    /** @type {Uint8Array|undefined} */ hash: Uint8Array | undefined;
    /** @type {Uint8Array|undefined} */ randomHash: Uint8Array | undefined;
    /** @type {Uint8Array|undefined} */ expectedProof: Uint8Array | undefined;
    compressed: boolean;
    encrypted: boolean;
    split: boolean;
    segmentIndex: number;
    totalSegments: number;
    uncompressedSize: number;
    /** Outstanding part requests in the current window (receiver). */
    outstanding: number;
    /** RNS 1.6.0: an EXHAUSTED/EMPTY request awaits an HMU before further
     * requests go out (Python `Resource.waiting_for_hmu`). */
    waitingForHmu: boolean;
    /** Whether sender preparation is done. */
    _prepared: boolean;
    /** Retries left before the watchdog cancels a stalled transfer. */
    retriesLeft: number;
    /** Epoch ms of the last transfer activity in either direction. */
    lastActivity: number;
    /** Epoch ms the current segment's advertisement was (re)sent (sender). */
    advSentAt: number;
    /** Whether any part request has arrived (sender) — adv vs transfer stall. */
    _gotPartRequests: boolean;
    /**
     * Maximum part body size. Parts are raw slices of the already-encrypted
     * whole, sent as `context=RESOURCE` packets which are NOT token-encrypted
     * (§10.6 gotcha), so the full SDU is available for part data.
     * @returns {number}
     */
    get sdu(): number;
    /**
     * Number of 4-byte map_hashes that fit in one advertisement's `m` field
     * (§10.4): `floor((link.mdu - 134) / 4)`. At the default MDU 431 this is 74.
     * @returns {number}
     */
    get hashmapMaxLen(): number;
    /**
     * Collision-guard span (§10.2 step 7): map_hashes must be unique within this
     * many parts of any position.
     * @returns {number}
     */
    get collisionGuardSize(): number;
    /**
     * Prepares the resource for sending (§10.2): optional compression, integrity
     * material over the uncompressed plaintext, link-encrypt the whole
     * `prefix ‖ body` blob, slice into SDU parts, and build the collision-guarded
     * hashmap. Idempotent.
     * @returns {Promise<void>}
     * @private
     */
    private _prepareSender;
    _fullPlaintext: Uint8Array<ArrayBufferLike> | undefined;
    /**
     * Prepares the segment at {@link Resource.segmentIndex} of a split
     * resource: slices the full plaintext, re-evaluates per-segment compression,
     * and rebuilds integrity material, parts and hashmap.
     *
     * @returns {Promise<void>}
     * @private
     */
    private _prepareSegment;
    _sentPartIndices: Set<any> | undefined;
    /**
     * Computes the integrity material (hash, expected_proof, random_hash salt),
     * link-encrypts `prefix ‖ body`, slices into parts, and builds the hashmap.
     *
     * Integrity is always over the uncompressed `plaintext` (§10.2 step 5), even
     * when `body` is the compressed form — the receiver decompresses before the
     * hash check.
     *
     * @param {Uint8Array} plaintext
     * @param {Uint8Array} body
     * @returns {Promise<void>}
     * @private
     */
    private _buildIntegrityAndParts;
    /**
     * 4-byte map_hash for a part: `SHA-256(part ‖ r)[:4]` (§10.6).
     * @param {Uint8Array} part
     * @returns {Promise<Uint8Array>}
     * @private
     */
    private _mapHash;
    /**
     * Returns true if any two map_hashes collide within COLLISION_GUARD_SIZE of
     * each other (§10.2 step 7).
     * @returns {boolean}
     * @private
     */
    private _hasCollision;
    /**
     * The hashmap fragment carried in this advertisement's `m` field: the first
     * `hashmapMaxLen` 4-byte map_hashes concatenated (§10.4).
     * @returns {Uint8Array}
     * @private
     */
    private _advHashmapFragment;
    /**
     * Builds and sends the RESOURCE_ADV (§10.4). The link registers this
     * resource as an outgoing transfer keyed by `hash`.
     * @returns {Promise<void>}
     */
    advertise(): Promise<void>;
    /**
     * Advertises the segment currently prepared on this resource. Split
     * resources call this once per segment as their predecessors' proofs
     * arrive; single-segment resources call it once from
     * {@link Resource.advertise}.
     *
     * @returns {Promise<void>}
     * @private
     */
    private _advertiseSegment;
    /**
     * Sender: fulfils an inbound RESOURCE_REQ (§10.5/§10.7) — emits the
     * requested RESOURCE part packets, and a RESOURCE_HMU continuation when the
     * receiver signalled hashmap exhaustion.
     * @param {Uint8Array} body
     * @returns {Promise<void>}
     */
    handleRequest(body: Uint8Array): Promise<void>;
    /**
     * Sends one RESOURCE part packet. Parts are NOT token-encrypted — they are
     * raw slices of the already-encrypted whole (§10.6 gotcha); `Link.send`
     * honours that because `isLinkPacketUnencrypted(DATA, RESOURCE)` is true.
     * @param {Uint8Array} part
     * @returns {Promise<void>}
     * @private
     */
    private _sendPart;
    /**
     * Sender: validates a RESOURCE_PRF (§10.8). Body is `resource_hash(32) ||
     * full_proof(32)`; `full_proof` must equal the pre-computed `expected_proof`.
     * @param {Uint8Array} body
     * @returns {Promise<void>}
     */
    validateProof(body: Uint8Array): Promise<void>;
    /**
     * Sender: sends a RESOURCE_HMU carrying the hashmap window after
     * `lastMapHash` (§10.7). Body = `resource_hash(32) ‖ msgpack([segment_index,
     * hashmap_bytes])`. `null` answers a HASHMAP_IS_EMPTY request with segment 0
     * (RNS 1.6.0).
     * @param {Uint8Array|null} lastMapHash
     * @returns {Promise<void>}
     * @private
     */
    private _sendHashmapUpdate;
    /**
     * Finds the part index whose map_hash equals `mh`. The collision guard
     * guarantees uniqueness within the resource.
     * @param {Uint8Array} mh
     * @returns {number}
     * @private
     */
    private _findPartByMapHash;
    /**
     * Parses a RESOURCE_REQ body (§10.5).
     * @param {Uint8Array} body
     * @returns {{requested: Uint8Array[], exhausted: boolean, hashmapIsEmpty: boolean, lastMapHash: Uint8Array|null, resourceHash: Uint8Array}}
     * @private
     */
    private _parseRequest;
    /**
     * Receiver: builds and sends the next RESOURCE_REQ for missing parts
     * (§10.5). Windowed stop-and-wait for Phase 2 — requests up to `window`
     * outstanding missing parts, then waits for them before requesting more.
     * @returns {Promise<void>}
     */
    requestNext(): Promise<void>;
    /**
     * Receiver: the request window drained while the transfer is healthy —
     * grow the window toward its ceiling and probe the achieved transfer rate
     * to pick that ceiling (Python `Resource.receive_part` window adaptation).
     * Fast links escalate the ceiling to the large fast window (75 parts per
     * round-trip vs the initial 4 — a ~19× drain-rate difference that decides
     * whether concurrent transfers pile up on a busy node); very slow links
     * are pinned to the small window.
     * @param {number} nowMs Epoch ms of the drain.
     * @private
     */
    private _onWindowDrained;
    /**
     * Sends a RESOURCE_REQ (§10.5). `flag` selects HASHMAP_IS_NOT_EXHAUSTED,
     * HASHMAP_IS_EXHAUSTED (body carries `last_map_hash`) or HASHMAP_IS_EMPTY
     * (RNS 1.6.0, no map hashes — request the initial hashmap window).
     * @param {Uint8Array[]} mapHashes
     * @param {number} flag
     * @param {Uint8Array|null} lastMapHash
     * @returns {Promise<void>}
     * @private
     */
    private _sendRequest;
    /**
     * Receiver: places an incoming RESOURCE part by matching its 4-byte
     * map_hash against the hashmap (§10.6). Returns true if the part was placed.
     * @param {Uint8Array} chunk
     * @returns {Promise<boolean>}
     */
    receivePart(chunk: Uint8Array): Promise<boolean>;
    /**
     * Receiver: applies a RESOURCE_HMU hashmap continuation (§10.7).
     * @param {Uint8Array} body
     * @returns {Promise<void>}
     */
    hashmapUpdate(body: Uint8Array): Promise<void>;
    /**
     * Receiver: assembles all parts, link-decrypts, strips the prefix, optional
     * decompress, recomputes the integrity hash, and emits the RESOURCE_PRF
     * (§10.8).
     * @returns {Promise<void>}
     */
    assemble(): Promise<void>;
    /**
     * Receiver: emits the RESOURCE_PRF (§10.8).
     * `proof_data = resource_hash(32) ‖ SHA-256(plaintext ‖ resource_hash)(32)`.
     * @returns {Promise<void>}
     * @private
     */
    private _sendProof;
    /**
     * Cancels the resource. Sender emits RESOURCE_ICL; receiver cancels locally
     * (an ordinary receiver cancel does NOT emit RESOURCE_RCL per §10.9).
     * @returns {Promise<void>}
     */
    cancel(): Promise<void>;
    /**
     * Receiver: peer (initiator) cancelled via RESOURCE_ICL.
     * @returns {Promise<void>}
     */
    handleIncomingCancel(): Promise<void>;
    /**
     * Sender: peer (receiver) rejected via RESOURCE_RCL.
     * @returns {Promise<void>}
     */
    handleRejection(): Promise<void>;
    /**
     * Resolves when the transfer reaches a terminal state (COMPLETE/FAILED/etc).
     * Rejects if the resource fails rather than completing.
     * @returns {Promise<Resource>}
     */
    whenComplete(): Promise<Resource>;
    /**
     * Called by the link when it transitions to CLOSED: the transfer can never
     * complete, so the resource fails and drops its transfer buffers. Without
     * this a torn-down link is retained by its own resource maps, and the
     * buffers (encrypted payload slices on the sender, accumulated received
     * parts on the receiver) leak for the lifetime of the object — which
     * compounds into multi-GB heap growth when links fail in a storm (the
     * lille-oe OOM of 2026-10-17).
     * @param {string} [reason]
     * @returns {void}
     * @internal
     */
    _linkClosed(reason?: string): void;
    /**
     * One watchdog step, driven by the owning link's 1 Hz watchdog tick while
     * the transfer is registered on it (Python `Resource.__watchdog_job`
     * parity — there it runs as a per-resource thread instead).
     *
     * Sender side: an advertisement nobody requested is retried a bounded
     * number of times, then cancelled; a transfer whose part requests dried up
     * is cancelled after the whole retry window (`rtt × traffic-timeout ×
     * max-retries + grace`) elapses with no activity — this also bounds the
     * final proof wait, which Python tightens with `PROOF_TIMEOUT_FACTOR`
     * (the tighter bound only speeds recovery; the max window already covers
     * it).
     *
     * Receiver side: a part stall longer than `PART_TIMEOUT_FACTOR` × the
     * expected transfer time re-requests the missing parts (resetting the
     * window); exhausted retries cancel the transfer. Without this, a stalled
     * peer on a keepalive-sustained link — alive at the link layer, wedged at
     * the application layer — held its half-received parts (receiver) or its
     * full payload and encrypted part slices (sender) forever: links whose
     * endpoints keep answering keepalives never go stale, so nothing else
     * would ever release the buffers. Each retried sync cycle then
     * accumulated another stalled transfer, compounding into multi-GB heap
     * growth during sync-failure storms.
     *
     * @param {number} nowMs Current epoch ms (injected for testability).
     * @returns {void}
     * @internal
     */
    _watchdogTick(nowMs: number): void;
    /**
     * Watchdog cancel: fails the resource (dropping its transfer buffers via
     * the shared failure path). Fire-and-forget — the §10.9 ICL a sender
     * cancel emits is best-effort, exactly like every other cancel here.
     * @param {string} reason
     * @private
     */
    private _watchdogCancel;
    /**
     * Marks the resource failed: unregisters it from its link's transfer map,
     * drops the transfer buffers (the encrypted part slices on the sender, the
     * accumulated received parts on the receiver — and the sender's payload:
     * nothing can complete once failed), and emits `failed` so
     * `whenComplete()` waiters observe it. Without the unregister, a
     * cancelled/rejected/corrupt resource stayed pinned in the link's map
     * until the link itself closed — and links whose endpoints keep answering
     * keepalives never close.
     * @param {string} reason @private
     */
    private _setFailed;
    /**
     * Current transfer progress as a float in [0.0, 1.0].
     * @returns {number}
     */
    getProgress(): number;
}
/**
 * Receiver-side accumulator for the segments of a split Resource (§10.3).
 *
 * Each segment transfers as an independent Resource (own hash, parts and
 * proof) tied to its siblings by the first segment's hash (`o`). The
 * assembler stashes completed segments in order and, when the final segment
 * arrives, produces a synthetic COMPLETE Resource carrying the reassembled
 * payload plus the segment-1 metadata — which the Link routes exactly like
 * a single-segment resource.
 *
 * Split resources transfer segments strictly one at a time (the sender
 * advertises the next only after the current proof), so segments complete
 * in order.
 */
export class SplitResourceAssembler {
    /**
     * @param {Resource} firstSegment - The first accepted segment.
     * @param {object} [options]
     * @param {number} [options.maxTotalSize] - Cap on the reassembled
     *   logical size; the per-segment accept checks bound each transfer, this
     *   bounds their sum.
     */
    constructor(firstSegment: Resource, options?: {
        maxTotalSize?: number | undefined;
    });
    link: import("../transport/link.js").Link;
    totalSegments: number;
    originalHash: Uint8Array<ArrayBufferLike> | undefined;
    requestId: Uint8Array<ArrayBufferLike> | undefined;
    isRequest: boolean;
    isResponse: boolean;
    maxTotalSize: number;
    /** @type {Uint8Array[]} */ segments: Uint8Array[];
    /** @type {any} */ metadata: any;
    received: number;
    bytes: number;
    /**
     * Records a completed segment and returns a synthetic COMPLETE Resource
     * for the whole transfer when `segment` is the final one, otherwise `null`.
     *
     * @param {Resource} segment - A segment whose `whenComplete()` resolved.
     * @returns {Resource|null}
     */
    add(segment: Resource): Resource | null;
}
/**
 * Minimal bzip2 compressor/decompressor duck-type for Resource compression.
 */
export type Bzip2 = {
    compress: (data: Uint8Array) => Uint8Array;
    decompress: (data: Uint8Array, outputLen: number) => Uint8Array;
};
