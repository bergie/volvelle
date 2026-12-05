/**
 * Total cap on messages parked while their sender's identity is unknown,
 * across every link bucket plus the opportunistic bucket. Parking is meant
 * to span a handshake gap (LINKIDENTIFY or an announce), not to queue for an
 * absent sender — the cap bounds what a flood of unknown-sender traffic can
 * pin in memory, dropping the oldest parked messages first.
 */
export const MAX_PARKED_MESSAGES: 128;
/**
 * Handles LXMF routing and message processing.
 * @description LXMF Router for managing incoming and outgoing messages
 */
export class LXMRouter extends EventTarget {
    /**
     * Creates an LXMF router bound to the given identity and Reticulum instance.
     * @param {import("@reticulum/core").Identity} identity
     * @param {import("@reticulum/core").Reticulum} rnsCore - The Reticulum instance
     * @param {Object} [options]
     * @param {import("@reticulum/core/src/utils/stamper.js").StamperEngine} [options.stampEngine]
     *   Optional proof-of-work stamp engine to install process-wide (work doc
     *   #45). The engine swap is global: it replaces the WebCrypto default for
     *   every stamp operation in the process (message stamp generation, propagation
     *   blob validation, peering), which is what a busy propagation node or heavy
     *   sender wants. Platform packages ship ready-made engines — e.g.
     *   `nodeStamper` from `@reticulum/node` — and omitting the option keeps the
     *   browser-safe WebCrypto default.
     */
    constructor(identity: import("@reticulum/core").Identity, rnsCore: import("@reticulum/core").Reticulum, options?: {
        stampEngine?: import("@reticulum/core/src/utils/stamper.js").StamperEngine | undefined;
    });
    identity: Identity;
    rns: import("@reticulum/core").Reticulum;
    deliveryDest: Destination | null;
    /** @type {import("./propagation_node.js").PropagationNode|null} */
    propagationNode: import("./propagation_node.js").PropagationNode | null;
    /** @type {import("@reticulum/core").Destination|null} */
    propagationDest: import("@reticulum/core").Destination | null;
    /** @type {Uint8Array|null} destination hash of the configured propagation node. */
    outboundPropagationNode: Uint8Array | null;
    /** @type {import("@reticulum/core").Link|null} cached link to the node. */
    outboundPropagationLink: import("@reticulum/core").Link | null;
    /** Client per-transfer download limit (KB) advertised in `/get` requests. */
    deliveryPerTransferLimit: number;
    /**
     * Messages parked while their sender's identity is unknown, keyed by
     * hex(link_id) (or `"opportunistic"`) → bucket of parked wire buffers.
     * A link's bucket is dropped when the link closes (LINKIDENTIFY can
     * never arrive on a dead link), re-processed when the link identifies or
     * an announce lands, and the total is capped at
     * {@link MAX_PARKED_MESSAGES} so unknown-sender floods cannot pin
     * memory.
     * @type {Map<string, Array<{ wireData: Uint8Array, linkId: Uint8Array|null, sourceHash: Uint8Array }>>}
     */
    pendingMessages: Map<string, Array<{
        wireData: Uint8Array;
        linkId: Uint8Array | null;
        sourceHash: Uint8Array;
    }>>;
    pendingLinks: Map<any, any>;
    identifiedLinks: Set<any>;
    attachedLinks: Set<any>;
    /** @type {Map<string, import("@reticulum/core").Link>} */
    directLinks: Map<string, import("@reticulum/core").Link>;
    displayName: string | null;
    stampCost: number | null;
    /** @type {Map<string, number>} */
    processedTransientIds: Map<string, number>;
    /** Epoch seconds of the last lazy processed-id prune (0 = due immediately). */
    _lastProcessedPrune: number;
    /** True while a {@link syncPeers} pass is running; overlapping passes skip. */
    _peerSyncRunning: boolean;
    /** @type {Map<string, number>} */
    locallyDeliveredMessageIds: Map<string, number>;
    /** @type {Map<string, LXMPeer>} */
    peers: Map<string, LXMPeer>;
    /**
     * Cap on peered propagation nodes (Python `LXMRouter.MAX_PEERS`, lxmd
     * default 20). Peering beyond the cap is refused; {@link rotatePeers}
     * makes headroom by dropping the least-useful peers.
     * @type {number}
     */
    maxPeers: number;
    /**
     * Peered node destination hashes protected from rotation and culling
     * (Python `static_peers`).
     * @type {Set<string>}
     */
    staticPeers: Set<string>;
    /**
     * Maximum announce hop count a node is auto-peered at (Python
     * `AUTOPEER_MAXDEPTH`).
     * @type {number}
     */
    autopeerMaxDepth: number;
    /** @type {boolean} */
    autopeerEnabled: boolean;
    /** @type {number} max advertised peering cost to auto-peer at. */
    autopeerMaxPeeringCost: number;
    /**
     * Initializes the router and registers the LXMF delivery destination.
     */
    init(): Promise<void>;
    /**
     * Announces the `lxmf.delivery` destination with the given display name.
     *
     * Builds the §4.3 msgpack `app_data` (`[name(bin8), stamp_cost, [SF_COMPRESSION]]`)
     * and attaches it to the identity so `Destination.announce` signs it as part
     * of the announce body.
     *
     * @param {string} displayName - Human-readable node name shown to peers.
     * @param {number|null} [stampCost=null] - Active stamp cost (1-254), or null
     *   to advertise stamping as disabled.
     * @returns {Promise<void>}
     */
    announce(displayName: string, stampCost?: number | null): Promise<void>;
    /**
     * Starts periodic re-announcement of the `lxmf.delivery` destination
     * (PROTOCOL-SPEC.md §9.7) so cached mesh paths stay fresh and peers can
     * reach you after transit-relay TTLs lapse.
     *
     * Sets the announce `app_data` from `displayName`/`stampCost` (so every
     * periodic announce advertises the same name), then delegates to
     * {@link Destination.startAnnouncing} on the delivery destination — which
     * fires the first announce immediately and repeats every `intervalMs`.
     *
     * This replaces the one-shot {@link announce} for the common "announce and
     * keep announcing" case. Call {@link stopAnnouncing} to halt the loop.
     *
     * @param {string} displayName - Human-readable node name shown to peers.
     * @param {Object} [options]
     * @param {number|null} [options.stampCost=null] - Active stamp cost (1-254),
     *   or null to advertise stamping as disabled.
     * @param {number} [options.intervalMs] - Override the default cadence
     *   (clamped to the §9.7 60 s floor).
     * @returns {Promise<void>}
     */
    startAnnouncing(displayName: string, options?: {
        stampCost?: number | null | undefined;
        intervalMs?: number | undefined;
    }): Promise<void>;
    /**
     * Stops the periodic delivery-destination re-announce loop started by
     * {@link startAnnouncing}. Safe to call when not running (no-op).
     */
    stopAnnouncing(): void;
    /**
     * Enables autopeering (matching the Python reference's lxmd autopeer): when
     * a `lxmf.propagation`
     * announce is heard whose advertised peering cost is ≤ `maxPeeringCost`, a
     * peering relationship is established automatically. Requires
     * {@link enablePropagation} (this node must itself be a propagation node to
     * peer).
     *
     * @param {number} [maxPeeringCost] Max advertised peering cost to auto-peer
     *   at (default {@link MAX_PEERING_COST}).
     * @param {object} [options]
     * @param {number} [options.maxPeers] Override the peer-table cap (default
     *   {@link MAX_PEERS}).
     * @param {number} [options.autopeerMaxDepth] Max announce hop count to
     *   auto-peer at (default {@link AUTOPEER_MAXDEPTH}).
     * @param {Uint8Array[]} [options.staticPeers] Peered destination hashes
     *   protected from rotation and culling (Python `static_peers`).
     */
    enableAutopeer(maxPeeringCost?: number, options?: {
        maxPeers?: number | undefined;
        autopeerMaxDepth?: number | undefined;
        staticPeers?: Uint8Array<ArrayBufferLike>[] | undefined;
    }): void;
    /**
     * Enables the propagation-node role (§5.3): creates the `lxmf.propagation`
     * destination, registers the `/get` message-download handler, and ingests
     * submitted messages received via link Resources.
     *
     * The node stores propagated messages addressed to *other* identities and
     * serves them to clients over `/get`; messages addressed to this router's
     * own delivery identity are locally delivered (decrypted + dispatched as a
     * `message` event). Returns the {@link PropagationNode} for direct access
     * (e.g. inspecting {@link PropagationNode.store}).
     *
     * Call {@link announcePropagationNode} afterwards to broadcast the node.
     *
     * @param {import("./propagation_node.js").PropagationNodeOptions} [options]
     * @returns {Promise<PropagationNode>}
     */
    enablePropagation(options?: import("./propagation_node.js").PropagationNodeOptions): Promise<PropagationNode>;
    /**
     * Announces the `lxmf.propagation` destination, advertising this node to the
     * network. Requires {@link enablePropagation} first.
     * @returns {Promise<void>}
     */
    announcePropagationNode(): Promise<void>;
    /**
     * Establishes (or updates) a peering relationship with another propagation
     * node (`LXMRouter.peer`). The peer's advertised limits and costs are read
     * from its app_data; messages this node stores are then offered to it on the
     * next {@link syncPeers}.
     *
     * @param {Uint8Array} destinationHash Peer's `lxmf.propagation` hash.
     * @param {Object} config
     * @param {number} config.stampCost Peer's propagation stamp cost.
     * @param {number} config.stampCostFlexibility Peer's stamp cost flexibility.
     * @param {number} config.peeringCost Peer's peering cost (≤ MAX_PEERING_COST).
     * @param {number|null} [config.perTransferLimitKb] Per-message transfer limit.
     * @param {number|null} [config.perSyncLimitKb] Per-sync cumulative limit.
     * @param {Map<number, Uint8Array>|null} [config.metadata] Node metadata map.
     * @returns {LXMPeer|null} the peer, or null if peering was rejected.
     */
    peer(destinationHash: Uint8Array, config: {
        stampCost: number;
        stampCostFlexibility: number;
        peeringCost: number;
        perTransferLimitKb?: number | null | undefined;
        perSyncLimitKb?: number | null | undefined;
        metadata?: Map<number, Uint8Array<ArrayBufferLike>> | null | undefined;
    }): LXMPeer | null;
    /**
     * Breaks a peering relationship (`LXMRouter.unpeer`).
     * @param {Uint8Array} destinationHash
     */
    unpeer(destinationHash: Uint8Array): void;
    /**
     * Runs one outbound sync pass against every peered node. Resolves when all
     * peers have completed (or postponed) their sync.
     *
     * Overlapping passes skip: drivers call this on an interval, and a pass can
     * legitimately outlive one interval (a slow transfer, a backlog of peers).
     * Running two passes concurrently would sync the same peer over two links
     * at once — the second pass is a no-op instead.
     * @returns {Promise<void>}
     */
    syncPeers(): Promise<void>;
    /**
     * Peer rotation (Python `LXMRouter.rotate_peers`): when the peer table is
     * at or over {@link maxPeers}, drop just enough of the least-useful peers
     * to restore {@link ROTATION_HEADROOM_PCT} headroom. Candidates are
     * non-static, IDLE peers: unreachable ones first, then peers that have
     * been offered messages but accepted none at a rate below
     * {@link ROTATION_AR_MAX}. Peers with nothing offered yet are spared, as
     * are static peers and peers still mid-sync.
     * @returns {number} count of peers dropped.
     */
    rotatePeers(): number;
    /**
     * Marks newly-stored messages as unhandled for every peered node so they will
     * be offered on the next {@link syncPeers} (`flush_peer_distribution_queue`).
     * @param {Uint8Array[]} storedIds
     * @private
     */
    private _distributeStored;
    /**
     * Sets the propagation node to submit messages to and sync from, by its
     * `lxmf.propagation` destination hash. The node's identity/app_data must be
     * learned from an announce before submit/sync can run.
     *
     * @param {Uint8Array} destinationHash
     */
    setOutboundPropagationNode(destinationHash: Uint8Array): void;
    /**
     * Establishes (and caches) a Link to the configured propagation node's
     * `lxmf.propagation` destination, waiting until it is ACTIVE.
     * @returns {Promise<import("@reticulum/core").Link>}
     * @private
     */
    private _ensurePropagationLink;
    /**
     * Submits a message to the configured propagation node for store-and-forward
     * delivery (LXMF.md §5.8 / LXMessage PROPAGATED).
     *
     * Packs the message into propagation form (`dest_hash ‖ E(src‖sig‖payload)`,
     * §5.3), appends a propagation stamp meeting the node's advertised cost, and
     * sends the `msgpack([time, [lxmf_data]])` container to the node as a Link
     * Resource. The node stores it until the recipient syncs.
     *
     * @param {Message} message
     * @param {import("@reticulum/core").Identity} senderIdentity
     * @param {{stampCost?: number}} [options] Override the stamp cost (defaults
     *   to the node's advertised cost, then {@link PROPAGATION_COST}).
     * @returns {Promise<{transientId: Uint8Array, stampCost: number}>}
     */
    submitToPropagationNode(message: Message, senderIdentity: import("@reticulum/core").Identity, options?: {
        stampCost?: number;
    }): Promise<{
        transientId: Uint8Array;
        stampCost: number;
    }>;
    /**
     * Awaits an outgoing Resource transfer reaching COMPLETE.
     *
     * `Resource.advertise()` only emits the RESOURCE_ADV; the receiver then
     * drives the transfer by sending RESOURCE_REQ, and the sender validates a
     * final RESOURCE_PRF. A caller that returns straight after `advertise()`
     * (as propagation submit and large DIRECT delivery previously did) reports
     * success before any message bytes have crossed the wire, so the message is
     * silently lost when the link is torn down or the process exits before the
     * receiver pulls the parts.
     *
     * Resolves once the transfer is COMPLETE. Rejects if the Resource fails, if
     * the carrier Link closes first, or if the wait exceeds
     * {@link RESOURCE_TRANSFER_TIMEOUT_MS} (the JS Resource has no sender-side
     * watchdog yet, so this bounds the wait on a dead link).
     *
     * @param {Resource} resource
     * @param {import("@reticulum/core").Link} link
     * @returns {Promise<void>}
     * @private
     */
    private _awaitOutgoingResource;
    /**
     * Packs a message into the propagation submit container
     * (`msgpack([time, [lxmf_data || stamp]])`) for a given stamp cost, without
     * touching the transport. Factored out of {@link submitToPropagationNode}
     * so the wire format is unit-testable.
     *
     * @param {Message} message
     * @param {import("@reticulum/core").Identity} senderIdentity
     * @param {number} stampCost
     * @returns {Promise<{container: Uint8Array, transientId: Uint8Array, stampCost: number}>}
     * @private
     */
    private _packForPropagationSubmit;
    /**
     * Whether a message with this message id has already been delivered to
     * local handlers, no matter which path it arrived on (matching the Python
     * reference, keyed by message hash).
     * @param {Uint8Array} messageId - SHA-256 of the signed part (§5.5).
     * @returns {boolean}
     */
    hasMessage(messageId: Uint8Array): boolean;
    /**
     * Records a message id as locally delivered (matching the Python
     * reference), evicting
     * the oldest entries past {@link DELIVERED_MESSAGE_CACHE_MAX}.
     * @param {string} messageIdHex
     * @private
     */
    private _rememberDelivered;
    /**
     * Records a transient id as locally processed (sync dedup, matching the
     * Python reference's locally_processed_transient_ids), lazily pruning
     * expired entries so the map stays bounded on long-running nodes even when
     * no driver calls {@link tickMaintenance}.
     * @param {string} tidHex
     * @private
     */
    private _rememberProcessedTransientId;
    /**
     * Drops processed-transient-id entries older than
     * {@link PROCESSED_TID_TTL_SECS} (the Python reference's
     * `MESSAGE_EXPIRY * 6` cleanup). Entries past the TTL can no longer
     * collide with a live message; without the sweep the dedup map grows
     * without bound over a node's lifetime.
     * @param {number} [now] Epoch seconds; defaults to now.
     * @returns {number} count of pruned entries.
     * @private
     */
    private _pruneProcessedTransientIds;
    /**
     * Periodic router maintenance (the Python reference's jobs-loop cleanup):
     * prunes aged entries from the processed-transient-id dedup map. A runner
     * calls this on its maintenance interval; the insert path also prunes
     * lazily, so calling this is an optimization, not a requirement.
     * @returns {{ processed: number }} count of pruned processed-id entries.
     */
    tickMaintenance(): {
        processed: number;
    };
    /**
     * Downloads messages addressed to `identity` from the configured propagation
     * node (LXMRouter.request_messages_from_propagation_node).
     *
     * Drives the `/get` exchange: list available `transient_id`s, request those
     * not already held, decrypt + dispatch each, then ack so the node purges
     * them. Resolves with counts of received / duplicate messages.
     *
     * @param {import("@reticulum/core").Identity} identity The recipient
     *   identity to identify as (so the node serves our messages).
     * @param {number} [maxMessages=ALL_MESSAGES] Cap on messages fetched.
     * @returns {Promise<{received: number, duplicates: number}>}
     */
    syncFromPropagationNode(identity: import("@reticulum/core").Identity, maxMessages?: number): Promise<{
        received: number;
        duplicates: number;
    }>;
    /**
     * Decrypts a synced `lxmf_data` (base form, stamp already stripped by the
     * node) addressed to this router's delivery destination and dispatches it as
     * a `message` event. Returns false if it is not for us, undecryptable, or a
     * duplicate of a message already delivered over another path.
     *
     * @param {Uint8Array} lxmfData
     * @returns {Promise<boolean>} whether the message was dispatched
     * @private
     */
    private _ingestPropagationData;
    /**
     * Throws when a `/get` response is a peer error code.
     * @param {any} response
     * @private
     */
    private _throwOnPeerError;
    /**
     * Sets up event listeners for both direct packets and incoming link requests.
     * @private
     */
    private _setupListeners;
    /**
     * Processes a raw LXMF message wire buffer.
     * @param {Uint8Array} wireData
     * @param {Uint8Array|null} linkId
     * @param {Uint8Array} [expectedDestHash]
     * @private
     */
    private _processIncomingMessage;
    /**
     * Dispatches a fully-received, signature-verified message to listeners as a
     * `message` event. When `senderIdentity` is provided the signature is
     * re-checked and a failure raises (cryptographic proof failed); when it is
     * `null` (e.g. a paper message whose sender we have not announced with yet)
     * the message is still delivered, mirroring Python's
     * `lxmf_delivery` SOURCE_UNKNOWN behaviour.
     *
     * Deduplicates by message id before dispatching (the Python reference's
     * has-message check): every delivery of the same wire message — over a
     * link, as an opportunistic packet, via a propagation-node sync, through the
     * embedded node's local delivery, or re-ingested from a paper URI — carries
     * the same id, so the second and later copies are dropped instead of
     * re-dispatched (which would re-run message handlers and duplicate replies).
     * Returns whether the message was dispatched; `false` means it was a
     * duplicate.
     *
     * @param {Message} message
     * @param {Uint8Array|null} linkId
     * @param {Identity} [senderIdentity] - optional pre-recalled sender identity.
     * @returns {Promise<boolean>}
     * @private
     */
    private _dispatchMessage;
    /**
     * Map key for a parked-message bucket: hex(link_id), or `"opportunistic"`
     * for linkless delivery.
     * @param {Uint8Array|null} linkId
     * @returns {string}
     * @private
     */
    private _pendingMessageKey;
    /**
     * Enforces {@link MAX_PARKED_MESSAGES} across every bucket, dropping the
     * oldest parked messages first (bucket insertion order, then order within
     * the bucket).
     * @private
     */
    private _capParkedMessages;
    /**
     * Call this when a new Identity is cached (e.g., in your IDENTIFY handler).
     * It checks if any parked messages are now ready for processing.
     *
     * Pass `null` to re-process an opportunistic (linkless) parked message.
     * @param {Uint8Array|null} linkId
     */
    processPendingMessages(linkId: Uint8Array | null): Promise<void>;
    /**
     * Re-processes every parked message whose sender identity may now be known
     * (typically called after a just-validated announce made a previously-
     * unknown identity available — first-contact opportunistic delivery).
     *
     * Each entry is fed back through {@link _processIncomingMessage}: if the
     * identity is still unknown it is re-parked (without re-requesting the
     * path, guarded by `alreadyParked`), otherwise it is verified and
     * dispatched. Safe and cheap to call when nothing is parked.
     *
     * @returns {Promise<void>}
     */
    processAllPendingMessages(): Promise<void>;
    /**
     * Ingests a paper message delivered as an `lxm://` URI (`LXMRouter.ingest_lxm_uri`).
     *
     * The URI body is base64-decoded into the paper payload, de-duplicated by its
     * `transient_id` (so re-ingesting the same QR/URI is a no-op), decrypted with
     * the local `lxmf.delivery` destination, and dispatched through the same
     * `message` event path as a network-delivered message. Paper messages always
     * disable stamp enforcement (`LXMRouter.lxmf_propagation` is_paper_message).
     *
     * The sender's signature is verified when their identity is already known
     * (recalled from a prior announce); otherwise the message is still delivered
     * with an unverified signature, exactly like the Python reference.
     *
     * @param {string} uri - The `lxm://` paper message URI.
     * @returns {Promise<Message|null>} The reconstructed message, or `null` when
     *   the URI is not addressed to this node (decryption fails) or was already
     *   ingested.
     */
    ingestUri(uri: string): Promise<Message | null>;
    /**
     * Serializes and sends an LXMF message.
     *
     * Delivery method mirrors the Python reference:
     *   - a provided `linkId` is reused (DIRECT over an existing link);
     *   - otherwise a DIRECT link to the recipient is established (and cached);
     *   - if no DIRECT link can be established, falls back to a single
     *     opportunistic packet.
     *
     * On a link this initiates, LINKIDENTIFY is sent once before the message DATA
     * (Python LXMF otherwise drops packets that arrive before identify), and the
     * link is wired to receive replies (backchannel).
     *
     * @param {Message} message
     * @param {Identity} senderIdentity
     * @param {Uint8Array|null} linkId
     * @returns {Promise<void>}
     */
    /**
     * Serializes and sends an LXMF message.
     *
     * Delivery method mirrors the Python reference with automated fallback:
     *   - a provided `linkId` is reused (DIRECT over an existing link);
     *   - otherwise a DIRECT link to the recipient is established (and cached);
     *   - if DIRECT link fails or cannot be established, escalates according to `fallback`
     *     ("opportunistic" -> "propagation" -> "none").
     *
     * On a link this initiates, LINKIDENTIFY is sent once before the message DATA
     * (Python LXMF otherwise drops packets that arrive before identify), and the
     * link is wired to receive replies (backchannel).
     *
     * @param {Message} message
     * @param {Identity} senderIdentity
     * @param {Uint8Array | {
     *   linkId?: Uint8Array | null,
     *   fallback?: "opportunistic" | "propagation" | "none",
     *   solicit?: boolean,
     *   timeoutMs?: number,
     * } | null} [optionsOrLinkId]
     * @returns {Promise<void>}
     */
    send(message: Message, senderIdentity: Identity, optionsOrLinkId?: Uint8Array | {
        linkId?: Uint8Array | null;
        fallback?: "opportunistic" | "propagation" | "none";
        solicit?: boolean;
        timeoutMs?: number;
    } | null): Promise<void>;
    /**
     * Transmits pre-serialized wireData over an existing active link, handling
     * identify, Resource switching for large bodies, and DATA packet sending.
     *
     * @param {Uint8Array} linkId
     * @param {Identity} senderIdentity
     * @param {Uint8Array} destinationHash
     * @param {Uint8Array} wireData
     * @param {number} [timeoutMs]
     * @returns {Promise<void>}
     * @private
     */
    private _sendOverLink;
    /**
     * Opportunistic fallback delivery: a single encrypted DATA packet addressed
     * directly to the recipient's lxmf.delivery destination (LXMF.md §5.1).
     *
     * The leading destination hash is stripped from the LXMF body — it is
     * conveyed by the outer Reticulum packet envelope and re-prepended by the
     * receiver (matching the Python reference). The remainder is encrypted
     * with the recipient's public key via Destination.send, exactly mirroring
     * the Python reference's opportunistic packet form.
     *
     * The send is **settled**, not fire-and-forget: the tracked packet receipt
     * is awaited, so the returned promise resolves only once the receiver's
     * PROOF arrives (Python's per-message delivery state) and **rejects** when
     * the proof wait times out — the mesh silently dropped the packet (stale
     * path, offline recipient, …). Without this, callers reported success at
     * framer-write time and never learned delivery was failing.
     *
     * Factored out of {@link send} so the opportunistic path stays reachable as a
     * fallback once DIRECT delivery became the default, and is unit-testable in
     * isolation.
     *
     * @param {Message} message
     * @param {Uint8Array} wireData - pre-serialized LXMF body (from
     *   `message.serialize`).
     * @param {{ solicit?: boolean, timeoutMs?: number }} [options]
     * @returns {Promise<void>}
     * @private
     */
    private _sendOpportunistic;
    /**
     * Requests a path to `destinationHash` and resolves once one is known (a
     * path-response announce was ingested), or after `timeoutMs` if no path
     * appears. Mirrors the Python reference's DIRECT delivery (path request +
     * wait): a link initiated with no known path
     * broadcasts its LINKREQUEST, which a multi-hop peer never receives.
     *
     * No-op (resolves `true` immediately) when a path is already known, or when
     * the transport lacks the path-discovery API (mock/test transports).
     *
     * @param {Uint8Array} destinationHash
     * @param {number} timeoutMs
     * @returns {Promise<boolean>} `true` if a path is known on return.
     * @private
     */
    private _requestAndAwaitPath;
    /**
     * Establishes (or reuses a cached) DIRECT delivery link to an `lxmf.delivery`
     * destination (the Python reference's direct links).
     *
     * DIRECT delivery is the default outbound method in the Python reference and
     * the channel mobile LXMF clients listen on for replies. Returns the link, or
     * `null` when the recipient's identity is unknown or the handshake fails /
     * times out — the caller should then fall back to opportunistic delivery.
     *
     * @param {Uint8Array} destinationHash
     * @param {{ solicit?: boolean, timeoutMs?: number }} [options]
     * @returns {Promise<import("@reticulum/core").Link|null>}
     * @private
     */
    private _establishDirectLink;
    /**
     * Attaches the inbound `data` and `resource` listeners that feed
     * link-delivered LXMF messages through {@link _processIncomingMessage}.
     *
     * Called for both inbound (accepted) links and outbound delivery links we
     * initiate: an outbound link becomes a backchannel once we have sent over it
     * (Python calls `delivery_link_established` on outbound direct links), so
     * replies arriving on it are dispatched rather than silently dropped.
     *
     * @param {import("@reticulum/core").Link} link
     * @private
     */
    private _attachLinkMessageListeners;
}
import { Identity } from "@reticulum/core";
import { Destination } from "@reticulum/core";
import { LXMPeer } from "./peer.js";
import { PropagationNode } from "./propagation_node.js";
import { Message } from "./message.js";
