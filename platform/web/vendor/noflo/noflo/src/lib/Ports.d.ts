/**
 * Normalize a port name: returns an object with `name` and, for addressable
 * ports written as `portname[index]`, the string `index`.
 *
 * @param {string} name
 * @returns {{ name: string, index?: string }}
 */
export function normalizePortName(name: string): {
    name: string;
    index?: string;
};
/**
 * @typedef {{ [key: string]: InPort|import("./InPort.js").PortOptions }} InPortsOptions
 */
/**
 * An input-ports collection: holds the {@link InPort} instances of a
 * component and exposes them both via the `ports` map and as named
 * properties.
 */
export class InPorts extends Ports {
    /**
     * Create an input-ports collection holding {@link InPort} instances.
     *
     * @param {InPortsOptions} [ports]
     */
    constructor(ports?: InPortsOptions);
    ports: {
        [x: string]: InPort;
    };
}
/**
 * @typedef {{ [key: string]: OutPort|import("./OutPort.js").PortOptions }} OutPortsOptions
 */
/**
 * An output-ports collection: holds the {@link OutPort} instances of a
 * component and exposes them both via the `ports` map and as named
 * properties.
 */
export class OutPorts extends Ports {
    /**
     * Create an output-ports collection holding {@link OutPort} instances.
     *
     * @param {OutPortsOptions} [ports]
     */
    constructor(ports?: OutPortsOptions);
    ports: {
        [x: string]: OutPort;
    };
    /**
     * Connect an output port, either to a specific attached socket or to all
     * of them. See {@link OutPort#connect}.
     *
     * @param {string} name
     * @param {number|null} [socketId]
     */
    connect(name: string, socketId?: number | null): void;
    /**
     * Send a data packet to an output port. See {@link OutPort#send}.
     *
     * @param {string} name
     * @param {any} data
     * @param {number|null} [socketId]
     */
    send(name: string, data: any, socketId?: number | null): void;
    /**
     * Disconnect an output port. See {@link OutPort#disconnect}.
     *
     * @param {string} name
     * @param {number|null} [socketId]
     */
    disconnect(name: string, socketId?: number | null): void;
}
export type PortOptions = import("./BasePort.js").BaseOptions;
export type InPortsOptions = {
    [key: string]: import("./InPort.js").PortOptions | InPort;
};
export type OutPortsOptions = {
    [key: string]: import("./OutPort.js").PortOptions | OutPort;
};
declare const Ports_base: {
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
 * @typedef {import("./BasePort.js").BaseOptions} PortOptions
 */
declare class Ports extends Ports_base {
    /**
     * Create a ports collection. Port definitions are given as a map of port
     * name to port instance or port options; entries are added in order.
     *
     * @param {Object<string, import("./BasePort.js").default|PortOptions>} ports
     * @param {typeof import("./BasePort.js").default} model
     */
    constructor(ports: {
        [x: string]: import("./BasePort.js").default | PortOptions;
    }, model: typeof import("./BasePort.js").default);
    /** @type {typeof import("./BasePort.js").default} Port class instantiated for entries added to this collection */
    model: typeof import("./BasePort.js").default;
    /** @type {Object<string, import("./BasePort.js").default>} The ports in this collection, keyed by port name */
    ports: {
        [x: string]: import("./BasePort.js").default;
    };
    /**
     * Add a port to the collection, replacing any previous port with the same
     * name. The port is also exposed as a property of the collection under its
     * name. Port names are case-significant and may contain alphanumeric
     * characters, underscores, dots, or slashes; `add` and `remove` are
     * reserved (work document #15: the 2.x naming policy preserves author
     * casing — `out` and `OUT` are distinct ports).
     *
     * @param {string} name
     * @param {Object|import("./BasePort.js").default|PortOptions} [options]
     */
    add(name: string, options?: any | import("./BasePort.js").default | PortOptions): Ports;
    /**
     * Remove a port from the collection.
     *
     * @param {string} name
     */
    remove(name: string): Ports;
}
import InPort from "./InPort.js";
import OutPort from "./OutPort.js";
export {};
