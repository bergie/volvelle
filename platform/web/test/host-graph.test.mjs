// SPDX-License-Identifier: EUPL-1.2
// End-to-end host graph test: boots graphs/host.json (clock/Tick ->
// mailbox/Watch -> msg/GetStr -> math/StrEqual -> flow/Const -> msg/SetField
// -> mailbox/Publish) against a MemoryFs, seeds a spool/out job, and asserts
// the pong answer lands in spool/in.

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'

import { MemoryFs } from '../noflo/lib/fs-port.js'
import { startHostGraph, stopHostGraph } from '../noflo/lib/runtime.js'
import { parseMsgFile } from '../noflo/lib/msgfile.js'
import graphJson from '../noflo/graphs/host.json' with { type: 'json' }

const encoder = new TextEncoder()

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
