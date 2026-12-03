// SPDX-License-Identifier: EUPL-1.2
// Shared plumbing for the rrcp/Enqueue, Drain, and Receive components: one
// durable spool per spoolDir, plus the Dacar-backed cap authority and
// receive-side policy, memoized on the env (docs/components.md §6, RRCP
// SPEC.md §2–§5 via the vendored @reticulum/rrcp engine).

// @ts-check
// The RRCP spool imports its node:fs adapter at module load, which cannot
// load in the browser — so the spool (and the auth module, which pulls Dacar)
// are imported lazily on first use.
import { adaptFsPort } from './rrcp-fs.js'

/** @returns {Promise<typeof import('../../vendor/rrcp/vendor/rrcp/src/spool.js')>} */
export async function rrcpModules() {
	return await import('../../vendor/rrcp/vendor/rrcp/src/spool.js')
}

/** @returns {Promise<typeof import('../../vendor/rrcp/vendor/rrcp/src/auth.js')>} */
export async function rrcpAuth() {
	return await import('../../vendor/rrcp/vendor/rrcp/src/auth.js')
}

/**
 * The memoized Spool for a spoolDir over the env's fs port.
 *
 * @param {{ fs?: import('./fs-port.js').FsPort, rrcpSpools?: Map<string, Spool> }} env
 * @param {string} spoolDir
 * @returns {Spool}
 */
export async function rrcpSpool(env, spoolDir) {
	if (!env.rrcpSpools) env.rrcpSpools = new Map()
	const existing = env.rrcpSpools.get(spoolDir)
	if (existing) return existing
	if (!env.fs) throw new Error('rrcp/* components require env.fs (the host filesystem port)')
	const { Spool } = await rrcpModules()
	const spool = new Spool(spoolDir, adaptFsPort(env.fs))
	env.rrcpSpools.set(spoolDir, spool)
	return spool
}

/**
 * The cap authority for a spool and share: the host identity is the share
 * owner (utility.md §10); the privacy salt is per-spool (persisted under
 * `<spoolDir>/state/cap-salt` so minted tokens stay hash-stable across
 * boots), the Dacar object per share (`rrcp:sync:<share>`).
 *
 * @param {{ fs?: import('./fs-port.js').FsPort, rns?: Promise<{ rns: any, identity: any }>, rrcpAuthorities?: Map<string, any> }} env
 * @param {string} spoolDir
 * @param {string} [share]
 * @returns {Promise<ShareAuthority>}
 */
export async function rrcpAuthority(env, spoolDir, share = 'default') {
	if (!env.rrcpAuthorities) env.rrcpAuthorities = new Map()
	const memoKey = `${spoolDir}/${share}`
	const existing = env.rrcpAuthorities.get(memoKey)
	if (existing) return existing
	if (!env.rns) throw new Error('rrcp/* components require env.rns (the host identity mints the caps)')
	const { identity } = await env.rns
	const { ShareAuthority } = await rrcpAuth()
	/** @type {Uint8Array | null} */
	let salt = env.fs ? env.fs.read(`${spoolDir}/state/cap-salt`) : null
	if (!salt || salt.length !== 32) {
		salt = crypto.getRandomValues(new Uint8Array(32))
		if (env.fs) env.fs.write(`${spoolDir}/state/cap-salt`, salt)
	}
	const authority = new ShareAuthority(share, identity, salt)
	env.rrcpAuthorities.set(memoKey, authority)
	return authority
}

/**
 * The receive-side policy for a spool: the share owner anchors
 * authorization (RRCP SPEC.md §5). The anchor set is out-of-band
 * configuration: `<spoolDir>/state/anchors` holds one 32-hex identity hash
 * per line; absent, the local identity anchors alone (the single-node
 * default). The keyring resolves issuer keys through the local identity and
 * the RNS transport's learned identities.
 *
 * @param {{ fs?: import('./fs-port.js').FsPort, rns?: Promise<{ rns: any, identity: any }>, rrcpPolicies?: Map<string, any>, rrcpAuthorities?: Map<string, any> }} env
 * @param {string} spoolDir
 * @returns {Promise<SharePolicy>}
 */
export async function rrcpPolicy(env, spoolDir) {
	if (!env.rrcpPolicies) env.rrcpPolicies = new Map()
	const existing = env.rrcpPolicies.get(spoolDir)
	if (existing) return existing
	if (!env.rns) throw new Error('rrcp/* components require env.rns (the host identity anchors the policy)')
	const { rns, identity } = await env.rns
	const toHex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
	const localHex = toHex(identity.identityHash)
	const anchorsFile = env.fs ? env.fs.read(`${spoolDir}/state/anchors`) : null
	let ownerHex = localHex
	if (anchorsFile) {
		const first = new TextDecoder().decode(anchorsFile).split('\n').map((line) => line.trim()).find((line) => /^[0-9a-f]{32}$/.test(line))
		if (first) ownerHex = first
	}
	const { SharePolicy } = await rrcpAuth()
	const authority = await rrcpAuthority(env, spoolDir)
	const policy = new SharePolicy(Uint8Array.from(ownerHex.match(/../g).map((h) => Number.parseInt(h, 16))), authority.salt, null)
	// issuer keys resolve through the local identity and the RNS transport's
	// learned identities — never from attacker-supplied packet data
	policy.keyring = async (issuerHash) => {
		const hex = toHex(issuerHash)
		if (hex === localHex) {
			const { IssuerKeyset } = await import('../../vendor/dacar/vendor/src/verifier.js')
			return new IssuerKeyset([await identity.getPublicKey()])
		}
		const learned = await rns.transport.recallIdentity(issuerHash, true).catch(() => null)
		if (learned) {
			const { IssuerKeyset } = await import('../../vendor/dacar/vendor/src/verifier.js')
			return new IssuerKeyset([await learned.getPublicKey()])
		}
		return null
	}
	env.rrcpPolicies.set(spoolDir, policy)
	return policy
}

/**
 * Map the component-grade Int (0..3) onto the RRCP standard grade letters
 * (`0` flash, `A` priority, `G` normal, `W` bulk — SPEC.md §2.2).
 *
 * @param {number} grade
 * @returns {string}
 */
export function gradeLetter(grade) {
	return ['0', 'A', 'G', 'W'][/** @type {number} */ (grade)] ?? 'G'
}
