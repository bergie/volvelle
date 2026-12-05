// SPDX-License-Identifier: EUPL-1.2
// End-to-end tests for the rrcp spool verbs (Enqueue, Drain, Receive) over
// the loopback RNS pair: enqueue → drain over the link (packet + resource
// paths) → receive with Dacar authorization → CCS custody release.

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'

import { bootPair } from './rns-loopback.mjs'
import { envLoader } from '../noflo/index.js'
import { runCase } from '../noflo/test/fbp-spec.mjs'
import { identityHash } from '../js/rns.js'
import { IP, internalSocket } from '../noflo/lib/noflo.js'
import { MicroMsgPack } from '../vendor/rns/vendor/core/src/utils/msgpack.js'

/**
 * Post one input IP on a fresh socket and let the activation run.
 *
 * @param {any} component
 * @param {string} port
 * @param {unknown} value
 * @returns {Promise<void>}
 */
async function post(component, port, value) {
	const socket = internalSocket.createSocket()
	socket.from = component
	component.inPorts[port].attach(socket)
	socket.post(new IP('data', value))
	await new Promise((resolve) => setImmediate(resolve))
}

/**
 * Capture outport packets on fresh sockets.
 *
 * @param {any} component
 * @param {string[]} ports
 * @returns {Record<string, unknown[]>}
 */
function capture(component, ports) {
	/** @type {Record<string, unknown[]>} */
	const collected = {}
	for (const port of ports) {
		const socket = internalSocket.createSocket()
		socket.to = component
		collected[port] = []
		socket.addEventListener('ip', (event) => {
			if (event.detail?.type === 'data') collected[port].push(event.detail.data)
		})
		component.outPorts[port].attach(socket)
	}
	return collected
}

/**
 * Run `attempt` until its check passes, or fail after the deadline.
 *
 * @param {() => Promise<boolean>} attempt
 * @param {number} timeoutMs
 * @returns {Promise<void>}
 */
async function pollUntil(attempt, timeoutMs = 10000) {
	const deadline = Date.now() + timeoutMs
	while (Date.now() < deadline) {
		if (await attempt()) return
		await new Promise((resolve) => setImmediate(resolve))
	}
	throw new Error('pollUntil: condition not met in time')
}

/**
 * Establish a link A↔B over the loopback pair.
 *
 * @param {ReturnType<typeof bootPair>} pair
 * @returns {Promise<{ loaderA: (id: string) => any, loaderB: (id: string) => any, heardHash: string }>}
 */
async function establishLink(pair) {
	const loaderA = envLoader({ fs: pair.fsA, rns: pair.a })
	const loaderB = envLoader({ fs: pair.fsB, rns: pair.b })
	const listenB = loaderB('rns/ListenAnnounces')
	await post(listenB, 'poll', null)
	const heardB = capture(listenB, ['peers'])
	const announceA = loaderA('rns/Announce')
	await runCase(announceA, { inputs: { trigger: null }, expect: { error: [] } }, 5000)
	await pollUntil(async () => {
		await post(listenB, 'poll', null)
		const lastPeers = /** @type {unknown[]} | undefined */ (heardB.peers.at(-1))
		if (Array.isArray(lastPeers) && lastPeers.length > 0) return true
		await runCase(announceA, { inputs: { trigger: null }, expect: { error: [] } }, 5000)
		return false
	})
	const heardHash = /** @type {[string, string][]} */ (heardB.peers.at(-1))[0][0]

	const acceptA = loaderA('rns/AcceptLink')
	await post(acceptA, 'poll', null)
	const dialB = loaderB('rns/DialLink')
	const dialOut = capture(dialB, ['link', 'error'])
	await post(dialB, 'destination', heardHash)
	await post(dialB, 'open', null)
	await pollUntil(() => dialOut.link.length > 0)
	return { loaderA, loaderB, heardHash, dialB, acceptA }
}

