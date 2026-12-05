/**
 * Precomputes the 10-byte announce `name_hash` for a given aspect string
 * (`SHA-256(aspect)[:10]`). Used to aspect-filter the transport `"announce"`
 * event without a separate announce-handler registry.
 * @param {string} aspect
 * @returns {Promise<Uint8Array>}
 */
export function aspectNameHash(aspect: string): Promise<Uint8Array>;
/**
 * Sanitizes a discovered-interface display name.
 *
 * Strips non-ASCII, collapses runs of 2+ spaces, then trims leading/trailing
 * characters that aren't alphanumeric. Returns `null` for an empty/falsy input.
 * @param {unknown} name
 * @returns {string|null}
 */
export function sanitizeName(name: unknown): string | null;
/**
 * Tests whether a string is a valid IPv4 or IPv6 address.
 * @param {string} str
 * @returns {boolean}
 */
export function isIpAddress(str: string): boolean;
/**
 * Tests whether a string is a syntactically valid DNS hostname.
 * @param {string} hostname
 * @returns {boolean}
 */
export function isHostname(hostname: string): boolean;
/**
 * Generates the human-readable TOML-ish config snippet for a discovered
 * interface, in the same per-type format the reference implementation
 * emits. Used by a leaf operator to add the interface manually (auto-connect
 * is out of scope for v1, see work doc #17).
 *
 * @param {DiscoveredFields} fields
 * @param {boolean} [backboneSupport=true]
 * @returns {string}
 */
export function buildConfigEntry(fields: DiscoveredFields, backboneSupport?: boolean): string;
/**
 * The per-type fields needed to render a {@link buildConfigEntry}.
 * @typedef {Object} DiscoveredFields
 * @property {string} type
 * @property {string} name
 * @property {string} transportIdHex
 * @property {string|null} ifacNetname
 * @property {string|null} ifacNetkey
 * @property {string} [reachableOn]
 * @property {number} [port]
 * @property {number} [frequency]
 * @property {number} [bandwidth]
 * @property {number} [sf]
 * @property {number} [cr]
 * @property {number} [channel]
 * @property {string} [modulation]
 */
/**
 * A normalized discovered-interface record, as emitted on the `"discovered"`
 * event and persisted by {@link InterfaceDiscovery}.
 *
 * @typedef {Object} DiscoveredInterface
 * @property {string} type Interface type (e.g. `"TCPServerInterface"`).
 * @property {boolean} transport Whether the announcer is a transport node.
 * @property {string} name Sanitized display name.
 * @property {number} received Unix seconds at which the announce was parsed.
 * @property {Uint8Array} stamp The 32-byte LXMF stamp from the announce.
 * @property {number} value Achieved stamp value (leading zero bits).
 * @property {string} transportIdHex Hex of the announcing transport identity.
 * @property {string} networkIdHex Hex of the announce destination identity.
 * @property {number} hops Hop distance to the discovered interface.
 * @property {number|null} latitude
 * @property {number|null} longitude
 * @property {number|null} height
 * @property {string} discoveryHashHex Hex of `SHA256(transportIdHex + name)`.
 * @property {string} [reachable_on]
 * @property {number} [port]
 * @property {string} [ifac_netname]
 * @property {string} [ifac_netkey]
 * @property {number} [frequency]
 * @property {number} [bandwidth]
 * @property {number} [sf]
 * @property {number} [cr]
 * @property {number} [channel]
 * @property {string} [modulation]
 * @property {string} [operator_lxmf_address] Operator LXMF destination hash
 *   (hex, 16 bytes), when the announcer included one (RNS 1.5.0 `OP_ADDR`).
 * @property {string} [config_entry]
 * @property {number} [discovered] Unix seconds first heard (persistence only).
 * @property {number} [last_heard] Unix seconds last heard (persistence only).
 * @property {number} [heard_count] Times heard since first discovery.
 * @property {string} [status] `"available" | "unknown" | "stale"`.
 * @property {number} [status_code] Numeric status for sorting.
 */
