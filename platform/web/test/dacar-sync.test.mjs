// SPDX-License-Identifier: EUPL-1.2
// Node tests for dacar/SyncDelta: grant sync over the RRCP spool
// (components.md §6.1). Outbound drains the store's outbox as `cmd=lxm`
// job items addressed to the store's peer anchors (one per delta per peer);
// inbound applies unsealed `dacar/sync/delta` payloads via verify-on-ingest,
// rejecting unknown titles. Round trip: mint → outbound → (the same
// canonical plaintext factotum/Unseal emits) → inbound → the grant
// evaluates on the receiving store.

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'

import { MemoryFs } from '../noflo/lib/fs-port.js'
import { bootRns, identityHash } from '../js/rns.js'
import { envLoader } from '../noflo/index.js'
import { runCase } from '../noflo/test/fbp-spec.mjs'
import { openDacarNode, recordOutboxOp, lxmfDeliveryDest } from '../noflo/lib/dacar-env.js'
import { Operation, Action } from '../vendor/dacar/vendor/src/operation.js'
import { Tuple } from '../vendor/dacar/vendor/src/tuple.js'
import { NamespaceHasher } from '../vendor/dacar/vendor/src/namespace.js'
import { MsgPack, toHex } from '../vendor/rns/vendor/core/src/index.js'
import { internalSocket, IP } from '../vendor/noflo/noflo/src/lib/NoFlo.js'
import { TransportCore } from '../vendor/rns/vendor/core/src/transport/transport.js'

TransportCore.STAMP_DESTINATIONS = false

/**
 * Mint a signed Dacar grant operation from a host identity over a store's
 * salt and clock.
 *
 * @param {{ identity: any }} host
 * @param {{ salt: Uint8Array, clock: any, object: string, granteeHash: Uint8Array, action?: number }} spec
 * @returns {Promise<import('../vendor/dacar/vendor/src/operation.js').Operation>}
 */
async function mintOperation(host, spec) {
	const hasher = new NamespaceHasher(spec.salt)
	const tuple = await Tuple.fromPlaintext({
		objectId: spec.object,
		relation: 'read',
		grantee: spec.granteeHash,
		issuer: host.identity.identityHash,
		hasher,
	})
	const unsigned = new Operation({ tuple, action: spec.action ?? Action.GRANT, hlc: spec.clock.now() })
	return await unsigned.sign(host.identity)
}

/**
 * Attach capture sockets to the given outports.
 *
 * @param {ReturnType<ReturnType<typeof import('../noflo/index.js').envLoader>>} component
 * @param {string[]} ports
 * @returns {Record<string, unknown[]>}
 */
function capture(component, ports) {
	/** @type {Record<string, unknown[]>} */
	const out = {}
	for (const port of ports) {
		out[port] = []
		const socket = internalSocket.createSocket()
		socket.to = component
		socket.addEventListener('ip', (event) => {
			if (event.detail?.type === 'data') out[port].push(event.detail.data)
		})
		component.outPorts[port].attach(socket)
	}
	return out
}

/**
 * Post one IP into an inport and wait for the component to settle.
 *
 * @param {ReturnType<ReturnType<typeof import('../noflo/index.js').envLoader>>} component
 * @param {string} port
 * @param {unknown} data
 */
async function post(component, port, data) {
	const socket = internalSocket.createSocket()
	socket.from = component
	component.inPorts[port].attach(socket)
	socket.post(new IP('data', data))
	await new Promise((resolve) => setImmediate(resolve))
	if (component.load > 0) {
		await new Promise((resolve) => component.addEventListener('deactivate', resolve, { once: true }))
	}
	await new Promise((resolve) => setImmediate(resolve))
}

test('dacar/SyncDelta drains the outbox as lxm job items and stops at the watermark', async () => {
	const fs = new MemoryFs()
	const rns = bootRns({ fs, gatewayUrl: null })
	const env = { fs, rns }
	const loader = envLoader(env)
	const { identity } = await rns
	const node = await openDacarNode(env, '.dacar/state')

	// provision a peer anchor into the store's trust roots (out-of-band);
	// the store already anchors on the host identity itself
	const peerFs = new MemoryFs()
	const peer = await bootRns({ fs: peerFs, gatewayUrl: null })
	node.config.rootTrustAnchors.add(toHex(peer.identity.identityHash))

	// mint two grants into the outbox
	await recordOutboxOp(env, node, await mintOperation({ identity }, { salt: node.config.primarySalt, clock: node.clock, object: 'default:notes/a.md', granteeHash: peer.identity.identityHash }))
	await recordOutboxOp(env, node, await mintOperation({ identity }, { salt: node.config.primarySalt, clock: node.clock, object: 'default:notes/b.md', granteeHash: peer.identity.identityHash }))

	const sync = loader('dacar/SyncDelta')
	const out = capture(sync, ['job', 'merged', 'error'])
	await post(sync, 'storePath', '.dacar/state')
	await post(sync, 'outbound', null)
	assert.equal(out.error.length, 0, JSON.stringify(out.error))
	// one job per outbox delta (per peer anchor; the host itself is excluded)
	assert.equal(out.job.length, 2, `expected one job per outbox delta, got ${out.job.length}`)
	const job = /** @type {Record<string, unknown>} */ (out.job[0])
	assert.equal(job.cmd, 'lxm')
	assert.equal(job.grade, 2, 'grants travel at grade G')
	assert.equal(job.dst, await lxmfDeliveryDest(peer.identity.identityHash))
	// the payload is the canonical LXMF plaintext: [ts, title, content, fields]
	const decoded = /** @type {unknown[]} */ (MsgPack.decode(/** @type {Uint8Array} */ (job.payload)))
	assert.equal(decoded[1], 'dacar/sync/delta')
	assert.ok(decoded[2] instanceof Uint8Array)

	// the watermark advanced: a second outbound is silent
	await post(sync, 'outbound', null)
	assert.equal(out.job.length, 2, 'no jobs after the watermark advanced')
	await (await rns).rns.stop()
	await (await peerRnsStub()).rns.stop()
})

