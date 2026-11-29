/**
 * @module @reticulum/core/src/transport/hdlc-framer.js
 * @description HDLC-based stream framing for RNS packets.
 *
 * Used by stream-oriented interfaces (TCP, local Unix socket):
 * `FLAG` (0x7E) / `ESC` (0x7D) byte-stuffing with an `ESC_MASK` of 0x20.
 * See `PROTOCOL-SPEC.md` §8.2.
 */
/**
 * Escapes data using HDLC byte-stuffing.
 *
 * `FLAG` and `ESC` are escaped as `ESC` followed by the byte XOR `ESC_MASK`.
 * Because `0x7D ^ 0x20 == 0x5D` and `0x7E ^ 0x20 == 0x5E`, escaping `ESC`
 * first cannot introduce a stray `FLAG` (and vice versa), so a single
 * forward pass is order-safe.
 * @param {Uint8Array} data
 * @returns {Uint8Array}
 */
export function hdlcEscape(data: Uint8Array): Uint8Array;
/**
 * Decodes data using HDLC unescaping.
 * @param {Uint8Array} data
 * @returns {Uint8Array}
 * @throws {Error} on malformed escape sequence
 */
export function hdlcUnescape(data: Uint8Array): Uint8Array;
/**
 * Creates a TransformStream for HDLC framing (Packets -> Bytes).
 *
 * When `sealRaw` is provided (an interface's
 * {@link import("../interfaces/base.js").Interface#_sealRaw}), the serialised
 * bytes are IFAC-sealed before framing — the byte-level equivalent of the
 * transport transmit hook.
 * @param {((raw: Uint8Array) => Promise<Uint8Array>) | null} [sealRaw] -
 *   Optional async IFAC seal hook.
 * @returns {TransformStream}
 */
export function createHdlcFramerStream(sealRaw?: ((raw: Uint8Array) => Promise<Uint8Array>) | null): TransformStream;
/**
 * Creates a TransformStream for HDLC un-framing (Bytes -> Packets).
 *
 * The accumulated in-progress frame is bounded by `maxFrameSize`: if a peer
 * sends a continuous run of non-FLAG bytes (or opens a frame and never closes
 * it) the buffer is dropped once it exceeds the cap and the unframer resyncs
 * on the next FLAG — the same twice-the-hardware-MTU bound the reference TCP
 * interfaces use. The default (2 × 262144) comfortably admits any legitimate
 * frame while preventing unbounded memory growth on a stream-oriented
 * interface.
 *
 * When `openRaw` is provided (an interface's
 * {@link import("../interfaces/base.js").Interface#_openRaw}), each unframed
 * frame is IFAC-verified/unsealed before deserialisation, and frames that
 * fail verification (or violate the flag-presence rules) are silently
 * dropped — the byte-level equivalent of the transport inbound hook.
 * @param {typeof import('../core/packet.js').Packet} packetClass
 * @param {((raw: Uint8Array) => Promise<Uint8Array | null>) | null} [openRaw]
 *   - Optional async IFAC open hook; return `null` to drop the frame.
 * @param {number} [maxFrameSize=524288] - Maximum bytes accumulated between
 *   flags before the in-progress frame is dropped and the unframer resyncs.
 * @returns {TransformStream}
 */
export function createHdlcUnframerStream(packetClass: typeof import("../core/packet.js").Packet, openRaw?: ((raw: Uint8Array) => Promise<Uint8Array | null>) | null, maxFrameSize?: number): TransformStream;
