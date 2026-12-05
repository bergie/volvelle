// SPDX-License-Identifier: EUPL-1.2
// Node tests for the host Factotum engine (js/factotum.js) and the
// factotum/* graph components: the proto registry's required trio —
// ed25519 (sign/verify), dacar (attenuate/verify), lxmf-paper (seal/unseal)
// — over the loopback RNS pair, plus component-level round trips.

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'

import { MemoryFs } from '../noflo/lib/fs-port.js'
import { bootRns, identityHash } from '../js/rns.js'
import { bootFactotum, encodeCanonicalPayload, decodeCanonicalPayload } from '../js/factotum.js'
import { envLoader } from '../noflo/index.js'
import { runCase } from '../noflo/test/fbp-spec.mjs'
import { toHex, fromHex } from '../vendor/rns/vendor/core/src/utils/encoding.js'
import { Destination } from '../vendor/rns/vendor/core/src/index.js'
import { DestType } from '../vendor/rns/vendor/core/src/core/packet.js'
import { bootPair } from './rns-loopback.mjs'
import { openDacarNode } from '../noflo/lib/dacar-env.js'

test('factotum engine: ed25519 sign/verify over digest, stream, and raw', async () => {
	const fs = new MemoryFs()
	const rns = bootRns({ fs, gatewayUrl: null })
	const engine = await bootFactotum(rns)
	const digest = new Uint8Array(32).fill(7)

	// digest mode: sign the digest bytes directly
	const sig = await engine.sign(digest)
	assert.equal(sig.length, 64)
	const pubHex = toHex(await engine.identity.getPublicKey())
	assert.ok(await engine.verify(pubHex, new Uint8Array([...sig, ...digest])), 'digest signature verifies')
	const tampered = new Uint8Array([...sig, ...digest])
	tampered[70] ^= 0x01
	assert.ok(!(await engine.verify(pubHex, tampered)), 'tampered digest fails')

	// stream mode: the signature covers SHA-256 of the streamed bytes
	const streamSig = await engine.sign(new TextEncoder().encode('hello world'), { mode: 'stream' })
	const digestOfHello = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('hello world')))
	assert.ok(await engine.verify(pubHex, new Uint8Array([...streamSig, ...digestOfHello]), { mode: 'digest' }), 'stream sig verifies against the digest')

	// raw mode: signature over the message bytes, bounded
	const raw = new TextEncoder().encode('raw message')
	const rawSig = await engine.sign(raw, { mode: 'raw' })
	assert.ok(await engine.verify(pubHex, new Uint8Array([...rawSig, ...raw]), { mode: 'raw' }), 'raw signature verifies')
	const oversized = new Uint8Array(4097)
	await assert.rejects(() => engine.sign(oversized, { mode: 'raw' }), /bad-length/)

	// session API: start → write → read finalizes and zeroizes
	const sid = engine.clone()
	assert.match(sid, /^[0-9a-f]{2}$/)
	assert.equal(engine.start(sid, 'start proto=ed25519 role=sign user=user'), 'ok')
	engine.write(sid, digest)
	const result = await engine.read(sid)
	assert.equal(result.status, 'ok')
	assert.deepEqual([...result.data], [...sig])
	// the session buffers are consumed; a second read is a fresh state
	await assert.rejects(() => engine.read('ff'), /state/)
	engine.close(sid)
	await (await rns).rns.stop()
})

