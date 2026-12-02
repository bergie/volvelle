// SPDX-License-Identifier: EUPL-1.2
// Node tests for dacar/Authorize: Dacar capability evaluation over the
// vendored @reticulum/dacar engine — local grant ingestion (host-issued),
// deny-by-default, store persistence across boots, revocation, and grant
// verification failures.

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'

import { MemoryFs } from '../noflo/lib/fs-port.js'
import { bootRns } from '../js/rns.js'
import { envLoader } from '../noflo/index.js'
import { runCase } from '../noflo/test/fbp-spec.mjs'
import { identityHash } from '../js/rns.js'
import { openDacarNode, saveDacarStore } from '../noflo/lib/dacar-env.js'
import { Operation, Action } from '../vendor/dacar/vendor/src/operation.js'
import { Tuple } from '../vendor/dacar/vendor/src/tuple.js'
import { NamespaceHasher } from '../vendor/dacar/vendor/src/namespace.js'
import { TransportCore } from '../vendor/rns/vendor/core/src/transport/transport.js'

TransportCore.STAMP_DESTINATIONS = false

/**
 * Mint a signed Dacar grant from the host identity.
 *
 * @param {{ identity: any, config: any, clock: any }} host
 * @param {{ nodeId: string, salt: Uint8Array, object: string, relation: string, granteeHash: Uint8Array, action?: number }} spec
 * @returns {Promise<Uint8Array>} the §5.3 operation payload
 */
async function mintGrant(host, spec) {
	const hasher = new NamespaceHasher(spec.salt)
	const tuple = await Tuple.fromPlaintext({
		objectId: spec.object,
		relation: spec.relation,
		grantee: spec.granteeHash,
		issuer: host.identity.identityHash,
		hasher,
	})
	const unsigned = new Operation({ tuple, action: spec.action ?? Action.GRANT, hlc: host.clock.now() })
	const signed = await unsigned.sign(host.identity)
	return signed.toPayload()
}

test('dacar/Authorize evaluates host-issued grants and denies by default', async () => {
	const fs = new MemoryFs()
	const peerFs = new MemoryFs()
	const rns = bootRns({ fs, gatewayUrl: null })
	const peer = await bootRns({ fs: peerFs, gatewayUrl: null })
	const env = { fs, rns, __envName: 'A' }
	const loader = envLoader(env)
	const authorize = loader('dacar/Authorize')

	// deny by default (no tuples yet)
	await runCase(authorize, {
		inputs: { request: { object: 'notes/index.md', relation: 'read', grantee: 'user' } },
		expect: { allowed: { equals: { result: 'deny', object: 'notes/index.md', relation: 'read', grantee: 'user' } }, denied: [] },
	}, 2000)

	// mint a grant for the peer from the host (the Root Trust Anchor)
	const { identity } = await rns
	const node = await openDacarNode(env, '.dacar/state')
	const payload = await mintGrant(
		{ identity, config: node.config, clock: node.clock },
		{ nodeId: 't', salt: node.config.primarySalt, object: 'default:notes/index.md', relation: 'read', granteeHash: peer.identity.identityHash },
	)
	await runCase(authorize, {
		inputs: { grant: payload },
		expect: { denied: [] },
	}, 2000)

	// the peer is now allowed
	await runCase(authorize, {
		inputs: { request: { object: 'notes/index.md', relation: 'read', grantee: identityHash(peer.identity) } },
		expect: { allowed: { equals: { result: 'allow', object: 'notes/index.md', relation: 'read', grantee: identityHash(peer.identity) } }, denied: [] },
	}, 2000)

	// the host itself was not granted
	await runCase(authorize, {
		inputs: { request: { object: 'notes/index.md', relation: 'write', grantee: 'user' } },
		expect: { allowed: { equals: { result: 'deny', object: 'notes/index.md', relation: 'write', grantee: 'user' } } },
	}, 2000)

	// utility namespaces isolate grants
	await runCase(authorize, {
		inputs: { utilityId: 'other', request: { object: 'notes/index.md', relation: 'read', grantee: identityHash(peer.identity) } },
		expect: { allowed: { equals: { result: 'deny', object: 'notes/index.md', relation: 'read', grantee: identityHash(peer.identity) } } },
	}, 2000)

	await (await rns).rns.stop()
	await peer.rns.stop()
})

