/**
 * Resolve the high-water mark for an edge, hierarchically: edge metadata
 * wins over the component-level default, which wins over the runtime
 * global. An explicit `null` at any level opts that edge out of
 * backpressure (unbounded); only absence at every level resolves to the
 * bounded default.
 *
 * @param {Record<string, any>|undefined} [metadata] - Graph edge metadata
 * @param {number|null|undefined} [componentDefault] - Port/component default
 * @param {number|null|undefined} [runtimeDefault] - Network-level global
 * @returns {number|null} Resolved high-water mark, or null for unbounded
 */
export function resolveHighWaterMark(metadata?: Record<string, any> | undefined, componentDefault?: number | null | undefined, runtimeDefault?: number | null | undefined): number | null;
/**
 * The resolved default for edges whose configuration leaves the
 * high-water mark absent at every level. Small enough to keep latency
 * low, large enough to let synchronous producer/consumer chains proceed
 * without per-packet rendezvous.
 */
export const DEFAULT_HIGH_WATER_MARK: 16;
/**
 * @typedef {Object} EdgeOptions
 * @property {number|null} [highWaterMark] - Resolved high-water mark; null = unbounded
 */
export class Edge {
    /**
     * @param {EdgeOptions} [options]
     */
    constructor(options?: EdgeOptions);
    /** @type {number|null} */
    highWaterMark: number | null;
    /** @type {((ip: any, next: () => void) => void)[]} */
    observers: ((ip: any, next: () => void) => void)[];
    /** @type {any} */
    lastError: any;
    /** @type {boolean} */
    closed: boolean;
    /** Number of admitted-but-undelivered IPs (bounded edges only) */
    inFlight: number;
    /** Writers parked waiting for delivery capacity */
    /** @type {{ resolve: () => void, reject: (err: Error) => void }[]} */
    waitingWriters: {
        resolve: () => void;
        reject: (err: Error) => void;
    }[];
    /** IPs written but not yet handed to the delivery handler */
    pendingDeliveries: number;
    /** @type {(() => void)[]} */
    drainResolvers: (() => void)[];
    writableStream: WritableStream<any>;
    writer: WritableStreamDefaultWriter<any>;
    /**
     * Resolve once every IP written to the edge has been handed to the
     * delivery handler. Resolves immediately when nothing is pending.
     *
     * @returns {Promise<void>}
     */
    whenDrained(): Promise<void>;
    pendingSinkCompletion: any;
    /**
     * Register the delivery handler invoked for each IP entering the edge.
     * At most one handler is active. If the handler returns a Promise, the
     * IP is considered delivered only once that Promise resolves
     * (consumer-paced backpressure).
     *
     * @param {(ip: any) => void | Promise<void>} handler
     * @returns {this}
     */
    onDelivery(handler: (ip: any) => void | Promise<void>): this;
    deliver: (ip: any) => void | Promise<void>;
    /**
     * Register the error handler invoked when delivery throws. Without
     * one, the error is recorded on the edge and delivery stops.
     *
     * @param {(error: any) => void} handler
     * @returns {this}
     */
    onErrorDelivery(handler: (error: any) => void): this;
    onError: (error: any) => void;
    /**
     * Register an observation middleware. Observers run synchronously,
     * in registration order, before an IP is delivered. Each observer
     * receives the IP and a `next()` to continue the chain.
     *
     * @param {(ip: any, next: () => void) => void} callback
     * @returns {this}
     */
    observe(callback: (ip: any, next: () => void) => void): this;
    bracketDepth: any;
    /**
     * Write an IP into the edge. The returned Promise resolves when the
     * write is admitted per the high-water mark: immediately for
     * unbounded edges and while capacity remains for bounded ones; once
     * the packet has been consumed for `highWaterMark: 0`.
     *
     * @param {any} ip
     * @returns {Promise<void>}
     */
    write(ip: any): Promise<void>;
    /**
     * Current backpressure signal: how many more IPs can be admitted
     * before writers should wait. Positive means room available.
     *
     * @returns {number|null}
     */
    desiredSize(): number | null;
    /**
     * Close the edge for writing. The delivery handler finishes with the
     * remaining IPs.
     *
     * @returns {Promise<void>}
     */
    close(): Promise<void>;
    #private;
}
export type EdgeOptions = {
    /**
     * - Resolved high-water mark; null = unbounded
     */
    highWaterMark?: number | null;
};
