// SPDX-License-Identifier: EUPL-1.2
// Node test suite for the NoFlo variant of the Volvelle platform component
// set:
//   1. MsgPack codec round-trips and rejects malformed input
//   2. error envelope helpers
//   3. every fbp-spec suite in spec/ runs green against the components

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { msgpackDecode, msgpackEncode } from '../noflo/lib/msgpack.js'
import { errorEnvelope, ERROR_ENVELOPE_MAX_BYTES, ERR_GENERIC } from '../noflo/lib/err.js'
import { truncateUtf8 } from '../noflo/lib/bytes.js'
import { defaultLoader } from '../noflo/index.js'
import { runSuite } from '../noflo/test/fbp-spec.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const nofloDir = join(here, '..', 'noflo')

test('msgpack round-trips scalars', () => {
	const cases = [
		null,
		true,
		false,
		0,
		1,
		-1,
		-32,
		-33,
		127,
		128,
		255,
		256,
		65535,
		65536,
		2147483647,
		-2147483648,
		2147483648n,
		-2147483649n,
		18446744073709551615n,
		-9223372036854775808n,
		1.5,
		'hello',
		'',
		'\\u00e4\\u00f6\\u00fc \\ud83d\\ude00',
	]
	for (const value of cases) {
		assert.deepStrictEqual(msgpackDecode(msgpackEncode(value)), value, `round-trip of ${String(value)}`)
	}
})

test('msgpack round-trips containers and binaries', () => {
	const cases = [
		{ a: 1, b: 'two', c: true, d: null },
		[1, 2, [3, { four: 5 }]],
		{},
		[],
		new Uint8Array([0, 1, 2, 255]),
		{ nested: { deep: [1, 2, { list: [true, false, null] }] } },
	]
	for (const value of cases) {
		assert.deepStrictEqual(msgpackDecode(msgpackEncode(value)), value)
	}
})

test('msgpack rejects unsupported input', () => {
	assert.throws(() => msgpackEncode(new Map()))
	assert.throws(() => msgpackEncode(new Date()))
	assert.throws(() => msgpackEncode(Number.NaN))
	assert.throws(() => msgpackEncode(() => {}))
})

test('msgpack rejects malformed payloads', () => {
	assert.throws(() => msgpackDecode(Uint8Array.of(0xc1)))
	assert.throws(() => msgpackDecode(Uint8Array.of(0xc7, 0x01, 0x00))) // ext
	assert.throws(() => msgpackDecode(Uint8Array.of(0xa5))) // truncated string
	assert.throws(() => msgpackDecode(Uint8Array.of(0x91))) // truncated array
	// trailing bytes are an error
	const encoded = msgpackEncode(1)
	const padded = new Uint8Array(encoded.length + 1)
	padded.set(encoded)
	assert.throws(() => msgpackDecode(padded))
})

test('msgpack honors maxBytes budgets', () => {
	assert.throws(() => msgpackEncode('x'.repeat(10), { maxBytes: 5 }))
	assert.doesNotThrow(() => msgpackEncode('x'.repeat(3), { maxBytes: 5 }))
})

test('error envelopes fit the 96-byte wire limit', () => {
	const longMessage = 'x'.repeat(500)
	const envelope = errorEnvelope(ERR_GENERIC, 'test/component', longMessage)
	assert.ok(msgpackEncode(envelope).length <= ERROR_ENVELOPE_MAX_BYTES)
	const [code, source] = envelope
	assert.equal(code, ERR_GENERIC)
	assert.equal(source, 'test/component')
})

test('truncateUtf8 cuts at code-point boundaries', () => {
	assert.equal(truncateUtf8('a'.repeat(70), 64), 'a'.repeat(64))
	// a-umlaut is 2 UTF-8 bytes; 32 of them = 64 bytes exactly
	const umlauts = 'å'.repeat(32)
	assert.equal(truncateUtf8(umlauts + 'x', 64), umlauts)
	// a truncated surrogate pair must not appear in the result: 62 'a'
	// bytes plus a 4-byte emoji is 66 bytes; cutting back to 62 bytes must
	// drop the whole emoji, not split its surrogate pair
	const text = 'a'.repeat(62) + '😀'
	const cut = truncateUtf8(text, 64)
	assert.equal(cut, 'a'.repeat(62))
	assert.ok(!/[\uD800-\uDBFF]$/.test(cut))
})

test('fbp-spec suites pass for every platform component', async (t) => {
	const specDir = join(nofloDir, 'spec')
	const groups = await readdir(specDir, { withFileTypes: true })
	const suiteFiles = []
	for (const entry of groups) {
		if (!entry.isDirectory()) continue
		const dir = join(specDir, entry.name)
		for (const file of await readdir(dir)) {
			if (file.endsWith('.json')) suiteFiles.push(join(dir, file))
		}
	}
	await t.test(`collect suites (${suiteFiles.length} files)`, async () => {
		assert.ok(suiteFiles.length > 0, 'expected fbp-spec suites')
	})

	const loader = defaultLoader()
	for (const file of suiteFiles.sort()) {
		const suite = JSON.parse(await readFile(file, 'utf-8'))
		const result = await runSuite(suite, loader)
		for (const caseResult of result.cases) {
			await t.test(`${suite.component}: ${caseResult.name}`, () => {
				assert.equal(caseResult.pass, true, caseResult.reason)
			})
		}
	}
})
