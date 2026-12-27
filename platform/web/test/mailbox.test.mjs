// SPDX-License-Identifier: EUPL-1.2
// Node tests for the mailbox/* spool-bridge components against the in-memory
// filesystem port: drain/empty/malformed/schema-mismatch flows for Watch,
// publish/limit/counter flows for Publish, and a Watch→Publish round trip.

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'

import { MemoryFs } from '../noflo/lib/fs-port.js'
import { envLoader } from '../noflo/index.js'
import { runCase } from '../noflo/test/fbp-spec.mjs'
import { serializeMsgFile, parseMsgFile, MSG_MAX_PENDING } from '../noflo/lib/msgfile.js'

const encoder = new TextEncoder()

/**
 * Drive a component case with the env loader over a fresh MemoryFs. An
 * optional setup callback writes fixtures before the case runs.
 *
 * @param {string} component
 * @param {{ inputs: unknown, expect: Record<string, unknown> }} spec
 * @param {((fs: MemoryFs) => void) | null} [setup]
 * @returns {Promise<MemoryFs>}
 */
async function drive(component, spec, setup = null) {
	const fs = new MemoryFs()
	if (setup) setup(fs)
	const loader = envLoader({ fs })
	const instance = loader(component)
	await runCase(instance, /** @type {any} */ (spec), 2000)
	return fs
}

test('mailbox/Watch drains a valid message and deletes the file', async () => {
	const fs = await drive('mailbox/Watch', {
		inputs: { port: 'mail/imap', poll: null },
		expect: { record: { equals: [{ seq: '00000001', schema: 'mail/imap', action: 'fetch', n: '5' }] }, empty: [], error: [] },
	}, (mem) => {
		mem.write('spool/out/mail/imap/00000001.msg', encoder.encode('schema: mail/imap\n\naction: fetch\nn: 5\n--end--\n'))
	})
	assert.equal(fs.listFiles('spool/out/mail/imap').length, 0)
})

test('mailbox/Watch emits empty when the route has no files', async () => {
	await drive('mailbox/Watch', {
		inputs: { port: 'mail/imap', poll: null },
		expect: { empty: { equals: true }, record: [] },
	})
})

test('mailbox/Watch drains in filename order, one per poll', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	fs.write('spool/out/mail/imap/00000002.msg', encoder.encode('schema: mail/imap\n\naction: b\n--end--\n'))
	fs.write('spool/out/mail/imap/00000001.msg', encoder.encode('schema: mail/imap\n\naction: a\n--end--\n'))
	const watch = loader('mailbox/Watch')
	await runCase(watch, { inputs: { port: 'mail/imap', poll: null }, expect: { record: { equals: { seq: '00000001', schema: 'mail/imap', action: 'a' } } } }, 2000)
	await runCase(watch, { inputs: { port: 'mail/imap', poll: null }, expect: { record: { equals: { seq: '00000002', schema: 'mail/imap', action: 'b' } } } }, 2000)
	await runCase(watch, { inputs: { port: 'mail/imap', poll: null }, expect: { empty: { equals: true } } }, 2000)
})

test('mailbox/Watch drops malformed files with an error envelope', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	fs.write('spool/out/mail/imap/00000001.msg', encoder.encode('garbage without terminator'))
	const watch = loader('mailbox/Watch')
	await runCase(watch, { inputs: { port: 'mail/imap', poll: null }, expect: { error: { envelope: { code: 5, source: 'mailbox/Watch' } }, record: [], empty: [] } }, 2000)
	// the malformed file was consumed, the next poll is empty
	await runCase(watch, { inputs: { port: 'mail/imap', poll: null }, expect: { empty: { equals: true } } }, 2000)
})

test('mailbox/Watch rejects schema mismatches without emitting a record', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	fs.write('spool/out/mail/imap/00000001.msg', encoder.encode('schema: other/route\n\naction: x\n--end--\n'))
	const watch = loader('mailbox/Watch')
	await runCase(watch, {
		inputs: { port: 'mail/imap', schema: 'mail/imap', poll: null },
		expect: { error: { envelope: { code: 2, source: 'mailbox/Watch' } }, record: [], empty: [] },
	}, 2000)
	assert.equal(fs.listFiles('spool/out/mail/imap').length, 0)
})

test('mailbox/Watch parses tab-delimited body rows', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	fs.write('spool/out/mail/imap/00000001.msg', encoder.encode('schema: mail/imap\n\nrows:\ta\tb\nrows:\tc\td\n--end--\n'))
	await runCase(loader('mailbox/Watch'), {
		inputs: { port: 'mail/imap', poll: null },
		expect: { record: { equals: { seq: '00000001', schema: 'mail/imap', rows: [['a', 'b'], ['c', 'd']] } } },
	}, 2000)
})

