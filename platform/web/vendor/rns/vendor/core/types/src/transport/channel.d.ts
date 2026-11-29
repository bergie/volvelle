/**
 * Internal: called by `./buffer.js` on import to wire up the Web Stream
 * adapters. Not part of the public API.
 * @param {{ openReadable: any, openWritable: any, openDuplex: any }} adapters
 */
export function _setStreamAdapters(adapters: {
    openReadable: any;
    openWritable: any;
    openDuplex: any;
}): void;
/**
 * System-reserved message types (>= 0xf000). Applications may not register
 * these; only the library (e.g. the Buffer stream layer) may.
 */
export type SystemMessageTypes = number;
/**
 * System-reserved message types (>= 0xf000). Applications may not register
 * these; only the library (e.g. the Buffer stream layer) may.
 */
export namespace SystemMessageTypes {
    let SMT_STREAM_DATA: number;
}
/**
 * ChannelException type codes.
 */
export type CEType = number;
/**
 * ChannelException type codes.
 */
export namespace CEType {
    let ME_NO_MSG_TYPE: number;
    let ME_INVALID_MSG_TYPE: number;
    let ME_NOT_REGISTERED: number;
    let ME_LINK_NOT_READY: number;
    let ME_ALREADY_SENT: number;
    let ME_TOO_BIG: number;
}
/**
 * Thrown by `Channel` with a {@link CEType} code.
 */
export class ChannelException extends Error {
    /**
     * @param {CEType} ceType
     * @param {string} [message]
     */
    constructor(ceType: CEType, message?: string);
    /** @type {CEType} */
    type: CEType;
}
/**
 * Possible states of a sent message.
 */
export type MessageState = number;
/**
 * Possible states of a sent message.
 */
export namespace MessageState {
    let MSGSTATE_NEW: number;
    let MSGSTATE_SENT: number;
    let MSGSTATE_DELIVERED: number;
    let MSGSTATE_FAILED: number;
}
/**
 * Base type for any message sent or received on a Channel.
 *
 * Subclasses MUST set a unique `MSGTYPE` (< `0xf000`; values `>= 0xf000` are
 * system-reserved) and implement {@link pack} / {@link unpack}. The class must
 * also be constructable with no arguments (used to validate registration and to
 * instantiate on receive).
 */
export class MessageBase {
    /**
     * Unique identifier for this message class within a Channel. Must be `< 0xf000`.
     * @type {number|null}
     */
    static MSGTYPE: number | null;
    /**
     * @returns {Uint8Array} binary representation of the message body.
     */
    pack(): Uint8Array;
    /**
     * Populate this message from its binary body.
     * @param {Uint8Array} _raw
     */
    unpack(_raw: Uint8Array): void;
}
/**
 * System message carrying one framed chunk of a byte stream over a Channel
 * (MSGTYPE 0xff00). Wire body:
 *
 *   `header(2, BE) || data`
 *
 * where the header packs `stream_id` (bits 0–13, mask 0x3fff), the `compressed`
 * flag (bit 14, 0x4000) and the `eof` flag (bit 15, 0x8000). Driven by the Web
 * Stream buffer layer (`./buffer.js`).
 */
export class StreamDataMessage extends MessageBase {
    /** System-reserved message type for stream data. */
    static MSGTYPE: number;
    /** Stream-header size in bytes. */
    static HEADER_SIZE: number;
    /** Total per-frame overhead: stream header (2) + channel envelope (6). */
    static OVERHEAD: number;
    /** Local (reader) or remote (writer) stream id, 0–0x3fff. */
    streamId: number;
    /** Frame payload (possibly compressed). @type {Uint8Array} */
    data: Uint8Array;
    /** Last frame of the stream. */
    eof: boolean;
    /** `data` is bz2-compressed. */
    compressed: boolean;
    pack(): Uint8Array<ArrayBuffer>;
}
/**
 * Internal wrapper that carries a message over a channel and tracks its state.
 *
 * On the wire: `msgtype(2) || sequence(2) || length(2) || data`. The `length`
 * field is written for protocol consistency; unpacking slices everything after
 * the 6-byte header (matching the Python reference).
 */
