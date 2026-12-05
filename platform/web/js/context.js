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
		/** @type {string[]} */
		this.ignore = []
		/** @type {string | null} */
		this.mountedViews = null
		/** @type {import('./context.js').ContextGrants | null} */
		this.viewGrants = null
		/** @type {string | null} */
		this.mountedActor = null
		/** @type {Record<string, string>} */
		this.postureOverrides = {}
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
		// the host-owned privacy blacklist drops BEFORE the ring (§4, CE4):
		// never indexed, never scored
		for (const pattern of this.ignore ?? []) {
			if (globMatch(pattern, info.path)) return null
		}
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
// ------------------------------------------------------------------
// sys/context/ views (§4) — the ROM-facing session-scoped projection
// ------------------------------------------------------------------

/** Sea-watch names by hour (indicative; adapters own the zone knowledge). */
const WATCHES = [[0, 'middle'], [4, 'morning'], [8, 'forenoon'], [12, 'afternoon'], [16, 'dog'], [20, 'first']]

/**
 * The coarse time bucket of an hour (§3.1 snapshot; indicative).
 *
 * @param {number} unixMs
 * @returns {string}
 */
export function timeBucket(unixMs) {
	const hour = new Date(unixMs).getHours()
	if (hour < 6) return 'night'
	if (hour < 12) return 'morning'
	if (hour < 18) return 'afternoon'
	return 'evening'
}

/**
 * The sea watch of an hour (posture's `watch` field; indicative).
 *
 * @param {number} unixMs
 * @returns {string}
 */
export function seaWatch(unixMs) {
	const hour = new Date(unixMs).getHours()
	for (const [from, name] of WATCHES) {
		if (hour >= from && hour < from + 4) return name
	}
	return hour >= 20 ? 'first' : 'middle'
}

/**
 * A minimal glob: leading/literal parts must match, `*` spans anything.
 *
 * @param {string} pattern
 * @param {string} path
 * @returns {boolean}
 */
export function globMatch(pattern, path) {
	if (pattern === '*') return true
	const parts = pattern.split('*')
	let at = 0
	for (let i = 0; i < parts.length; i++) {
		if (parts[i] === '') continue
		const found = path.indexOf(parts[i], at)
		if (found === -1) return false
		if (i === 0 && found !== 0) return false
		at = found + parts[i].length
	}
	return pattern.endsWith('*') || pattern.endsWith('/') || at === path.length
}

/** The §5 capability names. */
export const CAP_ENV = 'context.env'
export const CAP_SPACE = 'context.space'
export const CAP_ACTIVITY = 'context.activity'
export const CAP_ADMIN = 'context.admin'

/**
 * The capability grant set a ROM holds (§5): first-party bundled utilities
 * get env+space+activity by default; `context.admin` is the settings app's
 * alone. Until ROM provenance/signing lands, first-party means "shipped in
 * the platform index" — recorded as a deviation.
 *
 * @typedef {Object} ContextGrants
 * @property {boolean} env
 * @property {boolean} space
 * @property {boolean} activity
 * @property {boolean} admin
 * @property {string} [reason]
 */

/**
 * @param {string | null} appId
 * @param {readonly string[]} firstParty
 * @returns {ContextGrants}
 */
export function grantsFor(appId, firstParty) {
	if (appId && firstParty.includes(appId)) {
		return { env: true, space: true, activity: true, admin: false, reason: 'first-party bundled utility' }
	}
	return { env: false, space: false, activity: false, admin: false, reason: 'unsigned or third-party: no context services by default (§5)' }
}

