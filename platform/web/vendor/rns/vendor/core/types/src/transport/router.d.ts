/**
 * Per-destination path liveness state (`Transport.STATE_*`). A path starts
 * {@link PathState.UNKNOWN UNKNOWN} when learned, flips to
 * {@link PathState.RESPONSIVE RESPONSIVE} on a successful proof/link and to
 * {@link PathState.UNRESPONSIVE UNRESPONSIVE} when a proof/link times out.
 * `UNKNOWN` is the default for any destination with no recorded state.
 */
export type PathState = number;
/**
 * Per-destination path liveness state (`Transport.STATE_*`). A path starts
 * {@link PathState.UNKNOWN UNKNOWN} when learned, flips to
 * {@link PathState.RESPONSIVE RESPONSIVE} on a successful proof/link and to
 * {@link PathState.UNRESPONSIVE UNRESPONSIVE} when a proof/link times out.
 * `UNKNOWN` is the default for any destination with no recorded state.
 */
export namespace PathState {
    let UNKNOWN: number;
    let UNRESPONSIVE: number;
    let RESPONSIVE: number;
}
/**
 * Maintains the table of learned paths to remote destinations.
 *
 * Each entry maps a destination hash (hex) to the next hop, the interface it was
 * learned through, the announced hop count, an expiry and the recorded announce
 * `random_blob`s. Acceptance follows the protocol's inbound announce rules:
 * shortest path wins, ties go to the more recently emitted
 * announce, and a seen `random_blob` is never accepted twice (anti-replay /
 * anti-loop).
 */
export class RoutingTable {
    /** @type {Map<string, Route>} */
    routes: Map<string, Route>;
    /**
     * Resolves a persisted interface name back to a live Interface, so routes
     * hydrated from storage (whose `interface` is `null`) can re-associate the
     * correct outbound medium on first access. Set by {@link import("../transport.js").TransportCore};
     * `null` for a standalone/test table (routes then fall back to the default
     * interface at send time).
     * @type {((name: string) => import("../interfaces/base.js").Interface|null)|null}
     */
    interfaceResolver: ((name: string) => import("../interfaces/base.js").Interface | null) | null;
    /**
     * Ingests a validated announce into the path table.
     *
     * Acceptance rules (Transport.py ~1759–1830):
     *   - a `random_blob` already recorded for this destination is always rejected;
     *   - unknown destination → add;
     *   - `hops <= existing.hops` → add only if emitted more recently than the
     *     stored timebase (shorter-or-equal path that is also newer wins);
     *   - `hops > existing.hops` → add only if the stored path has expired, or the
     *     new announce was emitted more recently than the stored one.
     *
     * @param {Uint8Array} destinationHash
     * @param {Object} entry
     * @param {Uint8Array} entry.nextHop
     * @param {number} entry.hops
     * @param {import("../interfaces/base.js").Interface|null} entry.viaInterface
     * @param {Uint8Array} entry.randomBlob 10-byte announce `random_hash`.
     * @param {number} [entry.expires] ms epoch; defaults to now + PATH_EXPIRY_MS.
     *   Stored as the ingestion `expires`; used only for the longer-hop
     *   replacement decision, never for culling.
     * @param {number} [entry.timestamp] ms epoch of last use; defaults to now.
     *   The cull basis. Overridden by the persistor on hydration to restore the
     *   real last-used time.
     * @returns {boolean} `true` if the route was added or replaced.
     */
    addOrUpdateRoute(destinationHash: Uint8Array, entry: {
        nextHop: Uint8Array;
        hops: number;
        viaInterface: import("../interfaces/base.js").Interface | null;
        randomBlob: Uint8Array;
        expires?: number | undefined;
        timestamp?: number | undefined;
    }): boolean;
    /**
     * Sets the liveness state of a known path (`Transport.mark_path_*`).
     * @param {Uint8Array} destinationHash
     * @param {number} state A {@link PathState}.
     * @returns {boolean} `true` if a route was updated.
     */
    markState(destinationHash: Uint8Array, state: number): boolean;
    /**
     * The liveness state of a path, defaulting to {@link PathState.UNKNOWN}.
     * @param {Uint8Array} destinationHash
     * @returns {number}
     */
    getState(destinationHash: Uint8Array): number;
    /**
     * Whether the path was marked unresponsive by a failed proof/link attempt
     * (`Transport.path_is_unresponsive`).
     * @param {Uint8Array} destinationHash
     * @returns {boolean}
     */
    pathIsUnresponsive(destinationHash: Uint8Array): boolean;
    /**
     * Forgets a path immediately. The reference implementations mark the entry
     * for lazy culling; with no transport-node cull job we delete outright so
     * `hasPath` reflects the expiry at once.
     * @param {Uint8Array} destinationHash
     * @returns {boolean} `true` if a route was removed.
     */
    expireRoute(destinationHash: Uint8Array): boolean;
    /**
     * Rewrites the hop count of a known path (link path-rebalance at the
     * terminus). Leaves the next hop / interface / state untouched — only
     * corrects the distance estimate after a link handshake reveals the real
     * path length.
     * @param {Uint8Array} destinationHash
     * @param {number} hops
     * @returns {boolean} `true` if a route was updated.
     */
    setHops(destinationHash: Uint8Array, hops: number): boolean;
    /**
     * Looks up the best-known route for a destination hash.
     *
     * Two lazy behaviours, both evaluated on access (a leaf has no periodic
     * tables-cull job, unlike the reference implementations' transport jobs):
     *   - **Cull on last-used**: drops the route once it has been *unused* for
     *     {@link PATH_EXPIRY_MS} (`route.timestamp + PATH_EXPIRY_MS`). The frozen ingestion
     *     `expires` is intentionally **not** used here — it is for the
     *     longer-hop replacement decision only, and a path in active use must not
     *     be culled just because its announce is old.
     *   - **Interface re-association**: a route hydrated from storage has
     *     `interface: null`; resolve the live reference by name (via
     *     {@link RoutingTable#interfaceResolver}) so egress and bitrate-adaptive
     *     timeouts use the correct medium.
     *
     * @param {Uint8Array} destinationHash
     * @returns {Route|undefined}
     */
    getRoute(destinationHash: Uint8Array): Route | undefined;
    /**
     * @param {Uint8Array} destinationHash
     * @returns {boolean}
     */
    hasRoute(destinationHash: Uint8Array): boolean;
    /**
     * Called when a physical interface disconnects: drops every route learned
     * through it so subsequent sends seek an alternative path (failover).
     *
     * @param {import("../interfaces/base.js").Interface} failedInterface
     */
    dropInterface(failedInterface: import("../interfaces/base.js").Interface): void;
}
/**
 * A routing table entry mapping a destination to its next hop.
 */
