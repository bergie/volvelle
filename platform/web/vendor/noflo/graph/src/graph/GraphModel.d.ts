/**
 * The native graph model. See the {@link module:GraphModel module doc} for
 * the mode split and event contract.
 */
export class GraphModel extends EventTarget {
    /**
     * Rebuild a model from a canonical representation produced by
     * {@link GraphModel#serialize}.
     *
     * @param {CanonicalGraph} canonical
     * @returns {GraphModel}
     */
    static fromCanonical(canonical: CanonicalGraph): GraphModel;
    /**
     * @param {GraphModelOptions} [options]
     */
    constructor(options?: GraphModelOptions);
    /**
     * @param {string} value
     */
    set name(arg: string);
    /**
     * @returns {string|undefined}
     */
    get name(): string;
    /**
     * Return a mutable deep clone of the graph-level metadata.
     *
     * @returns {Object<string, any>}
     */
    graphMetadata(): {
        [x: string]: any;
    };
    /**
     * Set a graph-level metadata key.
     *
     * @param {string} key
     * @param {any} value
     * @returns {void}
     */
    setGraphMetadata(key: string, value: any): void;
    /**
     * Remove a graph-level metadata key.
     *
     * @param {string} key
     * @returns {void}
     */
    removeGraphMetadata(key: string): void;
    /**
     * Add a node. When `entity_id` is omitted a compact generated id is
     * assigned (`n1`, `n2`, …). Node ids are unique within the graph. The
     * `component` may be omitted for placeholder nodes — the engine
     * registers them without instantiating a process.
     *
     * @param {{ entity_id?: string, component?: string, metadata?: Object<string, any> }} definition
     * @returns {GraphNode} The frozen stored entity
     */
    addNode(definition: {
        entity_id?: string;
        component?: string;
        metadata?: {
            [x: string]: any;
        };
    }): GraphNode;
    /**
     * @param {string} entityId
     * @returns {GraphNode|undefined}
     */
    node(entityId: string): GraphNode | undefined;
    /**
     * @param {string} entityId
     * @returns {boolean}
     */
    hasNode(entityId: string): boolean;
    /**
     * All nodes, in insertion order.
     *
     * @returns {GraphNode[]}
     */
    nodes(): GraphNode[];
    /**
     * Rename a node, rewriting every reference: edges, IIPs, exports, and
     * group memberships keep pointing at the same node under its new id.
     * Emits `renameNode` after the change events of rewritten references.
     *
     * @param {string} previous
     * @param {string} next
     * @returns {GraphNode} The renamed entity
     */
    renameNode(previous: string, next: string): GraphNode;
    /**
     * Remove a node and everything attached to it: incident edges, IIPs
     * targeting it, exports exposing it, and its group memberships. Each
     * removal emits its own event; `removeNode` is emitted last.
     *
     * @param {string} entityId
     * @returns {GraphNode} The removed entity
     */
    removeNode(entityId: string): GraphNode;
    /**
     * Set one metadata key on a node.
     *
     * @param {string} entityId
     * @param {string} key
     * @param {any} value - Pass `undefined` to remove the key
     * @returns {GraphNode} The updated entity
     */
    setNodeMetadata(entityId: string, key: string, value: any): GraphNode;
    /**
     * Add an edge between two existing node ports. Duplicate edges (same
     * source and target pair) are rejected.
     *
     * @param {{ from: GraphPortRef, to: GraphPortRef, metadata?: Object<string, any>, entity_id?: string }} definition
     * @returns {GraphEdge} The frozen stored entity
     */
    addEdge(definition: {
        from: GraphPortRef;
        to: GraphPortRef;
        metadata?: {
            [x: string]: any;
        };
        entity_id?: string;
    }): GraphEdge;
    /**
     * @param {string} entityId
     * @returns {GraphEdge|undefined}
     */
    edge(entityId: string): GraphEdge | undefined;
    /**
     * All edges, in insertion order.
     *
     * @returns {GraphEdge[]}
     */
    edges(): GraphEdge[];
    /**
     * All edges with the given node as their source.
     *
     * @param {string} nodeId
     * @returns {GraphEdge[]}
     */
    edgesFrom(nodeId: string): GraphEdge[];
    /**
     * All edges with the given node as their target.
     *
     * @param {string} nodeId
     * @returns {GraphEdge[]}
     */
    edgesTo(nodeId: string): GraphEdge[];
    /**
     * @param {string} entityId
     * @returns {GraphEdge} The removed entity
     */
    removeEdge(entityId: string): GraphEdge;
    /**
     * Set one metadata key on an edge.
     *
     * @param {string} entityId
     * @param {string} key
     * @param {any} value
     * @returns {GraphEdge}
     */
    setEdgeMetadata(entityId: string, key: string, value: any): GraphEdge;
    /**
     * Add an initial Information Packet targeting an existing node port.
     *
     * @param {{ data: any, to: GraphPortRef, metadata?: Object<string, any>, entity_id?: string }} definition
     * @returns {GraphIIP} The frozen stored entity
     */
    addIIP(definition: {
        data: any;
        to: GraphPortRef;
        metadata?: {
            [x: string]: any;
        };
        entity_id?: string;
    }): GraphIIP;
    /**
     * @param {string} entityId
     * @returns {GraphIIP|undefined}
     */
    iip(entityId: string): GraphIIP | undefined;
    /**
     * All IIPs, in insertion order.
     *
     * @returns {GraphIIP[]}
     */
    iips(): GraphIIP[];
    /**
     * @param {string} entityId
     * @returns {GraphIIP} The removed entity
     */
    removeIIP(entityId: string): GraphIIP;
    /**
     * Set one metadata key on an IIP.
     *
     * @param {string} entityId
     * @param {string} key
     * @param {any} value
     * @returns {GraphIIP}
     */
    setIIPMetadata(entityId: string, key: string, value: any): GraphIIP;
    /**
     * Add an export exposing an internal port on the graph boundary. Public
     * names are unique within their direction.
     *
     * @param {{ direction: "inport"|"outport", public: string, internal: GraphPortRef, metadata?: Object<string, any>, entity_id?: string }} definition
     * @returns {GraphExport} The frozen stored entity
     */
    addExport(definition: {
        direction: "inport" | "outport";
        public: string;
        internal: GraphPortRef;
        metadata?: {
            [x: string]: any;
        };
        entity_id?: string;
    }): GraphExport;
    /**
     * @param {string} entityId
     * @returns {GraphExport|undefined}
     */
    export(entityId: string): GraphExport | undefined;
    /**
     * All exports, in insertion order.
     *
     * @returns {GraphExport[]}
     */
    exports(): GraphExport[];
    /**
     * @param {string} entityId
     * @returns {GraphExport} The removed entity
     */
    removeExport(entityId: string): GraphExport;
    /**
     * Set one metadata key on an export.
     *
     * @param {string} entityId
     * @param {string} key
     * @param {any} value
     * @returns {GraphExport}
     */
    setExportMetadata(entityId: string, key: string, value: any): GraphExport;
    /**
     * Add a visual-only group over existing nodes.
     *
     * @param {{ name: string, nodes: readonly string[], metadata?: Object<string, any>, entity_id?: string }} definition
     * @returns {GraphGroup} The frozen stored entity
     */
    addGroup(definition: {
        name: string;
        nodes: readonly string[];
        metadata?: {
            [x: string]: any;
        };
        entity_id?: string;
    }): GraphGroup;
    /**
     * @param {string} entityId
     * @returns {GraphGroup|undefined}
     */
    group(entityId: string): GraphGroup | undefined;
    /**
     * All groups, in insertion order.
     *
     * @returns {GraphGroup[]}
     */
    groups(): GraphGroup[];
    /**
     * @param {string} entityId
     * @returns {GraphGroup} The removed entity
     */
    removeGroup(entityId: string): GraphGroup;
    /**
     * Set one metadata key on a group.
     *
     * @param {string} entityId
     * @param {string} key
     * @param {any} value
     * @returns {GraphGroup}
     */
    setGroupMetadata(entityId: string, key: string, value: any): GraphGroup;
    /**
     * Canonical, deterministic representation: entity collections sorted by
     * `entity_id`, graph metadata as-is. Two models holding the same graph
     * serialize identically regardless of the order entities were added in.
     *
     * @returns {CanonicalGraph}
     */
    serialize(): CanonicalGraph;
    /**
     * Canonical JSON string for content addressing (epoch snapshots).
     *
     * @returns {string}
     */
    canonicalString(): string;
    /**
     * Deep clone of the whole model.
     *
     * @returns {GraphModel}
     */
    clone(): GraphModel;
    #private;
}
/**
 * A process instance in the graph.
 */
