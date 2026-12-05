// SPDX-License-Identifier: EUPL-1.2
// The context engine, web-host slice (docs/context.md): passive activity
// capture at the File-device choke point (§3.2), the bounded event ring,
// the decayed-counter learning pass (§6, DEFAULT not contract), and at-rest
// persistence through Factotum proto=aead (§4.1). ROMs are never
// instrumented — the host owns every open — and nothing here ever enters a
// spool (CE6).
//
// The authoritative store persists only as ciphertext outside a warm
// session; the ROM-facing `sys/context/` views are materialized separately
// (per capability) and never authoritative.

// @ts-check

	const RING_CAP = 512
	const DWELL_MS = 2000
	const DECAY_MS = 60000

/** Interpretations (§3.1's compact verb vocabulary). */
export const Interpretation = /** @type {const} */ ({
	Access: 'Access',
	Modify: 'Modify',
	Create: 'Create',
	Send: 'Send',
	Receive: 'Receive',
	Arrive: 'Arrive',
	Depart: 'Depart',
	Nudge: 'Nudge',
})

/** Manifestations. */
export const Manifestation = /** @type {const} */ ({
	UserActivity: 'UserActivity',
	WorldActivity: 'WorldActivity',
	ScheduledActivity: 'ScheduledActivity',
})

/** The §3.2 exclusion list — part of the capture contract. */
const EXCLUDED = [
	/\.state$/,
	/^prefs\.tsv$/,
	/^open$/,
	/^\.snarf$/,
	/^\.theme$/,
	/^spool\//,
	/^blobs\//,
	/^sys\//,
	/^forecast\.tsv$/,
	/^peers$/,
	/^\.rrcp-index/,
]

/**
 * @param {string} path
 * @returns {boolean}
 */
export function isExcluded(path) {
	for (const pattern of EXCLUDED) {
		if (pattern.test(path)) return true
	}
	return false
}

/**
 * One captured event (the host-internal shape; the struct layout never
 * crosses the ROM boundary — what is contract is the capture semantics).
 *
 * @typedef {Object} ContextEvent
 * @property {string} actor `rom:<slug>` or a `sys:*` daemon
 * @property {string} interpretation one of Interpretation
 * @property {string} manifestation one of Manifestation
 * @property {string} subject plumb-token grammar subject (path)
 * @property {number} ts unix ms
 */

export class ContextEngine {
	/**
	 * @param {{ factotum?: Promise<any>, fs?: import('./volvelle-fs.js').VolvelleFs, actor?: string, now?: () => number }} options
	 *   factotum: the host Factotum engine (proto=aead at-rest store);
	 *   fs: the HOST filesystem (never a ROM's view); actor: the default
	 *   foreground slug; now: injectable clock for tests.
	 */
	constructor({ factotum = null, fs = null, actor = '', now = null } = {}) {
		this.factotum = factotum
		this.fs = fs
		this.actor = actor
		this.now = now ?? (() => Date.now())
		/** @type {ContextEvent[]} oldest first, capped at RING_CAP */
		this.ring = []
		/** @type {Map<string, number>} subject → last-captured unix ms (dwell) */
		this.dwell = new Map()
		/** @type {Map<string, number>} subject → decayed score (§6) */
		this.counters = new Map()
		/** @type {boolean} */
		this.dirty = false
		/** @type {number} */
		this.lastDecay = this.now()
	}

	/**
	 * The File-device capture hook (§3.2): a content-file read of >0 bytes
	 * is an Access; a write is a Modify, or a Create when the file did not
	 * exist. Excluded paths never become events; the dwell filter (2 s)
	 * keeps batch scans from masquerading as reading.
	 *
	 * @param {{ path: string, mode: 'read' | 'write', bytes: number, existed?: boolean }} info
	 * @param {{ actor?: string }} [options]
	 * @returns {ContextEvent | null} the captured event, when any
	 */
	captureFile(info, { actor = undefined } = {}) {
		if (isExcluded(info.path)) return null
		if (info.mode === 'read' && info.bytes <= 0) return null
		const now = this.now()
		const last = this.dwell.get(info.path)
		if (last !== undefined && now - last < DWELL_MS) return null
		this.dwell.set(info.path, now)
		const interpretation = info.mode === 'read'
			? Interpretation.Access
			: (info.existed ? Interpretation.Modify : Interpretation.Create)
		const event = /** @type {ContextEvent} */ ({
			actor: actor ?? this.actor,
			interpretation,
			manifestation: Manifestation.UserActivity,
			subject: info.path,
			ts: now,
		})
		this.record(event)
		return event
	}

