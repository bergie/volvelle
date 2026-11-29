/**
 * Options for constructing a Subgraph: the same options a `Network` takes,
 * plus the node metadata of the component instance.
 *
 * @typedef {import("../lib/Network.js").NetworkOptions & {
 *   metadata?: Object<string, any>
 * }} SubgraphOptions
 */
/**
 * A subgraph component: wraps a NoFlo network built from a graph model into
 * a component usable inside another network. The graph and the network
 * options are provided at construction; the internal network is created
 * (components loaded, sockets wired, exported ports mapped) asynchronously
 * from the constructor, with {@link Subgraph#prepared} resolving on
 * completion and the `ready` lifecycle event signalling it.
 */
export class Subgraph extends Component {
    /**
     * Create a subgraph component for the given graph definition, taking the
     * same options a `Network` takes.
     *
     * @param {import("@noflo/graph").GraphModel|Object<string, any>} graph
     *   A live graph model or an FBP JSON definition
     * @param {SubgraphOptions} [options]
     */
    constructor(graph: import("@noflo/graph").GraphModel | {
        [x: string]: any;
    }, options?: SubgraphOptions);
    /** @type {Object<string, any>|undefined} Node metadata of the component instance */
    metadata: {
        [x: string]: any;
    } | undefined;
    /** @type {import("../lib/Network.js").Network|null} */
    network: import("../lib/Network.js").Network | null;
    ready: boolean;
    starting: boolean;
    /** @type {Promise<void>|null} */
    startingPromise: Promise<void> | null;
    /**
     * Promise resolving when the internal network has been created and the
     * exported ports mapped.
     *
     * @type {Promise<void>}
     */
    prepared: Promise<void>;
    /**
     * Build the internal network for the graph, wiring it up and mapping the
     * exported ports onto this component.
     *
     * @protected
     * @param {import("@noflo/graph").GraphModel} graph
     * @param {SubgraphOptions} [options]
     * @returns {Promise<void>}
     */
    protected createNetwork(graph: import("@noflo/graph").GraphModel, options?: SubgraphOptions): Promise<void>;
    /**
     * @typedef SubgraphContext
     * @property {boolean} activated
     * @property {boolean} deactivated
     */
    /**
     * @param {import("../lib/Network.js").Network} network
     */
    subscribeNetwork(network: import("../lib/Network.js").Network): void;
    /**
     * @param {import("../lib/InPort.js").default} _port
     * @param {string} nodeName
     * @param {string} portName
     * @returns {boolean|string}
     */
    isExportedInport(_port: import("../lib/InPort.js").default, nodeName: string, portName: string): boolean | string;
    /**
     * @param {import("../lib/OutPort.js").default} _port
     * @param {string} nodeName
     * @param {string} portName
     * @returns {boolean|string}
     */
    isExportedOutport(_port: import("../lib/OutPort.js").default, nodeName: string, portName: string): boolean | string;
    setToReady(): void;
    /**
     * @param {string} name
     * @param {import("../lib/Network.js").NetworkProcess} process
     * @returns {boolean}
     */
    findEdgePorts(name: string, process: import("../lib/Network.js").NetworkProcess): boolean;
}
/**
 * Options for constructing a Subgraph: the same options a `Network` takes,
 * plus the node metadata of the component instance.
 */
export type SubgraphOptions = import("../lib/Network.js").NetworkOptions & {
    metadata?: {
        [x: string]: any;
    };
};
import { Component } from "../lib/Component.js";