/**
 * Options for {@link parseDiscoveryAnnounce}.
 *
 * @typedef {Object} ParseDiscoveryOptions
 * @property {number} [requiredValue] Minimum stamp value (leading zero bits);
 *   defaults to {@link DEFAULT_STAMP_VALUE}.
 * @property {Identity|null} [networkIdentity] Identity to decrypt an encrypted
 *   payload with (`FLAG_ENCRYPTED`). Required iff the announce is encrypted.
 * @property {Uint8Array[]|null} [discoverySources] When set, only accepts
 *   announces whose destination identity hash is in this allow-list.
 * @property {number} [hops] Hop distance to fill into the result.
 * @property {boolean} [backboneSupport] See {@link buildConfigEntry}.
 */
/**
 * Parses and validates a discovery announce's `app_data`.
 *
 * Verifies the LXMF stamp at discovery's cheap work factor, unpacks the msgpack
 * `info` dict, validates the field types/shapes, and builds the normalized
 * {@link DiscoveredInterface} record including a generated `config_entry`.
 *
 * Stamp validation transitionally accepts stamps mined against either the
 * non-expanded or the expanded workblock (RNS 1.6.1, Python
 * `InterfaceAnnounceHandler`): the non-expanded workblock is checked first,
 * the expanded one is the fallback.
 *
 * @param {Uint8Array|null|undefined} appData Raw `app_data` bytes from the
 *   transport `"announce"` event detail.
 * @param {Identity} announcedIdentity Identity reconstructed from the announce.
 * @param {ParseDiscoveryOptions} [options]
 * @returns {Promise<DiscoveredInterface|null>} `null` for any malformed,
 *   unauthorized, or insufficiently-stamped announce.
 */
export function parseDiscoveryAnnounce(appData: Uint8Array | null | undefined, announcedIdentity: Identity, options?: ParseDiscoveryOptions): Promise<DiscoveredInterface | null>;
/**
 * Computes the discovery stamp workblock seed (`infohash`) for an `info` dict:
 * `SHA-256(msgpack(info))`.
 *
 * @param {Map<number, any>} infoMap Info dict with integer keys (use a `Map` so
 *   msgpack emits integer keys, matching the wire format).
 * @returns {Promise<Uint8Array>}
 */
export function discoveryInfoHash(infoMap: Map<number, any>): Promise<Uint8Array>;
/**
 * Searches for a 32-byte LXMF stamp meeting `stampCost` for the given `info`
 * dict. Producer-side primitive — the full `InterfaceAnnouncer` is a follow-up;
 * exposed so tests can mint valid discovery announces.
 *
 * Mining runs through the installed stamp engine (Python `Discovery.generate`
 * calls `Stamps.generate_stamp(infohash, stamp_cost=…,
 * expand_rounds=self.WORKBLOCK_EXPAND_ROUNDS)` at the default 32-byte size);
 * the reported value is the fractional (8.8 fixed-point) one from
 * `Stamps.stamp_value` parity, as before.
 *
 * @param {Map<number, any>} infoMap
 * @param {number} [stampCost=DEFAULT_STAMP_VALUE]
 * @param {number} [expandRounds=WORKBLOCK_EXPAND_ROUNDS]
 * @returns {Promise<[Uint8Array, number] | null>} `[stamp, value]`, or `null`
 *   if no stamp could be generated.
 */
export function generateDiscoveryStamp(infoMap: Map<number, any>, stampCost?: number, expandRounds?: number): Promise<[Uint8Array, number] | null>;
/**
 * Builds the `flags || payload` `app_data` blob for a discovery announce
 * (`InterfaceAnnouncer.get_interface_announce_data`'s assembly step).
 * Producer-side primitive for tests / the future producer.
 *
 * @param {Map<number, any>} infoMap
 * @param {Object} [options]
 * @param {number} [options.stampCost]
 * @param {number} [options.expandRounds]
 * @param {boolean} [options.encrypt]
 * @param {Identity|null} [options.networkIdentity]
 * @returns {Promise<Uint8Array>}
 */
