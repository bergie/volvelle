/**
 * Compare two port references for identity: same node, port, and array
 * slot (where `undefined` and absence both mean "not addressable").
 *
 * @param {GraphPortRef} a
 * @param {GraphPortRef} b
 * @returns {boolean}
 */
export function sameRef(a: GraphPortRef, b: GraphPortRef): boolean;
/**
 * @param {unknown} value
 * @param {string} field
 * @returns {string}
 */
export function requireString(value: unknown, field: string): string;
/**
 * @param {unknown} value
 * @param {string} field
 * @returns {GraphPortRef}
 */
export function requirePortRef(value: unknown, field: string): GraphPortRef;
/**
 * Validate an optional metadata map and return a deep-frozen clone.
 *
 * @param {unknown} value
 * @param {string} field
 * @returns {Object<string, any>|undefined} Frozen clone, or undefined when absent
 */
export function freezeMetadata(value: unknown, field: string): {
    [x: string]: any;
} | undefined;
/**
 * Prepare an IIP payload for storage: deep-frozen, and detached from the
 * caller's object where possible.
 *
 * JSON-able payloads are structured-cloned first, so later mutations of the
 * caller's object cannot leak into graph state. Payloads that cannot be
 * structured-cloned (for example callbacks) are frozen and stored by
 * reference.
 *
 * @param {any} value
 * @returns {any} Frozen payload
 */
export function freezeIipData(value: any): any;
/**
 * @param {any} value
 * @returns {any}
 */
export function deepFreeze(value: any): any;
/**
 * Generate a compact entity id for a kind. Plain mode uses per-graph
 * monotonic counters; CRDT mode will namespace these per client later.
 *
 * @param {EntityKind} kind
 * @param {number} counter
 * @returns {string}
 */
export function makeEntityId(kind: EntityKind, counter: number): string;
/**
 * Compare two entities by id for canonical (deterministic) ordering.
 *
 * @param {{ entity_id: string }} a
 * @param {{ entity_id: string }} b
 * @returns {number}
 */
export function compareEntityIds(a: {
    entity_id: string;
}, b: {
    entity_id: string;
}): number;
/**
 * (c) 2021-2026 Henri Bergius
 * SPDX-License-Identifier: MIT
 * @file entities module
 * @description Entity shapes and validation for the NoFlo 2.x native graph
 *   model (work document #10).
 *
 *   The model has five first-class entity kinds — Node, Edge, IIP, Export,
 *   and Group — chosen to map one-to-one to the FBP Protocol 2.0 op types.
 *   Every entity carries:
 *
 *   - `entity_id` — the stable reference key within one graph. In plain mode
 *     it doubles as the user-facing node name; the FBP JSON interchange maps
 *     the JSON `id` field onto it. CRDT mode layers compact, client-scoped
 *     identifiers on top in a later slice.
 *   - `metadata` — an optional JSON-able key/value map. UI-only state
 *     (colors, layout hints, tracepoint config) lives here; in CRDT mode it
 *     converges as a separate last-writer-wins sub-state, so constrained
 *     nodes can drop it without breaking structural convergence.
 *
 *   Entities are validated on construction and frozen. The only mutation
 *   path is through the {@link import("./GraphModel.js").GraphModel} setters,
 *   which emit change events and replace the entity wholesale.
 */
/**
 * Reference to one end of a connection: a node (by `entity_id`) and one of
 * its ports. Addressable (array) ports target a specific slot through the
 * optional `index`.
 *
 * @typedef {Object} GraphPortRef
 * @property {string} node - `entity_id` of the referenced node
 * @property {string} port - Port name on that node
 * @property {number} [index] - Slot index for addressable ports
 */
/**
 * A process instance in the graph.
 *
 * @typedef {Object} GraphNode
 * @property {string} entity_id - Stable reference key; the node name
 * @property {string} [component] - Component the node instantiates; absent for placeholder nodes
 * @property {Object<string, any>} [metadata] - JSON-able key/value map
 */
/**
 * A connection between two node ports.
 *
 * @typedef {Object} GraphEdge
 * @property {string} entity_id - Stable reference key
 * @property {GraphPortRef} from - Source port
 * @property {GraphPortRef} to - Target port
 * @property {Object<string, any>} [metadata] - JSON-able key/value map
 */
/**
 * An Information Packet injected into the graph at network start.
 *
 * @typedef {Object} GraphIIP
 * @property {string} entity_id - Stable reference key
 * @property {{ data: any }} from - The initial data payload
 * @property {GraphPortRef} to - Target port receiving the data
 * @property {Object<string, any>} [metadata] - JSON-able key/value map
 */
