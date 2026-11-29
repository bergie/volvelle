declare const BasePort_base: {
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
export default class BasePort extends BasePort_base {
    /**
     * @param {BaseOptions} options
     */
    constructor(options: BaseOptions);
    options: BaseOptions;
    /** @type {Array<import("./InternalSocket.js").InternalSocket|void>} */
    sockets: Array<import("./InternalSocket.js").InternalSocket | void>;
    /** @type {string|null} */
    node: string | null;
    /** @type {import("./Component.js").Component|null} */
    nodeInstance: import("./Component.js").Component | null;
    /** @type {string|null} */
    name: string | null;
    getId(): string;
    /**
     * @returns {string}
     */
    getDataType(): string;
    getSchema(): any;
    getDescription(): string;
    /**
     * @param {import("./InternalSocket.js").InternalSocket} socket
     * @param {number|null} [index]
     */
    attach(socket: import("./InternalSocket.js").InternalSocket, index?: number | null): void;
    /**
     * @param {import("./InternalSocket.js").InternalSocket} socket
     * @param {number|null} [index]
     */
    attachSocket(socket: import("./InternalSocket.js").InternalSocket, index?: number | null): void;
    /**
     * @param {import("./InternalSocket.js").InternalSocket} socket
     */
    detach(socket: import("./InternalSocket.js").InternalSocket): void;
    isAddressable(): boolean;
    isRequired(): boolean;
    /**
     * @param {number|null} socketId
     * @returns {boolean}
     */
    isAttached(socketId?: number | null): boolean;
    listAttached(): number[];
    /**
     * @param {number|null} socketId
     * @returns {boolean}
     */
    isConnected(socketId?: number | null): boolean;
    canAttach(): boolean;
}
/**
 * - Options for configuring all types of ports
 */
export type BaseOptions = {
    description?: string;
    addressable?: boolean;
    datatype?: string;
    /**
     * - Schema artifact reference: a
     * `ns/name` id string or an inline JSON Schema object (work document #37
     * §3.1). URL and MIME schemas are retired.
     */
    schema?: string | any | null;
    required?: boolean;
    scoped?: boolean;
    /**
     * - Backpressure buffer size for edges from this port; null = unbounded
     */
    highWaterMark?: number | null;
};
export {};
