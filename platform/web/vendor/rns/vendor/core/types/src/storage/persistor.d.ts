/**
 * A parsed announce, sufficient to persist a peer out-of-band.
 *
 * Accepts a transport `announce` event's `detail` object directly (the shape
 * dispatched by `TransportCore._handleAnnounce`).
 *
 * @typedef {Object} StorableAnnounce
 * @property {Uint8Array} [destinationHash] Destination hash; overrides the
 *   positional argument to {@link Persistor#store} when present.
 * @property {Identity} identity Identity carrying the public key to persist.
 * @property {Uint8Array|null} [appData] App-specific metadata from the announce.
 * @property {Uint8Array|null} [ratchet] 32-byte ratchet X25519 pub, if present.
 * @property {Uint8Array} [packetHash] Announce packet hash; derived from
 *   `packet` when absent, else the public-key hash.
 * @property {{ getHash(): Promise<Uint8Array> }} [packet] The announce Packet.
 */
/**
 * @typedef {Object} PersistorOptions
 * @property {import("./storage.js").StorageAdapter|null} [adapter] Backend, or
 *   null to disable persistence (all methods become no-ops).
 * @property {Map<string, import("../core/destination.js").KnownDestination>} [knownDestinations] The
 *   transport instance's identity cache map. Must be the same map the owning
 *   `TransportCore` uses (`rns.transport.caches.knownDestinations`) so the
 *   Persistor observes what the transport writes (work doc #37).
 * @property {Map<string, {ratchet: Uint8Array, received: number}>} [knownRatchets] The
 *   transport instance's ratchet cache map (same aliasing requirement).
 * @property {{ routes: Map<string, any> }} [routingTable] Transport path table;
 *   its `routes` map is read/written directly.
 * @property {number} [debounceMs] Coalesce window for writes triggered by
 *   {@link Persistor#markContacted}. Defaults to 3000; `<= 0` disables
 *   auto-flush (the caller drives {@link Persistor#flush}).
 */
/**
 * Coordinates selective persistence of learned peers, ratchet rings and path
 * entries across restarts.
 */
export class Persistor {
    /**
     * @param {PersistorOptions} [options]
     */
    constructor({ adapter, knownDestinations, knownRatchets, routingTable, debounceMs, }?: PersistorOptions);
    adapter: import("./storage.js").StorageAdapter | null;
    knownDestinations: Map<string, import("../core/destination.js").KnownDestination>;
    knownRatchets: Map<string, {
        ratchet: Uint8Array;
        received: number;
    }>;
    routingTable: {
        routes: Map<string, any>;
    } | null;
    debounceMs: number;
    /**
     * Hex destination hashes slated for persistence — communicated-with OR
     * explicitly favorited.
     * @type {Set<string>}
     */
    persistedDestinations: Set<string>;
    /** @type {ReturnType<typeof setTimeout> | null} */
    _flushTimer: ReturnType<typeof setTimeout> | null;
    /** @type {Promise<void> | null} */
    loadPromise: Promise<void> | null;
    /** @type {boolean} */
    loaded: boolean;
    /**
     * Returns the adapter only when it implements the full KV interface (#16),
     * else null. Used to narrow `this.adapter` (which may be null or a
     * legacy identity-only adapter) for the type checker.
     * @returns {import("./storage.js").StorageAdapter|null}
     * @private
     */
    private _kvAdapter;
    /** True when a backend exposing the KV interface is configured. */
    get enabled(): boolean;
    /**
     * Coerces a destination hash (bytes or hex) to its hex string key.
     * @param {Uint8Array|string} destinationHash
     * @returns {string}
     * @private
     */
    private _hex;
    /**
     * Marks a destination as communicated-with and schedules a debounced flush.
     * Called by the transport layer at real send/receive points.
     * @param {Uint8Array|string} destinationHash
     * @returns {void}
     */
    markContacted(destinationHash: Uint8Array | string): void;
    /**
     * Explicitly persists a destination (e.g. a favorited contact), regardless of
     * whether we have communicated with it.
     *
     * If the destination has already been learned from a heard announce, its
     * current identity/ratchet/path state is written immediately. To persist a
     * peer that has not been learned yet — or to refresh from a specific announce
     * — pass `announce`; it accepts a transport `announce` event's `detail`
     * object directly (see {@link StorableAnnounce}).
     *
     * Flushes immediately so the favorite survives an ungraceful crash.
     * @param {Uint8Array|string} destinationHash
     * @param {{ announce?: StorableAnnounce }} [options]
     * @returns {Promise<void>}
     */
    store(destinationHash: Uint8Array | string, { announce }?: {
        announce?: StorableAnnounce;
    }): Promise<void>;
    /**
     * Writes an announce's identity/app_data/ratchet into the in-memory maps (the
     * injected ones, so tests stay isolated) so the next flush persists them.
     * Mirrors `TransportCore._handleAnnounce` step 6 for the client-driven path.
     * @param {string} hex
     * @param {StorableAnnounce} announce
     * @returns {Promise<void>}
     * @private
     */
    private _ingestAnnounce;
    /**
     * Loads the persisted one-shot destination announce stamp for a
     * destination, mirroring `Stamps.load_destination_stamp`. The record is
     * fully re-validated on load: record version, stamp length, recomputed
     * fractional value ({@link stampValue}) and {@link stampValid} against
     * `requiredValue` — a record mined below the current requirement (e.g. the
     * operator raised the emission target) regenerates, never loads.
     *
     * @param {Uint8Array|string} destinationHash
     * @param {Uint8Array} material The stamp's identifying material
     *   (`Destination.stampMaterial()`); the proof hashes `material ‖ stamp`.
     * @param {number} requiredValue Minimum acceptable fractional value — the
     *   destination's emission target (Python passes `Destination.target_value`).
     * @returns {Promise<[Uint8Array, number]|null>} `[stamp, value]`, or null
     *   when disabled, absent, unreadable, foreign-versioned or below the
     *   requirement.
     */
    loadDestinationStamp(destinationHash: Uint8Array | string, material: Uint8Array, requiredValue: number): Promise<[Uint8Array, number] | null>;
    /**
     * Persists a freshly mined destination announce stamp (Python
     * `store_destination_stamp`). Stamps are one-shot per destination forever,
     * so the write converts "mine on every boot" into "slow first boot, free
     * after". Written immediately (not debounced) so an ungraceful crash
     * cannot lose the just-mined proof-of-work. Failures are logged and
     * swallowed — the in-memory stamp still works; only restart tolerance is
     * lost.
     *
     * @param {Uint8Array|string} destinationHash
     * @param {Uint8Array} stamp
     * @param {number} value The stamp's fractional value (`stampValue`).
     * @returns {Promise<void>}
     */
    storeDestinationStamp(destinationHash: Uint8Array | string, stamp: Uint8Array, value: number): Promise<void>;
    /**
     * Schedules a debounced flush. No-op when auto-flush is disabled.
     * @returns {void}
     * @private
     */
    private _scheduleFlush;
    /**
     * Writes every persisted destination's identity, ratchet ring and path entry
     * to the adapter now, cancelling any pending debounced flush. No-op when
     * disabled.
     * @returns {Promise<void>}
     */
    flush(): Promise<void>;
    /**
     * Hydrates the in-memory maps from the adapter and rebuilds the persisted
     * set. Call once at startup. Corrupt records are skipped with a warning.
     * @returns {Promise<void>}
     */
    load(): Promise<void>;
    /**
     * Loads one namespace into a map, registering each key as persisted.
     * @param {import("./storage.js").StorageAdapter} adapter
     * @param {string} namespace
     * @param {Map<string, any>} into
     * @param {(bytes: Uint8Array) => any} decode
     * @returns {Promise<void>}
     * @private
     */
    private _loadNamespace;
}
/**
 * The serializable fields of a routing-table entry. The live `interface`
 * reference is not serializable and is dropped on encode; its `name` is kept
 * as `interfaceName` so {@link RoutingTable#getRoute} can re-associate the
 * correct medium after a restart.
 */