/**
 * A public port exposing part of the graph boundary, as `INPORT`/`OUTPORT`
 * does in the .fbp DSL. Exports are first-class entities: they participate
 * in CRDT convergence and round-trip through FBP JSON.
 *
 * @typedef {Object} GraphExport
 * @property {string} entity_id - Stable reference key
 * @property {"inport"|"outport"} direction - Which boundary the export serves
 * @property {GraphPortRef} internal - The internal port being exposed
 * @property {string} public - Public name of the exported port
 * @property {Object<string, any>} [metadata] - JSON-able key/value map
 */
/**
 * A named, visual-only collection of nodes. Groups have no runtime
 * semantics — the engine ignores them — but survive CRDT convergence and
 * round-trip through FBP JSON. There are no spatial bounds: the UI derives
 * the visual rectangle from member node positions at render time.
 *
 * @typedef {Object} GraphGroup
 * @property {string} entity_id - Stable reference key
 * @property {string} name - Group name
 * @property {readonly string[]} nodes - `entity_id`s of member nodes
 * @property {Object<string, any>} [metadata] - JSON-able key/value map
 */
/**
 * @typedef {"node"|"edge"|"iip"|"export"|"group"} EntityKind
 */
/**
 * All entity kinds, in canonical (serialization) order.
 *
 * @type {EntityKind[]}
 */
export const entityKinds: EntityKind[];
/**
 * Error thrown for invalid entity shapes or referential integrity
 * violations (for example an edge referencing a node that does not exist).
 * Distinguishable from programming errors (`TypeError`) so the engine seam
 * and the CRDT layer can tell user-data problems from bugs.
 */
export class GraphModelError extends Error {
    /**
     * @param {string} message
     */
    constructor(message: string);
}
/**
 * Reference to one end of a connection: a node (by `entity_id`) and one of
 * its ports. Addressable (array) ports target a specific slot through the
 * optional `index`.
 */
export type GraphPortRef = {
    /**
     * - `entity_id` of the referenced node
     */
    node: string;
    /**
     * - Port name on that node
     */
    port: string;
    /**
     * - Slot index for addressable ports
     */
    index?: number;
};
/**
 * A process instance in the graph.
 */
export type GraphNode = {
    /**
     * - Stable reference key; the node name
     */
    entity_id: string;
    /**
     * - Component the node instantiates; absent for placeholder nodes
     */
    component?: string;
    /**
     * - JSON-able key/value map
     */
    metadata?: {
        [x: string]: any;
    };
};
/**
 * A connection between two node ports.
 */
export type GraphEdge = {
    /**
     * - Stable reference key
     */
    entity_id: string;
    /**
     * - Source port
     */
    from: GraphPortRef;
    /**
     * - Target port
     */
    to: GraphPortRef;
    /**
     * - JSON-able key/value map
     */
    metadata?: {
        [x: string]: any;
    };
};
/**
 * An Information Packet injected into the graph at network start.
 */
export type GraphIIP = {
    /**
     * - Stable reference key
     */
    entity_id: string;
    /**
     * - The initial data payload
     */
    from: {
        data: any;
    };
    /**
     * - Target port receiving the data
     */
    to: GraphPortRef;
    /**
     * - JSON-able key/value map
     */
    metadata?: {
        [x: string]: any;
    };
};
/**
 * A public port exposing part of the graph boundary, as `INPORT`/`OUTPORT`
 * does in the .fbp DSL. Exports are first-class entities: they participate
 * in CRDT convergence and round-trip through FBP JSON.
 */
export type GraphExport = {
    /**
     * - Stable reference key
     */
    entity_id: string;
    /**
     * - Which boundary the export serves
     */
    direction: "inport" | "outport";
    /**
     * - The internal port being exposed
     */
    internal: GraphPortRef;
    /**
     * - Public name of the exported port
     */
    public: string;
    /**
     * - JSON-able key/value map
     */
    metadata?: {
        [x: string]: any;
    };
};
/**
 * A named, visual-only collection of nodes. Groups have no runtime
 * semantics — the engine ignores them — but survive CRDT convergence and
 * round-trip through FBP JSON. There are no spatial bounds: the UI derives
 * the visual rectangle from member node positions at render time.
 */
export type GraphGroup = {
    /**
     * - Stable reference key
     */
    entity_id: string;
    /**
     * - Group name
     */
    name: string;
    /**
     * - `entity_id`s of member nodes
     */
    nodes: readonly string[];
    /**
     * - JSON-able key/value map
     */
    metadata?: {
        [x: string]: any;
    };
};
export type EntityKind = "node" | "edge" | "iip" | "export" | "group";
