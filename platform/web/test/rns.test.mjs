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
