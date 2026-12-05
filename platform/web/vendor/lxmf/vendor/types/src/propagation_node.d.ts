/**
 * @typedef {Object} PropagationNodeOptions
 * @property {number} [stampCost] Required propagation stamp cost.
 * @property {number} [stampCostFlexibility] Stamp cost flexibility.
 * @property {number} [perTransferLimitKb] Per-transfer limit (KB) advertised.
 * @property {number} [perSyncLimitKb] Per-sync limit (KB) advertised.
 * @property {number} [peeringCost] Peering cost advertised.
 * @property {string|null} [name] Operator node name (announce metadata).
 * @property {boolean} [nodeState] Whether this node is actively serving.
 * @property {number|null} [storageLimitBytes] Stored-message byte cap; when
 *   set, the highest-weight entries are evicted to stay under it.
 *   `null` = unlimited.
 * @property {number|null} [messageTtlSecs] Stored-message age TTL; entries
 *   older than this are pruned by {@link PropagationNode#tickMaintenance}.
 *   `null` = no age TTL (default; the Python reference relies on the byte cap).
 * @property {import("./message_store.js").MessageStore} [store] Pre-built store
 *   to adopt (e.g. loaded from disk by a runner) instead of a fresh one.
 * @property {(identity: import("@reticulum/core").Identity) => boolean} [identityAllowed]
 *   Access control; defaults to allow all (open node).
 * @property {() => Uint8Array} [getLocalIdentityHash]
 *   Returns this node's own 16-byte identity hash, used to build the peering_id
 *   for `/offer` peering-key validation.
 * @property {(destinationHash: Uint8Array) => (import("@reticulum/core").Destination|null)} [getDeliveryDestination]
 *   Resolves a recipient hash to the local inbound `lxmf.delivery` destination,
 *   for local delivery of messages addressed to this node's own identities.
 *   Returns null when the recipient is not local.
 * @property {(message: Message, transientId: Uint8Array) => void|Promise<void>} [onLocalDelivery]
 * @property {number} [maxInboundSyncs=3] Cap on concurrent inbound peer-sync
 *   transfers; `/offer` replies `ERROR_THROTTLED` beyond it (Python
 *   `MAX_INBOUND_SYNCS`).
 * @property {number} [stampThrottleSecs=180] Throttle window for peers whose
 *   batches contained invalid stamps, and the postponement the
 *   `ERROR_THROTTLED` reply asks of the peer (Python `PN_STAMP_THROTTLE`).
 * @property {boolean} [sequentialValidation=true] Only one stamp batch may
 *   validate at a time; offers arriving during a validation are refused with
 *   `ERROR_THROTTLED` (Python `propagation_sequential_validation`).
 * @property {Uint8Array[]} [staticPeerHashes] Peered node destination hashes
 *   that bypass the validation and inbound-sync gates (Python
 *   `static_peers` + `static_peers_bypass_sequential`).
 * @property {(candidate: { transientId: Uint8Array, destinationHash: Uint8Array, size: number, stampValue: number }) => boolean|Promise<boolean>} [ingestFilter]
 *   Application hook deciding whether a **mirrored** propagation blob — one
 *   received via a peer-sync transfer — is stored for its recipient. Called
 *   only for offer-born peer-sync copies, never for direct submissions to
 *   this node: for those this node is the origin custodian and the only
 *   copy, so dropping would silently destroy the sender's message. Return
 *   `false` to drop the mirror. Dropped blobs are dedup-recorded, so peers'
 *   later offers of the same transient_id are declined instead of re-pulled;
 *   a policy change does not backfill previously dropped messages unless the
 *   application clears {@link PropagationNode.locallyProcessed} entries.
 *   Note the deployment trade-off: a node that drops mirrors is a personal
 *   store-and-forward node, not a mesh transit — peers relying on it as
 *   their only propagation node will not see mirrored third-party traffic.
 *   Invoked when a propagated message addressed to a local identity decrypts.
 * @property {(storedIds: Uint8Array[]) => void} [onStored]
 *   Invoked with the transient_ids newly stored by {@link ingestBlobs}. The
 *   owning router uses this to queue the messages for distribution to peered
 *   propagation nodes (`flush_peer_distribution_queue`), so the peer-mesh sync
 *   offers them on its next pass. Wiring it here (rather than at each call
 *   site) guarantees that every ingest path — link Resources, in-process
 *   embedded-node submits, paper-message ingestion — distributes identically.
 */
