// SPDX-License-Identifier: EUPL-1.2
// Plaintext spool message codec (docs/utility.md section 7.6):
// `key: value` headers, blank line, flat body (`key: value`, single-space
// continuation lines, tab-delimited rows), final line `--end--`.
// Limits: 2048 bytes max per message, 32 pending files max per directory.

// @ts-check

export const MSG_MAX_BYTES = 2048
export const MSG_MAX_PENDING = 32
export const END_MARKER = '--end--'

/**
 * @typedef {Object} MsgFile
 * @property {Record<string, string>} headers
 * @property {Record<string, string | string[] | string[][]>} body
 */

/**
 * Parse a plaintext spool message into headers and body.
 *
 * @param {Uint8Array} bytes
 * @param {string} source component id for error messages
 * @returns {{ ok: true, value: MsgFile } | { ok: false, reason: string }}
 */
export function parseMsgFile(bytes, source) {
	if (bytes.length > MSG_MAX_BYTES) {
		return { ok: false, reason: `${source}: message is ${bytes.length} bytes, limit ${MSG_MAX_BYTES}` }
	}
	let text
	try {
		text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
	} catch {
		return { ok: false, reason: `${source}: message is not valid UTF-8` }
	}
	// trim a single trailing newline after the --end-- marker, if present
	let trimmed = text
	if (trimmed.endsWith('\n')) trimmed = trimmed.slice(0, -1)
	if (!trimmed.endsWith(END_MARKER)) {
		return { ok: false, reason: `${source}: missing ${END_MARKER} terminator` }
	}
	trimmed = trimmed.slice(0, -END_MARKER.length).replace(/\n+$/, '')
	const sections = trimmed.split('\n\n')
	if (sections.length !== 2) {
		return { ok: false, reason: `${source}: expected one blank line between headers and body` }
	}
	const headers = /** @type {Record<string, string>} */ ({})
	const headerErr = parseSection(sections[0], headers)
	if (headerErr) return { ok: false, reason: `${source}: headers: ${headerErr}` }
	const body = /** @type {Record<string, string | string[] | string[][]>} */ ({})
	const bodyErr = parseSection(sections[1], body)
	if (bodyErr) return { ok: false, reason: `${source}: body: ${bodyErr}` }
	return { ok: true, value: { headers, body } }
}

/**
 * @param {string} section
 * @param {Record<string, string | string[] | string[][]>} into
 * @returns {string | null} error reason or null on success
 */
function parseSection(section, into) {
	/** @type {string | null} */
	let lastKey = null
	for (const line of section.split('\n')) {
		if (line === '') continue
		if (line.startsWith(' ')) {
			// single-space continuation of the previous value
			if (lastKey === null) return `continuation before any key: ${JSON.stringify(line)}`
			into[lastKey] = `${into[lastKey]}\n${line.slice(1)}`
			continue
		}
		const rowMatch = /^([^:\t]+):\t(.*)$/.exec(line)
		if (rowMatch) {
			// tab-delimited row under its key: `key:\tcell\tcell`
			const key = rowMatch[1]
			const cells = rowMatch[2].split('\t')
			const existing = into[key]
			if (Array.isArray(existing) && Array.isArray(existing[0])) {
				/** @type {string[][]} */ (existing).push(cells)
			} else if (Array.isArray(existing)) {
				into[key] = [/** @type {string[]} */ (existing), cells]
			} else if (existing !== undefined) {
				into[key] = [/** @type {string} */ (existing), cells]
			} else {
				into[key] = [cells]
			}
			lastKey = key
			continue
		}
		if (line.includes('\t')) {
			// tab-delimited continuation row belongs to the previous key
			if (lastKey === null) return `row before any key: ${JSON.stringify(line)}`
			const cells = line.split('\t')
			const existing = into[lastKey]
			if (Array.isArray(existing) && Array.isArray(existing[0])) {
				/** @type {string[][]} */ (existing).push(cells)
			} else if (Array.isArray(existing)) {
				into[lastKey] = [/** @type {string[]} */ (existing), cells]
			} else {
				into[lastKey] = [/** @type {string} */ (existing), cells]
			}
			continue
		}
		const sep = line.indexOf(':')
		if (sep === -1) return `expected key: value, got ${JSON.stringify(line)}`
		if (sep === 0) return `empty key in ${JSON.stringify(line)}`
		if (line[sep + 1] !== ' ') return `expected key: value, got ${JSON.stringify(line)}`
		const key = line.slice(0, sep)
		if (key in into) return `duplicate key ${key}`
		into[key] = line.slice(sep + 2).trimStart()
		lastKey = key
	}
	return null
}