export class Envelope {
    static _nextId: number;
    /**
     * @param {object} opts
     * @param {ChannelOutletBase} opts.outlet
     * @param {MessageBase|null} [opts.message]
     * @param {Uint8Array|null} [opts.raw] - received wire bytes (decode path)
     * @param {number} [opts.sequence]
     */
    constructor({ outlet, message, raw, sequence }: {
        outlet: ChannelOutletBase;
        message?: MessageBase | null | undefined;
        raw?: Uint8Array<ArrayBufferLike> | null | undefined;
        sequence?: number | undefined;
    });
    /** @type {MessageBase|null} */
    message: MessageBase | null;
    /** @type {Uint8Array|null} */
    raw: Uint8Array | null;
    /** Outlet packet handle returned by {@link ChannelOutletBase#send}. Always `null` until assigned. */
    packet: null;
    /** @type {number} */
    sequence: number;
    /** @type {ChannelOutletBase|null} */
    outlet: ChannelOutletBase | null;
    tries: number;
    unpacked: boolean;
    packed: boolean;
    tracked: boolean;
    ts: number;
    id: number;
    /**
     * Decode the header + message body from {@link raw}.
     * @param {Map<number, typeof MessageBase>} messageFactories
     * @returns {MessageBase}
     */
    unpack(messageFactories: Map<number, typeof MessageBase>): MessageBase;
    /**
     * Encode {@link message} into {@link raw} and return the wire bytes.
     * @returns {Uint8Array}
     */
    pack(): Uint8Array;
}
/**
 * Abstract transport adapter a {@link Channel} sends through. The concrete
 * link-backed implementation is {@link LinkChannelOutlet}.
 *
 * "Packet" here is the opaque handle a concrete outlet returns from `send`;
 * the channel only ever passes it back to the outlet's other methods.
 */
export class ChannelOutletBase {
    /** @param {Uint8Array} _raw @returns {Promise<any>} */
    send(_raw: Uint8Array): Promise<any>;
    /** @param {any} _packet @returns {Promise<any>} */
    resend(_packet: any): Promise<any>;
    /** @returns {number} */
    get mdu(): number;
    /** @returns {number} */
    get rtt(): number;
    /** @returns {boolean} */
    get isUsable(): boolean;
    /** @param {any} _packet @returns {MessageState} */
    getPacketState(_packet: any): MessageState;
    timedOut(): void;
    /**
     * @param {any} _packet
     * @param {((packet: any) => void)|null} _callback
     * @param {number} [_timeoutSeconds]
     */
    setPacketTimeoutCallback(_packet: any, _callback: ((packet: any) => void) | null, _timeoutSeconds?: number): void;
    /** @param {any} _packet @param {((packet: any) => void)|null} _callback */
    setPacketDeliveredCallback(_packet: any, _callback: ((packet: any) => void) | null): void;
    /** @param {any} _packet @returns {any} */
    getPacketId(_packet: any): any;
    /**
     * Only-if-larger timeout bump (used by `Channel._updatePacketTimeouts`).
     * Base no-op; outlets with timer state override it.
     * @param {any} _packet
     * @param {number} _timeoutSeconds
     */
    extendTimeout(_packet: any, _timeoutSeconds: number): void;
    /** Release listeners / timers. Base no-op; outlets override it. */
    _cleanup(): void;
}
/**
 * Reliable message channel over a {@link ChannelOutletBase}.
 *
 * Obtained via `link.getChannel()`; not constructed directly.
 */