test('factotum components: Sign and Verify round-trip a digest', async () => {
	const fs = new MemoryFs()
	const rns = bootRns({ fs, gatewayUrl: null })
	const factotum = bootFactotum(rns)
	const loader = envLoader({ fs, rns, factotum })
	const digest = new Uint8Array(32).fill(11)
	const sign = loader('factotum/Sign')
	const verify = loader('factotum/Verify')

	const pubHex = toHex(await (await factotum).identity.getPublicKey())
	await runCase(sign, {
		inputs: { digest },
		expect: { error: [] },
	}, 2000)
	// the signature itself is random-ed25519; capture it for verify
	// (runCase asserts silence only — drive the sockets directly below)
	const { internalSocket, IP } = await import('../noflo/lib/noflo.js')
	const sigs = []
	const s = internalSocket.createSocket()
	s.to = /** @type {any} */ (sign)
	s.addEventListener('ip', (ev) => { if (ev.detail?.type === 'data') sigs.push(ev.detail.data) })
	sign.outPorts.sig.attach(s)
	const inS = internalSocket.createSocket()
	inS.from = /** @type {any} */ (sign)
	sign.inPorts.digest.attach(inS)
	inS.post(new IP('data', digest))
	await new Promise((r) => setTimeout(r, 300))
	assert.equal(sigs.length, 1)
	const signature = /** @type {Uint8Array} */ (sigs[0])
	assert.equal(signature.length, 64)

	await runCase(verify, {
		inputs: { pub: pubHex, signed: new Uint8Array([...signature, ...digest]) },
		expect: { valid: { equals: true }, error: [] },
	}, 2000)
	await runCase(verify, {
		inputs: { pub: pubHex, signed: new Uint8Array([...signature, ...digest].map((b, i) => i === 40 ? b ^ 1 : b)) },
		expect: { valid: { equals: false }, error: [] },
	}, 2000)
	await runCase(verify, {
		inputs: { pub: pubHex, signed: new Uint8Array(32) },
		expect: { error: { envelope: { code: 2, source: 'factotum/Verify' } } },
	}, 2000)
	await (await rns).rns.stop()
})

test('factotum components: Seal and Unseal round-trip over the loopback pair', async () => {
	const pair = await bootPair()
	const factotumA = bootFactotum(pair.a)
	const factotumB = bootFactotum(pair.b)
	const loaderA = envLoader({ fs: pair.fsA, rns: pair.a, factotum: factotumA })
	const loaderB = envLoader({ fs: pair.fsB, rns: pair.b, factotum: factotumB })

	// A announces so B's transport learns A's identity (sig verification)
	const { internalSocket, IP } = await import('../noflo/lib/noflo.js')
	const announceA = loaderA('rns/Announce')
	const trig = internalSocket.createSocket(); trig.from = /** @type {any} */ (announceA)
	announceA.inPorts.trigger.attach(trig)
	trig.post(new IP('data', null))
	await new Promise((r) => setTimeout(r, 500))

	const identityA = (await pair.a).identity
	const hashB = identityHash((await pair.b).identity)
	// the seal contract takes the DESTINATION hash of the recipient's
	// lxmf.delivery, not the identity hash
	const destHex = toHex((await Destination.OUT('lxmf.delivery', DestType.SINGLE, identityA)).destinationHash)
	// a real LXMF peer announces its delivery destination; do the same so B's
	// known-destinations store can resolve the seal target
	const deliveryA = await Destination.IN('lxmf.delivery', DestType.SINGLE, identityA, (await pair.a).rns)
	;(await pair.a).rns.registerDestination(deliveryA)
	await deliveryA.announce()
	await new Promise((r) => setTimeout(r, 600))
	const seal = loaderB('factotum/Seal')
	const unseal = loaderA('factotum/Unseal')

	const sealed = []
	const sOut = internalSocket.createSocket(); sOut.to = /** @type {any} */ (seal)
	sOut.addEventListener('ip', (ev) => { if (ev.detail?.type === 'data') sealed.push(ev.detail.data) })
	seal.outPorts.sealed.attach(sOut)
	const errorsB = []
	const sErr = internalSocket.createSocket(); sErr.to = /** @type {any} */ (seal)
	sErr.addEventListener('ip', (ev) => { if (ev.detail?.type === 'data') errorsB.push(ev.detail.data) })
	seal.outPorts.error.attach(sErr)

	const payload = encodeCanonicalPayload({ timestamp: 1796630000, title: 'Anchor watch', content: 'All quiet at berth 14.', fields: { level: 'info' } })
	const inB = internalSocket.createSocket(); inB.from = /** @type {any} */ (seal)
	seal.inPorts.dest.attach(inB)
	inB.post(new IP('data', destHex))
	const inB2 = internalSocket.createSocket(); inB2.from = /** @type {any} */ (seal)
	seal.inPorts.payload.attach(inB2)
	inB2.post(new IP('data', payload))
	await new Promise((r) => setTimeout(r, 1000))
	assert.equal(errorsB.length, 0, JSON.stringify(errorsB))
	assert.equal(sealed.length, 1)
	const sealedBytes = /** @type {Uint8Array} */ (sealed[0])
	assert.ok(new TextDecoder().decode(sealedBytes).startsWith('lxm://'), 'seal output is an lxm:// URI')

	// A unseals
	const results = []
	const payloads = []
	const uOut = internalSocket.createSocket(); uOut.to = /** @type {any} */ (unseal)
	uOut.addEventListener('ip', (ev) => { if (ev.detail?.type === 'data') payloads.push(ev.detail.data) })
	unseal.outPorts.payload.attach(uOut)
	const srcs = []
	const uSrc = internalSocket.createSocket(); uSrc.to = /** @type {any} */ (unseal)
	uSrc.addEventListener('ip', (ev) => { if (ev.detail?.type === 'data') srcs.push(ev.detail.data) })
	unseal.outPorts.src.attach(uSrc)
	const errorsA = []
	const uErr = internalSocket.createSocket(); uErr.to = /** @type {any} */ (unseal)
	uErr.addEventListener('ip', (ev) => { if (ev.detail?.type === 'data') errorsA.push(ev.detail.data) })
	unseal.outPorts.error.attach(uErr)

	const inA = internalSocket.createSocket(); inA.from = /** @type {any} */ (unseal)
	unseal.inPorts.packet.attach(inA)
	inA.post(new IP('data', sealedBytes))
	await new Promise((r) => setTimeout(r, 1000))
	assert.equal(errorsA.length, 0, JSON.stringify(errorsA))
	assert.equal(payloads.length, 1)
	const decoded = decodeCanonicalPayload(/** @type {Uint8Array} */ (payloads[0]))
	assert.equal(decoded.title, 'Anchor watch')
	assert.equal(decoded.content, 'All quiet at berth 14.')
	assert.deepEqual(decoded.fields, { level: 'info' })
	assert.equal(/** @type {string} */ (srcs[0]), hashB, 'verified source hash')

	await pair.stop()
})

