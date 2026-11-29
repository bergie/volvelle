declare const Network_base: {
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
 * @typedef NetworkOwnOptions
 * @property {ComponentLoader} [componentLoader] - Component loader instance to use, if any
 * @property {import("./ComponentLoader.js").ComponentRegistry} [registry] - Application-supplied component registry, used to construct a loader when no loader is given
 * @property {import("./Flowtrace.js").Flowtrace} [flowtrace] - Flowtrace instance to use for tracing this network run
 * @property {boolean} [asyncDelivery] - Make Information Packet delivery asynchronous
 * @property {number} [closingDebounceMs] - The coalescing window for the drain-based closing evaluation; the end fires at the first evaluation after the state completes
 * @property {number|null} [highWaterMark] - Default backpressure buffer size for all edges in this network; null = unbounded
 * @property {Object<string, import("./Component.js").Component>} [instances] - Pre-built component instances to use instead of loading the node's component through the loader, keyed by node id. For embedding APIs that need the instance for port introspection before the network builds: the component is constructed once, not once for introspection and once again in the network (GitHub issue #608)
 */
/**
 * @typedef { NetworkOwnOptions & import("./ComponentLoader.js").ComponentLoaderOptions} NetworkOptions
 */
/**
 * The NoFlo network coordinator.
 *
 * NoFlo networks consist of processes connected to each other via sockets
 * attached from outports to inports. The role of the network coordinator is
 * to take a graph and instantiate all the necessary processes from the
 * designated components, attach sockets between them, handle the sending of
 * Initial Information Packets, and mirror live-edit mutations back into the
 * graph model.
 */
export class Network extends Network_base {
    /**
     * All NoFlo networks are instantiated with a graph. Upon instantiation
     * they will load all the needed components, instantiate them, and
     * set up the defined connections and IIPs.
     *
     * @param {import("@noflo/graph").GraphModel} graph - Graph definition to build a Network for
     * @param {NetworkOptions} options - Network options
     */
    constructor(graph: import("@noflo/graph").GraphModel, options?: NetworkOptions);
    /** Network configuration passed at construction
     * @type {NetworkOptions}
     */
    options: NetworkOptions;
    /** All instantiated components of this network, keyed by node id
     * @type {Object<string, NetworkProcess>}
     */
    processes: {
        [x: string]: NetworkProcess;
    };
    /** All socket connections in the network
     * @type {Array<internalSocket.InternalSocket>}
     */
    connections: Array<internalSocket.InternalSocket>;
    /**
     * The coalescing window for the drain-based closing evaluation, in
     * milliseconds. Scheduling only: the closing predicate is evaluated
     * at most once per window, and the end fires at the first evaluation
     * after the state completes.
     * @type {number}
     */
    closingDebounceMs: number;
    /** @type {boolean} */
    closingCheckScheduled: boolean;
    /** Transport-level edge observers registered via {@link Network#observe}
     * @type {((ip: any, socket: internalSocket.InternalSocket, next: () => void) => void)[]}
     */
    edgeObservers: ((ip: any, socket: internalSocket.InternalSocket, next: () => void) => void)[];
    /** Initial Information Packets queued for sending
     * @type {Array<NetworkIIP>}
     */
    initials: Array<NetworkIIP>;
    /** IIPs to re-send on the next network start
     * @type {Array<NetworkIIP>}
     */
    nextInitials: Array<NetworkIIP>;
    /** The native `@noflo/graph` model this network is instantiated with, and the target of live-edit mirroring
     * @type {import("@noflo/graph").GraphModel}
     */
    graph: import("@noflo/graph").GraphModel;
    /** Whether the network is currently started
     * @type {boolean}
     */
    started: boolean;
    /** Whether the network is currently stopped
     * @type {boolean}
     */
    stopped: boolean;
    /** Whether sockets should run in debug mode
     * @type {boolean}
     */
    debug: boolean;
    /** Whether Information Packet delivery is asynchronous
     * @type {boolean}
     */
    asyncDelivery: boolean;
    /** Events buffered while the network is not yet started, flushed on start
     * @type {Array<NetworkEvent>}
     */
    eventBuffer: Array<NetworkEvent>;
    /** When the network was started, used to calculate uptime
     * @type {Date | null}
     */
    startupDate: Date | null;
    /** Component loader for this network
     * @type {ComponentLoader}
     */
    loader: ComponentLoader;
    /** Flowtrace instance recording this network's execution, when tracing is enabled
     * @type {Object|null}
     */
    flowtrace: any | null;
    /** Name under which this network is recorded to Flowtrace
     * @type {string|null}
     */
    flowtraceName: string | null;
    /**
     * The uptime of the network: current time minus start-up time.
     *
     * @returns {number} Uptime in milliseconds
     */
    uptime(): number;
    /**
     * Get the IDs of processes that are currently actively processing.
     *
     * @returns {string[]}
     */
    getActiveProcesses(): string[];
    /**
     * Record a network event to Flowtrace, when tracing is enabled. The main
     * graph logs events from its subgraphs as well.
     *
     * @private
     * @param {string} event
     * @param {any} payload
     */
    private traceEvent;
    /**
     * Emit a network lifecycle event, buffering events emitted before the
     * network has started and flushing the buffer on start. Errors, icons, and
     * network end are emitted immediately.
     *
     * @protected
     * @param {string} event
     * @param {any} payload
     */
    protected bufferedEmit(event: string, payload: any): void;
    /**
     * Load a component instance by name through the network's component
     * loader.
     *
     * @param {string} component
     * @param {Object<string, any>} metadata
     * @returns {Promise<import("./Component.js").Component>}
     */
    load(component: string, metadata: {
        [x: string]: any;
    }): Promise<import("./Component.js").Component>;
    /**
     * Add a process to the network. The process is also registered with the
     * current graph. Processes can be added at start-up time or later; the
     * node definition carries the component to instantiate and its metadata.
     *
     * @param {import("@noflo/graph").GraphNode} node
     * @param {Object} [options]
     * @returns {Promise<NetworkProcess>}
     */
    addNode(node: import("@noflo/graph").GraphNode, options?: any): Promise<NetworkProcess>;
    /**
     * Remove a process from the network. The process is shut down and also
     * removed from the current graph.
     *
     * @param {import("@noflo/graph").GraphNode} node
     * @returns {Promise<void>}
     */
    removeNode(node: import("@noflo/graph").GraphNode): Promise<void>;
    /**
     * Rename a process in the network. Renaming also rewrites the process's
     * entry in the current graph, informing the ports of the new name.
     *
     * @param {string} oldId
     * @param {string} newId
     * @returns {Promise<void>}
     */
    renameNode(oldId: string, newId: string): Promise<void>;
    /**
     * Get a process of this network by its node id.
     *
     * @param {string} id - Identifier of the process
     * @returns {NetworkProcess|void}
     */
    getNode(id: string): NetworkProcess | void;
    /**
     * Wire the network up: instantiate every node, edge, and IIP from the
     * current graph, then attach default-value sockets. This is the step that
     * turns a graph model into running processes and connected sockets.
     *
     * @returns {Promise<this>}
     */
    connect(): Promise<Network>;
    /**
     * Subscribe to a subgraph component's internal network, re-emitting its
     * `ip` and `process-error` events with the subgraph path prepended.
     *
     * @private
     * @param {NetworkProcess} node
     */
    private subscribeSubgraph;
    /**
     * Subscribe to events from a socket: forward packet traffic to the edge
     * observers and the network `ip` event, and escalate process errors when
     * nobody listens.
     *
     * @param {internalSocket.InternalSocket} socket
     */
    subscribeSocket(socket: internalSocket.InternalSocket): void;
    subscribeNode(node: any): void;
    /**
     * Wait until a node's component is ready to be wired up, rejecting when
     * the node or its component is missing.
     *
     * @protected
     * @param {string} node
     * @param {string} direction
     * @returns Promise<NetworkProcess>
     */
    protected ensureNode(node: string, direction: string): Promise<any>;
    /**
     * Register a transport-level observer for every edge in this network:
     * the middleware sees each Information Packet on each edge before it is
     * delivered, as `(ip, socket, next)`. Call `next()` to continue delivery.
     * Applies to edges wired before and after registration. This is the
     * observability hook for fbp-protocol and Flowtrace; packet tracing via
     * network events is unaffected.
     *
     * @param {(ip: any, socket: internalSocket.InternalSocket, next: () => void) => void} callback
     * @returns {this}
     */
    observe(callback: (ip: any, socket: internalSocket.InternalSocket, next: () => void) => void): this;
    /**
     * Add a connection to the network: create the socket, attach it between
     * the two ports, and register the edge with the current graph.
     *
     * @param {import("@noflo/graph").GraphEdge} edge
     * @param {Object} [options]
     * @returns {Promise<internalSocket.InternalSocket>}
     */
    addEdge(edge: import("@noflo/graph").GraphEdge, options?: any): Promise<internalSocket.InternalSocket>;
    /**
     * Remove a connection from the network: detach the socket from both of
     * its ports and remove the edge from the current graph.
     *
     * @param {import("@noflo/graph").GraphEdge} edge
     * @returns {Promise<void>}
     */
    removeEdge(edge: import("@noflo/graph").GraphEdge): Promise<void>;
    /**
     * Add an initial Information Packet to the network: create and attach its
     * socket, queue the packet, and register the IIP with the current graph.
     * When the network is running, the IIP is sent immediately.
     *
     * @param {import("@noflo/graph").GraphIIP} initializer
     * @param {Object} [options]
     * @returns {Promise<internalSocket.InternalSocket>}
     */
    addInitial(initializer: import("@noflo/graph").GraphIIP, options?: any): Promise<internalSocket.InternalSocket>;
    /**
     * Send one transient packet into a process inport without changing the
     * graph: the packet rides a temporary boundary socket — attach, send,
     * sender-side disconnect — and leaves no IIP in the graph, nothing in
     * the restart replay queue, and no connection behind. This is the
     * injection lever for runtimes that receive single packets from the
     * wire (`0x47 CMD_PACKET_SEND`): unlike the IIP path — where every
     * injection is graph state that converges to clients and survives a
     * restart — thousands of transient invocations leave no residue.
     *
     * @param {{ to: { node: string, port: string, index?: number }, data: any, metadata?: Object<string, any> }} initializer
     *   The target port ref and the packet value, in the edge-ref shape the
     *   graph model uses.
     * @returns {Promise<void>} Resolves when the packet has been delivered
     *   and the boundary has reached end of transmission.
     */
    sendBoundaryPacket(initializer: {
        to: {
            node: string;
            port: string;
            index?: number;
        };
        data: any;
        metadata?: {
            [x: string]: any;
        };
    }): Promise<void>;
    /**
     * Attach a persistent external driver socket to a process inport,
     * without sending anything. Unlike the IIP path — where each injection
     * is a self-contained single-packet stream that disconnects after its
     * packet — the driver socket stays connected: each `send()`/`post()` on
     * the returned socket delivers through the normal edge path with back
     * pressure respected, the receiving port stays connected (not at EOT),
     * and `disconnect()` marks the port at end of transmission, driving the
     * drain-based network closing cascade. This is the embedder and runtime
     * lever for boundary end-of-transmission: the boundary owns EOT, and a
     * driver is how an outside sender exercises it across multiple packets
     * (work documents #40, #45).
     *
     * The caller keeps the returned socket and is responsible for
     * disconnecting it; a driver left open keeps the network from ending.
     * Attaching does not change the network's run state.
     *
     * @param {{ node: string, port: string, index?: number }} initializer
     * @param {Object} [options]
     * @param {Object} [options.metadata]
     * @returns {Promise<internalSocket.InternalSocket>} The attached driver
     *   socket
     */
    addDriver(initializer: {
        node: string;
        port: string;
        index?: number;
    }, options?: {
        metadata?: any;
    }): Promise<internalSocket.InternalSocket>;
    /**
     * Remove an initial Information Packet from the network and the current
     * graph.
     *
     * @param {import("@noflo/graph").GraphIIP} initializer
     * @returns {Promise<void>}
     */
    removeInitial(initializer: import("@noflo/graph").GraphIIP): Promise<void>;
    /**
     * Remove the edge matching the given connection from the graph.
     *
     * @param {import("@noflo/graph").GraphEdge} edge
     * @returns {void}
     */
    removeGraphEdge(edge: import("@noflo/graph").GraphEdge): void;
    /**
     * Remove the IIP matching the given initializer from the graph.
     *
     * @param {import("@noflo/graph").GraphIIP} iip
     * @returns {void}
     */
    removeGraphIIP(iip: import("@noflo/graph").GraphIIP): void;
    /**
     * Send all queued initial Information Packets and clear the queue.
     *
     * @returns Promise<void>
     */
    sendInitials(): Promise<void>;
    /**
     * Check whether the network is currently started.
     *
     * @returns {boolean}
     */
    isStarted(): boolean;
    /**
     * Check whether the network is currently stopped.
     *
     * @returns {boolean}
     */
    isStopped(): boolean;
    /**
     * Check whether the network has any actively processing components.
     *
     * @returns {boolean}
     */
    isRunning(): boolean;
    /**
     * Start every component in the network, in parallel.
     *
     * @protected
     * @returns Promise<void>
     */
    protected startComponents(): Promise<void>;
    /**
     * Start the network: start all components, send the initial Information
     * Packets. Starting an already-started
     * network stops it first.
     *
     * @returns {Promise<this>}
     */
    start(): Promise<Network>;
    /**
     * Stop the network: disconnect all connections and shut every component
     * down. Stopping an already-stopped network resolves immediately.
     *
     * @returns {Promise<this>}
     */
    stop(): Promise<Network>;
    /**
     * Mark the network started or ended, emitting the corresponding lifecycle
     * event and maintaining the start-up timestamp.
     *
     * @param {boolean} started
     */
    setStarted(started: boolean): void;
    /**
     * End the network when its boundary inputs are all at end of transmission and
     * the network is quiescent (work document #45): no open activation, no
     * buffered deliverable data, no packet in flight on any edge. The
     * boundary owns end-of-transmission — a network's own inports (exported
     * ports and IIP feeds) are what can reach EOT; internal edges and cycles
     * need no closedown, because a quiescent network with all sources
     * finished is absorbing: no future event can occur inside it. A network
     * whose boundary inputs never terminate (long-running graphs, remote
     * subgraphs, generators) never ends.
     *
     * The evaluation is a pure predicate over state transitions — boundary
     * EOT arrivals, activation closes, buffer consumption, edge delivery —
     * with no quiet-window timer.
     *
     * @protected
     * @returns {void}
     */
    protected scheduleClosingCheck(): void;
    /**
     * Get the current debug mode of the network.
     *
     * @returns {boolean}
     */
    getDebug(): boolean;
    /**
     * Enable or disable debug mode, propagating the setting to all sockets and
     * subgraph networks.
     *
     * @param {boolean} active
     */
    setDebug(active: boolean): void;
    /**
     * Enable Flowtrace recording for this network, registering the graph and
     * all existing subgraph networks under the given name. Passing a falsy
     * value disables tracing.
     *
     * @param {import("./Flowtrace.js").Flowtrace|null} flowtrace
     * @param {string|null} [name]
     * @param {boolean} [main]
     */
    setFlowtrace(flowtrace: import("./Flowtrace.js").Flowtrace | null, name?: string | null, main?: boolean): void;
    #private;
}
export type NetworkProcess = {
    id: string;
    componentName?: string;
    component?: import("./Component.js").Component;
};
export type NetworkIIP = {
    socket: internalSocket.InternalSocket;
    data: any;
};
export type NetworkEvent = {
    type: string;
    payload: any;
};
export type NetworkOwnOptions = {
    /**
     * - Component loader instance to use, if any
     */
    componentLoader?: ComponentLoader;
    /**
     * - Application-supplied component registry, used to construct a loader when no loader is given
     */
    registry?: import("./ComponentLoader.js").ComponentRegistry;
    /**
     * - Flowtrace instance to use for tracing this network run
     */
    flowtrace?: import("./Flowtrace.js").Flowtrace;
    /**
     * - Make Information Packet delivery asynchronous
     */
    asyncDelivery?: boolean;
    /**
     * - The coalescing window for the drain-based closing evaluation; the end fires at the first evaluation after the state completes
     */
    closingDebounceMs?: number;
    /**
     * - Default backpressure buffer size for all edges in this network; null = unbounded
     */
    highWaterMark?: number | null;
    /**
     * - Pre-built component instances to use instead of loading the node's component through the loader, keyed by node id. For embedding APIs that need the instance for port introspection before the network builds: the component is constructed once, not once for introspection and once again in the network (GitHub issue #608)
     */
    instances?: {
        [x: string]: import("./Component.js").Component;
    };
};
export type NetworkOptions = NetworkOwnOptions & import("./ComponentLoader.js").ComponentLoaderOptions;
import * as internalSocket from "./InternalSocket.js";
import { ComponentLoader } from "./ComponentLoader.js";
export {};
