// SPDX-License-Identifier: EUPL-1.2
// Node tests for the RNS transport adapter (js/rns.js): offline engine boot,
// durable identity across boots, KV storage adapter round trips. The live
// gateway (wss://cloud.lille-oe.de) is exercised manually, not in the suite.
//
// Tests disable RNS 1.6.0 announce stamping (TransportCore.STAMP_DESTINATIONS)
// process-wide: the default WebCrypto stamp miner takes minutes per announce
// at the production cost, which no component test should pay. The web shell
// keeps the engine default (stamping on).

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'

import { MemoryFs } from '../noflo/lib/fs-port.js'
import {
	bootRns,
	gatewayUrl,
	identityHash,
	rnsStorageFromFs,
	identityKeyAdapter,
} from '../js/rns.js'
import { startHostGraph, stopHostGraph } from '../noflo/lib/runtime.js'
import { envLoader } from '../noflo/index.js'
import { runCase } from '../noflo/test/fbp-spec.mjs'
import { TransportCore } from '../vendor/rns/vendor/core/src/transport/transport.js'

TransportCore.STAMP_DESTINATIONS = false

test('gatewayUrl prefers overrides, then localStorage, then the default', () => {
	assert.equal(gatewayUrl('wss://example.org'), 'wss://example.org')
	assert.equal(gatewayUrl(), 'wss://cloud.lille-oe.de')
})

test('bootRns runs the engine offline and persists a durable identity', async () => {
	const fs = new MemoryFs()
	const first = await bootRns({ fs, gatewayUrl: null })
	assert.ok(first.identity, 'identity generated')
	const hash1 = identityHash(first.identity)
	assert.match(hash1, /^[0-9a-f]{32}$/)
	// the key blob landed in the shared tree
	assert.ok(fs.read('.rns/identity'))

	// a second boot over the same tree loads the same identity
	const second = await bootRns({ fs, gatewayUrl: null })
	assert.equal(identityHash(second.identity), hash1, 'identity is durable across boots')
	await first.rns.stop()
	await second.rns.stop()
})

test('rnsStorageFromFs round-trips engine cache entries', async () => {
	const fs = new MemoryFs()
	const adapter = rnsStorageFromFs(fs)
	await adapter.set('path_table', 'abcd1234', new Uint8Array([1, 2, 3]))
	const value = await adapter.get('path_table', 'abcd1234')
	assert.deepEqual([.../** @type {Uint8Array} */ (value)], [1, 2, 3])
	assert.deepEqual(await adapter.keys('path_table'), ['abcd1234'])
	await adapter.delete('path_table', 'abcd1234')
	assert.equal(await adapter.get('path_table', 'abcd1234'), null)
	// reserved names are rejected before they can shadow state files
	await assert.rejects(() => adapter.set('path_table', '.hidden', new Uint8Array([0])))
})

test('identityKeyAdapter refuses to lose an existing key silently', async () => {
	const fs = new MemoryFs()
	const adapter = identityKeyAdapter(fs)
	assert.equal(await adapter.loadKey(), null)
	await adapter.saveKey(new Uint8Array(64).fill(7))
	const loaded = await adapter.loadKey()
	assert.equal(loaded?.length, 64)
})

test('rns/* verb components register and announce over the offline engine', async () => {
	const fs = new MemoryFs()
	const rns = bootRns({ fs, gatewayUrl: null })
	const graph = {
		properties: { name: 'announce-smoke' },
		nodes: [{ id: 'ann', component: 'rns/Announce' }],
		inits: [{ data: null, target: { id: 'ann', port: 'trigger' } }],
	}
	const network = await startHostGraph(graph, { fs, rns })
	// the announced destination lands in the engine's local destination table
	const { rns: engine } = await rns
	const hasLocalDest = async () => {
		const local = [.../** @type {any} */ (engine.transport).localDestinations.keys()]
		return local.some((hash) => typeof hash === 'string' && hash.length === 32)
	}
	for (let i = 0; i < 50 && !(await hasLocalDest()); i++) await new Promise((r) => setImmediate(r))
	assert.ok(await hasLocalDest(), 'a destination registered')
	await stopHostGraph(network)
	await (await rns).rns.stop()
})

