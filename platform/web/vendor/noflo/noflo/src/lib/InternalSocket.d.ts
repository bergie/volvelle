/**
 * @param {Object<string, any>} [metadata]
 * @param {InternalSocketOptions} [options]
 * @returns {InternalSocket}
 */
export function createSocket(metadata?: {
    [x: string]: any;
}, options?: {
    /**
     * - Whether to catch exceptions caused by IP transmission
     */
    debug?: boolean;
    /**
     * - Whether IP transmission should be asynchronous
     */
    async?: boolean;
    /**
     * - Pre-resolved default (component ∪ runtime levels); the socket's edge metadata still takes precedence
     */
    highWaterMark?: number | null;
}): InternalSocket;
declare const InternalSocket_base: {
    new (): {
        [x: string]: any;
        addEventListener(type: string, listener: Function, options?: any): void;
        removeEventListener(type: string, listener: Function, options?: any): void;
        listeners(type: string): Function[];
        removeAllListeners(type?: string): any;
        dispatchLifecycleEvent(type: string, detail?: any): boolean;
    };
    [x: string]: any;
};
/**
 * @typedef SocketError
 * @property {Error} error
 * @property {string} [id]
 * @property {Object<string, any>} [metadata]
 */
export class InternalSocket extends InternalSocket_base {
    /**
     * @typedef InternalSocketOptions
     * @property {boolean} [debug] - Whether to catch exceptions caused by IP transmission
     * @property {boolean} [async] - Whether IP transmission should be asynchronous
     * @property {number|null} [highWaterMark] - Pre-resolved default (component ∪ runtime levels); the socket's edge metadata still takes precedence
     */
    /**
     * @param {Object<string, any>} [metadata]
     * @param {InternalSocketOptions} [options]
     */
    constructor(metadata?: {
        [x: string]: any;
    }, options?: {
        /**
         * - Whether to catch exceptions caused by IP transmission
         */
        debug?: boolean;
        /**
         * - Whether IP transmission should be asynchronous
         */
        async?: boolean;
        /**
         * - Pre-resolved default (component ∪ runtime levels); the socket's edge metadata still takes precedence
         */
        highWaterMark?: number | null;
    });
    /**
     * @private
     */
    private regularEmitEvent;
    /**
     * @private
     */
    private debugEmitEvent;
    metadata: {
        [x: string]: any;
    };
    brackets: any[];
    connected: boolean;
    terminal: boolean;
    debug: boolean;
    async: boolean;
    from: any;
    to: any;
    edge: Edge;
    emitEvent(event: any, data: any): void;
    connect(): void;
    /**
     * Disconnect the socket. With per-burst auto-disconnect removed, every
     * disconnect is terminal: the sender is done — nothing more will come
     * from it (work document #40 update #5). The `disconnect` event is
     * emitted once every IP posted before the disconnect has been delivered
     * through the edge, so receiving ends never observe a disconnect
     * overtaking data; on an unbounded edge (synchronous delivery) it
     * resolves immediately. A socket that never connected also closes: a
     * sender that finishes without ever transmitting still signals EOT
     * downstream.
     *
     * @returns {Promise<void>} Resolves when the disconnect event has been
     *   emitted
     */
    disconnect(): Promise<void>;
    /**
     * Whether the socket has been terminally closed by its sender: nothing
     * more will arrive through it until a new transmission re-opens it.
     *
     * @returns {boolean}
     */
    isTerminal(): boolean;
    isConnected(): boolean;
    send(data: any): void | Promise<void>;
    /**
     * @param {IP} packet
     * @returns {Promise<void>|void} Resolves when the packet has been
     *   admitted by the edge per its high-water mark, and rejects on send
     *   errors — which also escalate through the socket error path
     *   (process-error with a listener, loud throw without). Void when the
     *   packet is silently dropped (e.g. a stray bracket closing).
     *   Fire-and-forget compatible: callers may ignore the Promise —
     *   internal handling keeps ignored rejections off the unhandled
     *   channel.
     */
    post(packet: IP): Promise<void> | void;
    setDebug(active: any): void;
    getId(): string;
    #private;
}
export type SocketError = {
    error: Error;
    id?: string;
    metadata?: {
        [x: string]: any;
    };
};
import { Edge } from "./Edge.js";
import IP from "./IP.js";
export {};