test('rrcp spool round trip over the loopback link: packet path', async () => {
	const pair = await bootPair()
	const { loaderA, loaderB, heardHash, dialB, acceptA } = await establishLink(pair)
	const hashA = identityHash((await pair.a).identity)

	// B's spool trusts A as the share owner (out-of-band anchors config) and
	// shares the owner's namespace salt (the provisioning pair: state/anchors
	// + state/cap-salt, provisioned after A's first enqueue below)
	pair.fsB.write('spool/rrcp/state/anchors', new TextEncoder().encode(`${hashA}\n`))

	// A enqueues a sync-manifest job addressed to B
	const manifest = new TextEncoder().encode('path=notes/todo.md v=1\npath=notes/index.md v=2\n')
	const enqueueA = loaderA('rrcp/Enqueue')
	const eOut = capture(enqueueA, ['id', 'state', 'error'])
	await post(enqueueA, 'spoolDir', 'spool/rrcp')
	await post(enqueueA, 'grade', 1)
	await post(enqueueA, 'ttl', 3600)
	await post(enqueueA, 'item', MicroMsgPack.encode({ cmd: 'sync-manifest', share: 'notes', dst: heardHash, payload: manifest }))
	await pollUntil(() => eOut.id.length > 0 || eOut.error.length > 0)
	assert.equal(eOut.error.length, 0, JSON.stringify(eOut.error))
	assert.equal(eOut.id.length, 1)
	const jobId = /** @type {string} */ (eOut.id[0])
	const state = /** @type {Record<string, unknown>} */ (eOut.state[0])
	assert.equal(state.grade, 'A')
	assert.equal(state.ttl, 3600)

	// provision B's spool with A's owner salt (the out-of-band pair)
	const saltA = pair.fsA.read('spool/rrcp/state/cap-salt')
	assert.ok(saltA, 'A minted a cap salt')
	pair.fsB.write('spool/rrcp/state/cap-salt', saltA)
	console.log('DBGT saltA:', Buffer.from(saltA).toString('hex').slice(0, 12), 'anchor:', hashA)

	// A drains: the job goes out as packetOut and moves to custody
	const drainA = loaderA('rrcp/Drain')
	const dOut = capture(drainA, ['demand', 'dest', 'packetOut', 'resourceOut', 'state', 'error'])
	await post(drainA, 'spoolDir', 'spool/rrcp')
	await post(drainA, 'availGrade', 3)
	await post(drainA, 'link', 1)
	await post(drainA, 'flush', null)
	await pollUntil(() => dOut.demand.length > 0 || dOut.error.length > 0)
	assert.equal(dOut.error.length, 0, JSON.stringify(dOut.error))
	assert.equal(dOut.demand[0], 1)
	assert.equal(dOut.dest[0], heardHash)
	// the Dacar cap token pushes the envelope past the link MDU, so the job
	// goes out as a blob Resource (the normal path for capped envelopes)
	const ref = /** @type {string} */ (dOut.resourceOut[0])
	assert.ok(ref.startsWith('rrcp/'))
	assert.equal(/** @type {Record<string, unknown>} */ (dOut.state[0]).status, 'custody')

	// A streams the envelope Resource over the link; B files it
	const sendResA = loaderA('rns/SendResource')
	const sOut = capture(sendResA, ['sentBytes', 'done', 'error'])
	await post(sendResA, 'link', 1)
	await post(sendResA, 'ref', ref)
	await pollUntil(() => sOut.done.length > 0 || sOut.error.length > 0)
	assert.equal(sOut.error.length, 0, JSON.stringify(sOut.error))

	const recvResB = loaderB('rns/ReceiveResource')
	const rrOut = capture(recvResB, ['ref', 'error'])
	await post(recvResB, 'poll', null)
	await pollUntil(() => rrOut.ref.length > 0 || rrOut.error.length > 0)
	assert.equal(rrOut.error.length, 0, JSON.stringify(rrOut.error))
	assert.equal(/** @type {string} */ (rrOut.ref[0]), ref)
	const replayWire = pair.fsB.read(`blobs/${ref}`)
	assert.ok(replayWire, 'resource envelope staged')

	// B receives: authorization against A's anchor, payload delivered, CCS reply
	const receiveB = loaderB('rrcp/Receive')
	const rOut = capture(receiveB, ['reply', 'delivered', 'error'])
	await post(receiveB, 'spoolDir', 'spool/rrcp')
	await post(receiveB, 'senderHash', hashA)
	await post(receiveB, 'resourceIn', ref)
	await pollUntil(() => rOut.delivered.length > 0 || rOut.error.length > 0)
	assert.equal(rOut.error.length, 0, JSON.stringify(rOut.error))
	assert.ok(rOut.delivered.length === 1, 'job delivered')
	const delivered = /** @type {Record<string, unknown>} */ (rOut.delivered[0])
	assert.equal(delivered.cmd, 'sync-manifest')
	assert.equal(delivered.src, hashA)
	assert.deepEqual([.../** @type {Uint8Array} */ (delivered.payload)], [...manifest])
	const ccs = /** @type {Uint8Array} */ (rOut.reply[0])
	assert.ok(ccs.length > 0, 'CCS reply emitted')
	// RRCP SPEC.md §4.2 vocabulary: cmd=rrcp-ccs grade=0, payload lines
	const ccsText = new TextDecoder().decode(ccs)
	const [ccsHeader, ccsPayload] = ccsText.split('\n\n')
	assert.ok(ccsHeader.includes('cmd=rrcp-ccs'), 'CCS uses the rrcp-ccs command')
	assert.ok(ccsHeader.includes('grade=0'), 'CCS is a grade-0 record')
	assert.match(ccsPayload ?? '', /^accepted=\w{8}/, 'CCS payload lists the accepted id')

	// A processes the CCS: custody released
	const drain2 = loaderA('rrcp/Drain')
	const cOut = capture(drain2, ['state', 'error'])
	await post(drain2, 'spoolDir', 'spool/rrcp')
	await post(drain2, 'custodyIn', ccs)
	assert.equal(cOut.error.length, 0, JSON.stringify(cOut.error))
	assert.equal(/** @type {Record<string, unknown>} */ (cOut.state[0]).status, 'delivered')

	// replaying the same envelope is a duplicate, not a delivery: feed the
	// same wire bytes to a fresh receiver
	const receiveB2 = loaderB('rrcp/Receive')
	const rOut2 = capture(receiveB2, ['delivered', 'error'])
	await post(receiveB2, 'spoolDir', 'spool/rrcp')
	await post(receiveB2, 'senderHash', hashA)
	await post(receiveB2, 'packetIn', replayWire)
	// duplicates settle silently: no re-delivery, no error
	await new Promise((r) => setTimeout(r, 400))
	assert.equal(rOut2.delivered.length, 0, 'replay is not re-delivered')
	assert.equal(rOut2.error.length, 0, JSON.stringify(rOut2.error))

	// close the link so the establishment watchdogs release
	await post(dialB, 'close', null)
	await post(acceptA, 'closeSlot', 1)
	await pair.stop()
})