export class Channel {
    /** Largest sequence number (16-bit). */
    static get SEQ_MAX(): number;
    /** Sequence-number modulus (0x10000). */
    static get SEQ_MODULUS(): number;
    /** @param {ChannelOutletBase} outlet */
    constructor(outlet: ChannelOutletBase);
    _outlet: ChannelOutletBase;
    /** @type {Envelope[]} sorted by sequence */
    _txRing: Envelope[];
    /** @type {Envelope[]} sorted by sequence */
    _rxRing: Envelope[];
    /** @type {((message: MessageBase) => boolean)[]} */
    _messageCallbacks: ((message: MessageBase) => boolean)[];
    _nextSequence: number;
    _nextRxSequence: number;
    /** @type {Map<number, typeof MessageBase>} */
    _messageFactories: Map<number, typeof MessageBase>;
    _maxTries: number;
    fastRateRounds: number;
    mediumRateRounds: number;
    _shutDown: boolean;
    /** Serializes the async send path. */
    _sendChain: Promise<void>;
    window: number;
    windowMax: number;
    windowMin: number;
    windowFlexibility: number;
    /** @param {any} packet @private */
    private _packetDelivered;
    /**
     * A sent packet's delivery proof did not arrive in time: retransmit (up to
     * {@link _maxTries}) or tear the link down.
     * @param {any} packet
     * @private
     */
    private _packetTimeout;
    /**
     * Register a message class for reception. It must extend {@link MessageBase},
     * declare a valid `MSGTYPE` (< `0xf000`), and be constructable with no args.
     * @param {typeof MessageBase} messageClass
     */
    registerMessageType(messageClass: typeof MessageBase): void;
    /**
     * @param {typeof MessageBase} messageClass
     * @param {boolean} isSystemType
     * @private
     */
    private _registerMessageType;
    /**
     * Register a system message type (MSGTYPE `>= 0xf000`). Library use only
     * (e.g. the Buffer stream layer's `StreamDataMessage`).
     * @param {typeof MessageBase} messageClass
     */
    _registerSystemMessageType(messageClass: typeof MessageBase): void;
    /**
     * Add a handler for incoming messages. Handlers are invoked in insertion
     * order; if one returns `true`, processing stops (later handlers are skipped).
     * @param {(message: MessageBase) => boolean} callback
     */
    addMessageHandler(callback: (message: MessageBase) => boolean): void;
    /**
     * Remove a handler added with {@link addMessageHandler}.
     * @param {(message: MessageBase) => boolean} callback
     */
    removeMessageHandler(callback: (message: MessageBase) => boolean): void;
    /**
     * Tear the channel down: clear handlers, rings, and outlet timers/callbacks.
     * Called on link teardown and on retry-count exhaustion.
     */
    _shutdown(): void;
    /** @private */
    private _clearRings;
    /**
     * Insert `envelope` into `ring` in sequence order (wraparound-aware), deduping
     * by sequence. Returns false on duplicate. The wraparound guard is keyed off
     * `_nextRxSequence`, which is a no-op for the naturally-ordered tx ring.
     * @param {Envelope} envelope
     * @param {Envelope[]} ring
     * @returns {boolean}
     * @private
     */
    private _emplaceEnvelope;
    /**
     * @param {MessageBase} message
     * @private
     */
    private _runCallbacks;
    /**
     * Decode an inbound envelope, validate its sequence, accept it into the rx
     * ring, and deliver any newly-contiguous messages to handlers in order.
     * @param {Uint8Array} raw
     */
    _receive(raw: Uint8Array): void;
    /**
     * Whether the channel can accept another `send`.
     * @returns {boolean}
     */
    isReadyToSend(): boolean;
    /**
     * Delivery confirmed for a packet: remove its envelope from the tx ring and
     * grow / promote the window.
     * @param {any} packet
     * @param {(envelope: Envelope) => boolean} op
     * @private
     */
    private _packetTxOp;
    /**
     * Per-packet timeout based on retry count, RTT, and tx-ring depth.
     * @param {number} tries
     * @returns {number} seconds
     * @private
     */
    private _getPacketTimeoutTime;
    /**
     * Only-ever-increase the scheduled timeout of in-flight envelopes (a new send
     * grows the tx ring, which raises every envelope's fair timeout).
     * @private
     */
    private _updatePacketTimeouts;
    /**
     * Send a message reliably. Rejects if the channel is not ready
     * ({@link CEType.ME_LINK_NOT_READY}) or the packed message exceeds the MDU
     * ({@link CEType.ME_TOO_BIG}). Resolves with the outbound {@link Envelope}.
     *
     * @param {MessageBase} message
     * @returns {Promise<Envelope>}
     */
    send(message: MessageBase): Promise<Envelope>;
    /**
     * @param {MessageBase} message
     * @returns {Promise<Envelope>}
     * @private
     */
    private _sendImpl;
    /**
     * Maximum body bytes available to a single message: the outlet MDU minus the
     * 6-byte envelope header, capped at 16 bits.
     * @returns {number}
     */
    get mdu(): number;
    /**
     * The link this channel runs over, if any (the bz2 module injected for
     * Resources lives here). `null` for non-link outlets.
     * @private
     */
    private get _link();
    /**
     * Open a `ReadableStream<Uint8Array>` that receives byte-stream frames
     * addressed to `streamId`. Registers `StreamDataMessage` as a system type
     * and a per-stream handler; the stream closes once an `eof` frame has been
     * delivered.
     *
     * Compression: a bz2 module injected on the link (`link.bz2`, the same field
     * Resources use) decompresses inbound frames; without it a compressed frame
     * errors the stream.
     *
     * @param {number} streamId - local stream id to receive at (0–0x3fff).
     * @param {{ bz2?: any }} [options] - override the link's injected bz2.
     * @returns {ReadableStream<Uint8Array>}
     */
    openReadable(streamId: number, options?: {
        bz2?: any;
    }): ReadableStream<Uint8Array>;
    /**
     * Open a `WritableStream<Uint8Array>` that sends byte-stream frames to the
     * peer's `streamId`. Each written chunk is split into `StreamDataMessage`-
     * sized frames; backpressure follows the channel send window. `close()`
     * sends a final `eof` frame.
     *
     * Compression: when a bz2 module is available (via `options.bz2` or
     * `link.bz2`), each frame is compressed only when compression actually
     * shrinks it.
     *
     * @param {number} streamId - remote stream id to send to (0–0x3fff).
     * @param {{ bz2?: any }} [options] - override the link's injected bz2.
     * @returns {WritableStream<Uint8Array>}
     */
    openWritable(streamId: number, options?: {
        bz2?: any;
    }): WritableStream<Uint8Array>;
    /**
     * Open a duplex `{ readable, writable }` pair over this channel:
     * `readable` receives `receiveStreamId`, `writable` sends `sendStreamId`.
     * See {@link openReadable} / {@link openWritable} for compression /
     * backpressure.
     *
     * @param {number} receiveStreamId - local stream id to receive at.
     * @param {number} sendStreamId - remote stream id to send to.
     * @param {{ bz2?: any }} [options] - override the link's injected bz2.
     * @returns {{ readable: ReadableStream<Uint8Array>, writable: WritableStream<Uint8Array> }}
     */
    openDuplex(receiveStreamId: number, sendStreamId: number, options?: {
        bz2?: any;
    }): {
        readable: ReadableStream<Uint8Array>;
        writable: WritableStream<Uint8Array>;
    };
}
/**
 * {@link ChannelOutletBase} backed by a {@link import("./link.js").Link}.
 *
 * Adapts the channel to our link's proof model: the link fires a `proof` event
 * for every validated link-DATA proof (regardless of context). We match proofs
 * to in-flight envelopes by packet hash and arm timeouts with `setTimeout`.
 *
 * Retransmission re-sends the *identical* encrypted packet bytes (same hash,
 * same proof) rather than re-encrypting, so the receiver's re-proof resolves
 * the original envelope.
 */
