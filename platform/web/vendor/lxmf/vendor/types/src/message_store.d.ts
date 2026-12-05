/**
 * @module @reticulum/lxmf/src/message_store.js
 * @description In-memory store for propagated LXMF messages on a propagation
 *   node (the Python reference's propagation store).
 *
 * Entries are keyed by `transient_id = SHA-256(lxmf_data)` and serve the
 * client `/get` exchange: list available
 * transient_ids for a recipient, fetch their base `lxmf_data`, and purge
 * acknowledged ones. All ownership checks (a client may only touch messages
 * addressed to it) mirror the Python reference's per-recipient filter.
 */
/**
 * Options for {@link MessageStore}.
 *
 * @typedef {Object} MessageStoreOptions
 * @property {number|null} [storageLimitBytes] Byte cap; when set, the
 *   highest-weight entries are evicted after an add to stay under it.
 *   `null` = unlimited.
 * @property {number|null} [messageTtlSecs] Age TTL; entries older than this are
 *   pruned by {@link MessageStore#prune}. `null` = no age TTL (default; the
 *   Python reference relies on the byte cap alone).
 */
/**
 * In-memory store for propagated LXMF messages on a propagation node, keyed by
 * `transient_id = SHA-256(lxmf_data)`. Serves the client `/get` exchange
 * (list/fetch/purge-acknowledged) and enforces a byte cap plus an optional age
 * TTL (mirrors `LXMRouter.propagation_entries` / `clean_messages`).
 */
