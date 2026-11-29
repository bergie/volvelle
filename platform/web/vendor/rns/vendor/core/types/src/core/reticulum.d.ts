/**
 * The primary entry point and orchestrator for the Reticulum Network System.
 * @description The Reticulum class orchestrates the transport and local destinations.
 */
export class Reticulum {
    /**
     * Minimum acceptable interface bitrate in bits/s. A configured
     * bitrate below this is ignored so the interface keeps its default — used
     * for config-time validation only. It does **not** cause interfaces to be
     * skipped in routing; the reference implementations behave the same.
     */
    static MINIMUM_BITRATE: number;
    /**
     * The network MTU in bytes (`RNS.Reticulum.MTU`). The largest packet the
     * network will carry; feeds the bitrate-adaptive timeout math
     * ({@link TransportCore.firstHopTimeout}).
     */
    static MTU: number;
    /**
     * The base per-hop timeout in seconds (`RNS.Reticulum.DEFAULT_PER_HOP_TIMEOUT`),
     * added on top of the bitrate-derived term in
     * {@link TransportCore.firstHopTimeout} / {@link TransportCore.establishmentTimeout}.
     */
    static DEFAULT_PER_HOP_TIMEOUT_SECS: number;
    /**
     * The default interface gravity applied when an interface doesn't specify one
     * (`RNS.Interfaces.Interface.Interface.DEFAULT_GRAVITY`). Higher gravity =
     * preferred for paths when the same announce is heard on multiple interfaces.
     */
    static DEFAULT_GRAVITY: number;
    /**
     * Minimum IFAC size in bytes (`RNS.Reticulum.IFAC_MIN_SIZE`). Re-exported
     * from {@link import("./ifac.js").IFAC_MIN_SIZE} for upstream API parity.
     */
    static IFAC_MIN_SIZE: number;
    /**
     * Fixed IFAC salt (`RNS.Reticulum.IFAC_SALT`). Re-exported from
     * {@link import("./ifac.js").IFAC_SALT} for upstream API parity.
     */
    static IFAC_SALT: Uint8Array<ArrayBuffer>;
    /**
     * Initializes the Reticulum engine.
     * @param {Object} config - Configuration options for the node.
     * @param {import("../storage/storage.js").StorageAdapter} [config.storageAdapter] - Interface for persisting identities and caches.
     * @param {import("./resource.js").Bzip2} [config.compressionProvider] - Engine for handling bz2 Resources (e.g., for rngit).
     * @param {boolean} [config.useImplicitProof] - §6.5.2 PROOF form for opportunistic DATA: `true` (default, upstream) emits the 64-byte implicit body; `false` emits the 96-byte explicit body.
     * @param {number} [config.defaultGravity] - Default interface gravity applied
     *   to any interface that doesn't specify one. Higher gravity = preferred
     *   for paths. Defaults to
     *   {@link Reticulum.DEFAULT_GRAVITY} (0).
     * @param {import("../interfaces/base.js").IngressControlConfig} [config.ingressControl] -
     *   Node-global ingress burst-control overrides applied to every interface
     *   at `addInterface` time (node-level `ic_*` options —
     *   there is no per-interface form). Absent keys keep the defaults.
     *   Per-interface programmatic control (including `iface.ingressControl =
     *   false` to opt out) always remains available.
     * @param {boolean} [config.enableDiscovery] - When true, start an
     *   {@link InterfaceDiscovery} listener on the transport `"announce"` event
     *   so a leaf can discover connectable transport-node interfaces on the
     *   `rnstransport.discovery.interface` aspect.
     *   v1 is surface-only — no auto-connect.
     * @param {Object} [config.discovery] - Extra options forwarded to the
     *   {@link InterfaceDiscovery} constructor when `enableDiscovery` is true
     *   (`requiredValue`, `discoverySources`, `networkIdentity`, `backboneSupport`).
     * @param {Object} [config.stamps] - RNS 1.6.0 network-stamp configuration,
     *   mirroring the Python reference's `[stamps]` config section. The knobs
     *   are process-wide (they map onto the Python `Transport` class
     *   attributes). Upstream rollout defaults: everything verified, nothing
     *   emitted, nothing enforced in 1.6.0; emission on in 1.6.1; enforcement
     *   on in 1.6.2.
     * @param {boolean} [config.stamps.enableStamping] - Turn on emission of
     *   destination announce stamps, path request stamps and link request
     *   stamps in one go (Python `enable_stamping = yes`).
     * @param {boolean} [config.stamps.enforceStamps] - Drop announces, path
     *   requests and link requests that fail their stamp requirements (Python
     *   `enforce_stamps = yes`).
     * @param {boolean} [config.stamps.stampDestinations] - Emit destination
     *   announce stamps (Python `stamp_destinations`).
     * @param {boolean} [config.stamps.stampPathRequests] - Emit path request
     *   stamps (Python `stamp_prs`).
     * @param {boolean} [config.stamps.alwaysStampLinkRequests] - Stamp link
     *   requests even when the destination announced no cost (Python
     *   `always_stamp_lrs`).
     * @param {number} [config.stamps.destinationCost] - Required announce
     *   stamp cost (Python `destination_cost`, default 23.5).
     * @param {number} [config.stamps.destinationValue] - Target announce
     *   stamp value (Python `destination_value`, default 25.0).
     * @param {number} [config.stamps.prCost] - Required path request stamp
     *   cost (Python `pr_cost`, default 15.8).
     * @param {number} [config.stamps.prValue] - Target path request stamp
     *   value (Python `pr_value`, default 15.8).
     * @param {number} [config.stamps.lrCost] - Required link request cost
     *   when a destination announced none (Python `lr_cost`, default 12.5).
     * @param {number | string} [config.logLevel] - Initial log threshold. Accepts
     *   a {@link LogLevel} value or a level name (`"DEBUG"`, `"NOTICE"`, …).
     *   Takes precedence over the `RETICULUM_LOG_LEVEL` environment variable.
     *   See `src/utils/log.js`.
     */
    constructor(config?: {
        storageAdapter?: import("../storage/storage.js").StorageAdapter | undefined;
        compressionProvider?: import("./resource.js").Bzip2 | undefined;
        useImplicitProof?: boolean | undefined;
        defaultGravity?: number | undefined;
        ingressControl?: import("../interfaces/base.js").IngressControlConfig | undefined;
        enableDiscovery?: boolean | undefined;
        discovery?: Object | undefined;
        stamps?: {
            enableStamping?: boolean | undefined;
            enforceStamps?: boolean | undefined;
            stampDestinations?: boolean | undefined;
            stampPathRequests?: boolean | undefined;
            alwaysStampLinkRequests?: boolean | undefined;
            destinationCost?: number | undefined;
            destinationValue?: number | undefined;
            prCost?: number | undefined;
            prValue?: number | undefined;
            lrCost?: number | undefined;
        } | undefined;
        logLevel?: string | number | undefined;
    });
    storage: import("../storage/storage.js").StorageAdapter | null;
    compressionProvider: import("./resource.js").Bzip2 | null;
    useImplicitProof: boolean;
    defaultGravity: number;
    /** @type {import("../interfaces/base.js").IngressControlConfig} */
    ingressControl: import("../interfaces/base.js").IngressControlConfig;
    transport: TransportCore;
    /**
     * Module-instance identity of this copy of `@reticulum/core` (work doc
     * #37). Dependent packages (`@reticulum/lxmf`, `@reticulum/rfed`, ...)
     * compare it against their own `CORE_INSTANCE_TOKEN` import via
     * `warnIfFragmented` to detect a fragmented install (two physical core
     * copies in one process) at first boot.
     * @type {object}
     */
    coreInstanceToken: object;
    localDestinations: Map<any, any>;
    persistor: Persistor;
    persistorLoadPromise: Promise<void>;
    /** Whether {@link stop} has run. */
    _stopped: boolean;
    discovery: InterfaceDiscovery | null;
    /**
     * Attaches a physical or virtual network interface to the router.
     *
     * Connecting to a local shared instance is now the caller's job — use the
     * `LocalClientInterface.connectToSharedInstance()` static factory (from
     * `@reticulum/node/src/interfaces/local_client.js`) and pass the resulting
     * interface here. Keeping shared-instance discovery out of the core keeps
     * `Reticulum` free of Node.js builtins and browser-safe.
     * @param {import("../interfaces/base.js").Interface} rnsInterface - An instantiated interface (TCP, WebSocket, RNode, shared-instance client, ...)
     * @param {boolean} isDefault - If true, unroutable packets fallback to this interface
     */
    addInterface(rnsInterface: import("../interfaces/base.js").Interface, isDefault?: boolean): void;
    /**
     * Removes an interface and purges its routes from the TransportCore.
     * @param {import("../interfaces/base.js").Interface} rnsInterface - An instantiated interface (TCP, WebSocket, RNode)
     */
    removeInterface(rnsInterface: import("../interfaces/base.js").Interface): void;
    /**
     * Binds an application-level Destination to the network.
     * When your web components spin up and instantiate a Yjs provider,
     * this is where they register their collaborative endpoints to receive traffic.
     * @param {import("../core/destination.js").Destination} destination
     */
    registerDestination(destination: import("../core/destination.js").Destination): void;
    /**
     * Removes a local destination, ceasing all incoming traffic to that application endpoint.
     * @param {import("../core/destination.js").Destination} destination
     */
    deregisterDestination(destination: import("../core/destination.js").Destination): void;
    /**
     * Broadcasts a packet from a specific destination to the mesh.
     * @param {Packet} packet
     */
    broadcast(packet: Packet): void;
    /**
     * The bitrate-adaptive proof timeout for a single hop toward the destination,
     * in seconds (`RNS.Reticulum.get_first_hop_timeout`). Delegates to
     * {@link TransportCore.firstHopTimeout}; falls back to
     * {@link Reticulum.DEFAULT_PER_HOP_TIMEOUT_SECS} when no route / bitrate is known.
     * @param {Uint8Array} destinationHash
     * @returns {number} seconds
     */
    getFirstHopTimeout(destinationHash: Uint8Array): number;
    /**
     * The bitrate of the slowest currently-online interface, in bits/s, or
     * `null` when no online interface reports a usable bitrate.
     * Delegates to
     * {@link TransportCore.lowestInterfaceBitrate}. (The Python reference also
     * has a shared-instance RPC branch; reticulum-js has no shared-instance
     * model yet, so only the local delegation is exposed.)
     * @returns {number|null}
     */
    getLowestInterfaceBitrate(): number | null;
    /**
     * A full round trip for an MTU on the slowest currently-online interface,
     * plus per-hop grace, in seconds (`RNS.Reticulum.get_medium_path_timeout`).
     * Delegates to {@link TransportCore.mediumPathTimeout}; returns `0` when no
     * online interface bitrate is known. (No shared-instance RPC branch — see
     * {@link getLowestInterfaceBitrate}.)
     * @returns {number} seconds
     */
    getMediumPathTimeout(): number;
    /**
     * Waits for the Reticulum node to be ready.
     * Resolves when the initial persistence hydration has finished and any
     * background initialization (such as interface discovery) has completed.
     * @returns {Promise<void>}
     */
    ready(): Promise<void>;
    /**
     * Graceful shutdown: stops interface discovery, disconnects every attached
     * interface, and flushes the persistence layer so the final debounced batch
     * isn't lost. A per-interface disconnect failure is logged and the rest
     * still proceed. Idempotent.
     *
     * Links and their channels are not torn down here (they are owned by the
     * application's destinations); they terminate when their interfaces close.
     * @returns {Promise<void>}
     */
    stop(): Promise<void>;
}
import { TransportCore } from "../transport/transport.js";
import { Persistor } from "../storage/persistor.js";
import { InterfaceDiscovery } from "../transport/discovery.js";
import { Packet } from "./packet.js";