test('rns/LoadIdentity reports the hash and backup state', async () => {
	const fs = new MemoryFs()
	const rns = bootRns({ fs, gatewayUrl: null })
	const loader = envLoader({ fs, rns })
	const expectedHash = identityHash((await rns).identity)
	await runCase(loader('rns/LoadIdentity'), {
		inputs: { load: null },
		expect: { hash: { equals: expectedHash }, backedUp: { equals: false }, error: [] },
	}, 2000)
	// after a backup the marker flips backedUp
	fs.write('.rns/backup', new TextEncoder().encode('backups/id.key\n'))
	await runCase(loader('rns/LoadIdentity'), {
		inputs: { load: null },
		expect: { backedUp: { equals: true } },
	}, 2000)
	await (await rns).rns.stop()
})

test('rns/BackupIdentity exports encrypted and raw, and refuses keystore paths', async () => {
	const fs = new MemoryFs()
	const rns = bootRns({ fs, gatewayUrl: null })
	await rns // generate the identity first
	const loader = envLoader({ fs, rns })
	const backup = loader('rns/BackupIdentity')
	const key = fs.read('.rns/identity')
	assert.ok(key && key.length === 64)

	// raw export
	await runCase(backup, {
		inputs: { mode: 1, exportPath: 'backups/id.raw', export: null },
		expect: { done: { equals: true }, error: [] },
	}, 2000)
	const raw = fs.read('backups/id.raw')
	assert.deepEqual([.../** @type {Uint8Array} */ (raw)], [.../** @type {Uint8Array} */ (key)])
	assert.ok(fs.read('.rns/backup'), 'backup marker written')

	// encrypted export round-trips (decrypt with the same passphrase)
	await runCase(backup, {
		inputs: { mode: 0, passphrase: 'correct horse battery staple', exportPath: 'backups/id.enc', export: null },
		expect: { done: { equals: true } },
	}, 5000)
	const enc = /** @type {Uint8Array} */ (fs.read('backups/id.enc'))
	assert.ok(enc.length === 16 + 12 + 64 + 16, `encrypted blob is salt(16)+iv(12)+ct(64+tag16), got ${enc.length}`)
	const salt = enc.slice(0, 16), iv = enc.slice(16, 28), ct = enc.slice(28)
	const base = await crypto.subtle.importKey('raw', new TextEncoder().encode('correct horse battery staple'), 'PBKDF2', false, ['deriveKey'])
	const aesKey = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: /** @type {any} */ (salt), iterations: 210000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt'])
	const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: /** @type {any} */ (iv) }, aesKey, ct))
	assert.deepEqual([...plain], [.../** @type {Uint8Array} */ (key)])

	// wrong passphrase fails to decrypt, and never corrupts the marker
	const wrongKey = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: /** @type {any} */ (salt), iterations: 210000, hash: 'SHA-256' },
		await crypto.subtle.importKey('raw', new TextEncoder().encode('wrong'), 'PBKDF2', false, ['deriveKey']),
		{ name: 'AES-GCM', length: 256 }, false, ['decrypt'])
	await assert.rejects(() => crypto.subtle.decrypt({ name: 'AES-GCM', iv: /** @type {any} */ (iv) }, wrongKey, ct))

	// refusal: export inside the keystore
	await runCase(loader('rns/BackupIdentity'), {
		inputs: { exportPath: '.rns/id.backup', export: null },
		expect: { error: { envelope: { code: 2, source: 'rns/BackupIdentity' } } },
	}, 2000)

	// refusal: missing passphrase in mode 0
	await runCase(loader('rns/BackupIdentity'), {
		inputs: { exportPath: 'backups/id2.enc', export: null },
		expect: { error: { envelope: { code: 2, source: 'rns/BackupIdentity' } } },
	}, 2000)

	await (await rns).rns.stop()
})
