/**
 * @typedef InPortOptions
 * @property {boolean} [control]
 */
/**
 * @callback HasValidationCallback
 * @param {import("./IP.js").default} ip - The buffered IP the walk is visiting. The walk visits bracket IPs too, so a validator that only accepts data IPs must type-check the packet itself
 * @param {string[]} [brackets] - The framing stack at the walk position, passed by the framing-aware walks: hasStream's validator receives the bracket payload stack accumulated up to this packet, so a data IP inside one open bracket sees a stack of one. Plain has and hasData walks are stateless per-IP checks and leave this undefined — their validators must not depend on framing state
 * @returns {boolean}
 */
/**
 * @typedef {import("./BasePort.js").BaseOptions & InPortOptions} PortOptions
 */
/**
 * A NoFlo inport.
 *
 * Input Port (inport) implementation for NoFlo components. These ports are
 * the way a component receives Information Packets.
 */
export default class InPort extends BasePort {
    /**
     * Create an input port. Control and scoping behavior default to
     * non-control and scoped respectively; the buffer structures are
     * prepared for regular and addressable use.
     *
     * @param {PortOptions} [options]
     */
    constructor(options?: PortOptions);
    options: PortOptions;
    /**
     * Whether the input is at end of transmission: every attached socket has
     * been terminally closed by its sender (or none are attached at all,
     * so nothing can arrive). EOT is not scoped — it is a fact about the
     * sender ("there will be nothing more coming from it"), and a new
     * transmission (connect) re-opens the input (work document #40 update
     * #5, #45).
     *
     * @type {boolean}
     */
    eot: boolean;
    /**
     * Whether the input is at end of transmission: every attached socket has been
     * terminally closed by its sender, or none are attached (nothing can
     * arrive). A later `connect` or `attach` re-opens the input.
     *
     * @returns {boolean}
     */
    isEot(): boolean;
    /**
     * Receive an Information Packet from a socket: stamp it with ownership,
     * index, and port datatype/schema, buffer it, and emit the `ip` event.
     *
     * @param {import("./IP.js").default} packet
     * @param {number|null} [index]
     */
    handleIP(packet: import("./IP.js").default, index?: number | null): void;
    /**
     * Initialize the port's packet buffers: per-scope and per-index structures
     * for scoped and/or addressable ports, plus the separate IIP buffer.
     *
     * @returns {void}
     */
    prepareBuffer(): void;
    /**
     * Buffers for scoped packets on addressable ports, keyed by scope then slot index
     * @type {Object<string,Object<number,Array<import("./IP.js").default>>>}
     */
    indexedScopedBuffer: {
        [x: string]: {
            [x: number]: Array<import("./IP.js").default>;
        };
    };
    /**
     * Buffers for initial information packets on addressable ports, keyed by slot index
     * @type {Object<number,Array<import("./IP.js").default>>}
     */
    indexedIipBuffer: {
        [x: number]: Array<import("./IP.js").default>;
    };
    /**
     * Buffers for regular packets on addressable ports, keyed by slot index
     * @type {Object<number,Array<import("./IP.js").default>>}
     */
    indexedBuffer: {
        [x: number]: Array<import("./IP.js").default>;
    };
    /**
     * Buffers for scoped packets, keyed by scope
     * @type {Object<string,Array<import("./IP.js").default>>}
     */
    scopedBuffer: {
        [x: string]: Array<import("./IP.js").default>;
    };
    /**
     * Buffer for initial information packets
     * @type {Array<import("./IP.js").default>}
     */
    iipBuffer: Array<import("./IP.js").default>;
    /**
     * Buffer for regular packets
     * @type {Array<import("./IP.js").default>}
     */
    buffer: Array<import("./IP.js").default>;
    /**
     * Pick the buffer an incoming IP belongs to, creating missing scope or
     * index entries as needed: the scoped buffer for scoped IPs, the IIP
     * buffer for initial packets, and the regular buffer otherwise.
     *
     * @param {import("./IP.js").default} ip
     * @returns {Array<import("./IP.js").default>}
     */
    prepareBufferForIP(ip: import("./IP.js").default): Array<import("./IP.js").default>;
    /**
     * Get the packet buffer for a given scope and addressable-port index.
     * Returns `undefined` when the scope or index has no buffer yet.
     *
     * @param {string|null} scope
     * @param {number|null} index
     * @param {boolean} [initial]
     * @returns {Array<import("./IP.js").default>}
     */
    getBuffer(scope: string | null, index: number | null, initial?: boolean): Array<import("./IP.js").default>;
    /**
     * Fetch the next packet from the buffer for a given scope and index.
     * Control ports read non-consumingly, returning the latest data IP of the
     * buffered stream instead of shifting it.
     *
     * @param {string|null} scope
     * @param {number|null} index
     * @param {boolean} [initial]
     * @returns {import("./IP.js").default|undefined}
     */
    getFromBuffer(scope: string | null, index: number | null, initial?: boolean): import("./IP.js").default | undefined;
    /**
     * The stream-completeness check: the validator is bracket-aware, so on
     * control ports the buffered stream's framing — not just data presence
     * — decides completeness. A closeBracket completing a stream with data
     * inside is the completion moment (work document #47).
     *
     * @param {string|null} scope
     * @param {() => HasValidationCallback} makeValidate - Factory for the
     *   per-walk validator; each buffer walk gets fresh framing state
     * @returns {boolean}
     */
    hasStream(scope: string | null, makeValidate: () => HasValidationCallback): boolean;
    /**
     * Fetches a packet from the port
     * @param {string|null} scope
     * @param {number|null} [index]
     */
    get(scope: string | null, index?: number | null): import("./IP.js").default;
    /**
     * Fetches a packet from the port
     * @param {string|null} scope
     * @param {number|null} index
     * @param {HasValidationCallback} validate
     * @param {boolean} [initial]
     */
    hasIPinBuffer(scope: string | null, index: number | null, validate: HasValidationCallback, initial?: boolean): boolean;
    /**
     * Check whether the port holds an initial information packet for the given
     * addressable-port index, optionally validated.
     *
     * @param {number|null} index
     * @param {HasValidationCallback} validate
     */
    hasIIP(index: number | null, validate: HasValidationCallback): boolean;
    /**
     * Returns true if port contains packet(s) matching the validator
     * @param {string|null} scope
     * @param {number|null|HasValidationCallback} index
     * @param {() => HasValidationCallback} makeValidate - Factory for the
     *   per-walk validator; the regular-buffer and IIP-buffer walks each
     *   get fresh framing state
     */
    has(scope: string | null, index: number | null | HasValidationCallback, makeValidate: () => HasValidationCallback): boolean;
    /**
     * Clear all inport buffers, resetting the port to an empty state.
     *
     * @returns {void}
     */
    clear(): void;
    /**
     * Counts the IPs currently buffered on this port, across the regular,
     * IIP, scoped, and indexed buffer shapes. Used by the component's
     * shutdown path to report unconsumed data.
     *
     * @returns {number}
     */
    /**
     * Counts the IPs currently buffered on this port, across the regular,
     * IIP, scoped, and indexed buffer shapes. Used by the component's
     * shutdown path to report unconsumed data.
     *
     * Control ports always buffer their latest stream non-consumingly by
     * design, so they are excluded: a configured control port holding its
     * value at shutdown is correct usage, not a footgun.
     *
     * @returns {number}
     */
    countBuffered(): number;
    /**
     * Bracket framing residue in this port's buffers: bracket IPs that can
     * never pair with arriving data once the port's senders have terminally
     * disconnected. One entry per (scope, index) buffer holding brackets.
     * Control ports are scanned like regular ones — a standing data value
     * is legitimate, but bracket framing around it is the stranded class
     * (work document #40 update #13).
     *
     * @returns {Array<{scope: string|null, index: number|null, open: number, close: number}>}
     */
    strandedFraming(): Array<{
        scope: string | null;
        index: number | null;
        open: number;
        close: number;
    }>;
    /**
     * Undelivered data residue in this port's buffers: data IPs that no
     * future arrival can complete a context for once the port's senders
     * have terminally disconnected. One entry per (scope, index) buffer
     * holding data. The standing IIP buffers are excluded — an unconsumed
     * initial is standing configuration, re-delivered per run (work
     * document #46), not stranded work. Consumed by the component's
     * closedown residue report (work document #48): the moment the
     * component gives up draining is when the strand becomes final — end
     * of transmission alone is not, since the drain pump may still rescue
     * deliverable buffers after it.
     *
     * @returns {Array<{scope: string|null, index: number|null, data: number}>}
     */
    strandedData(): Array<{
        scope: string | null;
        index: number | null;
        data: number;
    }>;
    #private;
}
export type InPortOptions = {
    control?: boolean;
};
export type HasValidationCallback = (ip: import("./IP.js").default, brackets?: string[]) => boolean;
export type PortOptions = import("./BasePort.js").BaseOptions & InPortOptions;
import BasePort from "./BasePort.js";