export function buildDiscoveryAppData(infoMap: Map<number, any>, options?: {
    stampCost?: number | undefined;
    expandRounds?: number | undefined;
    encrypt?: boolean | undefined;
    networkIdentity?: Identity | null | undefined;
}): Promise<Uint8Array>;
/** Application name for the interface-discovery destination family. */
export const APP_NAME: "rnstransport";
/**
 * Full announce aspect the discovery announce handler filters on
 * (`APP_NAME + ".discovery.interface"`).
 */
export const ASPECT: "rnstransport.discovery.interface";
/**
 * Default required LXMF stamp value (leading zero bits) for a discovery
 * announce. RNS 1.4.0 raised this from 14 (1.3.x) to 16; it is configurable
 * per-network via {@link InterfaceDiscoveryOptions.requiredValue}.
 */
export const DEFAULT_STAMP_VALUE: 16;
/**
 * HKDF expansion rounds for the discovery stamp workblock. RNS 1.6.2 moved
 * interface discovery stamps onto the universal non-expanded network-stamp
 * workblock format (`InterfaceAnnouncer.WORKBLOCK_EXPAND_ROUNDS` = 0), and
 * accepts the legacy expanded form only through the 1.6.2 → 1.6.3 transition
 * window (`WORKBLOCK_EXPAND_ROUNDS_LEGACY`). Emission uses the current
 * format; {@link parseDiscoveryAnnounce} checks the current one first and
 * the legacy one as the fallback.
 */
export const WORKBLOCK_EXPAND_ROUNDS: 0;
/** The pre-1.6.2 expanded discovery workblock (legacy compat, goes away in 1.6.3). */
export const WORKBLOCK_EXPAND_ROUNDS_LEGACY: 20;
/** Discovery announce `app_data` flag bits (the leading flags byte). */
export const FLAG_SIGNED: 1;
/** Discovery announce `app_data` flag bit: payload encrypted to a network identity. */
export const FLAG_ENCRYPTED: 2;
/** Interface type string (e.g. `"TCPServerInterface"`). */
export const NAME: 255;
/** 16-byte transport identity hash (`bytes`). */
export const TRANSPORT_ID: 254;
/** Interface type string. */
export const INTERFACE_TYPE: 0;
/** Whether the announcer is a transport node (`bool`). */
export const TRANSPORT: 1;
/** Hostname/IP a leaf can reach the interface on (`str`). */
export const REACHABLE_ON: 2;
/** Geographic latitude (`float | nil`). */
export const LATITUDE: 3;
/** Geographic longitude (`float | nil`). */
export const LONGITUDE: 4;
/** Geographic height in metres (`float | nil`). */
export const HEIGHT: 5;
/** TCP/UDP port (`int`). */
export const PORT: 6;
/** Interface activation network name (`str`). */
export const IFAC_NETNAME: 7;
/** Interface activation network key / passphrase (`str`). */
export const IFAC_NETKEY: 8;
/** Radio frequency in Hz (`int`). */
export const FREQUENCY: 9;
/** Radio bandwidth (`int`). */
export const BANDWIDTH: 10;
/** LoRa spreading factor (`int`). */
export const SPREADINGFACTOR: 11;
/** LoRa coding rate (`int`). */
export const CODINGRATE: 12;
/** Modulation (`str`). */
export const MODULATION: 13;
/** Radio channel (`int`). */
export const CHANNEL: 14;
/**
 * Operator LXMF address (`bytes | nil`, 16 bytes). Optional field carrying
 * the transport node operator's LXMF destination hash (RNS 1.5.0). When
 * present, surfaced as `operatorLxmfAddress` (hex) on the parsed record.
 */
export const OP_ADDR: 240;
/**
 * Interface types the announce *handler* accepts — includes
 * `TCPClientInterface` because a KISS-over-TCP interface is announced under
 * that type before being rewritten to `KISSInterface`.
 */
export const ACCEPTED_INTERFACE_TYPES: readonly string[];
/**
 * Interface types the discovery orchestrator surfaces/persists — narrower
 * than {@link ACCEPTED_INTERFACE_TYPES}: a bare `TCPClientInterface` is
 * parsed but not listed.
 */
