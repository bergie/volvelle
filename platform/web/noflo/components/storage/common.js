// SPDX-License-Identifier: EUPL-1.2
// storage/* — durable key-value persistence over the injected FsPort
// (noflo/lib/fs-port.js). Values live under `.kv/<ns>/<key>` in the working
// root; a value is stored MsgPack-encoded so any wire-safe type round-trips.
//
// Platform component set, docs/components.md section 7. Backends: OPFS via
// the browser snapshot (web shell), real files (Node), NVS/flash (device).

// @ts-check
import { msgpackEncode, msgpackDecode } from '../../lib/msgpack.js'
import { ERR_BAD_INPUT, errorEnvelope } from '../../lib/err.js'
import { Component } from '../../lib/noflo.js'

/**
 * Validate a namespace/key path segment: non-empty, no separators, no
 * dot-prefixed segments (reserved for host state).
 *
 * @param {unknown} value
 * @param {string} what
 * @returns {{ ok: true, value: string } | { ok: false, error: [number, string, string] }}
 */
export function checkSegment(value, what) {
	if (typeof value !== 'string' || value === '') {
		return { ok: false, error: errorEnvelope(ERR_BAD_INPUT, 'storage', `${what} must be a non-empty string`) }
	}
	if (value.includes('/') || value.startsWith('.') || value === '..') {
		return { ok: false, error: errorEnvelope(ERR_BAD_INPUT, 'storage', `${what} must be a plain path segment`) }
	}
	return { ok: true, value: value }
}

/**
 * Build the storage path for a namespaced key.
 *
 * @param {string} ns
 * @param {string} key
 * @returns {string}
 */
export function kvPath(ns, key) {
	return `.kv/${ns}/${key}`
}