/**
 * Server-side propagation logic. Owns the {@link MessageStore} and implements
 * the `/get` request-response exchange and the ingestion of submitted blobs.
 */
export class PropagationNode {
    /**
     * @param {PropagationNodeOptions} [options]
     */
    constructor(options?: PropagationNodeOptions);
    /** @type {MessageStore} */
    store: MessageStore;
    stampCost: number;
    stampCostFlexibility: number;
    perTransferLimitKb: number;
    perSyncLimitKb: number;
    peeringCost: number;
    /**
     * Cap on concurrent inbound peer-sync transfers (Python
     * `MAX_INBOUND_SYNCS`, lxmd default 3). Offers arriving while this many
     * sync transfers are in flight are refused with `ERROR_THROTTLED`;
     * the throttled peer postpones its next sync by `stampThrottleSecs`.
     * @type {number}
     */
    maxInboundSyncs: number;
    /**
     * Throttle window (seconds) applied to peers whose transferred batches
     * contained invalid stamps, and the postponement the `ERROR_THROTTLED`
     * reply asks of the peer (Python `PN_STAMP_THROTTLE`).
     * @type {number}
     */
    stampThrottleSecs: number;
    /**
     * Whether only one stamp batch may validate at a time — offers arriving
     * during a validation are refused with `ERROR_THROTTLED` (Python
     * `propagation_sequential_validation`, lxmd default on). Static peers
     * listed in `staticPeerHashes` bypass the gates.
     * @type {boolean}
     */
    sequentialValidation: boolean;
    /**
     * Peered node destination hashes (hex) that bypass the sequential
     * validation and inbound-sync gates (Python `static_peers` +
     * `static_peers_bypass_sequential`).
     * @type {Set<string>}
     */
    staticPeerHashes: Set<string>;
    /**
     * Application hook deciding which non-local blobs to store (see
     * {@link PropagationNodeOptions.ingestFilter}). `null` stores everything
     * (the Python reference's behavior).
     * @type {((candidate: { transientId: Uint8Array, destinationHash: Uint8Array, size: number, stampValue: number }) => boolean|Promise<boolean>)|null}
     */
    ingestFilter: ((candidate: {
        transientId: Uint8Array;
        destinationHash: Uint8Array;
        size: number;
        stampValue: number;
    }) => boolean | Promise<boolean>) | null;
    /** hex(identityHash) → throttle-until epoch seconds (invalid-stamp bans). */
    throttledPeers: Map<any, any>;
    /** hex(resource hash) → in-flight inbound peer-sync transfers. */
    inboundSyncs: Map<any, any>;
    /** Number of stamp batches currently validating. */
    validatingCount: number;
    name: string | null;
    nodeState: boolean;
    identityAllowed: (identity: import("@reticulum/core").Identity) => boolean;
    getDeliveryDestination: (destinationHash: Uint8Array) => (import("@reticulum/core").Destination | null);
    onLocalDelivery: (message: Message, transientId: Uint8Array) => void | Promise<void>;
    onStored: (storedIds: Uint8Array[]) => void;
    getLocalIdentityHash: () => Uint8Array;
    /**
     * hex(transientId) already processed (dedup) → epoch seconds. TTL-pruned
     * (see {@link tickMaintenance}) so the set cannot grow without bound on
     * long-running nodes.
     * @type {Map<string, number>}
     */
    locallyProcessed: Map<string, number>;
    /** hex(transientId) delivered to a local identity → epoch seconds. */
    locallyDelivered: Map<any, any>;
    /** Epoch seconds of the last dedup-cache prune (0 = due immediately). */
    _lastDedupPrune: number;
    /** Minimum accepted stamp value = max(0, cost − flexibility). */
    minAcceptedCost(): number;
    /**
     * Marks an inbound peer-sync transfer as in flight (Python
     * `propagation_resources_transferring`). The owning router calls this when
     * a transfer born of an accepted offer begins, and {@link endInboundSync}
     * when it concludes. While {@link maxInboundSyncs} transfers are in
     * flight, `/offer` replies `ERROR_THROTTLED`.
     * @param {string} key hex(resource hash)
     * @returns {void}
     */
    beginInboundSync(key: string): void;
    /**
     * Marks an inbound peer-sync transfer concluded.
     * @param {string} key hex(resource hash)
     * @returns {void}
     */
    endInboundSync(key: string): void;
    /**
     * Throttles a peer identity for {@link stampThrottleSecs} — used when a
     * transferred batch contained invalid stamps (Python `throttled_peers`).
     * @param {string} remoteHex hex(identityHash) of the offender
     * @returns {void}
     */
    throttlePeer(remoteHex: string): void;
    /**
     * Builds the `lxmf.propagation` announce app_data advertising this node's
     * limits and costs (LXMRouter.get_propagation_node_app_data).
     *
     * @param {number} [timebase] Unix seconds; defaults to now.
     * @returns {Uint8Array}
     */
    buildAnnounceAppData(timebase?: number): Uint8Array;
    /**
     * Periodic maintenance — prunes aged entries (when `messageTtlSecs` is set),
     * re-runs capacity eviction, and TTL-prunes the dedup caches. A runner
     * calls this hourly (the Python reference runs the same cull from its job
     * loop).
     *
     * @returns {{ aged: number, dedupPruned: number }}
     */
    tickMaintenance(): {
        aged: number;
        dedupPruned: number;
    };
    /**
     * Drops dedup-cache (locally processed / delivered) entries older than
     * {@link PROCESSED_TID_TTL_SECS} (the Python reference's `MESSAGE_EXPIRY *
     * 6` cleanup). Called from {@link tickMaintenance} and lazily from
     * {@link ingestBlobs}, so the caches stay bounded even without a driver.
     *
     * @param {number} [now] Epoch seconds; defaults to now.
     * @returns {number} count of pruned entries.
     */
    _pruneDedupCaches(now?: number): number;
    /**
     * Ingests a list of propagation blobs received in a submit/sync Resource
     * container (LXMRouter.propagation_resource_concluded → lxmf_propagation).
     *
     * Each blob is `lxmf_data || stamp`. Stamps are validated against the node's
     * minimum cost; survivors are deduplicated, then either locally delivered
     * (if addressed to one of this node's identities) or stored. Returns the
     * count of newly stored entries and the count of locally delivered entries.
     *
     * @param {Uint8Array[]} transientList
     * @returns {Promise<{stored: number, delivered: number, rejected: number, storedIds: Uint8Array[]}>}
     */
    /**
     * Ingests a list of propagation blobs received in a submit/sync Resource
     * container (LXMRouter.propagation_resource_concluded → lxmf_propagation).
     *
     * @param {Uint8Array[]} transientList
     * @param {object} [options]
     * @param {"peer-sync"|"submission"} [options.origin="submission"] Where the
     *   blobs came from: `"peer-sync"` for offer-born peer-sync transfers
     *   (mirrored copies — subject to {@link PropagationNodeOptions.ingestFilter}),
     *   `"submission"` for direct submissions to this node (always kept — this
     *   node is their origin custodian, and the only copy).
     * @returns {Promise<{stored: number, delivered: number, rejected: number, dropped: number, storedIds: Uint8Array[]}>}
     */
    ingestBlobs(transientList: Uint8Array[], { origin }?: {
        origin?: "peer-sync" | "submission" | undefined;
    }): Promise<{
        stored: number;
        delivered: number;
        rejected: number;
        dropped: number;
        storedIds: Uint8Array[];
    }>;
    /**
     * The body of {@link ingestBlobs}, run under the sequential-validation
     * counter.
     * @param {Uint8Array[]} transientList
     * @param {"peer-sync"|"submission"} origin
     * @returns {Promise<{stored: number, delivered: number, rejected: number, dropped: number, storedIds: Uint8Array[]}>}
     * @private
     */
    private _ingestBlobsInner;
    /**
     * Handles a `/get` REQUEST (LXMRouter.message_get_request).
     *
     * `data` is the decoded `[want, have]` or `[want, have, transferLimitKb]`:
     *   - `[null, null]` → list of available transient_ids for the requester.
     *   - `[wants[], haves[]]` → purge haves, return base lxmf_data for wants.
     *   - `[null, haves[]]` → purge-ack only (returns []).
     *
     * Returns a value to be msgpack-encoded as the response: an array of
     * transient_ids, an array of lxmf_data blobs, or a peer error code.
     *
     * @param {import("@reticulum/core").Identity|null} remoteIdentity
     * @param {any} data
     * @returns {Promise<Uint8Array[]|number>}
     */
    handleGetRequest(remoteIdentity: import("@reticulum/core").Identity | null, data: any): Promise<Uint8Array[] | number>;
    /**
     * Builds the `responseGenerator` for `registerRequestHandler("/get", …)`.
     * Adapts the Link handler signature to {@link handleGetRequest}.
     *
     * @returns {(path: string, data: any, requestId: Uint8Array, remoteIdentity: import("@reticulum/core").Identity|null, requestedAt: number) => Promise<Uint8Array[]|number>}
     */
    getRequestHandler(): (path: string, data: any, requestId: Uint8Array, remoteIdentity: import("@reticulum/core").Identity | null, requestedAt: number) => Promise<Uint8Array[] | number>;
    /**
     * Handles a `/offer` REQUEST from a peering propagation node
     * (`LXMRouter.offer_request`).
     *
     * `data` is `[peering_key, [transient_id, …]]`. The peering key is validated
     * against `peering_id = receivingIdentityHash ‖ offeringIdentityHash` at this
     * node's own peering cost. The node then reports which offered messages it
     * does not yet have:
     *   - `false`  → it already has every offered message.
     *   - `true`   → it wants every offered message.
     *   - `[ids]`  → it wants exactly that subset.
     *
     * @param {import("@reticulum/core").Identity|null} remoteIdentity
     * @param {any} data
     * @returns {Promise<boolean|Uint8Array[]|number>} the offer response, or a
     *   peer-error code.
     */
    handleOfferRequest(remoteIdentity: import("@reticulum/core").Identity | null, data: any, link?: null): Promise<boolean | Uint8Array[] | number>;
    /**
     * Builds the `responseGenerator` for `registerRequestHandler("/offer", …)`.
     * @returns {function(string, any, Uint8Array, import("@reticulum/core").Identity|null, number, import("@reticulum/core").Link): Promise<boolean|Uint8Array[]|number>} The §11 response generator.
     */
    getOfferRequestHandler(): (arg0: string, arg1: any, arg2: Uint8Array, arg3: import("@reticulum/core").Identity | null, arg4: number, arg5: import("@reticulum/core").Link) => Promise<boolean | Uint8Array[] | number>;
}
export type PropagationNodeOptions = {
    /**
     * Required propagation stamp cost.
     */
    stampCost?: number | undefined;
    /**
     * Stamp cost flexibility.
     */
    stampCostFlexibility?: number | undefined;
    /**
     * Per-transfer limit (KB) advertised.
     */
    perTransferLimitKb?: number | undefined;
    /**
     * Per-sync limit (KB) advertised.
     */
    perSyncLimitKb?: number | undefined;
    /**
     * Peering cost advertised.
     */
    peeringCost?: number | undefined;
    /**
     * Operator node name (announce metadata).
     */
    name?: string | null | undefined;
    /**
     * Whether this node is actively serving.
     */
    nodeState?: boolean | undefined;
    /**
     * Stored-message byte cap; when
     * set, the highest-weight entries are evicted to stay under it.
     * `null` = unlimited.
     */
    storageLimitBytes?: number | null | undefined;
    /**
     * Stored-message age TTL; entries
     * older than this are pruned by {@link PropagationNode#tickMaintenance}.
     * `null` = no age TTL (default; the Python reference relies on the byte cap).
     */
    messageTtlSecs?: number | null | undefined;
    /**
     * Pre-built store
     * to adopt (e.g. loaded from disk by a runner) instead of a fresh one.
     */
    store?: MessageStore | undefined;
    /**
     * Access control; defaults to allow all (open node).
     */
    identityAllowed?: ((identity: import("@reticulum/core").Identity) => boolean) | undefined;
    /**
     * Returns this node's own 16-byte identity hash, used to build the peering_id
     * for `/offer` peering-key validation.
     */
    getLocalIdentityHash?: (() => Uint8Array) | undefined;
    /**
     * Resolves a recipient hash to the local inbound `lxmf.delivery` destination,
     * for local delivery of messages addressed to this node's own identities.
     * Returns null when the recipient is not local.
     */
    getDeliveryDestination?: ((destinationHash: Uint8Array) => (import("@reticulum/core").Destination | null)) | undefined;
    onLocalDelivery?: ((message: Message, transientId: Uint8Array) => void | Promise<void>) | undefined;
    /**
     * Cap on concurrent inbound peer-sync
     * transfers; `/offer` replies `ERROR_THROTTLED` beyond it (Python
     * `MAX_INBOUND_SYNCS`).
     */
    maxInboundSyncs?: number | undefined;
    /**
     * Throttle window for peers whose
     * batches contained invalid stamps, and the postponement the
     * `ERROR_THROTTLED` reply asks of the peer (Python `PN_STAMP_THROTTLE`).
     */
    stampThrottleSecs?: number | undefined;
    /**
     * Only one stamp batch may
     * validate at a time; offers arriving during a validation are refused with
     * `ERROR_THROTTLED` (Python `propagation_sequential_validation`).
     */
    sequentialValidation?: boolean | undefined;
    /**
     * Peered node destination hashes
     * that bypass the validation and inbound-sync gates (Python
     * `static_peers` + `static_peers_bypass_sequential`).
     */
    staticPeerHashes?: Uint8Array<ArrayBufferLike>[] | undefined;
    /**
     * Application hook deciding whether a **mirrored** propagation blob — one
     * received via a peer-sync transfer — is stored for its recipient. Called
     * only for offer-born peer-sync copies, never for direct submissions to
     * this node: for those this node is the origin custodian and the only
     * copy, so dropping would silently destroy the sender's message. Return
     * `false` to drop the mirror. Dropped blobs are dedup-recorded, so peers'
     * later offers of the same transient_id are declined instead of re-pulled;
     * a policy change does not backfill previously dropped messages unless the
     * application clears {@link PropagationNode.locallyProcessed} entries.
     * Note the deployment trade-off: a node that drops mirrors is a personal
     * store-and-forward node, not a mesh transit — peers relying on it as
     * their only propagation node will not see mirrored third-party traffic.
     * Invoked when a propagated message addressed to a local identity decrypts.
     */
    ingestFilter?: ((candidate: {
        transientId: Uint8Array;
        destinationHash: Uint8Array;
        size: number;
        stampValue: number;
    }) => boolean | Promise<boolean>) | undefined;
    /**
     * Invoked with the transient_ids newly stored by {@link ingestBlobs}. The
     * owning router uses this to queue the messages for distribution to peered
     * propagation nodes (`flush_peer_distribution_queue`), so the peer-mesh sync
     * offers them on its next pass. Wiring it here (rather than at each call
     * site) guarantees that every ingest path — link Resources, in-process
     * embedded-node submits, paper-message ingestion — distributes identically.
     */
    onStored?: ((storedIds: Uint8Array[]) => void) | undefined;
};
import { MessageStore } from "./message_store.js";
import { Message } from "./message.js";
