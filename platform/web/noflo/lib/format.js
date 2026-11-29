// SPDX-License-Identifier: EUPL-1.2
// Display formatting shared by format/Record and format/Table
// (docs/components.md section 4).
//
// Schema language (a Str, 64-byte budget): fields separated by `|`, each
// field `key` or `key:type` with types:
//   (absent) / s — string, ASCII-sanitized
//   i             — integer, plain decimal
//   si            — number, 3 significant digits with SI prefixes (k, M, G)
//   t             — unix seconds rendered as an age cue against the `now` latch
// Unspecified record fields are dropped; missing values render as `--`.
//
// Examples: "name|depth:si|updated:t", "id:i|label".

// @ts-check

import { ERR_BAD_INPUT, errorEnvelope } from './err.js'
import { truncateUtf8 } from './bytes.js'

export const SCHEMA_MAX_BYTES = 64

/** @typedef {{ key: string, type: 's' | 'i' | 'si' | 't' }} FormatField */

/**
 * Parse a format schema.
 *
 * @param {unknown} schema
 * @param {string} source component id for error envelopes
 * @returns {{ ok: true, value: FormatField[] } | { ok: false, error: [number, string, string] }}
 */
export function parseSchema(schema, source) {
	if (typeof schema !== 'string') {
		return { ok: false, error: errorEnvelope(ERR_BAD_INPUT, source, 'schema must be a string') }
	}
	const trimmed = schema.trim()
	if (trimmed === '') {
		return { ok: false, error: errorEnvelope(ERR_BAD_INPUT, source, 'schema is empty') }
	}
	/** @type {FormatField[]} */
	const fields = []
	for (const part of trimmed.split('|')) {
		const field = part.trim()
		if (field === '') {
			return { ok: false, error: errorEnvelope(ERR_BAD_INPUT, source, 'schema has an empty field') }
		}
		const sep = field.indexOf(':')
		const key = sep === -1 ? field : field.slice(0, sep)
		const type = sep === -1 ? 's' : field.slice(sep + 1)
		if (!/^[A-Za-z0-9_-]+$/.test(key)) {
			return { ok: false, error: errorEnvelope(ERR_BAD_INPUT, source, `invalid field name ${key}`) }
		}
		if (type !== 's' && type !== 'i' && type !== 'si' && type !== 't') {
			return { ok: false, error: errorEnvelope(ERR_BAD_INPUT, source, `unknown field type ${type}`) }
		}
		if (fields.some((f) => f.key === key)) {
			return { ok: false, error: errorEnvelope(ERR_BAD_INPUT, source, `duplicate field ${key}`) }
		}
		fields.push({ key, type })
	}
	return { ok: true, value: fields }
}

/**
 * Sanitize a string for the 256-glyph bitmap renderers: control characters
 * dropped, anything outside printable ASCII replaced with `?`.
 *
 * @param {string} text
 * @returns {string}
 */
export function sanitizeAscii(text) {
	let out = ''
	for (const char of text) {
		const code = char.codePointAt(0) ?? 0
		if (code === 0x09) out += ' '
		else if (code >= 0x20 && code <= 0x7e) out += char
		else if (code > 0x7e) out += '?'
		// other control characters are dropped
	}
	return out
}

/**
 * Format a number to 3 significant digits with SI prefixes (k, M, G),
 * `.` decimal separator, per utility.md §7.9.
 *
 * @param {number} value
 * @returns {string}
 */
export function formatSi(value) {
	if (!Number.isFinite(value)) return '--'
	const negative = value < 0
	let magnitude = Math.abs(value)
	let prefix = ''
	if (magnitude >= 1e9) { magnitude /= 1e9; prefix = 'G' } else if (magnitude >= 1e6) { magnitude /= 1e6; prefix = 'M' } else if (magnitude >= 1e3) { magnitude /= 1e3; prefix = 'k' }
	if (prefix === '' && magnitude < 1000 && Number.isInteger(value)) {
		return negative ? `-${magnitude}` : `${magnitude}`
	}
	// 3 significant digits: integer part digits + up to (3 - intDigits) fraction digits
	const intDigits = Math.max(1, Math.floor(magnitude) === 0 ? 1 : String(Math.floor(magnitude)).length)
	let decimals = Math.max(0, 3 - intDigits)
	if (intDigits >= 3) decimals = 0
	let text = magnitude.toFixed(decimals)
	// trim trailing zeros but keep at least one integer digit
	if (text.includes('.')) text = text.replace(/\.?0+$/, '')
	if (text === '' || text === '-') text = '0'
	return `${negative ? '-' : ''}${text}${prefix}`
}

/**
 * Render an age cue for a unix timestamp against `now`.
 *
 * @param {number} then unix seconds
 * @param {number} now unix seconds (0 = clock not wired: render `--`)
 * @returns {string}
 */
export function formatAge(then, now) {
	if (!Number.isFinite(then) || !Number.isSafeInteger(then)) return '--'
	if (!now || now <= 0) return '--'
	const delta = Math.max(0, Math.floor(now - then))
	if (delta < 60) return 'now'
	if (delta < 3600) return `${Math.floor(delta / 60)} min`
	if (delta < 86400) return `${Math.floor(delta / 3600)} h`
	return `${Math.floor(delta / 86400)} d`
}

/**
 * Format one field value per its schema type.
 *
 * @param {unknown} value
 * @param {FormatField['type']} type
 * @param {number} now
 * @returns {string}
 */
export function formatValue(value, type, now) {
	if (value === null || value === undefined) return '--'
	switch (type) {
		case 's': {
			if (typeof value !== 'string') return '--'
			return truncateUtf8(sanitizeAscii(value), 64)
		}
		case 'i': {
			if (typeof value !== 'number' || !Number.isSafeInteger(value)) return '--'
			return String(value)
		}
		case 'si': {
			if (typeof value !== 'number' || !Number.isFinite(value)) return '--'
			return formatSi(value)
		}
		case 't': {
			if (typeof value !== 'number') return '--'
			return formatAge(value, now)
		}
	}
}
