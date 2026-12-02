// SPDX-License-Identifier: EUPL-1.2
// Shared plumbing for the dacar/* components: one durable authorization node
// per storePath, memoized on the env. The store is a host-versioned JSON
// artifact (never a ROM-visible format): privacy salt, root trust anchors,
// the CRDT state snapshot, and the persisted HLC clock.

// @ts-check
import {
	Config,
	StateVector,
	Engine,
	Clock,
	IssuerKeyset,
} from '../../vendor/dacar/vendor/src/index.js'
import { toHex } from '../../vendor/rns/vendor/core/src/utils/encoding.js'
void 0

/** The store artifact version; bumps reseed the store rather than migrating. */
export const STORE_VERSION = 1

/**
 * The per-host Dacar node record.
 *
 * @typedef {Object} DacarNode
 * @property {Config} config root trust anchors, privacy salt
 * @property {StateVector} state the LWW-Element-Set CRDT state
 * @property {Engine} engine the evaluation engine over the state
 * @property {Clock} clock monotonic HLC clock, persisted with the store
 * @property {string} storePath
 */

/**
 * The durable store artifact.
 *
 * @param {import('./fs-port.js').FsPort} fs
 * @param {string} storePath
 * @returns {{ salt: Uint8Array, anchors: string[], state: Uint8Array | null, clock: { lastMs: number, logical: number } | null } | null}
 */
function readStore(fs, storePath) {
	const bytes = fs.read(storePath)
	if (!bytes || bytes.length === 0) return null
	try {
		const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
		if (parsed.version !== STORE_VERSION) return null
		return {
			salt: Uint8Array.from(atob(parsed.salt), (c) => c.charCodeAt(0)),
			anchors: parsed.anchors ?? [],
			state: parsed.state ? Uint8Array.from(atob(parsed.state), (c) => c.charCodeAt(0)) : null,
			clock: parsed.clock ?? null,
		}
	} catch {
		return null
	}
}

/**
 * Persist the node's store.
 *
 * @param {import('./fs-port.js').FsPort} fs
 * @param {DacarNode} node
 * @returns {void}
 */
export function saveDacarStore(fs, node) {
	const b64 = (bytes) => btoa([...bytes].map((b) => String.fromCharCode(b)).join(''))
	const payload = {
		version: STORE_VERSION,
		salt: b64(node.config.primarySalt),
		anchors: [...node.config.rootTrustAnchors],
		state: b64(node.state.toPayload()),
		clock: node.clock.snapshot(),
	}
	fs.write(node.storePath, new TextEncoder().encode(JSON.stringify(payload)))
}

/**
 * Open (or bootstrap) the Dacar node for a storePath. The host identity is
 * the Root Trust Anchor (utility.md §10: `admin` on `<utility-id>:*`), so a
 * fresh store anchors on the host RNS identity when one is available.
 *
 * @param {Record<string, any>} env
 * @param {string} storePath
 * @returns {Promise<DacarNode>}
 */
export async function openDacarNode(env, storePath) {
	const existing = env.dacarNodes?.get(storePath)
	if (existing) return existing
	if (!env.fs) throw new Error('dacar/* components require env.fs (the host filesystem port)')

	const stored = readStore(env.fs, storePath)
	let /** @type {any} */ identity = null
	if (env.rns) {
		const booted = await env.rns
		identity = booted.identity
	}
	/** @type {Uint8Array[]} */
	const anchors = []
	if (stored?.anchors.length) {
		for (const hex of stored.anchors) anchors.push(Uint8Array.from(hex.match(/../g).map((h) => Number.parseInt(h, 16))))
	} else if (identity) {
		anchors.push(identity.identityHash)
	} else {
		throw new Error(`no Dacar store at ${storePath} and no host identity to anchor on`)
	}

	const config = new Config({ rootTrustAnchors: anchors, primarySalt: stored?.salt ?? crypto.getRandomValues(new Uint8Array(32)) })
	const state = stored?.state
		? StateVector.fromPayload(stored.state, { trusted: true })
		: new StateVector()
	const clock = new Clock()
	if (stored?.clock) clock.restore(stored.clock)
	const engine = new Engine(config, state)

	/** @type {DacarNode} */
	const node = { config, state, engine, clock, storePath }
	if (!env.dacarNodes) env.dacarNodes = new Map()
	env.dacarNodes.set(storePath, node)
	if (!stored) saveDacarStore(env.fs, node)
	return node
}

/**
 * The grantee hash for a request value: a 32-hex identity hash, or 'user'
 * resolving to the host identity.
 *
 * @param {DacarNode} node
 * @param {string} value
 * @param {any} identity
 * @returns {Uint8Array | null}
 */
export function resolveGrantee(node, value, identity) {
	if (value === 'user') return identity ? identity.identityHash : null
	if (typeof value !== 'string' || !/^[0-9a-fA-F]{32}$/.test(value)) return null
	return Uint8Array.from(value.match(/../g).map((h) => Number.parseInt(h, 16)))
}

/**
 * The namespaced object id: requests and grants are evaluated in the
 * `<utilityId>:<object>` namespace so grants never cross utility domains.
 *
 * @param {string} utilityId
 * @param {string} object
 * @returns {string}
 */
export function namespacedObject(utilityId, object) {
	return `${utilityId}:${object}`
}

/**
 * A KeyResolver over the host identity plus RNS-learned identities: issuer
 * hash → IssuerKeyset, or null when unknown.
 *
 * @param {Record<string, any>} env
 * @returns {(issuerHash: Uint8Array) => Promise<import('../../vendor/dacar/vendor/src/verifier.js').IssuerKeyset | null>}
 */
export function keyResolver(env) {
	return async (issuerHash) => {
		const hex = toHex(issuerHash)
		if (env.rns) {
			const { rns, identity } = await env.rns
			if (identity && toHex(identity.identityHash) === hex) {
				return new IssuerKeyset([await identity.getPublicKey()])
			}
			const learned = await rns.transport.recallIdentity(issuerHash, true).catch(() => null)
			if (learned) return new IssuerKeyset([await learned.getPublicKey()])
			return null
		}
		return null
	}
}
