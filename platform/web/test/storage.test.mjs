// SPDX-License-Identifier: EUPL-1.2
// Node tests for storage/* (durable key-value over the injected FsPort) and
// clock/ReadTime. Environment-bound components get runner-specific tests per
// the conformance section in docs/components.md.

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'

import { MemoryFs } from '../noflo/lib/fs-port.js'
import { envLoader, defaultLoader } from '../noflo/index.js'
import { runCase } from '../noflo/test/fbp-spec.mjs'

const encoder = new TextEncoder()

test('storage/WriteKV then ReadKV round-trips wire-safe values', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	const write = loader('storage/WriteKV')
	await runCase(write, {
		inputs: { ns: 'prefs', key: 'volume', value: 7 },
		expect: { written: { equals: 'volume' }, error: [] },
	}, 2000)
	await runCase(write, {
		inputs: { ns: 'prefs', key: 'flag', value: true },
		expect: { written: { equals: 'flag' } },
	}, 2000)
	await runCase(write, {
		inputs: { ns: 'prefs', key: 'label', value: 'hello' },
		expect: { written: { equals: 'label' } },
	}, 2000)
	const read = loader('storage/ReadKV')
	await runCase(read, {
		inputs: { ns: 'prefs', key: 'volume' },
		expect: { value: { equals: 7 }, missing: [], error: [] },
	}, 2000)
	await runCase(read, {
		inputs: { ns: 'prefs', key: 'flag' },
		expect: { value: { equals: true } },
	}, 2000)
	await runCase(read, {
		inputs: { ns: 'prefs', key: 'label' },
		expect: { value: { equals: 'hello' } },
	}, 2000)
})

test('storage/ReadKV emits missing for absent keys', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	await runCase(loader('storage/ReadKV'), {
		inputs: { ns: 'prefs', key: 'absent' },
		expect: { missing: { equals: true }, value: [], error: [] },
	}, 2000)
})

test('storage/WriteKV overwrites and DeleteKV removes', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	const write = loader('storage/WriteKV')
	const del = loader('storage/DeleteKV')
	const read = loader('storage/ReadKV')
	await runCase(write, { inputs: { ns: 'n', key: 'k', value: 'one' }, expect: { written: { equals: 'k' } } }, 2000)
	await runCase(write, { inputs: { ns: 'n', key: 'k', value: 'two' }, expect: { written: { equals: 'k' } } }, 2000)
	await runCase(read, { inputs: { ns: 'n', key: 'k' }, expect: { value: { equals: 'two' } } }, 2000)
	await runCase(del, { inputs: { ns: 'n', key: 'k' }, expect: { deleted: { equals: 'k' }, error: [] } }, 2000)
	await runCase(read, { inputs: { ns: 'n', key: 'k' }, expect: { missing: { equals: true } } }, 2000)
	// deleting an absent key still reports success
	await runCase(del, { inputs: { ns: 'n', key: 'k' }, expect: { deleted: { equals: 'k' } } }, 2000)
})

test('storage/* validates namespaces and keys', async () => {
	const fs = new MemoryFs()
	const loader = envLoader({ fs })
	await runCase(loader('storage/ReadKV'), {
		inputs: { ns: '', key: 'k' },
		expect: { error: { envelope: { code: 2, source: 'storage' } }, value: [], missing: [] },
	}, 2000)
	await runCase(loader('storage/WriteKV'), {
		inputs: { ns: 'a/b', key: 'k', value: 1 },
		expect: { error: { envelope: { code: 2, source: 'storage' } }, written: [] },
	}, 2000)
	await runCase(loader('storage/DeleteKV'), {
		inputs: { ns: 'n', key: '.hidden' },
		expect: { error: { envelope: { code: 2, source: 'storage' } }, deleted: [] },
	}, 2000)
	await runCase(loader('storage/WriteKV'), {
		inputs: { ns: 'n', key: '..', value: 1 },
		expect: { error: { envelope: { code: 2, source: 'storage' } } },
	}, 2000)
})

test('storage round-trips through the VolvelleFs the shell uses', async () => {
	const { VolvelleFs } = await import('../js/volvelle-fs.js')
	const { SubFs } = await import('../js/volvelle-fs.js')
	const { asFsPort } = await import('../js/host-graph.js')
	const shared = new VolvelleFs()
	const fs = asFsPort(new SubFs(shared, 'apps/demo'))
	const loader = envLoader({ fs })
	await runCase(loader('storage/WriteKV'), {
		inputs: { ns: 'prefs', key: 'volume', value: { depth: [1, 2] } },
		expect: { written: { equals: 'volume' } },
	}, 2000)
	// the entry lands inside the app's own working directory
	assert.ok(shared.read('apps/demo/.kv/prefs/volume'))
	await runCase(loader('storage/ReadKV'), {
		inputs: { ns: 'prefs', key: 'volume' },
		expect: { value: { equals: { depth: [1, 2] } } },
	}, 2000)
})

test('clock/ReadTime emits unix, ISO UTC, and local shapes', async () => {
	await runCase(defaultLoader()('clock/ReadTime'), {
		inputs: { trigger: null },
		expect: { error: [] },
	}, 2000)
	const { getComponent } = await import('../noflo/components/clock/ReadTime.js')
	const c = getComponent()
	const sOut = { unix: [], isoUtc: [], local: [] }
	// drive directly to capture values for shape assertions
	const { IP, internalSocket } = await import('../noflo/lib/noflo.js')
	const sUnix = internalSocket.createSocket(); sUnix.to = c
	const sIso = internalSocket.createSocket(); sIso.to = c
	const sLocal = internalSocket.createSocket(); sLocal.to = c
	sUnix.addEventListener('ip', (e) => sOut.unix.push(e.detail.data))
	sIso.addEventListener('ip', (e) => sOut.isoUtc.push(e.detail.data))
	sLocal.addEventListener('ip', (e) => sOut.local.push(e.detail.data))
	c.outPorts.unix.attach(sUnix)
	c.outPorts.isoUtc.attach(sIso)
	c.outPorts.local.attach(sLocal)
	const sTrig = internalSocket.createSocket(); sTrig.from = c
	c.inPorts.trigger.attach(sTrig)
	sTrig.post(new IP('data', null))
	await new Promise((resolve) => setTimeout(resolve, 50))
	assert.equal(sOut.unix.length, 1)
	assert.ok(Number.isInteger(sOut.unix[0]) && sOut.unix[0] > 1600000000)
	assert.match(/** @type {string} */ (sOut.isoUtc[0]), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
	assert.match(/** @type {string} */ (sOut.local[0]), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
})

test('clock/ReadTime formatLocal has no zone specifier', async () => {
	const { formatLocal } = await import('../noflo/components/clock/ReadTime.js')
	const text = formatLocal(new Date(2026, 10, 29, 9, 5))
	assert.equal(text, '2026-11-29 09:05')
})
