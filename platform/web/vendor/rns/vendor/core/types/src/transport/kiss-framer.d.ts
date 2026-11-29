/**
 * @module @reticulum/core/src/transport/kiss-framer.js
 * @description KISS (Keep It Simple, Stupid) stream framing for RNS packets.
 *
 * Used by serial-style interfaces (RNode, AX.25/TTY modems) and, optionally,
 * by stream interfaces that want KISS framing instead of HDLC (e.g.
 * KISS-over-TCP, for parity with the Python reference). See
 * `PROTOCOL-SPEC.md` §8.1.
 *
 * A KISS data frame is `FEND | CMD_DATA(port) | escaped(payload) | FEND`. The
 * command byte's high nibble is the port; we strip it (`byte & 0x0F`) so any
 * port's data frame is treated as `CMD_DATA`, exactly like the Python
 * reference (which supports only one data port for now). Non-data command
 * frames
 * (radio config, flow control, etc.) are collected but never emitted, so the
 * same unframer can sit on an RNode serial link later without special-casing.
 */
/**
 * Escapes data using KISS byte-stuffing.
 *
 * Escape precedence: `FESC` (0xDB) is escaped first (`0xDB 0xDD`), then
 * `FEND` (0xC0) (`0xDB 0xDC`). Escaping `FESC` first is essential — the
 * `FEND` escape sequence `0xDB 0xDC` contains a `0xDB`, so a naive
 * `FEND`-first pass would double-escape it.
 * @param {Uint8Array} data
 * @returns {Uint8Array}
 */
export function kissEscape(data: Uint8Array): Uint8Array;
/**
 * Decodes data using KISS unescaping.
 *
 * Inverse of {@link kissEscape}: `FESC TFEND → FEND`, `FESC TFESC → FESC`.
 * @param {Uint8Array} data
 * @returns {Uint8Array}
 * @throws {Error} on a dangling/trailing `FESC` or an invalid escape pair
 */
export function kissUnescape(data: Uint8Array): Uint8Array;
/**
 * Builds a single KISS data frame for a raw (serialized) packet.
 *
 * Produces `FEND | CMD_DATA | escaped(payload) | FEND`. Used by the
 * streaming framer and by message-oriented interfaces (e.g. KISS-over-
 * WebSocket) that wrap one packet per message.
 * @param {Uint8Array} rawPacket
 * @returns {Uint8Array}
 */
export function kissFrame(rawPacket: Uint8Array): Uint8Array;
/**
 * Creates a TransformStream for KISS framing (Packets -> Bytes).
 *
 * Each packet is serialised and wrapped as
 * `FEND | CMD_DATA | escaped(payload) | FEND`. When `sealRaw` is provided
 * (an interface's {@link import("../interfaces/base.js").Interface#_sealRaw}),
 * the serialised bytes are IFAC-sealed before framing — the byte-level
 * equivalent of the transport transmit hook.
 * @param {((raw: Uint8Array) => Promise<Uint8Array>) | null} [sealRaw] -
 *   Optional async IFAC seal hook.
 * @returns {TransformStream}
 */
export function createKissFramerStream(sealRaw?: ((raw: Uint8Array) => Promise<Uint8Array>) | null): TransformStream;
/**
 * Creates a TransformStream for KISS un-framing (Bytes -> Packets).
 *
 * A byte-oriented state machine: it scans for `FEND` boundaries, reads the
 * command byte (port nibble stripped), and accumulates unescaped data only
 * for `CMD_DATA` frames. Non-data frames are silently consumed. Frames
 * exceeding `maxMtu` are discarded (defence against a malicious/malformed
 * peer), matching the reference implementations' hardware-MTU guard.
 *
 * When `openRaw` is provided (an interface's
 * {@link import("../interfaces/base.js").Interface#_openRaw}), each unframed
 * frame is IFAC-verified/unsealed before deserialisation, and frames that
 * fail verification (or violate the flag-presence rules) are silently
 * dropped — the byte-level equivalent of the transport inbound hook.
 * @param {typeof import('../core/packet.js').Packet} packetClass
 * @param {((raw: Uint8Array) => Promise<Uint8Array | null>) | null} [openRaw]
 *   - Optional async IFAC open hook; return `null` to drop the frame.
 * @param {number} [maxMtu=2048] - Maximum bytes accumulated per frame before
 *   the in-progress frame is dropped. Defaults to a generous cap; serial
 *   interfaces should pass their real `HW_MTU`.
 * @returns {TransformStream}
 */
export function createKissUnframerStream(packetClass: typeof import("../core/packet.js").Packet, openRaw?: ((raw: Uint8Array) => Promise<Uint8Array | null>) | null, maxMtu?: number): TransformStream;
