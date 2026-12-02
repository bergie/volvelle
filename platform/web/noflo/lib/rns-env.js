// SPDX-License-Identifier: EUPL-1.2
// Shared plumbing for the rns/* verb components (docs/components.md
// section 5). These components are host-environment-bound: they await
// `env.rns` — a promise of `{ rns, identity }` from js/rns.js — and keep
// per-host state (link slots, announce buffers) on `env`.

// @ts-check
import { Destination } from '../../vendor/rns/vendor/core/src/core/destination.js'
import { DestType, Packet, PacketType, ContextType } from '../../vendor/rns/vendor/core/src/core/packet.js'

/** Link slots 1..4 shared by rns/DialLink, AcceptLink, SendPacket, ReceivePacket. */
export const LINK_SLOT_COUNT = 4

/** The host service destination aspect (docs/components.md rns/Announce default). */
export const DEFAULT_ASPECT = 'fbp.runtime'

/** Where rns/BackupIdentity records that the key was exported. */
export const BACKUP_MARKER = '.rns/backup'

/**
 * host-link capabilities marker (utility.md §11, §7.13): the first DATA packet
 * on an established link carries context NONE and payload starting with 0x02;
 * the remainder is the peer's capability set (v1: version byte 0x01).
 */
export const CAPS_MARKER = 0x02

/**
 * The host link-capabilities packet body (marker + version byte).
 *
 * @returns {Uint8Array}
 */
export function capsPacket() {
	return Uint8Array.of(CAPS_MARKER, 0x01)
}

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
		out[i] = Number.parseInt(text.slice(i * 2 + 0, i * 2 + 2), 16)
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

/**
 * The env's memoized IN destinations, keyed by aspect: rns/Announce and
 * rns/AcceptLink must share one destination per aspect (the destination hash
 * is derived from identity + aspect name, so registering twice throws).
 *
 * @param {Record<string, any>} env
 * @returns {Map<string, object>}
 */
function destinationMap(env) {
	if (!env.rnsDestinations) env.rnsDestinations = new Map()
	return env.rnsDestinations
}

/**
 * Get or create + register the host IN destination for an aspect.
 *
 * @param {Record<string, any>} env
 * @param {string} aspect
 * @returns {Promise<object>} the Destination
 */
export async function hostDestination(env, aspect) {
	const existing = destinationMap(env).get(aspect)
	if (existing) return existing
	const { rns, identity } = await resolveRns(env)
	const destination = await Destination.IN(`volvelle.${aspect}`, DestType.SINGLE, identity, rns)
	if (!rns.localDestinations.has(hexFrom(destination.destinationHash))) {
		rns.registerDestination(destination)
	}
	const bound = rns.transport.localDestinations.get(hexFrom(destination.destinationHash))
	destinationMap(env).set(aspect, destination)
	return destination
}

/**
 * The inbound link packet ring buffer (env-wide): every observed link pushes
 * data packets here; rns/ReceivePacket drains it.
 *
 * @param {Record<string, any>} env
 * @returns {{ slot: number, peerHash: string, data: Uint8Array, received: number }[]}
 */
export function packetBuffer(env) {
	if (!env.rnsPacketBuffer) env.rnsPacketBuffer = []
	return env.rnsPacketBuffer
}

const PACKET_BUFFER_CAP = 64
const RESOURCE_BUFFER_CAP = 4

/** Outgoing resource transfers in flight (the spec's 2-resource bound). */
export const RESOURCE_SLOT_COUNT = 2

/**
 * Take one of the host's 2 outgoing resource slots, or -1 when full.
 *
 * @param {Record<string, any>} env
 * @returns {number} slot index 0..1, or -1
 */
export function takeResourceSlot(env) {
	if (!env.rnsResourceSlots) env.rnsResourceSlots = [false, false]
	for (let i = 0; i < RESOURCE_SLOT_COUNT; i++) {
		if (!env.rnsResourceSlots[i]) {
			env.rnsResourceSlots[i] = true
			return i
		}
	}
	return -1
}

/**
 * Free an outgoing resource slot.
 *
 * @param {Record<string, any>} env
 * @param {number} slot index 0..1
 * @returns {void}
 */