export type Route = {
    /**
     * The
     * interface the destination was announced through — i.e. the outbound
     * interface to use to reach the next hop. `null` for announces injected
     * without a receiving interface (e.g. local-client synthesis), and for routes
     * hydrated from storage until {@link RoutingTable#getRoute} lazily
     * re-associates it via {@link Route#interfaceName}.
     */
    interface: import("../interfaces/base.js").Interface | null;
    /**
     * Persisted name of the learning
     * interface, used to lazily re-associate the live {@link interface} reference
     * after a restart (the object itself can't be serialised). `null` when the
     * route was learned without an interface.
     */
    interfaceName: string | null;
    /**
     * The 16-byte address of the next transport hop.
     * This is the announcing transport node's `transport_id` (read from a HEADER_2
     * announce) for a multi-hop path, or the destination hash itself when the
     * announce arrived directly (HEADER_1, 1 hop). Placed into HEADER_2 on send.
     */
    nextHop: Uint8Array;
    /**
     * Distance to the destination.
     */
    hops: number;
    /**
     * ms epoch of the last route *use* (outbound
     * send). The cull drops a route once `timestamp + PATH_EXPIRY_MS` is in the
     * past; refreshed on every send so an active path never times out.
     */
    timestamp: number;
    /**
     * ms epoch set once at announce ingestion
     * (`now + PATH_EXPIRY_MS`). Used *only* for the longer-hop replacement
     * decision — **not** for culling.
     */
    expires: number;
    /**
     * Recorded announce `random_hash`es, used
     * for replay defense and path-table replacement ordering (§4.5 step 6.3).
     */
    randomBlobs: Uint8Array[];
    /**
     * Path liveness ({@link PathState}); defaults to
     * {@link PathState.UNKNOWN}. Reset to `UNKNOWN` whenever the entry is
     * replaced by a fresh announce.
     */
    state: number;
};
