// SPDX-License-Identifier: EUPL-1.2
// Standard error envelope for the platform component set (docs/components.md
// section 1): every `error` outport emits a Bytes packet holding a MsgPack
// array [uint8 code, str source, str message], max 96 bytes on the wire.
//
// On the NoFlo side Bytes packets carry decoded MsgPack values, so the
// envelope is a plain JS array [code, source, message]. The helpers below
// keep construction and inspection consistent across components, and clamp
// the message so the encoded envelope always fits the 96-byte wire limit.

import { msgpackEncode } from './msgpack.js'

export const ERROR_ENVELOPE_MAX_BYTES = 96

// Platform error codes (0..255). Codes are shared with the MicroFlo variant
// so graphs can branch on them identically.
export const ERR_GENERIC = 1
export const ERR_BAD_INPUT = 2
export const ERR_MISSING = 3
export const ERR_LIMIT = 4
export const ERR_PARSE = 5
export const ERR_UNSUPPORTED = 6

/**
 * Build a standard error envelope. `message` is UTF-8 clamped so the encoded
 * envelope never exceeds the 96-byte limit (the source and code share the
 * budget; keep source names short).
 *
 * @param {number} code one of ERR_*
 * @param {string} source component id, e.g. "msg/GetInt"
 * @param {string} message
 * @returns {[number, string, string]}
 */
export function errorEnvelope(code, source, message) {
	if (!Number.isInteger(code) || code < 0 || code > 0xff) {
		throw new RangeError(`error code out of range: ${code}`)
	}
	let text = String(message)
	while (msgpackEncode([code, source, text]).length > ERROR_ENVELOPE_MAX_BYTES && text.length > 0) {
		text = text.slice(0, -1)
	}
	return [code, source, text]
}

/**
 * Wrap an Error into a standard envelope. An `error.code` number property
 * (set via `Object.assign`) takes precedence over the generic default.
 *
 * @param {Error} error
 * @param {string} source component id
 * @param {number} [code=ERR_GENERIC]
 * @returns {[number, string, string]}
 */
export function errorFromException(error, source, code = ERR_GENERIC) {
	const resolved = typeof /** @type {any} */ (error)?.code === 'number' ? /** @type {any} */ (error).code : code
	return errorEnvelope(resolved, source, error.message)
}