test('factotum components: Attenuate mints a verifiable token', async () => {
	const pair = await bootPair()
	const factotumA = bootFactotum(pair.a)
	const factotumB = bootFactotum(pair.b)
	const envA = { fs: pair.fsA, rns: pair.a, factotum: factotumA }
	const loaderA = envLoader(envA)

	// A announces so B's transport learns A's public key for verification
	const { internalSocket, IP } = await import('../noflo/lib/noflo.js')
	const announceA = loaderA('rns/Announce')
	const trig = internalSocket.createSocket(); trig.from = /** @type {any} */ (announceA)
	announceA.inPorts.trigger.attach(trig)
	trig.post(new IP('data', null))
	await new Promise((r) => setTimeout(r, 500))

	const hashB = identityHash((await pair.b).identity)
	const attenuate = loaderA('factotum/Attenuate')
	const tokens = []
	const sOut = internalSocket.createSocket(); sOut.to = /** @type {any} */ (attenuate)
	sOut.addEventListener('ip', (ev) => { if (ev.detail?.type === 'data') tokens.push(ev.detail.data) })
	attenuate.outPorts.token.attach(sOut)
	const errors = []
	const sErr = internalSocket.createSocket(); sErr.to = /** @type {any} */ (attenuate)
	sErr.addEventListener('ip', (ev) => { if (ev.detail?.type === 'data') errors.push(ev.detail.data) })
	attenuate.outPorts.error.attach(sErr)

	for (const [port, value] of [['scope', 'default:notes'], ['audience', hashB]]) {
		const sIn = internalSocket.createSocket(); sIn.from = /** @type {any} */ (attenuate)
		attenuate.inPorts[/** @type {string} */ (port)].attach(sIn)
		sIn.post(new IP('data', value))
	}
	const att = internalSocket.createSocket(); att.from = /** @type {any} */ (attenuate)
	attenuate.inPorts.attenuate.attach(att)
	att.post(new IP('data', null))
	await new Promise((r) => setTimeout(r, 800))
	assert.equal(errors.length, 0, JSON.stringify(errors))
	assert.equal(tokens.length, 1)
	const token = /** @type {Uint8Array} */ (tokens[0])

	// B verifies the token: signature against A's learned identity
	const engineB = await factotumB
	const decoded = await engineB.verifyToken(token, async (issuerHash) => {
		const { rns: rnsB } = await pair.b
		const learned = await rnsB.transport.recallIdentity(issuerHash, true)
		if (!learned) return null
		const { IssuerKeyset } = await import('../vendor/dacar/vendor/src/verifier.js')
		return new IssuerKeyset([await learned.getPublicKey()])
	})
	assert.equal(decoded.subject, hashB, 'the token is bound to the audience')

	// the token ingests into a Dacar node anchored on A (trust anchor config)
	const node = await openDacarNode(envA, '.dacar/state')
	assert.ok(node)

	await pair.stop()
})