export class LinkChannelOutlet extends ChannelOutletBase {
    /**
     * @param {import("./link.js").Link} link
     */
    constructor(link: import("./link.js").Link);
    /** @type {Map<string, LinkOutletPacket>} keyed by hex packet hash */
    _sent: Map<string, LinkOutletPacket>;
    /**
     * Hashes whose proof arrived before `send()` registered the handle. With a
     * zero-latency (mock) transport the proof round-trip completes inside
     * `outlet.send`'s await — before the handle is stored — so we stash those
     * hashes and reconcile when `send()` lands.
     * @type {Set<string>}
     */
    _earlyDelivered: Set<string>;
    link: import("./link.js").Link;
    /** @param {CustomEvent} event */
    _proofListener: (event: CustomEvent) => void;
    /**
     * Token-encrypt and send a CHANNEL DATA packet. Returns a handle whose hash is
     * the proof-correlation id.
     * @param {Uint8Array} raw
     * @returns {Promise<LinkOutletPacket>}
     */
    send(raw: Uint8Array): Promise<LinkOutletPacket>;
    /**
     * Re-send the exact wire bytes of a previously-sent packet (identical hash →
     * identical proof). Returns the same handle.
     * @param {LinkOutletPacket} op
     * @returns {Promise<LinkOutletPacket>}
     */
    resend(op: LinkOutletPacket): Promise<LinkOutletPacket>;
    /**
     * @param {LinkOutletPacket} op
     * @returns {MessageState}
     */
    getPacketState(op: LinkOutletPacket): MessageState;
    /** @param {LinkOutletPacket} op @returns {string|null} */
    getPacketId(op: LinkOutletPacket): string | null;
    /**
     * (Re)arm the timeout for a packet. Each call replaces the prior callback and
     * restarts the countdown at `timeoutSeconds`.
     * @param {LinkOutletPacket} op
     * @param {((packet: LinkOutletPacket) => void)|null} callback
     * @param {number} [timeoutSeconds]
     */
    setPacketTimeoutCallback(op: LinkOutletPacket, callback: ((packet: LinkOutletPacket) => void) | null, timeoutSeconds?: number): void;
    /**
     * @param {LinkOutletPacket} op
     * @param {((packet: LinkOutletPacket) => void)|null} callback
     */
    setPacketDeliveredCallback(op: LinkOutletPacket, callback: ((packet: LinkOutletPacket) => void) | null): void;
    /**
     * Only-if-larger timeout bump used by `Channel._updatePacketTimeouts`.
     * @param {LinkOutletPacket} op
     * @param {number} timeoutSeconds
     */
    extendTimeout(op: LinkOutletPacket, timeoutSeconds: number): void;
    /**
     * Mark the packet for `hashHex` delivered (idempotent) and fire its callback.
     * @param {string} hashHex
     * @private
     */
    private _markDelivered;
}
/**
 * Per-sent-packet handle for {@link LinkChannelOutlet}. Wraps the wire
 * `Packet`, its hex hash (the proof-correlation id), and the delivery / timeout
 * callbacks the channel arms.
 */
declare class LinkOutletPacket {
    /**
     * @param {Packet} packet
     * @param {string} hashHex
     */
    constructor(packet: Packet, hashHex: string);
    /** @type {Packet} */
    packet: Packet;
    /** @type {string} */
    hashHex: string;
    delivered: boolean;
    /** Last armed timeout value (seconds). @type {number|null} */
    timeout: number | null;
    /** @type {((packet: LinkOutletPacket) => void)|null} */
    timeoutCallback: ((packet: LinkOutletPacket) => void) | null;
    /** @type {((packet: LinkOutletPacket) => void)|null} */
    deliveredCallback: ((packet: LinkOutletPacket) => void) | null;
    /** @type {ReturnType<typeof setTimeout>|null} */
    timeoutTimer: ReturnType<typeof setTimeout> | null;
}
import { Packet } from "../core/packet.js";
export {};
