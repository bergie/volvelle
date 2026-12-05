// SPDX-License-Identifier: EUPL-1.2
// Node tests for rrcp/ScanTree and rrcp/ApplyDelta over the vendored
// @reticulum/rrcp engine, driven through the platform FsPort, including a
// two-share sync round trip (scan → manifest → pull → push → apply) on one
// shared filesystem. ScanTree and ApplyDelta emit whole rrcp/Enqueue item
// maps (cmd/share/payload) per the §6 conventions; deliveries arrive as
// raw payloads from rrcp/Receive.

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'

import { IP, internalSocket } from '../noflo/lib/noflo.js'
import { MemoryFs } from '../noflo/lib/fs-port.js'
import { envLoader } from '../noflo/index.js'
import { runCase } from '../noflo/test/fbp-spec.mjs'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/**
 * Attach a data collector to an outport.
 *
 * @param {ReturnType<ReturnType<typeof import('../noflo/index.js').envLoader>>} component
 * @param {string} port
 * @returns {{ data: unknown[], detach: () => void }}
 */
function collect(component, port) {
	/** @type {unknown[]} */
	const data = []
	const socket = internalSocket.createSocket()
	socket.to = component
	socket.addEventListener('ip', (e) => {
		if (e.detail.type === 'data') data.push(e.detail.data)
	})
	component.outPorts[port].attach(socket)
	return { data, detach: () => component.outPorts[port].detach(socket) }
}

/**
 * Attach input sockets for the given inports.
 *
 * @param {ReturnType<ReturnType<typeof import('../noflo/index.js').envLoader>>} component
 * @param {string[]} ports
 */
function inputs(component, ports) {
	/** @type {Record<string, import('../noflo/lib/noflo.js').internalSocket.InternalSocket>} */
	const sockets = {}
	for (const port of ports) {
		const socket = internalSocket.createSocket()
		socket.from = component
		component.inPorts[port].attach(socket)
		sockets[port] = socket
	}
	return {
		sockets,
		/**
		 * Post one packet and wait for the component to settle.
		 * @param {string} port @param {unknown} value
		 */
		async post(port, value) {
			sockets[port].post(new IP('data', value))
			await new Promise((resolve) => setImmediate(resolve))
			if (component.load > 0) {
				await new Promise((resolve) => component.addEventListener('deactivate', resolve, { once: true }))
			}
			await new Promise((resolve) => setImmediate(resolve))
		},
	}
}

test('rrcp/ScanTree walks a share and emits the manifest with a pending count', async () => {
	const fs = new MemoryFs()
	fs.write('notes/inbox.md', encoder.encode('# inbox\n'))
	fs.write('notes/ideas/todo.md', encoder.encode('- ship volvelle\n'))
	const loader = envLoader({ fs })
	await runCase(loader('rrcp/ScanTree'), {
		inputs: { root: 'notes', nodeId: 'tdeck', scan: null },
		// the manifest item is asserted via direct sockets below; the
		// fbp-spec runner cannot match raw binary expectations
		expect: { pending: { equals: 2 }, error: [] },
	}, 2000)
	// the share index persists under the root and is ignored by rescan
	assert.ok(fs.read('notes/.rrcp-index'))
	// a rescan with no changes reports zero pending
	await runCase(loader('rrcp/ScanTree'), {
		inputs: { root: 'notes', nodeId: 'tdeck', scan: null },
		expect: { pending: { equals: 0 } },
	}, 2000)
})

test('rrcp/ScanTree emits the sync-manifest item for rrcp/Enqueue', async () => {
	const fs = new MemoryFs()
	fs.write('share/a.txt', encoder.encode('A'))
	const loader = envLoader({ fs })
	const scan = loader('rrcp/ScanTree')
	const manifest = collect(scan, 'manifest')
	const input = inputs(scan, ['root', 'nodeId', 'scan'])
	await input.post('root', 'share')
	await input.post('nodeId', 'nodeA')
	await input.post('scan', null)
	assert.equal(manifest.data.length, 1)
	const item = /** @type {Record<string, unknown>} */ (manifest.data[0])
	assert.equal(item.cmd, 'sync-manifest')
	assert.equal(item.share, 'share')
	assert.match(decoder.decode(/** @type {Uint8Array} */ (item.payload)), /path=a\.txt/)
})