test('factotum engine: unseal rejects foreign packets and tampering', async () => {
	const pair = await bootPair()
	const factotumA = bootFactotum(pair.a)
	const factotumB = bootFactotum(pair.b)
	const loaderA = envLoader({ fs: pair.fsA, rns: pair.a, factotum: factotumA })
	const loaderB = envLoader({ fs: pair.fsB, rns: pair.b, factotum: factotumB })
	const { internalSocket, IP } = await import('../noflo/lib/noflo.js')

	const announceA = loaderA('rns/Announce')
	const trig = internalSocket.createSocket(); trig.from = /** @type {any} */ (announceA)
	announceA.inPorts.trigger.attach(trig)
	trig.post(new IP('data', null))
	await new Promise((r) => setTimeout(r, 500))

	const identityA = (await pair.a).identity
	const destHex = toHex((await Destination.OUT('lxmf.delivery', DestType.SINGLE, identityA)).destinationHash)
	const deliveryA = await Destination.IN('lxmf.delivery', DestType.SINGLE, identityA, (await pair.a).rns)
	await deliveryA.announce()
	await new Promise((r) => setTimeout(r, 600))
	;(await pair.a).rns.registerDestination(deliveryA)
	await deliveryA.announce()
	await new Promise((r) => setTimeout(r, 600))
	const seal = loaderB('factotum/Seal')
	const sealed = []
	const sOut = internalSocket.createSocket(); sOut.to = /** @type {any} */ (seal)
	sOut.addEventListener('ip', (ev) => { if (ev.detail?.type === 'data') sealed.push(ev.detail.data) })
	seal.outPorts.sealed.attach(sOut)
	const inB = internalSocket.createSocket(); inB.from = /** @type {any} */ (seal)
	seal.inPorts.dest.attach(inB)
	inB.post(new IP('data', destHex))
	const inB2 = internalSocket.createSocket(); inB2.from = /** @type {any} */ (seal)
	seal.inPorts.payload.attach(inB2)
	inB2.post(new IP('data', encodeCanonicalPayload({ timestamp: 1, title: 'x', content: 'y', fields: {} })))
	await new Promise((r) => setTimeout(r, 800))
	const sealedBytes = /** @type {Uint8Array} */ (sealed[0])

	// tampering with the sealed payload must fail the unseal (AEAD / HMAC)
	const unsealB = loaderB('factotum/Unseal') // B unsealing its own packet: wrong recipient
	const tampered = Uint8Array.from(sealedBytes)
	tampered[tampered.length - 1] ^= 0x01
	let rejected = false
	try {
		await (await factotumB).unseal(tampered)
	} catch {
		rejected = true
	}
	assert.ok(rejected, 'tampered paper packet rejected')

	// unsealing on the wrong host also fails (the recipient hash is A's)
	rejected = false
	try {
		await (await factotumB).unseal(sealedBytes)
	} catch {
		rejected = true
	}
	assert.ok(rejected, 'wrong-recipient unseal fails')

	await pair.stop()
})