export const DISCOVERABLE_TYPES: readonly string[];
/** Age after which a discovered interface is `unknown` (1 day). */
export const THRESHOLD_UNKNOWN: number;
/** Age after which a discovered interface is `stale` (3 days). */
export const THRESHOLD_STALE: number;
/** Age after which a discovered interface record is purged (7 days). */
export const THRESHOLD_REMOVE: number;
/** Status code for a stale (old) discovered interface. */
export const STATUS_STALE: 0;
/** Status code for a discovered interface heard too long ago to trust. */
export const STATUS_UNKNOWN: 100;
/** Status code for a fresh discovered interface. */
export const STATUS_AVAILABLE: 1000;
/** @typedef {"discovery"} DiscoveryNamespace */
/**
 * Options for {@link InterfaceDiscovery}.
 *
 * @typedef {Object} InterfaceDiscoveryOptions
 * @property {import("./transport.js").TransportCore} transport The transport to
 *   subscribe to for `"announce"` events.
 * @property {number} [requiredValue] Minimum stamp value; defaults to
 *   {@link DEFAULT_STAMP_VALUE}.
 * @property {any} [storageAdapter] Optional persistence adapter implementing
 *   `get/set/delete/keys(namespace, key)` (work doc #16's interface). When
 *   absent or missing the KV methods, discoveries are held in memory only.
 * @property {DiscoveryNamespace} [storageNamespace="discovery"] Namespace for
 *   the storage adapter.
 * @property {Uint8Array[]|null} [discoverySources] Optional allow-list of
 *   announcing network-identity hashes.
 * @property {Identity|null} [networkIdentity] Network identity for decrypting
 *   encrypted discovery payloads.
 * @property {boolean} [backboneSupport] See {@link buildConfigEntry}.
 */
/**
 * Consumer-side orchestrator for on-network interface discovery. Subscribes
 * to the transport `"announce"` event,
 * aspect-filters to {@link ASPECT}, stamp-validates each candidate, and
 * dispatches a `"discovered"` event for every fresh/repeated discovery.
 *
 * Persists discoveries across restarts when a storage adapter with the KV
 * interface (#16) is supplied; otherwise keeps them in memory. v1 is
 * **surface-only** — it does not auto-connect discovered interfaces.
 *
 * @extends EventTarget
 */
