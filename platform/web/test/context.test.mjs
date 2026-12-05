// SPDX-License-Identifier: EUPL-1.2
// Node tests for the context engine's web slice (docs/context.md §3.2,
// §4.1, §6): File-device capture semantics (Access on read, Modify/Create
// on write), the exclusion list and dwell filter, the 512-event ring cap,
// the decayed counters and focus ranking, and the at-rest ciphertext round
// trip through Factotum proto=aead.

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'

import { MemoryFs } from '../noflo/lib/fs-port.js'
import { bootRns } from '../js/rns.js'
import { bootFactotum } from '../js/factotum.js'
import { ContextEngine, isExcluded, Interpretation } from '../js/context.js'

let clockNow = 1000000
const clock = () => clockNow
const advance = (ms) => { clockNow += ms }

test('context capture: Access on read, Modify/Create on write, exclusions and dwell', () => {
	const engine = new ContextEngine({ actor: 'rom:notes', now: clock })

	// a content read >0 bytes is an Access
	const read = engine.captureFile({ path: 'notes/log.md', mode: 'read', bytes: 42 })
	assert.equal(read?.interpretation, Interpretation.Access)
	assert.equal(read?.actor, 'rom:notes')
	assert.equal(read?.manifestation, 'UserActivity')

	// a write to an existing file is a Modify
	advance(3000)
	const modify = engine.captureFile({ path: 'notes/log.md', mode: 'write', bytes: 10, existed: true })
	assert.equal(modify?.interpretation, Interpretation.Modify)

	// a write to a new file is a Create
	advance(3000)
	const create = engine.captureFile({ path: 'notes/new.md', mode: 'write', bytes: 4, existed: false })
	assert.equal(create?.interpretation, Interpretation.Create)

	// the dwell filter (2 s): a second read of the same subject inside the
	// window is no event (the create above was 500 ms ago)
	advance(500)
	assert.equal(engine.captureFile({ path: 'notes/new.md', mode: 'read', bytes: 42 }), null)

	// zero-byte reads are never Access
	advance(3000)
	assert.equal(engine.captureFile({ path: 'notes/log.md', mode: 'read', bytes: 0 }), null)

	// the §3.2 exclusion list: never events
	for (const path of ['notes/todo.state', 'prefs.tsv', 'open', '.snarf', '.theme', 'spool/in/notes/00000001.msg', 'blobs/abc', 'sys/clock/now', 'forecast.tsv', 'peers']) {
		assert.ok(isExcluded(path), `${path} is excluded`)
		assert.equal(engine.captureFile({ path, mode: 'write', bytes: 4, existed: true }), null)
	}

	// 3 events total (read + modify + create; the rest filtered/excluded)
	assert.equal(engine.ring.length, 3)
})

test('context ring caps at 512 and the counters decay by bit-shift', () => {
	let now = 0
	const engine = new ContextEngine({ actor: 'rom:notes', now: () => now })
	for (let i = 0; i < 600; i++) {
		now += 3000
		engine.captureFile({ path: `notes/file${i % 20}.md`, mode: 'read', bytes: 8 })
	}
	assert.equal(engine.ring.length, 512, 'the ring keeps the newest 512')
	assert.ok(engine.ring[0].subject.startsWith('notes/file'), 'the ring dropped the oldest')

	// every subject scored; decay never fully erases recent activity
	assert.ok(engine.counters.size > 0 && engine.counters.size <= 20)
	const focus = engine.focus(3)
	assert.equal(focus.length, 3)
	assert.ok(focus[0].score >= focus[1].score, 'focus is score-ordered')
})

test('context at-rest: persist/restore through proto=aead, ciphertext on disk', async () => {
	const fs = new MemoryFs()
	const rns = bootRns({ fs, gatewayUrl: null })
	const factotum = bootFactotum(rns)
	const engine = new ContextEngine({ factotum, fs, actor: 'rom:notes', now: clock })
	await engine.restore()

	advance(3000)
	engine.captureFile({ path: 'notes/log.md', mode: 'read', bytes: 10 })
	await engine.persist()

	// the durable store is ciphertext, never plaintext JSON
	const raw = fs.read('.context/ring')
	assert.ok(raw && raw.length > 0)
	const text = new TextDecoder('utf-8', { fatal: false }).decode(raw)
	assert.ok(!text.includes('notes/log.md'), 'the ring never persists as plaintext')
	assert.equal(raw[0], 0x01, 'the self-describing aead blob header')

	// a fresh engine with the same keystore restores the working set
	const engine2 = new ContextEngine({ factotum, fs, actor: 'rom:notes', now: clock })
	await engine2.restore()
	assert.equal(engine2.ring.length, 1)
	assert.equal(engine2.ring[0].subject, 'notes/log.md')
	assert.ok(engine2.focus(1)[0].subject === 'notes/log.md')

	// a foreign keystore cannot read the store: silent empty restore
	const foreignFs = new MemoryFs()
	foreignFs.write('.context/ring', raw)
	const otherRns = bootRns({ fs: new MemoryFs(), gatewayUrl: null })
	const engine3 = new ContextEngine({ factotum: bootFactotum(otherRns), fs: foreignFs, actor: 'rom:notes', now: clock })
	await engine3.restore()
	assert.equal(engine3.ring.length, 0, 'unreadable ciphertext starts from empty, never an error')
	assert.equal(engine3.counters.size, 0)

	await (await rns).rns.stop()
	await (await otherRns).rns.stop()
})

test('context capture never enters spools or sync (CE6): engine writes only host dotfiles', async () => {
	const fs = new MemoryFs()
	const rns = bootRns({ fs, gatewayUrl: null })
	const factotum = bootFactotum(rns)
	const engine = new ContextEngine({ factotum, fs, actor: 'rom:notes', now: clock })
	advance(3000)
	engine.captureFile({ path: 'notes/log.md', mode: 'read', bytes: 10 })
	await engine.persist()
	// the store lives at the host root as a dotfile; nothing under spool/
	assert.ok(fs.read('.context/ring'))
	const spoolFiles = fs.listEntries ? fs.listEntries('spool') : []
	assert.equal(spoolFiles.length, 0)
	await (await rns).rns.stop()
})
