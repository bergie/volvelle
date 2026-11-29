/**
 * The error a stub component raises when a data packet reaches a component
 * that has no implementation (work document #19). The dedicated class lets
 * runtimes classify the failure on the wire — the FBP protocol's
 * `STUB_ERROR` telemetry event keys on the error `name` — instead of
 * string-parsing messages, and carries the component name so the run shows
 * exactly where the program stops being real.
 *
 * The stub failing is the feature: a data packet reaching a stub means the
 * graph has run past its implemented surface.
 */
export class StubNotImplementedError extends Error {
    /**
     * @param {string} componentName - Full name of the unimplemented component
     * @param {string|null} [portName] - The triggering inport the data
     *   packet arrived on, when known
     */
    constructor(componentName: string, portName?: string | null);
    /** Name of the unimplemented component the error was raised for */
    componentName: string;
}
/**
 * The packet policy of a stub component: what happens when a data packet
 * arrives on a triggering inport.
 *
 * @typedef {"throw"|"drop"} StubPacketPolicy
 */
/**
 * Options for constructing a StubComponent: the component's declared
 * signature expressed as plain NoFlo port options, plus the stub-specific
 * packet policy.
 *
 * @typedef {import("../lib/Component.js").ComponentOptions & {
 *   name?: string,
 *   onPacket?: StubPacketPolicy
 * }} StubComponentOptions
 */
/**
 * A signature-only placeholder component (work document #19).
 *
 * Top-down design (noflo/noflo#593) means graphs reference component names
 * that have no implementation yet — only a declared signature: ports with
 * datatypes and control flags. The StubComponent is the canonical class the
 * component registry hands back for such names (and the class a materialized
 * signature sidecar instantiates): every consumer of the registry contract
 * gets the same placeholder instead of hand-rolling one.
 *
 * Behavior contract:
 *
 * - **Silent placeholder**: bracket forwarding is off (`forwardBrackets:
 *   {}`) and output ports are never sourced. Outports are still declared —
 *   graphs validate, edges attach, UIs render — but a placeholder that
 *   emits anything would be lying about having an implementation.
 * - **Data packets fail loudly by default**: a data IP on a triggering
 *   inport raises {@link StubNotImplementedError} through
 *   `output.error` — sent to a connected `error` outport when the signature
 *   declares one, escalated to the network's `process-error` otherwise.
 *   The opt-in `onPacket: "drop"` policy consumes and discards data
 *   instead, for structural dry-runs, performance tests, and demos.
 * - **Control inports are exempt**: `control: true` inports are gate ports
 *   the engine never fires the process for, so configuring an unimplemented
 *   component never throws. Config redelivery comes from initials re-sent
 *   at each network start — not from buffer retention.
 * - **Brackets are always absorbed**: consumed, never emitted. A pure
 *   bracket-heavy stream without data stays silent even under the `throw`
 *   policy — no data arrived, so nothing is unimplemented about it.
 * - **No buffer handover**: buffers die with the instance. Swapping a stub
 *   for its eventual implementation re-delivers initials; in-flight packet
 *   migration would be a separate hot-swap feature.
 *
 * The constructor takes plain NoFlo port options — core defines no
 * signature format of its own. The two declared entry paths for signature
 * data (the full manifest signature shape and the narrower on-disk sidecar
 * shape noflo-ui materializes) go through {@link StubComponent.fromSignature},
 * which maps them losslessly onto port options.
 */
export class StubComponent extends Component {
    /**
     * Build a stub component from a component signature: the declared ports
     * as data, with no implementation behind them.
     *
     * Both signature entry paths the contract defines are accepted:
     *
     * - The full signature shape (publish-time manifest entries, registry
     *   protocol detail answers): ports carry `name`, `datatype`,
     *   `addressable`, `description`, `required`, and — inports only —
     *   `control`.
     * - The narrower on-disk sidecar shape noflo-ui materializes
     *   (`components/<name>.json`): ports carry `name`, `type` (the
     *   datatype), and `addressable`. Missing datatypes default to `all`
     *   and missing flags to absent/false, matching the materializer's
     *   emission.
     *
     * The mapping is field-for-field lossless: `type` and `datatype` name
     * the same port option, `control: true` maps onto the core gate-port
     * option of the same name. The signature stays data — the stub
     * validates shape, not semantics.
     *
     * @param {string} name - Full component name (e.g. `fs/ReadFile`),
     *   recorded as the stub's declared name
     * @param {Object<string, any>} signature - The component signature:
     *   `description`, `icon`, `inports`, `outports`
     * @param {{ onPacket?: StubPacketPolicy }} [options] - Stub-specific
     *   options; see {@link StubComponentOptions}
     * @returns {StubComponent}
     */
    static fromSignature(name: string, signature: {
        [x: string]: any;
    }, options?: {
        onPacket?: StubPacketPolicy;
    }): StubComponent;
    /**
     * Create a stub component for the given declared signature.
     *
     * @param {StubComponentOptions} [options]
     */
    constructor(options?: StubComponentOptions);
    /** Declared component name, used by errors before the network names the instance */
    stubName: string;
    /**
     * What a data packet on a triggering inport does
     * @type {StubPacketPolicy}
     */
    packetPolicy: StubPacketPolicy;
    #private;
}
/**
 * The packet policy of a stub component: what happens when a data packet
 * arrives on a triggering inport.
 */
export type StubPacketPolicy = "throw" | "drop";
/**
 * Options for constructing a StubComponent: the component's declared
 * signature expressed as plain NoFlo port options, plus the stub-specific
 * packet policy.
 */
export type StubComponentOptions = import("../lib/Component.js").ComponentOptions & {
    name?: string;
    onPacket?: StubPacketPolicy;
};
import { Component } from "../lib/Component.js";
