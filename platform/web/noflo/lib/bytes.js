// SPDX-License-Identifier: EUPL-1.2
// Bytes packet coercion shared by msg/* and mailbox/* components.
//
// Platform Bytes ports (docs/components.md section 1) carry MsgPack-decoded
// values on the NoFlo side: MsgPack maps -> plain JS objects, MsgPack arrays
// -> JS arrays, raw binary -> Uint8Array. A component that requires a map
// also accepts a raw Uint8Array and decodes it defensively, so wire-shaped
// payloads work identically.

// @ts-check
import { msgpackDecode } from './msgpack.js'
import { ERR_BAD_INPUT, errorEnvelope } from './err.js'

/**
 * Coerce a Bytes packet into a MsgPack-decoded map. Raw Uint8Array payloads
 * are decoded; plain objects pass through.
 *
 * @param {unknown} value
 * @param {string} source component id for error envelopes
 * @returns {{ ok: true, value: Record<string, unknown> } | { ok: false, error: [number, string, string] }}
 */
export function coerceMap(value, source) {
	if (value === null || value === undefined) {
		return { ok: true, value: {} }
	}
	if (value instanceof Uint8Array) {
		try {
			const decoded = msgpackDecode(value)
			if (decoded === null || decoded === undefined) return { ok: true, value: {} }
			if (typeof decoded !== 'object' || Array.isArray(decoded)) {
				return { ok: false, error: errorEnvelope(ERR_BAD_INPUT, source, 'payload is not a MsgPack map') }
			}
			return { ok: true, value: /** @type {Record<string, unknown>} */ (decoded) }
		} catch (error) {
			const message = error instanceof Error ? error.message : 'undecodable payload'
			return { ok: false, error: errorEnvelope(ERR_BAD_INPUT, source, message) }
		}
	}
	if (typeof value !== 'object' || Array.isArray(value)) {
		return { ok: false, error: errorEnvelope(ERR_BAD_INPUT, source, 'payload is not a MsgPack map') }
	}
	return { ok: true, value: /** @type {Record<string, unknown>} */ (value) }
}

/**
 * Truncate a UTF-8 string safely to a byte budget: cut at a code-point
 * boundary at or before the limit so the encoded form never exceeds it.
 *
 * @param {string} text
 * @param {number} maxBytes
 * @returns {string}
 */
export function truncateUtf8(text, maxBytes) {
	const encoder = new TextEncoder()
	let cut = text.length
	while (cut > 0) {
		const encoded = encoder.encode(text.slice(0, cut))
		if (encoded.length <= maxBytes) {
			// avoid splitting a surrogate pair at the cut point
			if (cut < text.length && /[\uD800-\uDBFF]$/.test(text.slice(0, cut))) {
				cut -= 1
				continue
			}
			return text.slice(0, cut)
		}
		cut -= 1
	}
	return ''
}