	/**
	 * Record an event into the ring and score its subject. The decay pass
	 * runs on the slow-tick cadence (§6 — e.g. once a minute of wall time),
	 * not per record.
	 *
	 * @param {ContextEvent} event
	 * @returns {void}
	 */
	record(event) {
		this.ring.push(event)
		if (this.ring.length > RING_CAP) this.ring.splice(0, this.ring.length - RING_CAP)
		this.dirty = true
		if (event.ts - this.lastDecay >= DECAY_MS) {
			this.lastDecay = event.ts
			this.decay(event.ts)
		}
		this.counters.set(event.subject, (this.counters.get(event.subject) ?? 0) + 1)
	}

	/**
	 * The §6 decay pass: integer counters fade by bit-shift so routines fade
	 * without deletion (~1-week half-life at the slow-tick cadence).
	 *
	 * @param {number} now unix ms
	 * @returns {void}
	 */
	decay(now) {
		for (const [subject, score] of this.counters) {
			// faded-but-not-deleted: a zero score keeps the subject known
			// (§6: routines fade without deletion); the map is bounded at persist
			this.counters.set(subject, (score * 245) >> 8)
		}
		void now
	}

	/**
	 * Ranked subjects for the `sys/context/focus` view (§4): highest
	 * decayed score first, stable by subject for ties.
	 *
	 * @param {number} [count]
	 * @returns {{ subject: string, score: number }[]}
	 */
	focus(count = 8) {
		return [...this.counters.entries()]
			.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
			.slice(0, count)
			.map(([subject, score]) => ({ subject, score }))
	}

	/**
	 * Persist the ring and counters as ciphertext through proto=aead
	 * (§4.1): the only durable form. A missing Factotum engine (bare host)
	 * leaves the engine memory-only — the standalone floor.
	 *
	 * @returns {Promise<void>}
	 */
	async persist() {
		if (!this.factotum || !this.fs || !this.dirty) return
		const engine = await this.factotum
		const state = {
			ring: this.ring,
			counters: [...this.counters.entries()],
		}
		const blob = await engine.encryptStore('context/ring', new TextEncoder().encode(JSON.stringify(state)))
		this.fs.write('.context/ring', blob)
		const countersBlob = await engine.encryptStore('context/counters', new TextEncoder().encode(JSON.stringify(state.counters)))
		this.fs.write('.context/counters', countersBlob)
		this.dirty = false
	}

	/**
	 * Restore the ring and counters from the ciphertext store. A missing,
	 * tampered, or foreign-key blob is dropped silently: a bad save must
	 * never wedge the boot path (§4.1 — the ciphertext is unreadable
	 * outside a warm session with the right keystore).
	 *
	 * @returns {Promise<void>}
	 */
	async restore() {
		if (!this.factotum || !this.fs) return
		const engine = await this.factotum
		try {
			const blob = this.fs.read('.context/ring')
			if (!blob) return
			const state = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await engine.decryptStore(blob)))
			if (Array.isArray(state.ring)) this.ring = state.ring.slice(-RING_CAP)
			if (Array.isArray(state.counters)) this.counters = new Map(state.counters)
			const countersBlob = this.fs.read('.context/counters')
			if (countersBlob) {
				const counters = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await engine.decryptStore(countersBlob)))
				if (Array.isArray(counters)) this.counters = new Map(counters)
			}
			this.dirty = false
		} catch {
			// ciphertext unreadable (keystore sealed, foreign key, tampered
			// tag): start from an empty working set, never an error
			this.ring = []
			this.counters = new Map()
		}
	}
}