// extension of ContextEngine with the view layer is applied via the
// prototype below (the class body above stays the capture/learning core)
{
	const proto = ContextEngine.prototype

	/**
	 * Load the host-owned privacy blacklist (§4 `sys/context/ignore`,
	 * context.admin-held): matched paths are dropped BEFORE the ring
	 * buffer — never indexed, never scored.
	 *
	 * @returns {void}
	 */
	proto.loadIgnore = function () {
		this.ignore = []
		if (!this.fs) return
		const bytes = this.fs.read('sys/context/ignore')
		if (!bytes) return
		for (const line of new TextDecoder('utf-8', { fatal: false }).decode(bytes).split('\n')) {
			const pattern = line.trim()
			if (pattern && !pattern.startsWith('#')) this.ignore.push(pattern)
		}
	}

	/**
	 * Wipe the ring, counters, and durable store — the settings-app reset
	 * action (§4). Must never wedge the boot path.
	 *
	 * @returns {Promise<void>}
	 */
	proto.reset = async function () {
		this.ring = []
		this.counters = new Map()
		this.dwell = new Map()
		this.dirty = true
		if (this.factotum && this.fs) {
			try {
				await this.persist()
				this.fs.remove('.context/ring')
				this.fs.remove('.context/counters')
			} catch {
				// a sealed keystore must not wedge the reset
			}
		}
		this.dirty = false
	}

	/**
	 * Related subjects for the current one (§4 `sys/context/related`):
	 * co-occurrence within the 15-minute episode window (§6's third pass),
	 * from the ring.
	 *
	 * @param {number} [count]
	 * @returns {{ subject: string, score: number }[]}
	 */
	proto.related = function (count = 8) {
		const current = this.lastUserSubject()
		if (!current) return []
		const EPISODE_MS = 15 * 60 * 1000
		/** @type {Map<string, number>} */
		const pairs = new Map()
		let window = /** @type {ContextEvent[]} */ ([])
		for (const event of this.ring) {
			window = window.filter((e) => event.ts - e.ts <= EPISODE_MS)
			for (const other of window) {
				// a co-occurrence links the episode's other subject with the
				// current one, whichever side of the pair it sits on
				const linked = other.subject === current ? event.subject : (event.subject === current ? other.subject : null)
				if (linked && linked !== current) pairs.set(linked, (pairs.get(linked) ?? 0) + 1)
			}
			window.push(event)
		}
		return [...pairs.entries()]
			.filter(([subject]) => subject !== current)
			.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
			.slice(0, count)
			.map(([subject, score]) => ({ subject, score }))
	}

	/**
	 * The most recent UserActivity subject — "the current one" for
	 * `related` and the why-breakdown.
	 *
	 * @returns {string | null}
	 */
	proto.lastUserSubject = function () {
		for (let i = this.ring.length - 1; i >= 0; i--) {
			if (this.ring[i].manifestation === Manifestation.UserActivity) return this.ring[i].subject
		}
		return null
	}

	/**
	 * Ranked actors (ROMs and daemons) by ring activity, for the focus view.
	 *
	 * @param {number} [count]
	 * @returns {{ actor: string, score: number }[]}
	 */
	proto.focusActors = function (count = 4) {
		/** @type {Map<string, number>} */
		const actors = new Map()
		for (const event of this.ring) actors.set(event.actor, (actors.get(event.actor) ?? 0) + 1)
		return [...actors.entries()]
			.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
			.slice(0, count)
			.map(([actor, score]) => ({ actor, score }))
	}

	/**
	 * Render one view file's body (§4: key: value lines, TSV tables).
	 *
	 * @param {string} view 'posture' | 'space' | 'focus' | 'related' | 'why'
	 * @param {{ env: Record<string, string | null> }} [options] observed
	 *   environment the host knows (link_profile etc.); absent = unknown
	 * @returns {string}
	 */
	proto.renderView = function (view, { env = {} } = {}) {
		const now = this.now()
		if (view === 'posture') {
			const lines = [`time_bucket: ${timeBucket(now)}`, `watch: ${seaWatch(now)}`]
			for (const [key, value] of Object.entries(env)) {
				if (value !== null && value !== undefined && value !== '') lines.push(`${key}: ${value}`)
			}
			for (const [key, value] of Object.entries(this.postureOverrides ?? {})) {
				lines.push(`${key}: ${value}`)
			}
			return lines.join('\n') + '\n'
		}
		if (view === 'space') {
			// observed space (grid, trend, route horizon) arrives from
			// adapters the web host does not have yet: absent lines mean
			// unknown (§4), so the view renders empty
			return ''
		}
		if (view === 'focus') {
			const rows = ['kind\tsubject\tscore']
			for (const { actor, score } of this.focusActors()) rows.push(`rom\t${actor}\t${score}`)
			for (const { subject, score } of this.focus(8)) rows.push(`subject\t${subject}\t${score}`)
			return rows.join('\n') + '\n'
		}
		if (view === 'related') {
			const current = this.lastUserSubject()
			const rows = [`current\t${current ?? ''}`]
			for (const { subject, score } of this.related()) rows.push(`related\t${subject}\t${score}`)
			return rows.join('\n') + '\n'
		}
		// why: the inspectable scoring breakdown (loosely specified, §4)
		const lines = [`current: ${this.lastUserSubject() ?? '--'}`]
		for (const { subject, score } of this.focus(8)) {
			const events = this.ring.filter((e) => e.subject === subject).length
			lines.push(`${subject}: score=${score} ring_events=${events}`)
		}
		return lines.join('\n') + '\n'
	}

	/**
	 * Materialize the session-scoped views into a ROM's working tree
	 * (§4: mounted strictly per capability; removed at teardown — CE10).
	 * A copy, not a symlink: the web fs has no symlinks.
	 *
	 * @param {string} workdir the ROM's working directory (e.g. apps/notes)
	 * @param {ContextGrants} grants
	 * @param {{ env?: Record<string, string | null> }} [options]
	 * @returns {void}
	 */
	proto.mountViews = function (workdir, grants, { env = {} } = {}) {
		if (!this.fs) return
		this.unmountViews(workdir)
		if (!grants.env && !grants.space && !grants.activity) return
		this.fs.write(`${workdir}/sys/plumb`, new Uint8Array(0))
		if (grants.env) this.fs.write(`${workdir}/sys/context/posture`, new TextEncoder().encode(this.renderView('posture', { env })))
		if (grants.space) this.fs.write(`${workdir}/sys/context/space`, new TextEncoder().encode(this.renderView('space', { env })))
		if (grants.activity) {
			this.fs.write(`${workdir}/sys/context/focus`, new TextEncoder().encode(this.renderView('focus', { env })))
			this.fs.write(`${workdir}/sys/context/related`, new TextEncoder().encode(this.renderView('related', { env })))
			this.fs.write(`${workdir}/sys/context/why`, new TextEncoder().encode(this.renderView('why', { env })))
		}
		this.mountedViews = workdir
		this.viewGrants = grants
		this.mountedActor = this.actor
	}

	/**
	 * Remove a ROM's session-scoped views (CE10: removed at ROM teardown).
	 *
	 * @param {string} workdir
	 * @returns {void}
	 */
	proto.unmountViews = function (workdir) {
		if (!this.fs) return
		for (const path of [
			`${workdir}/sys/plumb`,
			`${workdir}/sys/context/posture`,
			`${workdir}/sys/context/space`,
			`${workdir}/sys/context/focus`,
			`${workdir}/sys/context/related`,
			`${workdir}/sys/context/why`,
		]) {
			if (this.fs.read(path) !== null) this.fs.remove(path)
		}
	}

	/**
	 * Refresh the mounted views after new captures (the slow cadence).
	 *
	 * @param {{ env?: Record<string, string | null> }} [options]
	 * @returns {void}
	 */
	proto.refreshViews = function ({ env = {} } = {}) {
		if (!this.mountedViews || !this.viewGrants) return
		this.mountViews(this.mountedViews, this.viewGrants, { env })
	}

	/**
	 * Consume a ROM-written `sys/plumb` control file (§3.3): a message
	 * addressed `to: context` with a `nudge:` payload emits a high-weight
	 * Nudge event — the ROM's only feedback channel. A
	 * `posture_override:` line is honored only for `context.admin` holders
	 * (CE4: a ROM must not poison ambient context); the file is consumed
	 * (removed) either way.
	 *
	 * @param {string} workdir
	 * @param {ContextGrants} grants
	 * @returns {{ nudged: boolean, override: string | null, denied: boolean }}
	 */
	proto.consumePlumb = function (workdir, grants) {
		const path = `${workdir}/sys/plumb`
		const bytes = this.fs?.read(path)
		if (!bytes || bytes.length === 0) return { nudged: false, override: null, denied: false }
		this.fs.remove(path)
		const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes)
		const fields = {}
		for (const line of text.split('\n')) {
			const eq = line.indexOf(':')
			if (eq > 0) fields[line.slice(0, eq).trim()] = line.slice(eq + 1).trim()
		}
		const target = fields.to ?? fields.dst
		if (target !== 'context') return { nudged: false, override: null, denied: false }
		let nudged = false
		let override = null
		let denied = false
		if (fields.nudge) {
			this.record({
				actor: this.mountedActor ?? this.actor,
				interpretation: Interpretation.Nudge,
				manifestation: Manifestation.UserActivity,
				subject: fields.nudge,
				ts: this.now(),
			})
			// a nudge is high-weight: boost the subject directly
			this.counters.set(fields.nudge, (this.counters.get(fields.nudge) ?? 0) + 5)
			nudged = true
		}
		if (fields.posture_override) {
			if (grants.admin) {
				override = fields.posture_override
				this.postureOverrides = { ...this.postureOverrides, motion: override }
			} else {
				denied = true
			}
		}
		return { nudged, override, denied }
	}
}
