// SPDX-License-Identifier: EUPL-1.2
// Node tests for the sys/context/ view layer (docs/context.md §4, §5):
// capability-gated mounting, the view formats (key: value lines, TSV with a
// score column), the pre-ring privacy blacklist, the plumb nudge channel,
// the admin-gated posture override, session-scoped teardown (CE10), and the
// settings-app reset.

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'

import { MemoryFs } from '../noflo/lib/fs-port.js'
import { bootRns } from '../js/rns.js'
import { bootFactotum } from '../js/factotum.js'
import { ContextEngine, grantsFor, globMatch, timeBucket, seaWatch } from '../js/context.js'

let clockNow = new Date('2026-12-05T14:00:00').getTime()
const clock = () => clockNow
const advance = (ms) => { clockNow += ms }

/** An engine over a host fs with a Factotum at-rest store. */
async function engine(fs) {
	const rns = bootRns({ fs: new MemoryFs(), gatewayUrl: null })
	const context = new ContextEngine({ factotum: bootFactotum(rns), fs, actor: 'rom:notes', now: clock })
	await context.restore()
	return { context, rns }
}

test('grants follow §5: first-party bundled gets env+space+activity, admin never', () => {
	const g = grantsFor('notes', ['notes', 'launcher', 'status'])
	assert.ok(g.env && g.space && g.activity)
	assert.equal(g.admin, false)
	const third = grantsFor('sideload', ['notes', 'launcher', 'status'])
	assert.ok(!third.env && !third.space && !third.activity && !third.admin)
})

test('views mount per capability, session-scoped, removed at teardown', async () => {
	const fs = new MemoryFs()
	const { context, rns } = await engine(fs)
	context.captureFile({ path: 'notes/log.md', mode: 'read', bytes: 10 })

	const grants = grantsFor('notes', ['notes'])
	context.mountViews('apps/notes', grants)
	assert.ok(fs.read('apps/notes/sys/plumb') !== null)
	assert.ok(fs.read('apps/notes/sys/context/posture'))
	assert.ok(fs.read('apps/notes/sys/context/focus'))
	assert.ok(fs.read('apps/notes/sys/context/related'))
	assert.ok(fs.read('apps/notes/sys/context/why'))
	// space is granted but the web host has no space adapters: unknown = empty
	assert.equal(new TextDecoder().decode(fs.read('apps/notes/sys/context/space')), '')
	void rns

	// posture is key: value with the time bucket and watch
	const posture = new TextDecoder().decode(fs.read('apps/notes/sys/context/posture'))
	assert.match(posture, /^time_bucket: afternoon$/m)
	assert.match(posture, /^watch: (forenoon|afternoon)$/m)

	// focus is TSV with a score column, kind column first
	const focus = new TextDecoder().decode(fs.read('apps/notes/sys/context/focus'))
	assert.match(focus, /^kind\tsubject\tscore$/m)
	assert.match(focus, /^subject\tnotes\/log\.md\t\d+$/m)

	// teardown removes the whole session view (CE10)
	context.unmountViews('apps/notes')
	assert.equal(fs.read('apps/notes/sys/context/focus'), null)
	assert.equal(fs.read('apps/notes/sys/plumb'), null)
	await (await rns).rns.stop()
})

test('unsigned ROMs get no views (§5 default), admin-locked posture overrides deny', async () => {
	const fs = new MemoryFs()
	const { context } = await engine(fs)
	const grants = grantsFor('sideload', ['notes'])
	context.mountViews('apps/sideload', grants)
	assert.equal(fs.read('apps/sideload/sys/context/posture'), null)
	assert.equal(fs.read('apps/sideload/sys/plumb'), null)

	// a non-admin ROM's posture override is denied and dropped (CE4)
	const admin = grantsFor('notes', ['notes'])
	fs.write('apps/notes/sys/plumb', new TextEncoder().encode('to: context\nposture_override: anchored\n'))
	const result = context.consumePlumb('apps/notes', admin)
	assert.equal(result.denied, true)
	assert.equal(result.override, null)
	// the control file is consumed either way — never writable state
	assert.equal(fs.read('apps/notes/sys/plumb'), null)
	assert.ok(!context.postureOverrides.motion)
})

test('the plumb nudge is the ROM feedback channel: high-weight Nudge event', async () => {
	const fs = new MemoryFs()
	const { context } = await engine(fs)
	const grants = grantsFor('notes', ['notes'])
	context.mountViews('apps/notes', grants)

	fs.write('apps/notes/sys/plumb', new TextEncoder().encode('to: context\nnudge: notes/log.md\n'))
	const result = context.consumePlumb('apps/notes', grants)
	assert.equal(result.nudged, true)
	// the nudge landed in the ring and boosted the subject
	const event = context.ring.at(-1)
	assert.equal(event.interpretation, 'Nudge')
	const score = context.focus(1)[0]
	assert.equal(score.subject, 'notes/log.md')
	assert.ok(score.score >= 5, 'nudges carry high weight')
})

test('the privacy blacklist drops paths before the ring (CE4)', () => {
	const fs = new MemoryFs()
	fs.write('sys/context/ignore', new TextEncoder().encode('# host-owned\nnotes/private*\nmedical/\n'))
	const engine = new ContextEngine({ actor: 'rom:notes', now: clock, fs })
	engine.loadIgnore()
	engine.captureFile({ path: 'notes/log.md', mode: 'read', bytes: 4 })
	engine.captureFile({ path: 'notes/private/drafts.md', mode: 'read', bytes: 4 })
	engine.captureFile({ path: 'medical/record.txt', mode: 'read', bytes: 4 })
	assert.equal(engine.ring.length, 1)
	assert.equal(engine.ring[0].subject, 'notes/log.md')
	assert.ok(globMatch('notes/private*', 'notes/private/drafts.md'))
})

test('related computes co-occurrence within the 15-minute episode window', () => {
	const engine = new ContextEngine({ actor: 'rom:reader', now: clock })
	// a reading session: book chapters co-occur with the logbook
	for (const subject of ['books/polar.md', 'notes/log.md', 'books/polar.md']) {
		advance(60000)
		engine.captureFile({ path: subject, mode: 'read', bytes: 8 })
	}
	const related = engine.related(5)
	assert.ok(related.some((r) => r.subject === 'books/polar.md') || related.some((r) => r.subject === 'notes/log.md'))
	// the why-breakdown names the current subject
	const why = engine.renderView('why')
	assert.match(why, /^current: /m)
})

test('time buckets and sea watches derive from the hour', () => {
	assert.equal(timeBucket(new Date('2026-12-05T03:00:00').getTime()), 'night')
	assert.equal(timeBucket(new Date('2026-12-05T09:00:00').getTime()), 'morning')
	assert.equal(timeBucket(new Date('2026-12-05T20:00:00').getTime()), 'evening')
	assert.equal(seaWatch(new Date('2026-12-05T02:00:00').getTime()), 'middle')
	assert.equal(seaWatch(new Date('2026-12-05T09:00:00').getTime()), 'forenoon')
})

test('reset wipes ring, counters, and the durable store', async () => {
	const fs = new MemoryFs()
	const { context, rns } = await engine(fs)
	advance(3000)
	context.captureFile({ path: 'notes/log.md', mode: 'read', bytes: 10 })
	await context.persist()
	assert.ok(fs.read('.context/ring'))

	await context.reset()
	assert.equal(context.ring.length, 0)
	assert.equal(context.counters.size, 0)
	assert.equal(fs.read('.context/ring'), null, 'the settings reset wipes the ciphertext store')
	await (await rns).rns.stop()
})