/** @returns {Promise<any>} a throwaway peer RNS instance used in test 1 */
async function peerRnsStub() {
	return peerRnsPromise ?? (peerRnsPromise = bootRns({ fs: new MemoryFs(), gatewayUrl: null }))
}
/** @type {Promise<any> | null} */
let peerRnsPromise = null

test('dacar/SyncDelta applies an inbound delta via verify-on-ingest and rejects other titles', async () => {
	const fs = new MemoryFs()
	const rns = bootRns({ fs, gatewayUrl: null })
	const env = { fs, rns }
	const loader = envLoader(env)
	const { identity } = await rns
	const node = await openDacarNode(env, '.dacar/state')

	// the peer provisions the issuer as its anchor AND uses the issuer's
	// namespace salt (the out-of-band provisioning pair: grants are hash-bound
	// to the owner's privacy salt, so evaluation on another node requires it
	// provisioned alongside the anchors); the host store lists the peer as a
	// sync target
	const peerEnvFs = new MemoryFs()
	const b64 = (/** @type {Uint8Array} */ bytes) => btoa([...bytes].map((b) => String.fromCharCode(b)).join(''))
	peerEnvFs.write('.dacar/state', new TextEncoder().encode(JSON.stringify({ version: 1, salt: b64(node.config.primarySalt), anchors: [toHex(identity.identityHash)], state: null, clock: null })))
	const peerRns = bootRns({ fs: peerEnvFs, gatewayUrl: null })
	const peerBooted = await peerRns
	const { identity: peerIdentity } = peerBooted
	const peerNode = await openDacarNode({ fs: peerEnvFs, rns: peerRns }, '.dacar/state')
	node.config.rootTrustAnchors.add(toHex(peerIdentity.identityHash))
	// out-of-band issuer provisioning for the test: seed the peer's RNS
	// identity cache with the host's public key (in the field this is the
	// announce-learning path)
	const hostDestHex = await lxmfDeliveryDest(identity.identityHash)
	const hostDest = Uint8Array.from(hostDestHex.match(/../g).map((h) => Number.parseInt(h, 16)))
	await peerBooted.rns.transport.rememberIdentity(hostDest, hostDest, await identity.getPublicKey(), null)

	// mint on the host, capture the outbound plaintext exactly as
	// factotum/Unseal would emit it back after the peer receives it
	await recordOutboxOp(env, node, await mintOperation({ identity }, { salt: node.config.primarySalt, clock: node.clock, object: 'default:notes/a.md', granteeHash: peerIdentity.identityHash }))
	const sync = loader('dacar/SyncDelta')
	const out = capture(sync, ['job', 'merged', 'error'])
	await post(sync, 'storePath', '.dacar/state')
	await post(sync, 'outbound', null)
	const job = /** @type {Record<string, unknown>} */ (out.job[0])
	const plaintext = /** @type {Uint8Array} */ (job.payload)

	// inbound on the peer's store: the grant applies
	const peerSync = envLoader({ fs: peerEnvFs, rns: peerRns })('dacar/SyncDelta')
	const peerOut = capture(peerSync, ['merged', 'error'])
	await post(peerSync, 'storePath', '.dacar/state')
	await post(peerSync, 'inbound', plaintext)
	assert.equal(peerOut.error.length, 0, JSON.stringify(peerOut.error))
	assert.equal(peerOut.merged[0], 1, 'one operation applied')

	// the applied grant evaluates on the peer's store: the issuer grants
	// the peer read
	const peerLoader = envLoader({ fs: peerEnvFs, rns: peerRns })
	const authorize = peerLoader('dacar/Authorize')
	await runCase(authorize, {
		inputs: { request: { object: 'notes/a.md', relation: 'read', grantee: identityHash(peerIdentity) } },
		expect: { allowed: { equals: { result: 'allow', object: 'notes/a.md', relation: 'read', grantee: identityHash(peerIdentity) } }, denied: [] },
	}, 2000)

	// an unknown title is an error envelope, never a silent drop
	const bogus = MsgPack.encode([Math.trunc(Date.now() / 1000), 'dacar/sync/unknown', new Uint8Array(4), {}])
	await post(peerSync, 'inbound', bogus)
	assert.equal(peerOut.error.length, 1, 'unknown title rejected')
	await (await rns).rns.stop()
	await peerBooted.rns.stop()
})
