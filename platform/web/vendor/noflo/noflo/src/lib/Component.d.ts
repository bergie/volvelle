declare const Component_base: {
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
 * @callback ProcessingFunction
 * @param {ProcessInput} input
 * @param {ProcessOutput} output
 * @param {ProcessContext} context
 * @returns {Promise<any> | void}
 */
/**
 * @typedef ComponentOptions
 * @property {import("./Ports.js").InPortsOptions | InPorts} [inPorts] - Inports for the component
 * @property {import("./Ports.js").OutPortsOptions | OutPorts} [outPorts] - Outports for the component
 * @property {string} [icon]
 * @property {string} [description]
 * @property {ProcessingFunction} [options.process] - Component processsing function
 * @property {boolean} [ordered] - Whether component should send
 * packets in same order it received them
 * @property {boolean} [autoOrdering]
 * @property {Object<string, Array<string>>} [forwardBrackets] - Mappings of forwarding ports
 */
/**
 * @typedef BracketContext
 * @property {Object<string,Object>} in
 * @property {Object<string,Object>} out
 */
/** @typedef {{ __resolved?: boolean, __bracketClosingAfter?: BracketContext[], [key: string]: any }} ProcessResult */
/**
 * The activation-lifecycle context, duck-typed between the engine's
 * `ProcessContext` (which carries the consumption counter the drain pump
 * reads) and the wrapper's plain lifecycle objects (the Subgraph's start
 * and end accounting, which carry none — and pump nothing).
 *
 * @typedef {object} ActivationContext
 * @property {boolean} [activated] Whether the context is currently active.
 * @property {boolean} [deactivated] Whether the context has completed.
 * @property {number} [consumed] How many IPs the activation consumed
 *   (ownership moved); absent for the wrapper's lifecycle contexts.
 * @property {Object<string, any>} [result] The ordered-output result, for
 *   ProcessContext instances.
 */
/**
 * The NoFlo Component base class.
 *
 * The `noflo.Component` interface provides a way to instantiate and extend
 * NoFlo components.
 */
export class Component extends Component_base {
    /**
     * Create a component. Ports, icon, description, ordering behavior, and the
     * process function can all be provided via options, or set up imperatively
     * afterwards (ports via `component.inPorts.add`, the process function via
     * {@link Component#process}).
     *
     * @param {ComponentOptions} [options]
     */
    constructor(options?: ComponentOptions);
    /**
     * Input ports of the component; can also be extended imperatively after instantiation via {@link InPorts#add}
     * @type {InPorts}
     */
    inPorts: InPorts;
    /**
     * Output ports of the component; can also be extended imperatively after instantiation via {@link OutPorts#add}
     * @type {OutPorts}
     */
    outPorts: OutPorts;
    /**
     * Icon name for UI display, from options or library defaults
     * @type {string}
     */
    icon: string;
    /**
     * One-line component description
     * @type {string}
     */
    description: string;
    /**
     * Name the component instance is registered under in the network, populated by the network
     * @type {string|null}
     */
    componentName: string | null;
    /**
     * Base directory for the component, populated by the loader on Node.js
     * @type {string|null}
     */
    baseDir: string | null;
    /**
     * Whether the component has been started via {@link Component#start}
     * @type {boolean}
     */
    started: boolean;
    /**
     * Number of currently active processing contexts
     * @type {number}
     */
    load: number;
    /**
     * Whether the component has closed down: every input is at EOT, no
     * activation is open, and nothing buffered remains to deliver — the
     * sender-side half of drain-based network closing (work document #45).
     * A closed-down component has terminally disconnected its outports.
     * @type {boolean}
     */
    closedDown: boolean;
    /**
     * Whether the component's post-drain closedown event has fired: the
     * flag is set when the terminal disconnects have drained, which is
     * what makes the network-end predicate safe (work document #45)
     * @type {boolean}
     */
    /**
     * Whether to keep output packets in the order input was received, fixed at construction
     * @type {boolean}
     */
    ordered: boolean;
    /**
     * Whether to automatically switch to ordered output when packet order is detected to matter; overridden by {@link Component#ordered}
     * @type {boolean|null}
     */
    autoOrdering: boolean | null;
    /**
     * Output queue for ordered components, drained by {@link Component#processOutputQueue}
     * @type {ProcessResult[]}
     */
    outputQ: ProcessResult[];
    /**
     * Bracket forwarding state, keyed by direction (`in`/`out`), port, and scope
     * @type {BracketContext}
     */
    bracketContext: BracketContext;
    /**
     * Map of inport name to the outports its brackets forward to
     * @type {Object<string, string[]>}
     */
    forwardBrackets: {
        [x: string]: string[];
    };
    /**
     * The Process API handler, set via options or {@link Component#process}
     * @type {ProcessingFunction|null}
     */
    handle: ProcessingFunction;
    /**
     * ID of the node this component instance is attached to in a network, populated by the network
     * @type {string|null}
     */
    nodeId: string | null;
    /**
     * Get the component description.
     *
     * @returns {string}
     */
    getDescription(): string;
    /**
     * Check whether the component is ready to be started. Always true for
     * elementary components; subclasses may override with actual readiness
     * checks.
     *
     * @returns {boolean}
     */
    isReady(): boolean;
    /**
     * Check whether the component is a subgraph. Always false for elementary
     * components; the subgraph component class overrides this.
     *
     * @returns {boolean}
     */
    isSubgraph(): boolean;
    /**
     * Check whether the component is a signature-only stub placeholder:
     * a declared interface with no implementation behind it (work document
     * #19). Always false for regular components; the stub component class
     * overrides this. UIs, runtimes, and flowtraces label "not yet
     * implemented" from this authoritative runtime information instead of
     * inferring from registry lookups that can drift.
     *
     * @returns {boolean}
     */
    isStub(): boolean;
    /**
     * Set the component icon and inform the network about the change.
     *
     * @param {string} icon - Updated icon for the component
     */
    setIcon(icon: string): void;
    /**
     * Get the component icon name.
     *
     * @returns {string}
     */
    getIcon(): string;
    /**
     * Report an error from the component. If the component has an `error`
     * outport that is connected, the error is sent there as an IP object. If
     * the port is not connected and not optional, the error is thrown.
     *
     * @param {Error} e
     */
    error(e: Error): void;
    /**
     * Component-specific initialization, called at network start-up. Override
     * in a component implementation to do component-specific setup work.
     * Return a Promise to delay start-up until it resolves; throw to fail the
     * network start.
     *
     * @returns {Promise<void>}
     */
    setUp(): Promise<void>;
    /**
     * Component-specific cleanup, called at network shutdown. Override in a
     * component implementation to do component-specific cleanup work, like
     * clearing any accumulated state.
     *
     * @returns {Promise<void>}
     */
    tearDown(): Promise<void>;
    /**
     * Start the component: calls {@link Component#setUp} and marks the
     * component started. Called by the network on start-up.
     *
     * @returns {Promise<void>}
     */
    start(): Promise<void>;
    /**
     * Shut the component down: calls {@link Component#tearDown}, waits for all
     * active processing contexts to finish, clears the inport buffers and
     * bracket contexts, and marks the component stopped. Called by the network
     * on shutdown.
     *
     * @returns {Promise<void>}
     */
    shutdown(): Promise<void>;
    /**
     * Check whether the component is currently started.
     *
     * @returns {boolean}
     */
    isStarted(): boolean;
    /**
     * Ensure the bracket forwarding map only references ports that actually
     * exist on the component.
     *
     * @returns {void}
     */
    prepareForwarding(): void;
    /**
     * Set the Process API handler function for the component.
     *
     * @param {ProcessingFunction} handle - Processing function
     * @returns {this}
     */
    process(handle: ProcessingFunction): this;
    /**
     * Check whether a given inport is set up for automatic bracket forwarding.
     *
     * @param {InPort|string} port
     * @returns {boolean}
     */
    isForwardingInport(port: InPort | string): boolean;
    /**
     * Check whether a given inport/outport pair is set up for automatic
     * bracket forwarding.
     *
     * @param {InPort|string} inport
     * @param {OutPort|string} outport
     * @returns {boolean}
     */
    isForwardingOutport(inport: InPort | string, outport: OutPort | string): boolean;
    /**
     * Check whether the component sends packets in the same order they were
     * received.
     *
     * @returns {boolean}
     */
    isOrdered(): boolean;
    /**
     * Handle an Information Packet that arrived on an inport: check the firing
     * pattern preconditions and invoke the process function as needed.
     *
     * @param {IP} ip
     * @param {InPort} port
     * @returns {void}
     */
    handleIP(ip: IP, port: InPort): void;
    /**
     * Run the processing function for an Information Packet in a prepared
     * context. Precondition checks (forwarding brackets, firing gates)
     * are the caller's responsibility.
     *
     * @param {IP} ip
     * @param {InPort} port
     */
    fireProcess(ip: IP, port: InPort): void;
    /**
     * Get (or initialize) the bracket forwarding contexts for a port in a
     * given direction and scope.
     *
     * @param {string} type
     * @param {string} port
     * @param {string|null} scope
     * @param {number|null} [idx]
     */
    getBracketContext(type: string, port: string, scope: string | null, idx?: number | null): any;
    /**
     * Add an IP object to the list of results to be sent in order.
     *
     * @param {ProcessResult} result
     * @param {Object} port
     * @param {IP} packet
     * @param {boolean} [before]
     */
    addToResult(result: ProcessResult, port: any, packet: IP, before?: boolean): void;
    /**
     * Get bracket contexts that can be forwarded with this inport/outport
     * pair.
     *
     * @private
     * @param inport
     * @param outport
     * @param contexts
     */
    private getForwardableContexts;
    /**
     * Add any bracket forwards needed to the result queue.
     *
     * @private
     * @param result
     */
    private addBracketForwards;
    /**
     * Send all resolved output from the output queue in order. Called whenever
     * an execution context finishes.
     *
     * @private
     * @returns {void}
     */
    private processOutputQueue;
    /**
     * Signal that a processing context has activated. There may be multiple
     * activated contexts at the same time.
     *
     * @param {ActivationContext} context - The lifecycle context: whether
     *   it is active, completed, and (for ProcessContext instances) the
     *   ordered-output result.
     */
    activate(context: ActivationContext): void;
    /**
     * Signal that a processing context has deactivated. There may be multiple
     * activated contexts at the same time.
     *
     * @param {ActivationContext} context - The lifecycle context: whether
     *   it is active and completed.
     */
    deactivate(context: ActivationContext): void;
    /**
     * Whether the component has closed down: every input at EOT, no open
     * activation, nothing buffered left to deliver. Its outports have been
     * terminally disconnected — downstream sees EOT.
     *
     * @returns {boolean}
     */
    isClosedDown(): boolean;
    #private;
}
export namespace Component {
    const description: string;
    const icon: any;
}
export type ProcessingFunction = (input: ProcessInput, output: ProcessOutput, context: ProcessContext) => Promise<any> | void;
export type ComponentOptions = {
    /**
     * - Inports for the component
     */
    inPorts?: import("./Ports.js").InPortsOptions | InPorts;
    /**
     * - Outports for the component
     */
    outPorts?: import("./Ports.js").OutPortsOptions | OutPorts;
    icon?: string;
    description?: string;
    /**
     * - Component processsing function
     */
    process?: ProcessingFunction;
    /**
     * - Whether component should send
     * packets in same order it received them
     */
    ordered?: boolean;
    autoOrdering?: boolean;
    /**
     * - Mappings of forwarding ports
     */
    forwardBrackets?: {
        [x: string]: Array<string>;
    };
};
export type BracketContext = {
    in: {
        [x: string]: any;
    };
    out: {
        [x: string]: any;
    };
};
export type ProcessResult = {
    [key: string]: any;
    __resolved?: boolean;
    __bracketClosingAfter?: BracketContext[];
};
/**
 * The activation-lifecycle context, duck-typed between the engine's
 * `ProcessContext` (which carries the consumption counter the drain pump
 * reads) and the wrapper's plain lifecycle objects (the Subgraph's start
 * and end accounting, which carry none — and pump nothing).
 */
export type ActivationContext = {
    /**
     * Whether the context is currently active.
     */
    activated?: boolean;
    /**
     * Whether the context has completed.
     */
    deactivated?: boolean;
    /**
     * How many IPs the activation consumed
     * (ownership moved); absent for the wrapper's lifecycle contexts.
     */
    consumed?: number;
    /**
     * The ordered-output result, for
     * ProcessContext instances.
     */
    result?: {
        [x: string]: any;
    };
};
import { InPorts } from "./Ports.js";
import { OutPorts } from "./Ports.js";
import InPort from "./InPort.js";
import OutPort from "./OutPort.js";
import IP from "./IP.js";
import ProcessInput from "./ProcessInput.js";
import ProcessOutput from "./ProcessOutput.js";
import ProcessContext from "./ProcessContext.js";
export {};