export class InterfaceDiscovery extends EventTarget {
    /**
     * @param {InterfaceDiscoveryOptions} options
     */
    constructor(options: InterfaceDiscoveryOptions);
    /** @type {Promise<void>} Serializes announce processing. */
    _chain: Promise<void>;
    /** @type {Map<string, DiscoveredInterface>} */
    _store: Map<string, DiscoveredInterface>;
    /** @type {Uint8Array|null} */
    _aspectNameHash: Uint8Array | null;
    /** @type {((event: Event) => void) | null} */
    _announceListener: ((event: Event) => void) | null;
    /** @type {boolean} */
    _started: boolean;
    /**
     * The in-flight `start()` promise, set by the `Reticulum` constructor when
     * discovery is auto-started. Await this to ensure the listener is attached.
     * @type {Promise<void>|null}
     */
    startPromise: Promise<void> | null;
    transport: import("./transport.js").TransportCore;
    requiredValue: number;
    storageAdapter: any;
    storageNamespace: "discovery";
    discoverySources: Uint8Array<ArrayBufferLike>[] | null;
    networkIdentity: Identity | null;
    backboneSupport: boolean;
    /**
     * Precomputes the aspect name-hash, hydrates the store from the storage
     * adapter, and attaches the transport `"announce"` listener. Idempotent.
     * @returns {Promise<void>}
     */
    start(): Promise<void>;
    /**
     * Detaches the announce listener (no-op if not started). Persisted records
     * already written through are retained.
     */
    stop(): void;
    /**
     * Handles a transport `"announce"` event: aspect-filters, parses, persists,
     * and dispatches `"discovered"`. Processing is serialized through
     * {@link InterfaceDiscovery#_chain} so concurrent announces for the same
     * interface can't lose `heard_count` increments.
     * @param {CustomEvent} event
     */
    _onAnnounce(event: CustomEvent): void;
    /**
     * The actual (async) announce processing, run one at a time per instance.
     * @param {CustomEvent} event
     * @returns {Promise<void>}
     */
    _processAnnounce(event: CustomEvent): Promise<void>;
    /**
     * Upserts a discovery into the store (and storage adapter), bumping
     * `heard_count` on repeats and refreshing `last_heard`.
     * @param {DiscoveredInterface} info
     * @returns {Promise<void>}
     */
    _remember(info: DiscoveredInterface): Promise<void>;
    /**
     * Returns the persisted discovered-interface list.
     *
     * Records past {@link THRESHOLD_REMOVE}, or whose type/`reachable_on` is no
     * longer valid, are pruned (from memory and the storage adapter). Remaining
     * records get a computed `status`/`status_code` and are sorted by freshness,
     * stamp value, then last-heard.
     *
     * @param {Object} [filter]
     * @param {boolean} [filter.onlyAvailable] Only `available` records.
     * @param {boolean} [filter.onlyTransport] Only records where `transport` is true.
     * @returns {Promise<DiscoveredInterface[]>}
     */
    listDiscoveredInterfaces(filter?: {
        onlyAvailable?: boolean | undefined;
        onlyTransport?: boolean | undefined;
    }): Promise<DiscoveredInterface[]>;
    /**
     * Hydrates the in-memory store from the storage adapter (if any).
     * @returns {Promise<void>}
     */
    _hydrate(): Promise<void>;
    /**
     * Persists a record via the storage adapter.
     * @param {string} key
     * @param {DiscoveredInterface} info
     * @returns {Promise<void>}
     */
    _persist(key: string, info: DiscoveredInterface): Promise<void>;
    /**
     * Deletes a record via the storage adapter.
     * @param {string} key
     * @returns {Promise<void>}
     */
    _delete(key: string): Promise<void>;
    /**
     * Returns the adapter only if it implements the KV interface (#16).
     * @returns {{get: Function, set: Function, delete: Function, keys: Function}|null}
     */
    _kvAdapter(): {
        get: Function;
        set: Function;
        delete: Function;
        keys: Function;
    } | null;
    /**
     * @param {DiscoveredInterface} info
     * @returns {DiscoveredInterface}
     */
    _clone(info: DiscoveredInterface): DiscoveredInterface;
    /**
     * @param {DiscoveredInterface} info
     * @returns {Uint8Array}
     */
    _serialize(info: DiscoveredInterface): Uint8Array;
    /**
     * @param {Uint8Array} bytes
     * @returns {DiscoveredInterface|null}
     */
    _deserialize(bytes: Uint8Array): DiscoveredInterface | null;
}
export type ConfigEntryContext = {
    name: string;
    transportIdHex: string;
    ifacNetname: string | null;
    ifacNetkey: string | null;
    /**
     * Whether the receiver platform supports
     * the Backbone interface type (the Python reference enables it on
     * non-Windows platforms). JS defaults to `true`, the dominant deployment,
     * so generated config entries are directly usable by a transport node.
     */
    backboneSupport: boolean;
};
/**
 * The per-type fields needed to render a {@link buildConfigEntry}.
 */
export type DiscoveredFields = {
    type: string;
    name: string;
    transportIdHex: string;
    ifacNetname: string | null;
    ifacNetkey: string | null;
    reachableOn?: string | undefined;
    port?: number | undefined;
    frequency?: number | undefined;
    bandwidth?: number | undefined;
    sf?: number | undefined;
    cr?: number | undefined;
    channel?: number | undefined;
    modulation?: string | undefined;
};
/**
 * A normalized discovered-interface record, as emitted on the `"discovered"`
 * event and persisted by {@link InterfaceDiscovery}.
 */