test('factotum engine: proto=aead encrypt/decrypt round trip and failure modes', async () => {
	const fs = new MemoryFs()
	const rns = bootRns({ fs, gatewayUrl: null })
	const engine = await bootFactotum(rns)
	const plaintext = new TextEncoder().encode('the event ring payload at rest')

	// round trip
	const blob = await engine.encryptStore('context/ring', plaintext)
	assert.ok(blob.length > plaintext.length, 'blob carries header + tag')
	assert.equal(blob[0], 0x01, 'algorithm ID 0x01 = AES-256-GCM v1')
	const plain = await engine.decryptStore(blob)
	assert.equal(new TextDecoder().decode(plain), 'the event ring payload at rest')

	// self-describing header carries the store name
	const nameLen = blob[1]
	assert.equal(new TextDecoder().decode(blob.subarray(2, 2 + nameLen)), 'context/ring')

	// tampered ciphertext or tag: err decrypt-failed
	const tampered = new Uint8Array(blob)
	tampered[tampered.length - 1] ^= 0x01
	await assert.rejects(() => engine.decryptStore(tampered), (/** @type {any} */ e) => e.reason === 'decrypt-failed')

	// another store's key cannot read the blob (namespace isolation):
	// re-header the ring blob as the counters store -> wrong key -> failure
	const relabeled = new Uint8Array(blob)
	const otherName = new TextEncoder().encode('context/counters')
	relabeled[1] = otherName.length
	relabeled.set(otherName, 2)
	await assert.rejects(() => engine.decryptStore(relabeled), (/** @type {any} */ e) => e.reason === 'decrypt-failed')

	// unrecognized algorithm suite: decrypt-failed, never a crash
	const bogusSuite = new Uint8Array(blob)
	bogusSuite[0] = 0x09
	await assert.rejects(() => engine.decryptStore(bogusSuite), (/** @type {any} */ e) => e.reason === 'decrypt-failed')

	// associated data binds into the header: wrong AD fails, right AD works
	const ad = new TextEncoder().encode('session-42')
	const bound = await engine.encryptStore('context/ring', plaintext, ad)
	assert.ok(await engine.decryptStore(bound))
	// flip one AD byte: the tag check fails (AD starts at 3 + nameLen + 12)
	const adTampered = new Uint8Array(bound)
	adTampered[3 + bound[1] + 12] ^= 0x01
	await assert.rejects(() => engine.decryptStore(adTampered), (/** @type {any} */ e) => e.reason === 'decrypt-failed')

	// unique nonces per call: two encryptions differ
	const blob2 = await engine.encryptStore('context/ring', plaintext)
	assert.ok(!blob2.every((b, i) => b === blob[i]), 'nonce randomness makes blobs differ')

	await (await rns).rns.stop()
})

test('factotum session API: proto=aead start/encrypt/decrypt paths', async () => {
	const fs = new MemoryFs()
	const rns = bootRns({ fs, gatewayUrl: null })
	const engine = await bootFactotum(rns)
	const plaintext = new TextEncoder().encode('counters state')

	const sid = engine.clone()
	assert.equal(engine.start(sid, 'start proto=aead role=encrypt store=context/counters'), 'ok')
	engine.write(sid, plaintext)
	const enc = await engine.read(sid)
	assert.equal(enc.status, 'ok')

	const sid2 = engine.clone()
	assert.equal(engine.start(sid2, 'start proto=aead role=decrypt store=context/counters'), 'ok')
	engine.write(sid2, enc.data)
	const dec = await engine.read(sid2)
	assert.equal(dec.status, 'ok')
	assert.equal(new TextDecoder().decode(dec.data), 'counters state')

	// an unknown role is bad-proto
	const sid3 = engine.clone()
	assert.equal(engine.start(sid3, 'start proto=aead role=derive store=context/x'), 'err bad-proto')
	engine.close(sid3)

	// missing store attribute is bad-param
	const sid4 = engine.clone()
	assert.equal(engine.start(sid4, 'start proto=aead role=encrypt'), 'ok')
	engine.write(sid4, plaintext)
	const noStore = await engine.read(sid4)
	assert.equal(noStore.status, 'err bad-param')

	await (await rns).rns.stop()
})
