// SPDX-License-Identifier: EUPL-1.2
// Node test for the notes demo bundle's host graph: a seeded spool/out/notes
// job drains through the graph, the entry lands in storage, and the receipt
// answers in spool/in/notes.

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { VolvelleFs } from '../js/volvelle-fs.js'
import { startAppHostGraph, stopAppHostGraph } from '../js/host-graph.js'
import { parseMsgFile } from '../noflo/lib/msgfile.js'

const here = dirname(fileURLToPath(import.meta.url))
const encoder = new TextEncoder()

test('the notes host graph answers a sync job with a receipt', async () => {
	const fs = new VolvelleFs()
	const graphJson = JSON.parse(await readFile(join(here, '../../../apps/notes/graphs/host.json'), 'utf8'))
	fs.write('apps/notes/graphs/host.json', encoder.encode(JSON.stringify(graphJson)))
	// the ROM queued a sync job
	fs.write('apps/notes/spool/out/notes/00000001.msg', encoder.encode('schema: notes/entry\n\ntext: Berth 14 free\n--end--\n'))
	const handle = await startAppHostGraph(fs, { workdir: 'apps/notes' })
	assert.ok(handle, 'the notes host graph should boot')
	try {
		let answered = false
		const deadline = Date.now() + 5000
		while (Date.now() < deadline && !answered) {
			const bytes = fs.read('apps/notes/spool/in/notes/00000001.msg')
			if (bytes) {
				const parsed = parseMsgFile(bytes, 'test')
				assert.ok(parsed.ok, parsed.ok ? '' : parsed.reason)
				assert.equal(parsed.value.body.action, 'ack')
				assert.equal(parsed.value.headers.id, '00000001')
				answered = true
			}
			await new Promise((resolve) => setTimeout(resolve, 25))
		}
		assert.ok(answered, 'the graph did not answer within 5 seconds')
		// the entry is stored (WriteKV: .kv/log/00000001)
		const stored = fs.read('apps/notes/.kv/log/00000001')
		assert.ok(stored, 'the entry was stored by the graph')
	} finally {
		await stopAppHostGraph(handle)
	}
})