test('mailbox/Publish writes a plaintext message and advances the counter', async () => {
	const fs = await drive('mailbox/Publish', {
		inputs: { port: 'lxmf/send', record: { schema: 'lxmf/send', dest: 'abc', text: 'hello' } },
		expect: { sent: { equals: '00000001' }, error: [] },
	})
	const bytes = fs.read('spool/in/lxmf/send/00000001.msg')
	assert.ok(bytes)
	const parsed = parseMsgFile(bytes, 'test')
	assert.ok(parsed.ok)
	assert.equal(parsed.value.headers.schema, 'lxmf/send')
	assert.equal(parsed.value.body.dest, 'abc')
	assert.equal(parsed.value.body.text, 'hello')
	const seq = fs.read('spool/in/lxmf/send/.seq')
	assert.ok(seq)
	assert.equal(new TextDecoder().decode(seq).trim(), '00000001')
})

test('mailbox/Publish numbers messages sequentially', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	const publish = loader('mailbox/Publish')
	await runCase(publish, { inputs: { port: 'lxmf/send', record: { schema: 'lxmf/send' } }, expect: { sent: { equals: '00000001' } } }, 2000)
	await runCase(publish, { inputs: { port: 'lxmf/send', record: { schema: 'lxmf/send' } }, expect: { sent: { equals: '00000002' } } }, 2000)
})

test('mailbox/Publish rejects oversized records with an error', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	await runCase(loader('mailbox/Publish'), {
		inputs: { port: 'lxmf/send', record: { schema: 'lxmf/send', text: 'x'.repeat(3000) } },
		expect: { error: { envelope: { code: 2, source: 'mailbox/Publish' } }, sent: [] },
	}, 2000)
	assert.equal(fs.listFiles('spool/in/lxmf/send').length, 0)
})

test('mailbox/Publish enforces the pending-file limit', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	for (let i = 1; i <= MSG_MAX_PENDING; i++) {
		fs.write(`spool/in/lxmf/send/${String(i).padStart(8, '0')}.msg`, encoder.encode('schema: x\n\n--end--\n'))
	}
	await runCase(loader('mailbox/Publish'), {
		inputs: { port: 'lxmf/send', record: { schema: 'lxmf/send' } },
		expect: { error: { envelope: { code: 4, source: 'mailbox/Publish' } }, sent: [] },
	}, 2000)
})

test('mailbox/Publish serializes row arrays as tab-delimited rows', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	await runCase(loader('mailbox/Publish'), {
		inputs: { port: 'status', record: { schema: 'status', rows: [['a', 'b'], ['c', 'd']] } },
		expect: { sent: { equals: '00000001' } },
	}, 2000)
	const parsed = parseMsgFile(/** @type {Uint8Array} */ (fs.read('spool/in/status/00000001.msg')), 'test')
	assert.ok(parsed.ok)
	assert.deepStrictEqual(parsed.value.body.rows, [['a', 'b'], ['c', 'd']])
})

test('mailbox round trip: Watch drains a ROM job, Publish answers in spool/in', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	// ROM-side job in spool/out (the ROM's File device would have written this)
	fs.write('spool/out/mail/imap/00000001.msg', encoder.encode('schema: mail/imap\n\naction: fetch\ncount: 5\n--end--\n'))
	// host drains the job
	await runCase(loader('mailbox/Watch'), {
		inputs: { port: 'mail/imap', poll: null },
		expect: { record: { equals: { seq: '00000001', schema: 'mail/imap', action: 'fetch', count: '5' } }, empty: [], error: [] },
	}, 2000)
	// host answers through spool/in for the ROM to pick up
	await runCase(loader('mailbox/Publish'), {
		inputs: { port: 'mail/imap', record: { schema: 'mail/imap', status: 'ok' } },
		expect: { sent: { equals: '00000001' }, error: [] },
	}, 2000)
	const answer = parseMsgFile(/** @type {Uint8Array} */ (fs.read('spool/in/mail/imap/00000001.msg')), 'test')
	assert.ok(answer.ok)
	assert.equal(answer.value.headers.schema, 'mail/imap')
	assert.equal(answer.value.body.status, 'ok')
})

test('msgfile round trips continuation lines and rows', () => {
	const record = { schema: 'test', text: 'line one\nline two', rows: [['a', 'b']] }
	const serialized = serializeMsgFile(record, {})
	assert.ok(serialized.ok)
	const parsed = parseMsgFile(encoder.encode(/** @type {string} */ (serialized.value)), 'test')
	assert.ok(parsed.ok)
	assert.equal(parsed.value.body.text, 'line one\nline two')
	assert.deepStrictEqual(parsed.value.body.rows, [['a', 'b']])
})

