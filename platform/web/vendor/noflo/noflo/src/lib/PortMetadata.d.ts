/**
 * Read the `noflo.*` overrides from node metadata, resolve them against
 * the component's declared ports, and apply them to the instance.
 * Validation is loud: unknown `noflo.*` keys, nonexistent ports,
 * non-string names, and mistyped values are errors — never silent
 * ignores.
 *
 * @param {import("./Component.js").Component} component
 * @param {Object<string, any>} [metadata] - The node's metadata; the
 *   `noflo.*` keys carry the overrides
 * @returns {void}
 */
export function applyPortMetadata(component: import("./Component.js").Component, metadata?: {
    [x: string]: any;
}): void;
/**
 * Per-instance port-behavior overrides (work document #44): the `noflo.*`
 * node-metadata keys the Network applies to a component instance after
 * instantiation and before wiring. The vocabulary is core-owned — these
 * keys tweak Process API semantics, and no other namespace may re-declare
 * them (the publish gate enforces the namespace reservation; work
 * documents #37/#44).
 *
 * **Schema touchpoint**: the keys and their shapes are declared by the
 * `noflo/port-behavior` metadata schema — shipped as this package's
 * `schemas/port-behavior.json` artifact, pinned in the package manifest's
 * schemas table, and loaded into a runtime's schema table at startup
 * (the work document #37 Two-Step Cache: clients fetch it by digest via
 * `0x29`). Components opt in by composing the keys into their config
 * schemas — the publish-time contract (work documents #37/#25). This
 * module is the runtime consumer: it validates the subset a running
 * network can check (key recognition, port existence, value shapes) and
 * leaves the publish-time contracts to the gate.
 *
 * The keys and their shapes:
 *
 * - `noflo.control: string[]` — the instance's complete set of gate
 *   inports. The list replaces the component's declared control set:
 *   a listed name is promoted to the gate model (standing,
 *   non-consumingly-read configuration whose arrivals re-fire pending
 *   work per scope), an unlisted control port is demoted to a direct
 *   firing edge. Unlisted data ports are unaffected (work document #47).
 * - `noflo.scoped: object` — inport-name → boolean. Flipping re-prepares
 *   the port's buffer structures. The outport side is not supported: its
 *   flip interacts with the ordered-output and forwarding machinery, and
 *   the semantics need their own design pass.
 * - `noflo.forwardBrackets: object` — inport → outports array (the same
 *   shape as the component option; an empty array is the framing
 *   termination declaration, work document #47). An instance entry
 *   replaces the component's declared rule for that inport; unlisted
 *   inports keep their declared or built-in rules.
 *
 * Overrides apply to the instance only: the loader instantiates one
 * component per node, so a second instance of the same component keeps
 * its declared behavior. The zero-regression posture: a node without
 * `noflo.*` metadata is untouched.
 *
 * **Call before wiring**: a `noflo.scoped` flip re-prepares the port's
 * buffer structures, discarding buffered state. The network path applies
 * the helper pre-wiring, where there is nothing buffered; direct API
 * callers must honor the same contract.
 *
 * Subgraph nodes are out of scope: a `noflo.*` override on a subgraph
 * node's exported ports has undefined relay semantics (the wrapper's
 * relay machinery was not designed against per-instance port knobs), and
 * the network path rejects it.
 */
/**
 * The `noflo.*` keys this helper recognizes, as declared by the
 * `schemas/port-behavior.json` artifact. Runtime validation only: a key
 * outside this set is an error, because the `noflo` namespace is
 * core-owned and nothing else may extend it.
 *
 * @type {string[]}
 */
export const PORT_BEHAVIOR_KEYS: string[];