export function freeResourceSlot(env, slot) {
	if (!env.rnsResourceSlots || slot < 0 || slot >= RESOURCE_SLOT_COUNT) return
	env.rnsResourceSlots[slot] = false
}

/**
 * The inbound completed-resource ring buffer (env-wide, capped): every
 * observed link pushes inbound Resources here as they are advertised;
 * rns/ReceiveResource awaits each one's completion and files it into
 * blobs/.
 *
 * @param {Record<string, any>} env
 * @returns {{ slot: number, peerHash: string, resource: any }[]}
 */
export function resourceBuffer(env) {
	if (!env.rnsResourceBuffer) env.rnsResourceBuffer = []
	return env.rnsResourceBuffer
}

/**
 * A blob reference is a relative path segment list without `..` traversal,
 * mirroring the mailbox blob conventions (components.md §4).
 *
 * @param {string} ref
 * @returns {boolean}
 */
export function validateRef(ref) {
	if (typeof ref !== 'string' || ref.length === 0 || ref.length > 255) return false
	if (ref.startsWith('/') || ref.endsWith('/')) return false
	for (const part of ref.split('/')) {
		if (part === '' || part === '.' || part === '..') return false
	}
	return true
}

/**
 * Attach the env-wide observers to a link slot record: caps exchange on the
 * wire (first DATA packet, marker 0x02), inbound data into the ring buffer,
 * identify-driven peerHash updates, and slot freeing on link close. Safe to
 * call twice.
 *
 * @param {Record<string, any>} env
 * @param {number} slot
 * @param {{ link: any, peerHash: string, caps?: Uint8Array | null }} record
 * @returns {void}
 */
export function observeLink(env, slot, record) {
	if (record.observed) return
	record.observed = true
	record.link.addEventListener('data', (/** @type {any} */ event) => {
		const payload = event.detail?.packet?.payload
		if (!(payload instanceof Uint8Array)) return
		if (payload.length >= 1 && payload[0] === CAPS_MARKER) {
			record.caps = payload.subarray(1)
			return
		}
		const buffer = packetBuffer(env)
		buffer.push({ slot, peerHash: record.peerHash, data: payload, received: Date.now() })
		if (buffer.length > PACKET_BUFFER_CAP) buffer.shift()
	})
	record.link.addEventListener('resource', (/** @type {any} */ event) => {
		const resource = event.detail?.resource
		if (!resource) return
		// the event can fire at advertisement time (single-segment resources);
		// the data settles when the resource completes
		const buffer = resourceBuffer(env)
		buffer.push({ slot, peerHash: record.peerHash, resource })
		if (buffer.length > RESOURCE_BUFFER_CAP) buffer.shift()
	})
	record.link.addEventListener('identify', (/** @type {any} */ event) => {
		const identity = event.detail?.identity
		if (identity?.identityHash) record.peerHash = hexFrom(identity.identityHash)
	})
	record.link.addEventListener('close', () => {
		linkTable(env).slots[slot] = null
	})
}

/**
 * Send the host link-capabilities packet on an established link.
 *
 * @param {{ link: any }} record
 * @returns {Promise<void>}
 */
export async function sendCaps(record) {
	await record.link.send(new Packet({
		packetType: PacketType.DATA,
		destinationType: DestType.LINK,
		contextByte: ContextType.NONE,
		payload: capsPacket(),
	}))
}
/**
 * Await the link proof (delivery confirmation) for one sent DATA packet.
 *
 * @param {{ link: any }} record
 * @param {Uint8Array} packetHash hash of the sent packet
 * @param {number} timeoutMs
 * @returns {Promise<void>} rejects with Error on timeout
 */
export function awaitProof(record, packetHash, timeoutMs) {
	return new Promise((resolve, reject) => {
		const link = record.link
		const timer = setTimeout(() => {
			link.removeEventListener('proof', onProof)
			reject(new Error('link delivery proof not received in time'))
		}, timeoutMs)
		const onProof = (/** @type {any} */ event) => {
			const detail = event.detail ?? {}
			if (!detail.packetHash) return
			if (hexFrom(/** @type {Uint8Array} */ (detail.packetHash)) !== hexFrom(packetHash)) return
			clearTimeout(timer)
			link.removeEventListener('proof', onProof)
			resolve()
		}
		link.addEventListener('proof', onProof)
	})
}