test('dacar/Authorize persists grants across boots and honors revocation', async () => {
	const fs = new MemoryFs()
	const peerFs = new MemoryFs()
	const rns = bootRns({ fs, gatewayUrl: null })
	const peer = await bootRns({ fs: peerFs, gatewayUrl: null })
	const env = { fs, rns }
	const { identity } = await rns
	const peerHash = identityHash(peer.identity)

	// mint + ingest a grant
	const node = await openDacarNode(env, '.dacar/state')
	const payload = await mintGrant(
		{ identity, config: node.config, clock: node.clock },
		{ nodeId: 't', salt: node.config.primarySalt, object: 'default:spool/out/mail', relation: 'write', granteeHash: peer.identity.identityHash },
	)
	const loader = envLoader(env)
	await runCase(loader('dacar/Authorize'), { inputs: { grant: payload }, expect: { denied: [] } }, 2000)
	await runCase(loader('dacar/Authorize'), {
		inputs: { request: { object: 'spool/out/mail', relation: 'write', grantee: peerHash } },
		expect: { allowed: { equals: { result: 'allow', object: 'spool/out/mail', relation: 'write', grantee: peerHash } } },
	}, 2000)

	// a fresh node over the same store keeps the grant (snapshot restore)
	const env2 = { fs, rns }
	const loader2 = envLoader(env2)
	await runCase(loader2('dacar/Authorize'), {
		inputs: { request: { object: 'spool/out/mail', relation: 'write', grantee: peerHash } },
		expect: { allowed: { equals: { result: 'allow', object: 'spool/out/mail', relation: 'write', grantee: peerHash } } },
	}, 2000)

	// revoke; the fresh-booted state denies again
	const node2 = await openDacarNode(env2, '.dacar/state')
	const revoke = await mintGrant(
		{ identity, config: node2.config, clock: node2.clock },
		{ nodeId: 't2', salt: node2.config.primarySalt, object: 'default:spool/out/mail', relation: 'write', granteeHash: peer.identity.identityHash, action: Action.REVOKE },
	)
	await runCase(loader2('dacar/Authorize'), { inputs: { grant: revoke }, expect: { denied: [] } }, 2000)
	await runCase(loader2('dacar/Authorize'), {
		inputs: { request: { object: 'spool/out/mail', relation: 'write', grantee: peerHash } },
		expect: { allowed: { equals: { result: 'deny', object: 'spool/out/mail', relation: 'write', grantee: peerHash } } },
	}, 2000)

	await (await rns).rns.stop()
	await peer.rns.stop()
})

test('dacar/Authorize rejects foreign issuers and malformed requests', async () => {
	const fs = new MemoryFs()
	const rns = bootRns({ fs, gatewayUrl: null })
	const foreign = await bootRns({ fs: new MemoryFs(), gatewayUrl: null })
	const env = { fs, rns }
	const loader = envLoader(env)
	const authorize = loader('dacar/Authorize')

	// a grant signed by a non-anchor identity the host cannot resolve: denied
	const node = await openDacarNode(env, '.dacar/state')
	const foreignGrant = await mintGrant(
		{ identity: foreign.identity, config: node.config, clock: node.clock },
		{ nodeId: 'f', salt: node.config.primarySalt, object: 'default:notes/x.md', relation: 'read', granteeHash: foreign.identity.identityHash },
	)
	await runCase(authorize, {
		inputs: { grant: foreignGrant },
		expect: { denied: { envelope: { source: 'dacar/Authorize' } } },
	}, 2000)

	// malformed requests
	await runCase(authorize, {
		inputs: { request: { object: 'x' } },
		expect: { denied: { envelope: { code: 2, source: 'dacar/Authorize' } } },
	}, 2000)
	await runCase(authorize, {
		inputs: { request: { object: 'x', relation: 'read', grantee: 'zz' } },
		expect: { denied: { envelope: { code: 2, source: 'dacar/Authorize' } } },
	}, 2000)

	await (await rns).rns.stop()
	await foreign.rns.stop()
})
