/**
 * Render a canonical graph document as a Graphviz DOT digraph.
 *
 * The input is the `GraphModel.serialize()` shape; a plain object with
 * the same fields is accepted equally. Node ids are the canonical
 * `entity_id` values.
 *
 * @param {CanonicalGraph} graph
 * @returns {string} The DOT source, newline-terminated
 */
export function toDOT(graph: CanonicalGraph): string;
/**
 * The canonical graph document shape (`GraphModel.serialize()`).
 */
export type CanonicalGraph = import("./graph/GraphModel.js").CanonicalGraph;
