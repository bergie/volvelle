// SPDX-License-Identifier: EUPL-1.2
// End-to-end host graph tests:
//   1. the bundled demo graph (graphs/host.json: clock/Tick -> mailbox/Watch
//      -> msg/GetStr -> math/StrEqual -> flow/Const -> msg/SetField ->
//      mailbox/Publish) answers a seeded spool/out job in spool/in
//   2. bundles without graphs/host.json run standalone (no host graph boots)
//   3. the app-level API (js/host-graph.js) roots the graph at the app's own
//      working directory

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'

import { MemoryFs } from '../noflo/lib/fs-port.js'
import { startHostGraph, stopHostGraph } from '../noflo/lib/runtime.js'
import { startAppHostGraph, stopAppHostGraph } from '../js/host-graph.js'
import { VolvelleFs } from '../js/volvelle-fs.js'
import { parseMsgFile } from '../noflo/lib/msgfile.js'
import graphJson from '../noflo/graphs/host.json' with { type: 'json' }

const encoder = new TextEncoder()

test('bundles without graphs/host.json run standalone (no host graph)', async () => {
	const fs = new VolvelleFs()
	const handle = await startAppHostGraph(fs, { workdir: 'apps/edit' })
	assert.equal(handle, null)
})

test('startAppHostGraph boots a bundle graph rooted at the app working directory', async () => {
	const fs = new VolvelleFs()
	// the bundle ships its graph inside its own working directory
	fs.write('apps/demo/graphs/host.json', new TextEncoder().encode(JSON.stringify(graphJson)))
	// and a ROM-side job lands in the app's own spool
	fs.write('apps/demo/spool/out/demo/00000001.msg', encoder.encode('schema: demo\n\naction: ping\n--end--\n'))
	const handle = await startAppHostGraph(fs, { workdir: 'apps/demo' })
	assert.ok(handle, 'host graph should boot')
	try {
		const deadline = Date.now() + 3000
		let answered = false
		while (Date.now() < deadline && !answered) {
			const bytes = fs.read('apps/demo/spool/in/demo/00000001.msg')
			if (bytes) {
				const parsed = parseMsgFile(bytes, 'test')
				assert.ok(parsed.ok, parsed.ok ? '' : parsed.reason)
				assert.equal(parsed.value.body.action, 'pong')
				answered = true
			}
			await new Promise((resolve) => setTimeout(resolve, 25))
		}
		assert.ok(answered, 'host graph did not answer within 3 seconds')
	} finally {
		await stopAppHostGraph(handle)
	}
})

test('host graph answers a ping job with pong in spool/in', async () => {
	const fs = new MemoryFs()
	fs.write('spool/out/demo/00000001.msg', encoder.encode('schema: demo\n\naction: ping\n--end--\n'))
	const network = await startHostGraph(/** @type {any} */ (graphJson), { fs })
	try {
		const deadline = Date.now() + 3000
		while (Date.now() < deadline) {
			const bytes = fs.read('spool/in/demo/00000001.msg')
			if (bytes) {
				const parsed = parseMsgFile(bytes, 'test')
				assert.ok(parsed.ok, parsed.ok ? '' : parsed.reason)
				assert.equal(parsed.value.headers.schema, 'demo')
				assert.equal(parsed.value.body.action, 'pong')
				return
			}
			await new Promise((resolve) => setTimeout(resolve, 25))
		}
		assert.fail('host graph did not answer within 3 seconds')
	} finally {
		await stopHostGraph(network)
	}
})

test('host graph leaves unmatched jobs drained without a reply', async () => {
	const fs = new MemoryFs()
	fs.write('spool/out/demo/00000001.msg', encoder.encode('schema: demo\n\naction: fetch\n--end--\n'))
	const network = await startHostGraph(/** @type {any} */ (graphJson), { fs })
	try {
		// the job is drained (route empty) but nothing is published
		const deadline = Date.now() + 500
		while (Date.now() < deadline) {
			if (fs.listFiles('spool/out/demo').length === 0) break
			await new Promise((resolve) => setTimeout(resolve, 25))
		}
		assert.equal(fs.listFiles('spool/out/demo').length, 0, 'job was not drained')
		assert.equal(fs.listFiles('spool/in/demo').length, 0, 'unexpected reply published')
	} finally {
		await stopHostGraph(network)
	}
})

test('host graph boot maintains spool/ctl; teardown removes it', async () => {
	const fs = new VolvelleFs()
	fs.write('apps/demo/graphs/host.json', new TextEncoder().encode(JSON.stringify(graphJson)))
	fs.write('apps/demo/spool/out/mail/imap/00000001.msg', encoder.encode('schema: mail/imap\n\naction: ping\n--end--\n'))
	const handle = await startAppHostGraph(fs, { workdir: 'apps/demo' })
	assert.ok(handle)
	try {
		const bytes = fs.read('apps/demo/spool/ctl')
		assert.ok(bytes, 'spool/ctl written')
		const text = new TextDecoder().decode(bytes)
		assert.match(text, /^status=local$/m)
		assert.match(text, /^route=mail\/imap state=local$/m)
	} finally {
		await stopAppHostGraph(handle)
	}
	assert.equal(fs.read('apps/demo/spool/ctl'), null, 'spool/ctl removed on teardown')
})

test('apps without graphs stay standalone (no spool/ctl)', async () => {
	const fs = new VolvelleFs()
	const handle = await startAppHostGraph(fs, { workdir: 'apps/edit' })
	assert.equal(handle, null)
	assert.equal(fs.read('apps/edit/spool/ctl'), null)
})