export type DiscoveredInterface = {
    /**
     * Interface type (e.g. `"TCPServerInterface"`).
     */
    type: string;
    /**
     * Whether the announcer is a transport node.
     */
    transport: boolean;
    /**
     * Sanitized display name.
     */
    name: string;
    /**
     * Unix seconds at which the announce was parsed.
     */
    received: number;
    /**
     * The 32-byte LXMF stamp from the announce.
     */
    stamp: Uint8Array;
    /**
     * Achieved stamp value (leading zero bits).
     */
    value: number;
    /**
     * Hex of the announcing transport identity.
     */
    transportIdHex: string;
    /**
     * Hex of the announce destination identity.
     */
    networkIdHex: string;
    /**
     * Hop distance to the discovered interface.
     */
    hops: number;
    latitude: number | null;
    longitude: number | null;
    height: number | null;
    /**
     * Hex of `SHA256(transportIdHex + name)`.
     */
    discoveryHashHex: string;
    reachable_on?: string | undefined;
    port?: number | undefined;
    ifac_netname?: string | undefined;
    ifac_netkey?: string | undefined;
    frequency?: number | undefined;
    bandwidth?: number | undefined;
    sf?: number | undefined;
    cr?: number | undefined;
    channel?: number | undefined;
    modulation?: string | undefined;
    /**
     * Operator LXMF destination hash
     * (hex, 16 bytes), when the announcer included one (RNS 1.5.0 `OP_ADDR`).
     */
    operator_lxmf_address?: string | undefined;
    config_entry?: string | undefined;
    /**
     * Unix seconds first heard (persistence only).
     */
    discovered?: number | undefined;
    /**
     * Unix seconds last heard (persistence only).
     */
    last_heard?: number | undefined;
    /**
     * Times heard since first discovery.
     */
    heard_count?: number | undefined;
    /**
     * `"available" | "unknown" | "stale"`.
     */
    status?: string | undefined;
    /**
     * Numeric status for sorting.
     */
    status_code?: number | undefined;
};
/**
 * Options for {@link parseDiscoveryAnnounce}.
 */
export type ParseDiscoveryOptions = {
    /**
     * Minimum stamp value (leading zero bits);
     * defaults to {@link DEFAULT_STAMP_VALUE}.
     */
    requiredValue?: number | undefined;
    /**
     * Identity to decrypt an encrypted
     * payload with (`FLAG_ENCRYPTED`). Required iff the announce is encrypted.
     */
    networkIdentity?: Identity | null | undefined;
    /**
     * When set, only accepts
     * announces whose destination identity hash is in this allow-list.
     */
    discoverySources?: Uint8Array<ArrayBufferLike>[] | null | undefined;
    /**
     * Hop distance to fill into the result.
     */
    hops?: number | undefined;
    /**
     * See {@link buildConfigEntry}.
     */
    backboneSupport?: boolean | undefined;
};
export type DiscoveryNamespace = "discovery";
/**
 * Options for {@link InterfaceDiscovery}.
 */
export type InterfaceDiscoveryOptions = {
    /**
     * The transport to
     * subscribe to for `"announce"` events.
     */
    transport: import("./transport.js").TransportCore;
    /**
     * Minimum stamp value; defaults to
     * {@link DEFAULT_STAMP_VALUE}.
     */
    requiredValue?: number | undefined;
    /**
     * Optional persistence adapter implementing
     * `get/set/delete/keys(namespace, key)` (work doc #16's interface). When
     * absent or missing the KV methods, discoveries are held in memory only.
     */
    storageAdapter?: any;
    /**
     * Namespace for
     * the storage adapter.
     */
    storageNamespace?: "discovery" | undefined;
    /**
     * Optional allow-list of
     * announcing network-identity hashes.
     */
    discoverySources?: Uint8Array<ArrayBufferLike>[] | null | undefined;
    /**
     * Network identity for decrypting
     * encrypted discovery payloads.
     */
    networkIdentity?: Identity | null | undefined;
    /**
     * See {@link buildConfigEntry}.
     */
    backboneSupport?: boolean | undefined;
};
import { Identity } from "../core/identity.js";