/**
 * Serialize headers and body back to the plaintext format.
 *
 * Headers and body values must be strings, numbers, or booleans; body
 * values may also be string arrays (tab-delimited single row) or arrays of
 * string arrays (multiple rows). Anything else is unrepresentable in the
 * flat subset.
 *
 * @param {Record<string, unknown>} record decoded MsgPack map
 * @param {{ headerKeys?: string[], retain?: boolean }} options
 *   headerKeys: keys routed into the header section (default: id, schema,
 *   account, in-reply-to, ref); retain: emit `retain: 1`
 * @returns {{ ok: true, value: string } | { ok: false, reason: string }}
 */
export function serializeMsgFile(record, options = {}) {
	const headerKeys = new Set(options.headerKeys ?? ['id', 'schema', 'account', 'in-reply-to', 'ref'])
	if (options.retain) headerKeys.add('retain')
	/** @type {string[]} */
	const headerLines = []
	/** @type {string[]} */
	const bodyLines = []
	for (const [key, raw] of Object.entries(record)) {
		const isHeader = headerKeys.has(key)
		if (isHeader && key === 'retain' && options.retain) {
			headerLines.push('retain: 1')
			continue
		}
		if (raw === null || raw === undefined) continue
		if (isHeader) {
			if (typeof raw !== 'string' && typeof raw !== 'number' && typeof raw !== 'boolean') {
				return { ok: false, reason: `header ${key} must be a scalar` }
			}
			if (typeof raw === 'boolean') raw = raw ? 1 : 0
			const line = `${key}: ${raw}`
			if (line.includes('\n') || line.includes('\t')) {
				return { ok: false, reason: `header ${key} contains newline or tab` }
			}
			headerLines.push(line)
			continue
		}
		// body field
		if (Array.isArray(raw)) {
			if (raw.length === 0) {
				bodyLines.push(`${key}:`)
				continue
			}
			const rows = /** @type {unknown[]} */ (raw).every((row) => Array.isArray(row))
				? /** @type {unknown[][]} */ (raw)
				: [/** @type {unknown[]} */ (raw)]
			for (const row of rows) {
				if (!row.every((cell) => typeof cell === 'string' || typeof cell === 'number')) {
					return { ok: false, reason: `body ${key} rows must be scalars` }
				}
				const line = `${key}:\t${row.join('\t')}`
				if (line.length > MSG_MAX_BYTES) return { ok: false, reason: `body ${key} exceeds the message limit` }
				bodyLines.push(line)
			}
			continue
		}
		if (typeof raw === 'object') {
			return { ok: false, reason: `body ${key} is not representable in the flat spool subset` }
		}
		let text = typeof raw === 'boolean' ? (raw ? '1' : '0') : String(raw)
		if (text.includes('\n')) {
			// fold: single-space continuation lines
			text = text.split('\n').join('\n ')
		}
		if (text.includes('\t')) {
			return { ok: false, reason: `body ${key} contains a tab; use row arrays for tabular data` }
		}
		bodyLines.push(`${key}: ${text}`)
	}
	const headerText = headerLines.join('\n')
	const bodyText = bodyLines.join('\n')
	const text = `${headerText}\n\n${bodyText}${bodyText ? '\n' : ''}${END_MARKER}\n`
	const byteLength = new TextEncoder().encode(text).length
	if (byteLength > MSG_MAX_BYTES) {
		return { ok: false, reason: `serialized message is ${byteLength} bytes, limit ${MSG_MAX_BYTES}` }
	}
	return { ok: true, value: text }
}
