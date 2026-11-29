/**
 * Record namespaces used by the core persistence layer (work doc #16).
 *
 *  - `identities` — learned peer identities (the transport's instance
 *    cache entries; the 4-element `[timestamp, packet_hash, public_key,
 *    app_data]` msgpack-array form of microReticulum's
 *    `Persistence::IdentityEntry`).
 *  - `ratchets` — per-destination ratchet rings (arrays of X25519 pubs).
 *  - `paths` — transport path-table entries (next-hop routes).
 *  - `stamps` — mined one-shot destination announce stamps (RNS 1.6.0;
 *    Python keeps the same records as files under `storage/stamps/*.dstamp`).
 */
export type StorageNamespace = string;
/**
 * Record namespaces used by the core persistence layer (work doc #16).
 *
 *  - `identities` — learned peer identities (the transport's instance
 *    cache entries; the 4-element `[timestamp, packet_hash, public_key,
 *    app_data]` msgpack-array form of microReticulum's
 *    `Persistence::IdentityEntry`).
 *  - `ratchets` — per-destination ratchet rings (arrays of X25519 pubs).
 *  - `paths` — transport path-table entries (next-hop routes).
 *  - `stamps` — mined one-shot destination announce stamps (RNS 1.6.0;
 *    Python keeps the same records as files under `storage/stamps/*.dstamp`).
 */
export namespace StorageNamespace {
    let IDENTITIES: string;
    let RATCHETS: string;
    let PATHS: string;
    let STAMPS: string;
}
/**
 * Reference in-memory `StorageAdapter`. Records are kept in nested Maps keyed
 * by `namespace → key`. Useful for tests, ephemeral nodes, and as the behaviour
 * spec for real backends.
 *
 * Reads return a fresh copy (matching file/IndexedDB backends, which never hand
 * out their internal buffer), so callers cannot corrupt the store by mutating a
 * returned value.
 */
export class MemoryStorageAdapter {
    /** @type {Map<string, Map<string, Uint8Array>>} */
    _stores: Map<string, Map<string, Uint8Array>>;
    /** @type {Uint8Array|null} */
    _key: Uint8Array | null;
    /** @type {Map<string, Uint8Array>} */
    _ownedRatchets: Map<string, Uint8Array>;
    /**
     * @param {string} namespace
     * @returns {Map<string, Uint8Array>}
     * @private
     */
    private _ns;
    loadKey(): Promise<Uint8Array<ArrayBuffer> | null>;
    /**
     * @param {Uint8Array} bytes
     * @returns {Promise<void>}
     */
    saveKey(bytes: Uint8Array): Promise<void>;
    /**
     * @param {string} destHashHex
     * @returns {Promise<Uint8Array|null>}
     */
    loadOwnedRatchets(destHashHex: string): Promise<Uint8Array | null>;
    /**
     * @param {string} destHashHex
     * @param {Uint8Array} bytes
     * @returns {Promise<void>}
     */
    saveOwnedRatchets(destHashHex: string, bytes: Uint8Array): Promise<void>;
    /**
     * @param {string} namespace
     * @param {string} key
     * @returns {Promise<Uint8Array|null>}
     */
    get(namespace: string, key: string): Promise<Uint8Array | null>;
    /**
     * @param {string} namespace
     * @param {string} key
     * @param {Uint8Array} value
     * @returns {Promise<void>}
     */
    set(namespace: string, key: string, value: Uint8Array): Promise<void>;
    /**
     * @param {string} namespace
     * @param {string} key
     * @returns {Promise<void>}
     */
    delete(namespace: string, key: string): Promise<void>;
    /**
     * @param {string} namespace
     * @returns {Promise<string[]>}
     */
    keys(namespace: string): Promise<string[]>;
}
/**
 * Platform-neutral async key/value persistence. Values are opaque bytes; the
 * core layer owns (de)serialization (msgpack).
 *
 * Backends:
 *  - {@link MemoryStorageAdapter} — in-memory, for tests and ephemeral nodes.
 *  - `FileStorageAdapter` (`@reticulum/node`) — one file per record on disk.
 *  - `IndexedDBStorageAdapter` (browser, user-supplied) — one object store per
 *    namespace.
 */
export type StorageAdapter = {
    /**
     * Loads the local
     * Identity's private-key blob (128 bytes), or null when absent.
     */
    loadKey: () => Promise<Uint8Array | null>;
    /**
     * Persists the local
     * Identity's private-key blob.
     */
    saveKey: (bytes: Uint8Array) => Promise<void>;
    /**
     *   Loads this node's own ratchet private-key ring for a destination (secret
     *   material — backends MUST store it with identity-key-grade, owner-only
     *   permissions), or null when absent.
     */
    loadOwnedRatchets: (destHashHex: string) => Promise<Uint8Array | null>;
    /**
     *   Persists this node's own ratchet private-key ring for a destination
     *   (secret material — owner-only permissions).
     */
    saveOwnedRatchets: (destHashHex: string, bytes: Uint8Array) => Promise<void>;
    /**
     *   Reads one record, or null when absent.
     */
    get: (namespace: string, key: string) => Promise<Uint8Array | null>;
    /**
     *   Writes (overwrites) one record.
     */
    set: (namespace: string, key: string, value: Uint8Array) => Promise<void>;
    /**
     *   Removes one record. No-op when the record is absent.
     */
    delete: (namespace: string, key: string) => Promise<void>;
    /**
     * Lists the record
     * keys present in a namespace.
     */
    keys: (namespace: string) => Promise<string[]>;
};
