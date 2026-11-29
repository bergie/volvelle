/**
 * Create a namespaced debug logger. When the namespace is not enabled,
 * the returned function is a no-op costing one pattern check per call.
 *
 * Enabled namespaces log to `console.debug` (browsers, with CSS
 * styling) or `console.error` (Node.js, with ANSI colors — matching
 * the `debug` module's stderr stream so standard output stays clean).
 *
 * @example
 * const log = createDebug("noflo:graph");
 * log("CRDT sync completed", { nodes: 12, edges: 15 });
 *
 * @param {string} namespace - Dot-separated logger namespace, e.g. `noflo:component:send`
 * @returns {((...args: any[]) => void) & { enabled: boolean }}
 */
export function createDebug(namespace: string): ((...args: any[]) => void) & {
    enabled: boolean;
};
export type PatternMatcher = {
    regex: RegExp;
    negate: boolean;
};
