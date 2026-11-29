/**
 * @typedef OutPortOptions
 * @property {boolean} [fanoutRefs] - When true, fan-out of an IP marked
 *   `clonable: false` is allowed on this port: each attached edge receives
 *   a fresh IP envelope carrying the same payload reference, instead of
 *   the send throwing.
 */
/**
 * @typedef {import("./BasePort.js").BaseOptions & OutPortOptions} PortOptions
 */
/**
 * A NoFlo outport.
 *
 * Outport Port (outport) implementation for NoFlo components. These ports
 * are the way a component sends Information Packets.
 */
export default class OutPort extends BasePort {
    /**
     * Create an output port. Ports are scoped by default.
     *
     * @param {PortOptions} options - Options for the outport
     */
    constructor(options?: PortOptions);
    options: PortOptions;
    /**
     * Admission promise for the most recent send: resolves when all
     * packets sent by the last sendIP call have been admitted by their
     * edges per the high-water marks.
     *
     * @type {Promise<void>}
     */
    lastWrite: Promise<void>;
    /**
     * Connect the port's socket(s), checking required ports first. On
     * addressable ports only the given slot is affected; on regular ports all
     * attached sockets are.
     *
     * @param {number|null} [index]
     */
    connect(index?: number | null): void;
    /**
     * Send a data packet to the port's socket(s).
     *
     * @param {any} data
     * @param {number|null} [index]
     */
    send(data: any, index?: number | null): void;
    /**
     * Disconnect the port's socket(s).
     *
     * @param {number|null} [index]
     */
    disconnect(index?: number | null): void;
    /**
     * Terminally disconnect every attached socket, without the required-port
     * check: closing down a component must not fail on an unconnected
     * outport. Each disconnect drains first, so downstream sees
     * EOT after the in-flight packets (work document #45).
     *
     * @returns {void}
     */
    disconnectAll(): void;
    /**
     * Send an Information Packet to the port's socket(s), stamping it with the
     * port's datatype and schema, and returning `this`. The admission Promise
     * for the send is available on {@link OutPort#lastWrite}; it resolves once
     * every receiving edge has admitted the packet per its high-water mark.
     *
     * @param {string|IP} type
     * @param {any} [data]
     * @param {import("./IP.js").IPOptions} [options]
     * @param {number|null} [index]
     */
    sendIP(type: string | IP, data?: any, options?: import("./IP.js").IPOptions, index?: number | null): OutPort;
    /**
     * Send an open-bracket IP to the port.
     *
     * @param {string|null} data
     * @param {import("./IP.js").IPOptions} options
     * @param {number|null} [index]
     */
    openBracket(data?: string | null, options?: import("./IP.js").IPOptions, index?: number | null): OutPort;
    /**
     * Send a data IP to the port.
     *
     * @param {any} data
     * @param {import("./IP.js").IPOptions} options
     * @param {number|null} [index]
     */
    data(data: any, options?: import("./IP.js").IPOptions, index?: number | null): OutPort;
    /**
     * Send a close-bracket IP to the port.
     *
     * @param {string|null} data
     * @param {import("./IP.js").IPOptions} options
     * @param {number|null} [index]
     */
    closeBracket(data?: string | null, options?: import("./IP.js").IPOptions, index?: number | null): OutPort;
    /**
     * Throw when the port is required but none of its sockets are connected.
     *
     * @param {Array<import("./InternalSocket.js").InternalSocket|void>} sockets
     * @returns {void}
     */
    checkRequired(sockets: Array<import("./InternalSocket.js").InternalSocket | void>): void;
    /**
     * Get the socket(s) a send should target: the single slot for addressable
     * ports (index required), or all attached sockets for regular ports.
     *
     * @param {number|null} index
     * @returns {Array<import("./InternalSocket.js").InternalSocket|void>}
     */
    getSockets(index: number | null): Array<import("./InternalSocket.js").InternalSocket | void>;
    /**
     * Check whether this port opts into reference-sharing fan-out for IPs
     * marked `clonable: false`.
     *
     * @returns {boolean}
     */
    isFanoutRefs(): boolean;
}
export type OutPortOptions = {
    /**
     * - When true, fan-out of an IP marked
     * `clonable: false` is allowed on this port: each attached edge receives
     * a fresh IP envelope carrying the same payload reference, instead of
     * the send throwing.
     */
    fanoutRefs?: boolean;
};
export type PortOptions = import("./BasePort.js").BaseOptions & OutPortOptions;
import BasePort from "./BasePort.js";
import IP from "./IP.js";