test('msgfile rejects field lines without the key: value space separator', () => {
	// a missing separator would otherwise be accepted with the value's
	// first character silently dropped (slice(sep + 2))
	for (const line of ['id:00000001', 'id :00000001', 'id:']) {
		const bytes = encoder.encode(`schema: test\n\n${line}\n--end--\n`)
		const parsed = parseMsgFile(bytes, 'test')
		assert.ok(!parsed.ok, line)
		assert.match(/** @type {{ reason: string }} */ (parsed).reason, /expected key: value/)
	}
	// an empty value rides the separator: `key: ` parses as ''
	const empty = parseMsgFile(encoder.encode('schema: test\n\nnote: \n--end--\n'), 'test')
	assert.ok(empty.ok)
	assert.equal(/** @type {{ value: { body: Record<string, string> } }} */ (empty).value.body.note, '')
})

test('mailbox/ReadBlob streams chunks and completes', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	const payload = new Uint8Array(2500)
	for (let i = 0; i < payload.length; i++) payload[i] = i & 0xff
	fs.write('blobs/texts/ch1.txt', payload)
	await runCase(loader('mailbox/ReadBlob'), {
		inputs: { ref: 'texts/ch1.txt' },
		expect: { done: { equals: 'texts/ch1.txt' }, error: [] },
	}, 2000)
	// chunk shape: 1024 + 1024 + 452 — verify via direct sockets
	const blob = loader('mailbox/ReadBlob')
	const { IP, internalSocket } = await import('../noflo/lib/noflo.js')
	const got = []
	const sChunk = internalSocket.createSocket(); sChunk.to = blob
	sChunk.addEventListener('ip', (e) => got.push(e.detail.data))
	blob.outPorts.chunk.attach(sChunk)
	const sRef = internalSocket.createSocket(); sRef.from = blob
	blob.inPorts.ref.attach(sRef)
	const wait = () => new Promise((r) => { if (blob.load === 0) r(); else blob.addEventListener('deactivate', () => r(), { once: true }) })
	sRef.post(new IP('data', 'texts/ch1.txt'))
	await wait(); await new Promise((r) => setTimeout(r, 20))
	assert.equal(got.length, 3)
	assert.deepEqual(got.map((b) => b.length), [1024, 1024, 452])
})

test('mailbox/WriteBlob commits on the empty close; ReadBlob returns it', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	const write = loader('mailbox/WriteBlob')
	const { IP, internalSocket } = await import('../noflo/lib/noflo.js')
	const refs = []
	const sOut = internalSocket.createSocket(); sOut.to = write
	sOut.addEventListener('ip', (e) => { if (e.detail.type === 'data') refs.push(e.detail.data) })
	write.outPorts.ref.attach(sOut)
	const sRef = internalSocket.createSocket(); sRef.from = write
	const sChunk = internalSocket.createSocket(); sChunk.from = write
	write.inPorts.ref.attach(sRef)
	write.inPorts.chunk.attach(sChunk)
	const wait = (c) => new Promise((r) => { if (c.load === 0) r(); else c.addEventListener('deactivate', () => r(), { once: true }) })
	sRef.post(new IP('data', 'notes/b.txt'))
	await wait(write); await new Promise((r) => setTimeout(r, 10))
	sChunk.post(new IP('data', new TextEncoder().encode('hello blob')))
	await wait(write); await new Promise((r) => setTimeout(r, 10))
	sChunk.post(new IP('data', new Uint8Array(0)))
	await wait(write); await new Promise((r) => setTimeout(r, 10))
	assert.deepEqual(refs, ['notes/b.txt'])
	assert.ok(fs.read('blobs/notes/b.txt'))
	// read it back through ReadBlob
	await runCase(loader('mailbox/ReadBlob'), {
		inputs: { ref: 'notes/b.txt' },
		expect: { done: { equals: 'notes/b.txt' }, error: [] },
	}, 2000)
})

test('mailbox/WriteBlob rejects missing ref and non-binary chunks', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	await runCase(loader('mailbox/WriteBlob'), {
		inputs: { chunk: [new TextEncoder().encode('x')] },
		expect: { error: { envelope: { code: 2, source: 'mailbox/WriteBlob' } }, ref: [] },
	}, 2000)
	await runCase(loader('mailbox/WriteBlob'), {
		inputs: { ref: '../escape', chunk: [new TextEncoder().encode('x')] },
		expect: { error: { envelope: { code: 2, source: 'mailbox/WriteBlob' } } },
	}, 2000)
})

test('mailbox/ReadBlob errors on missing blobs and path escapes', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	await runCase(loader('mailbox/ReadBlob'), {
		inputs: { ref: 'absent.bin' },
		expect: { error: { envelope: { code: 3, source: 'mailbox/ReadBlob' } }, done: [], chunk: [] },
	}, 2000)
	await runCase(loader('mailbox/ReadBlob'), {
		inputs: { ref: '../secrets' },
		expect: { error: { envelope: { code: 2, source: 'mailbox/ReadBlob' } } },
	}, 2000)
})