test('rrcp two-share round trip: scan A, manifest to B, pull, push, apply', async () => {
	const fs = new MemoryFs()
	// share A has content; share B is empty
	fs.write('shareA/doc.txt', encoder.encode('hello from A'))
	const loader = envLoader({ fs })

	// 1. scan shareA on nodeA → manifest item
	const scanA = loader('rrcp/ScanTree')
	const manifestA = collect(scanA, 'manifest')
	const inA = inputs(scanA, ['root', 'nodeId', 'scan'])
	await inA.post('root', 'shareA')
	await inA.post('nodeId', 'nodeA')
	await inA.post('scan', null)
	assert.equal(manifestA.data.length, 1, 'scan emits a manifest')
	const manifestItem = /** @type {Record<string, unknown>} */ (manifestA.data[0])

	// 2. deliver the manifest payload to nodeB's engine over shareB →
	//    a sync-pull job for the missing file
	const applyB = loader('rrcp/ApplyDelta')
	const conflictB = collect(applyB, 'conflict')
	const enqueueB = collect(applyB, 'enqueue')
	const syncedB = collect(applyB, 'synced')
	const inB = inputs(applyB, ['root', 'nodeId', 'delivery'])
	await inB.post('root', 'shareB')
	await inB.post('nodeId', 'nodeB')
	await inB.post('delivery', manifestItem.payload)
	assert.equal(enqueueB.data.length, 1, 'nodeB requests the missing file')
	const pullJob = /** @type {Record<string, unknown>} */ (enqueueB.data[0])
	assert.equal(pullJob.cmd, 'sync-pull')
	assert.equal(pullJob.share, 'shareB')

	// 3. deliver B's pull request payload to nodeA's engine → a sync-delta job
	const applyA = loader('rrcp/ApplyDelta')
	const enqueueA = collect(applyA, 'enqueue')
	const inA2 = inputs(applyA, ['root', 'nodeId', 'delivery'])
	await inA2.post('root', 'shareA')
	await inA2.post('nodeId', 'nodeA')
	await inA2.post('delivery', pullJob.payload)
	assert.equal(enqueueA.data.length, 1, 'nodeA builds the file delta')
	const deltaJob = /** @type {Record<string, unknown>} */ (enqueueA.data[0])
	assert.equal(deltaJob.cmd, 'sync-delta')
	assert.equal(deltaJob.share, 'shareA')

	// 4. B applies A's delta payload: doc.txt lands in shareB
	await inB.post('delivery', deltaJob.payload)
	const syncedCount = syncedB.data.at(-1)
	assert.equal(syncedCount, 1, 'one file applied')
	const applied = fs.read('shareB/doc.txt')
	assert.ok(applied, 'file landed in shareB')
	assert.equal(decoder.decode(applied), 'hello from A')

	// 5. conflict handling: concurrent modification of the same path
	fs.write('shareA/doc.txt', encoder.encode('A edited too'))
	fs.write('shareB/doc.txt', encoder.encode('B edited locally'))
	// bump both sides' indexes so the vectors become incomparable
	const scanB = loader('rrcp/ScanTree')
	const inB2 = inputs(scanB, ['root', 'nodeId', 'scan'])
	await inB2.post('root', 'shareB')
	await inB2.post('nodeId', 'nodeB')
	await inB2.post('scan', null)
	const inA3 = inputs(scanA, ['root', 'nodeId', 'scan'])
	await inA3.post('root', 'shareA')
	await inA3.post('nodeId', 'nodeA')
	await inA3.post('scan', null)
	// A's fresh manifest delivered to B: doc.txt is now a conflict
	const freshManifest = /** @type {Record<string, unknown>} */ (manifestA.data.at(-1))
	await inB.post('delivery', freshManifest.payload)
	assert.ok(conflictB.data.length >= 1, 'the incomparable path lands on conflict')
})
