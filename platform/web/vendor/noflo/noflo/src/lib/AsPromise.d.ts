/**
 * @callback NetworkAsPromise
 * @param {any} input
 * @returns {Promise<any>}
 */
/**
 * @callback NetworkCallback
 * @param {Network} network
 * @returns void
 */
/**
 * Wrap a component or graph into an asynchronous function: each call to the
 * returned function runs a fresh network with the given input map and
 * resolves with the collected output map.
 *
 * @param {import("@noflo/graph").GraphModel | string} component - Graph or component to load
 * @param {Object} options
 * @param {string} [options.name] - Name for the wrapped network
 * @param {ComponentLoader} [options.loader] - Component loader instance to use, if any
 * @param {import("./ComponentLoader.js").ComponentRegistry} [options.registry] - Component registry, used to construct a loader when no loader is given
 * @param {Object} [options.flowtrace] - Flowtrace instance to use for tracing this network run
 * @param {NetworkCallback} [options.networkCallback] - Access to Network instance
 * @param {boolean} [options.raw] - Whether the callback should operate on raw noflo.IP objects
 * @returns {NetworkAsPromise}
 */
export function asPromise(component: import("@noflo/graph").GraphModel | string, options: {
    name?: string;
    loader?: ComponentLoader;
    registry?: import("./ComponentLoader.js").ComponentRegistry;
    flowtrace?: any;
    networkCallback?: NetworkCallback;
    raw?: boolean;
}): NetworkAsPromise;
export type AsPromiseComponent = import("@noflo/graph").GraphModel | string;
export type AsPromiseOptions = {
    /**
     * - Name for the wrapped network
     */
    name?: string;
    /**
     * - Component loader instance to use, if any
     */
    loader?: ComponentLoader;
    /**
     * - Component registry, used to construct a loader when no loader is given
     */
    registry?: import("./ComponentLoader.js").ComponentRegistry;
    /**
     * - Flowtrace instance to use for tracing this network run
     */
    flowtrace?: any;
    /**
     * - Access to Network instance
     */
    networkCallback?: NetworkCallback;
    /**
     * - Whether the callback should operate on raw noflo.IP objects
     */
    raw?: boolean;
    /**
     * - Make Information Packet delivery asynchronous
     */
    asyncDelivery?: boolean;
};
export type OutputMap = Array<{
    [x: string]: IP;
}>;
export type InputMap = {
    [x: string]: Array<IP | any>;
} | Array<{
    [x: string]: IP | any;
}>;
export type NetworkAsPromise = (input: any) => Promise<any>;
export type NetworkCallback = (network: Network) => any;
import { ComponentLoader } from "./ComponentLoader.js";
import IP from "./IP.js";
import { Network } from "./Network.js";
