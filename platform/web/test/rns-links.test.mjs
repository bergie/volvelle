// SPDX-License-Identifier: EUPL-1.2
// End-to-end tests for the rns/* link verbs (Announce, ListenAnnounces,
// RequestPath, DialLink, AcceptLink, SendPacket, ReceivePacket) over an
// in-process loopback pair — announce → hear → resolve path → dial → accept
// → send → receive, plus the 0x02 caps handshake.

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'

import { MemoryFs } from '../noflo/lib/fs-port.js'
import { envLoader } from '../noflo/index.js'
import { runCase } from '../noflo/test/fbp-spec.mjs'
import { identityHash } from '../js/rns.js'
import { bootPair } from './rns-loopback.mjs'
import { IP, internalSocket } from '../noflo/lib/noflo.js'

/**
 * Post one input IP on a fresh socket and let the activation run (without
 * waiting for deactivation — callers poll for the expected output).
 *
 * @param {import('../noflo/lib/noflo.js').Component} component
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
 * @param {import('../noflo/lib/noflo.js').Component} component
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
 * Run `attempt` until its check passes (each attempt posts `poll` and waits
 * one settle), or fail after the deadline.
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

test('rns link lifecycle over a loopback pair', async () => {
	const pair = await bootPair()
	const envA = { fs: pair.fsA, rns: pair.a, __envName: 'A' }
	const envB = { fs: pair.fsB, rns: pair.b, __envName: 'B' }
	const loaderA = envLoader(envA)
	const loaderB = envLoader(envB)
	const hashA = identityHash((await pair.a).identity)
	const hashB = identityHash((await pair.b).identity)
	assert.notEqual(hashA, hashB)

	// 2. B listens for announces (before A announces, so the first announce
	// is not missed), then A announces its fbp.runtime destination
	const listenB = loaderB('rns/ListenAnnounces')
	await post(listenB, 'poll', null)
	const heardB = capture(listenB, ['peers', 'heard', 'error'])
	const announceA = loaderA('rns/Announce')
	await runCase(announceA, { inputs: { trigger: null }, expect: { error: [] } }, 5000)
	await pollUntil(async () => {
		await post(listenB, 'poll', null)
		const lastPeers = /** @type {unknown[]} | undefined */ (heardB.peers.at(-1))
		if (Array.isArray(lastPeers) && lastPeers.length > 0) return true
		// re-announce: the listener attach may lag the first emission
		await runCase(announceA, { inputs: { trigger: null }, expect: { error: [] } }, 5000)
		return false
	})
	const lastPeers = /** @type {[string, string][]} */ (heardB.peers.at(-1))
	assert.ok(Array.isArray(lastPeers) && lastPeers.length > 0)
	const [heardHash, alias] = lastPeers[0]
	assert.equal(alias, 'UNVERIFIED')
	assert.equal(heardB.error.length, 0)

	// 3. B resolves the path (the announce carried it)
	const requestPathB = loaderB('rns/RequestPath')
	const pathB = capture(requestPathB, ['hops', 'resolved', 'layer', 'error'])
	await post(requestPathB, 'destination', heardHash)
	await post(requestPathB, 'poll', null)
	await pollUntil(async () => {
		if (pathB.resolved.length > 0) return true
		await post(requestPathB, 'poll', null)
		return false
	})
	assert.equal(pathB.resolved[0], heardHash)
	assert.equal(pathB.layer[0], 3)
	assert.equal(pathB.error.length, 0)

	// 4. A accepts inbound links: attach its listener before B dials (a
	// LINKREQUEST with no acceptLink listener attached is dropped)
	const acceptA = loaderA('rns/AcceptLink')
	const acceptOut = capture(acceptA, ['link', 'peerHash', 'caps', 'error'])
	await post(acceptA, 'poll', null)

	// 5. B dials the link
	const dialB = loaderB('rns/DialLink')
	const dialOut = capture(dialB, ['link', 'peerHash', 'layer', 'caps', 'error'])
	await post(dialB, 'destination', heardHash)
	await post(dialB, 'open', null)
	await pollUntil(async () => {
		if (dialOut.link.length > 0) return true
		await post(dialB, 'poll', null)
		return false
	})
	assert.equal(dialOut.link[0], 1)
	assert.equal(dialOut.peerHash[0], hashA)
	assert.equal(dialOut.layer[0], 4)
	assert.equal(dialOut.error.length, 0)

	// 6. A's slot table shows the inbound link once identify arrives (the
	// peerHash needs the initiator's identify packet)
	await pollUntil(async () => {
		if (acceptOut.peerHash.length > 0 && acceptOut.peerHash.at(-1) === hashB) return true
		await post(acceptA, 'poll', null)
		return false
	})
	assert.equal(acceptOut.link.at(-1), 1)
	assert.equal(acceptOut.peerHash.at(-1), hashB)
	assert.equal(acceptOut.error.length, 0)

	// 6. B sends a packet; the proof confirms delivery
	const sendB = loaderB('rns/SendPacket')
	const sendOut = capture(sendB, ['delivered', 'error'])
	await post(sendB, 'link', 1)
	await post(sendB, 'data', new TextEncoder().encode('ping'))
	await pollUntil(() => sendOut.delivered.length > 0)
	assert.equal(sendOut.delivered[0], 1)
	assert.equal(sendOut.error.length, 0, JSON.stringify(sendOut.error))

	// 7. A receives the packet
	const recvA = loaderA('rns/ReceivePacket')
	const recvOut = capture(recvA, ['link', 'peerHash', 'data', 'error'])
	await post(recvA, 'poll', null)
	await pollUntil(async () => {
		if (recvOut.data.length > 0) return true
		await post(recvA, 'poll', null)
		return false
	})
	assert.equal(recvOut.link[0], 1)
	assert.equal(recvOut.peerHash[0], hashB)
	assert.equal(new TextDecoder().decode(/** @type {Uint8Array} */ (recvOut.data[0])), 'ping')
	assert.equal(recvOut.error.length, 0)

	// 8. The caps handshake settled on both sides (v1 body: version byte 0x01)
	await pollUntil(async () => {
		if (acceptOut.caps.length > 0) return true
		await post(acceptA, 'poll', null)
		return false
	})
	assert.deepEqual([.../** @type {Uint8Array} */ (acceptOut.caps.at(-1))], [0x01])
	await pollUntil(async () => {
		if (dialOut.caps.length > 0) return true
		await post(dialB, 'poll', null)
		return false
	})
	assert.deepEqual([.../** @type {Uint8Array} */ (dialOut.caps.at(-1))], [0x01])

	// close the link on both sides so the establishment watchdogs release
	await post(dialB, 'close', null)
	await post(acceptA, 'closeSlot', 1)
	await pair.stop()
})

