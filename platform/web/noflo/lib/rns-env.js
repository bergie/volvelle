// SPDX-License-Identifier: EUPL-1.2
// Shared plumbing for the rns/* verb components (docs/components.md
// section 5). These components are host-environment-bound: they await
// `env.rns` — a promise of `{ rns, identity }` from js/rns.js — and keep
// per-host state (link slots, announce buffers) on `env`.

// @ts-check

/** Link slots 1..4 shared by rns/DialLink, AcceptLink, SendPacket, ReceivePacket. */
export const LINK_SLOT_COUNT = 4

/**
 * Resolve the RNS engine from the env. Throws a descriptive error when the
 * host booted without RNS.
 *
 * @param {{ rns?: Promise<{ rns: object, identity: object }> }} env
 * @returns {Promise<{ rns: any, identity: any }>}
 */
export async function resolveRns(env) {
	if (!env?.rns) {
		throw new Error('rns/* component requires env.rns (host booted without Reticulum)')
	}
	return env.rns
}

/**
 * The host-wide link slot table (index 1..4, null = free).
 *
 * @param {Record<string, any>} env
 * @returns {{ slots: (object | null)[] }}
 */
export function linkTable(env) {
	if (!env.linkTable) {
		/** @type {(object | null)[]} */
		const slots = new Array(LINK_SLOT_COUNT + 1).fill(null)
		env.linkTable = { slots }
	}
	return env.linkTable
}

/**
 * Assign the first free slot (1..4), or -1 when the table is full.
 *
 * @param {Record<string, any>} env
 * @param {object} record
 * @returns {number}
 */
export function takeSlot(env, record) {
	const table = linkTable(env)
	for (let slot = 1; slot <= LINK_SLOT_COUNT; slot++) {
		if (!table.slots[slot]) {
			table.slots[slot] = record
			return slot
		}
	}
	return -1
}

/**
 * Free a slot.
 *
 * @param {Record<string, any>} env
 * @param {number} slot
 * @returns {object | null} the evicted record
 */
export function freeSlot(env, slot) {
	const table = linkTable(env)
	const record = table.slots[slot] ?? null
	table.slots[slot] = null
	return record
}

/**
 * The record in a slot, or null.
 *
 * @param {Record<string, any>} env
 * @param {number} slot
 * @returns {object | null}
 */
export function slotRecord(env, slot) {
	return linkTable(env).slots[slot] ?? null
}

/**
 * Parse a hex destination/identity hash string into bytes.
 *
 * @param {string} text
 * @returns {Uint8Array | null} null when not valid hex of even length
 */
export function parseHex(text) {
	if (typeof text !== 'string' || text.length === 0 || text.length % 2 !== 0) return null
	if (!/^[0-9a-fA-F]+$/.test(text)) return null
	const out = new Uint8Array(text.length / 2)
	for (let i = 0; i < out.length; i++) {
		out[i] = Number.parseInt(text.slice(i * 2, i * 2 + 2), 16)
	}
	return out
}

/**
 * Hex bytes to lowercase text.
 *
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function hexFrom(bytes) {
	return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}