export type GraphNode = import("./entities.js").GraphNode;
/**
 * A connection between two node ports.
 */
export type GraphEdge = import("./entities.js").GraphEdge;
/**
 * An initial Information Packet targeting a node port.
 */
export type GraphIIP = import("./entities.js").GraphIIP;
/**
 * A public port exposing part of the graph boundary.
 */
export type GraphExport = import("./entities.js").GraphExport;
/**
 * A named, visual-only collection of nodes.
 */
export type GraphGroup = import("./entities.js").GraphGroup;
/**
 * The five first-class entity kinds, in canonical order.
 */
export type EntityKind = import("./entities.js").EntityKind;
/**
 * Reference to one end of a connection: a node and one of its ports.
 */
export type GraphPortRef = import("./entities.js").GraphPortRef;
/**
 * Options for constructing a graph model.
 */
export type GraphModelOptions = {
    /**
     * - Optional graph name
     */
    name?: string;
};
export type CanonicalGraph = {
    name?: string;
    /**
     * - Graph-level metadata
     */
    metadata: {
        [x: string]: any;
    };
    /**
     * - Sorted by `entity_id`
     */
    nodes: GraphNode[];
    /**
     * - Sorted by `entity_id`
     */
    edges: GraphEdge[];
    /**
     * - Sorted by `entity_id`
     */
    iips: GraphIIP[];
    /**
     * - Sorted by `entity_id`
     */
    exports: GraphExport[];
    /**
     * - Sorted by `entity_id`
     */
    groups: GraphGroup[];
};