test('rns/SendPacket rejects an unopened slot and oversized payloads', async () => {
	const pair = await bootPair()
	const loader = envLoader({ fs: pair.fsA, rns: pair.a })
	const send = loader('rns/SendPacket')
	await runCase(send, {
		inputs: { data: new TextEncoder().encode('x') },
		expect: { error: { envelope: { code: 3, source: 'rns/SendPacket' } } },
	}, 2000)
	// oversized payload on a valid slot needs a link; assert the MDU check
	// alone through the error path with no slot held first
	await runCase(send, {
		inputs: { link: 1, data: new Uint8Array(432) },
		expect: { error: { envelope: { code: 3, source: 'rns/SendPacket' } } },
	}, 2000)
	await pair.stop()
})

test('rns resource transfer streams blobs over the link', async () => {
	const pair = await bootPair()
	const envA = { fs: pair.fsA, rns: pair.a, __envName: 'A' }
	const envB = { fs: pair.fsB, rns: pair.b, __envName: 'B' }
	const loaderA = envLoader(envA)
	const loaderB = envLoader(envB)
	const hashB = identityHash((await pair.b).identity)

	// A announces, B hears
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

	// A accepts before B dials
	const acceptA = loaderA('rns/AcceptLink')
	const acceptOut = capture(acceptA, ['link', 'peerHash', 'caps', 'error'])
	await post(acceptA, 'poll', null)

	// B dials
	const dialB = loaderB('rns/DialLink')
	const dialOut = capture(dialB, ['link', 'peerHash', 'error'])
	await post(dialB, 'destination', heardHash)
	await post(dialB, 'open', null)
	await pollUntil(() => dialOut.link.length > 0)

	// B sends a blob as a Resource; the ref travels as resource metadata
	const payload = new Uint8Array(2048)
	for (let i = 0; i < payload.length; i++) payload[i] = i % 251
	pair.fsB.write('blobs/outgoing/report.bin', payload)
	const sendB = loaderB('rns/SendResource')
	const sendOut = capture(sendB, ['sentBytes', 'totalBytes', 'done', 'error'])
	await post(sendB, 'link', 1)
	await post(sendB, 'ref', 'outgoing/report.bin')
	// one ref = one transfer: re-posting would stack concurrent transfers
	await pollUntil(async () => {
		if (sendOut.done.length > 0 || sendOut.error.length > 0) return true
		await new Promise((r) => setTimeout(r, 50))
		return false
	})
	assert.equal(sendOut.error.length, 0, JSON.stringify(sendOut.error))
	assert.equal(sendOut.done[0], 'outgoing/report.bin')
	assert.equal(sendOut.sentBytes[0], 2048)
	assert.equal(sendOut.totalBytes[0], 2048)

	// A receives the resource and files it into blobs/
	const recvA = loaderA('rns/ReceiveResource')
	const recvOut = capture(recvA, ['link', 'peerHash', 'ref', 'error'])
	await post(recvA, 'poll', null)
	await pollUntil(async () => {
		if (recvOut.ref.length > 0 || recvOut.error.length > 0) return true
		await post(recvA, 'poll', null)
		return false
	})
	assert.equal(recvOut.error.length, 0)
	assert.equal(recvOut.link[0], 1)
	assert.equal(recvOut.peerHash[0], hashB)
	assert.equal(recvOut.ref[0], 'outgoing/report.bin')
	const received = pair.fsA.read('blobs/outgoing/report.bin')
	assert.ok(received, 'blob filed')
	assert.deepEqual([.../** @type {Uint8Array} */ (received)], [...payload])

	// error paths: missing blob, unsafe ref, no slot
	const badSend = loaderB('rns/SendResource')
	await runCase(badSend, {
		inputs: { link: 1, ref: 'absent.bin' },
		expect: { error: { envelope: { code: 3, source: 'rns/SendResource' } } },
	}, 2000)
	await runCase(loaderB('rns/SendResource'), {
		inputs: { link: 1, ref: '../escape.bin' },
		expect: { error: { envelope: { code: 2, source: 'rns/SendResource' } } },
	}, 2000)
	await runCase(loaderB('rns/SendResource'), {
		inputs: { ref: 'orphan.bin' },
		expect: { error: { envelope: { code: 3, source: 'rns/SendResource' } } },
	}, 2000)

	// close the link so the establishment watchdogs release
	await post(dialB, 'close', null)
	await post(acceptA, 'closeSlot', 1)
	await pair.stop()
})