export class MessageStore {
    /**
     * @param {MessageStoreOptions} [options]
     */
    constructor({ storageLimitBytes, messageTtlSecs }?: MessageStoreOptions);
    /** @type {Map<string, PropagationEntry>} keyed by hex(transientId). */
    _entries: Map<string, PropagationEntry>;
    /** @type {number|null} */
    storageLimitBytes: number | null;
    /** @type {number|null} */
    messageTtlSecs: number | null;
    /** Running total of stored bytes (sum of `entry.size`). */
    _totalBytes: number;
    /** @returns {number} number of stored messages. */
    get size(): number;
    /** @returns {number} total stored bytes. */
    get totalBytes(): number;
    /**
     * @param {Uint8Array} transientId
     * @returns {boolean}
     */
    has(transientId: Uint8Array): boolean;
    /**
     * @param {Uint8Array} transientId
     * @returns {PropagationEntry|null}
     */
    get(transientId: Uint8Array): PropagationEntry | null;
    /**
     * Adds an entry; no-op (returns false) if the transient_id is already known.
     *
     * @param {PropagationEntry} entry
     * @returns {boolean} true if inserted, false on duplicate.
     */
    add(entry: PropagationEntry): boolean;
    /**
     * Removes an entry unconditionally.
     *
     * @param {Uint8Array} transientId
     * @returns {boolean} true if an entry was removed.
     */
    remove(transientId: Uint8Array): boolean;
    /**
     * Removes an entry only if it is owned by `ownerHash` (a client may only
     * purge messages addressed to itself).
     *
     * @param {Uint8Array} transientId
     * @param {Uint8Array} ownerHash
     * @returns {boolean}
     */
    removeForDestination(transientId: Uint8Array, ownerHash: Uint8Array): boolean;
    /**
     * Evicts the highest-weight entries until `totalBytes ≤ storageLimitBytes`
     * (weight descending, matching the Python reference). No-op when no cap.
     * @private
     */
    private _enforceCapacity;
    /**
     * Periodic maintenance — prunes entries older than `messageTtlSecs` (when set)
     * and re-runs capacity enforcement. A runner calls this hourly (the Python
     * reference runs the same cull from its job loop).
     *
     * @returns {{ aged: number }} counts of pruned entries.
     */
    prune(): {
        aged: number;
    };
    /**
     * Lists transient_ids addressed to `destinationHash`, sorted by stored size
     * ascending (matches `message_get_request`'s size-ascending list order).
     *
     * @param {Uint8Array} destinationHash
     * @returns {Uint8Array[]}
     */
    transientIdsForDestination(destinationHash: Uint8Array): Uint8Array[];
    /**
     * Returns the base `lxmf_data` (stamp stripped) for serving, but only if the
     * entry exists and is owned by `ownerHash`.
     *
     * @param {Uint8Array} transientId
     * @param {Uint8Array} ownerHash
     * @returns {Uint8Array|null}
     */
    serveDataForDestination(transientId: Uint8Array, ownerHash: Uint8Array): Uint8Array | null;
    /**
     * Marks a message as still needed by `peerHash` (unhandled for that peer).
     * Used when a new message is ingested and must be distributed to peers.
     *
     * @param {Uint8Array} transientId
     * @param {Uint8Array} peerHash
     * @returns {boolean}
     */
    markUnhandledForPeer(transientId: Uint8Array, peerHash: Uint8Array): boolean;
    /**
     * Marks a message as already held by `peerHash` (handled), removing it from
     * the peer's unhandled set (`LXMPeer.add_handled_message`).
     *
     * @param {Uint8Array} transientId
     * @param {Uint8Array} peerHash
     * @returns {boolean}
     */
    markHandledForPeer(transientId: Uint8Array, peerHash: Uint8Array): boolean;
    /**
     * Marks every stored message as still needed by `peerHash` (unhandled for
     * that peer). Used as a retroactive catch-up when a peering relationship is
     * established with a node that may not hold our existing backlog: over-
     * offering is safe because the peer only requests the subset it lacks via
     * `/offer` (`LXMRouter.peer` has no backlog enqueue, but restarted Python
     * nodes likewise re-converge from their persisted per-peer sync state).
     *
     * @param {Uint8Array} peerHash
     * @returns {number} number of entries marked unhandled.
     */
    markAllUnhandledForPeer(peerHash: Uint8Array): number;
    /**
     * Lists the unhandled messages for a peer, as
     * `{ transientId, weight, size, entry }` sorted by weight ascending
     * (`LXMPeer.sync` offer ordering). Entries whose stamp value is below
     * `minAcceptedCost` are excluded.
     *
     * @param {Uint8Array} peerHash
     * @param {number} [minAcceptedCost]
     * @returns {{transientId: Uint8Array, weight: number, size: number, entry: PropagationEntry}[]}
     */
    unhandledEntriesForPeer(peerHash: Uint8Array, minAcceptedCost?: number): {
        transientId: Uint8Array;
        weight: number;
        size: number;
        entry: PropagationEntry;
    }[];
    /**
     * Exports all entries as serializable records (Sets → arrays) for the
     * `@reticulum/node` FS adapter. The hex-keyed Sets are kept as arrays so the
     * payload round-trips through msgpack cleanly.
     *
     * @returns {Array<{ transientId: Uint8Array, destinationHash: Uint8Array, lxmfData: Uint8Array, stampData: Uint8Array, received: number, stampValue: number, size: number, handledPeers: string[], unhandledPeers: string[] }>}
     */
    exportRecords(): Array<{
        transientId: Uint8Array;
        destinationHash: Uint8Array;
        lxmfData: Uint8Array;
        stampData: Uint8Array;
        received: number;
        stampValue: number;
        size: number;
        handledPeers: string[];
        unhandledPeers: string[];
    }>;
    /**
     * Replaces the store with the given records (arrays → Sets). Used on load.
     * Re-computes `totalBytes`. Does NOT re-run capacity eviction (the caller
     * should call {@link prune} afterwards if limits may have changed).
     *
     * @param {Array<{ transientId: Uint8Array, destinationHash: Uint8Array, lxmfData: Uint8Array, stampData: Uint8Array, received: number, stampValue: number, size: number, handledPeers: string[], unhandledPeers: string[] }>} records
     */
    importRecords(records: Array<{
        transientId: Uint8Array;
        destinationHash: Uint8Array;
        lxmfData: Uint8Array;
        stampData: Uint8Array;
        received: number;
        stampValue: number;
        size: number;
        handledPeers: string[];
        unhandledPeers: string[];
    }>): void;
}
/**
 * A stored propagated message.
 */
export type PropagationEntry = {
    /**
     * SHA-256(lxmfData) — the dedup/store key.
     */
    transientId: Uint8Array;
    /**
     * Recipient `lxmf.delivery` hash (16B).
     */
    destinationHash: Uint8Array;
    /**
     * Base propagation form (stamp stripped).
     */
    lxmfData: Uint8Array;
    /**
     * The trailing 32-byte stamp, preserved.
     */
    stampData: Uint8Array;
    /**
     * Unix seconds when stored.
     */
    received: number;
    /**
     * Stamp proof-of-work value.
     */
    stampValue: number;
    /**
     * Stored byte size (lxmfData + stamp).
     */
    size: number;
    /**
     * hex peer hashes that already hold this message.
     */
    handledPeers: Set<string>;
    /**
     * hex peer hashes still needing this message.
     */
    unhandledPeers: Set<string>;
};
/**
 * Options for {@link MessageStore}.
 */
export type MessageStoreOptions = {
    /**
     * Byte cap; when set, the
     * highest-weight entries are evicted after an add to stay under it.
     * `null` = unlimited.
     */
    storageLimitBytes?: number | null | undefined;
    /**
     * Age TTL; entries older than this are
     * pruned by {@link MessageStore#prune}. `null` = no age TTL (default; the
     * Python reference relies on the byte cap alone).
     */
    messageTtlSecs?: number | null | undefined;
};