export type PersistableRoute = {
    nextHop: Uint8Array;
    hops: number;
    timestamp: number;
    expires: number;
    randomBlobs?: Uint8Array<ArrayBufferLike>[] | undefined;
    /**
     * Name of the learning interface.
     */
    interfaceName?: string | null | undefined;
    /**
     * Live interface reference; not
     * serialised — `encodeRoute` reads only its `name` as a fallback for
     * {@link interfaceName} (routes added via `addOrUpdateRoute` set
     * `interfaceName` directly).
     */
    interface?: {
        name?: string;
    } | null | undefined;
};
/**
 * A parsed announce, sufficient to persist a peer out-of-band.
 *
 * Accepts a transport `announce` event's `detail` object directly (the shape
 * dispatched by `TransportCore._handleAnnounce`).
 */
export type StorableAnnounce = {
    /**
     * Destination hash; overrides the
     * positional argument to {@link Persistor#store} when present.
     */
    destinationHash?: Uint8Array<ArrayBufferLike> | undefined;
    /**
     * Identity carrying the public key to persist.
     */
    identity: Identity;
    /**
     * App-specific metadata from the announce.
     */
    appData?: Uint8Array<ArrayBufferLike> | null | undefined;
    /**
     * 32-byte ratchet X25519 pub, if present.
     */
    ratchet?: Uint8Array<ArrayBufferLike> | null | undefined;
    /**
     * Announce packet hash; derived from
     * `packet` when absent, else the public-key hash.
     */
    packetHash?: Uint8Array<ArrayBufferLike> | undefined;
    /**
     * The announce Packet.
     */
    packet?: {
        getHash(): Promise<Uint8Array>;
    } | undefined;
};
export type PersistorOptions = {
    /**
     * Backend, or
     * null to disable persistence (all methods become no-ops).
     */
    adapter?: import("./storage.js").StorageAdapter | null | undefined;
    /**
     * The
     * transport instance's identity cache map. Must be the same map the owning
     * `TransportCore` uses (`rns.transport.caches.knownDestinations`) so the
     * Persistor observes what the transport writes (work doc #37).
     */
    knownDestinations?: Map<string, import("../core/destination.js").KnownDestination> | undefined;
    /**
     * The
     * transport instance's ratchet cache map (same aliasing requirement).
     */
    knownRatchets?: Map<string, {
        ratchet: Uint8Array;
        received: number;
    }> | undefined;
    /**
     * Transport path table;
     * its `routes` map is read/written directly.
     */
    routingTable?: {
        routes: Map<string, any>;
    } | undefined;
    /**
     * Coalesce window for writes triggered by
     * {@link Persistor#markContacted}. Defaults to 3000; `<= 0` disables
     * auto-flush (the caller drives {@link Persistor#flush}).
     */
    debounceMs?: number | undefined;
};
import { Identity } from "../core/identity.js";
