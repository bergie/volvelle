export { stableStringify } from "./graph/canonical.js";
export { GraphModel } from "./graph/GraphModel.js";
export { toDOT } from "./toDot.js";
/**
 * Reference to one end of a connection: a node (by `entity_id`) and one of
 * its ports. Addressable (array) ports target a specific slot through the
 * optional `index`.
 */
export type GraphPortRef = import("./graph/entities.js").GraphPortRef;
/**
 * A process instance in the graph.
 */
export type GraphNode = import("./graph/entities.js").GraphNode;
/**
 * A connection between two node ports.
 */
export type GraphEdge = import("./graph/entities.js").GraphEdge;
/**
 * An Information Packet injected into the graph at network start.
 */
export type GraphIIP = import("./graph/entities.js").GraphIIP;
/**
 * A public port exposing part of the graph boundary, as `INPORT`/`OUTPORT`
 * does in the .fbp DSL.
 */
export type GraphExport = import("./graph/entities.js").GraphExport;
/**
 * A named, visual-only collection of nodes.
 */
export type GraphGroup = import("./graph/entities.js").GraphGroup;
/**
 * The five first-class entity kinds, in canonical (serialization) order.
 */
export type EntityKind = import("./graph/entities.js").EntityKind;
export { entityKinds, GraphModelError, sameRef } from "./graph/entities.js";
export { exportFbpJson, importFbpJson } from "./graph/fbpJson.js";
