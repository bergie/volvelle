// SPDX-License-Identifier: EUPL-1.2
// factotum/Attenuate — derives a narrower Dacar capability token from the
// launcher-bound capability via the host Factotum engine
// (docs/components.md §6.1, factotum-like.md §4.2, utility.md §10). The
// token is a signed Dacar GRANT operation (§5.3) for the audience over the
// narrowed scope, issued by the host identity. Deviation: Dacar's LWW tuples
// carry no expiry, so `expires` is advisory in v1 (recorded in the work doc).

// @ts-check
import { errorFromException, ERR_BAD_INPUT } from '../../lib/err.js'
import { Component } from '../../lib/noflo.js'

/**
 * @param {{ factotum?: Promise<import('../../js/factotum.js').FactotumEngine>, dacarNodes?: any, fs?: import('../../lib/fs-port.js').FsPort }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Derives a narrower Dacar capability token (host keystore access)',
		forwardBrackets: { attenuate: [] },
		inPorts: {
			cap: { datatype: 'buffer', control: true, description: 'Parent capability token payload; optional (latched)' },
			scope: { datatype: 'string', control: true, description: 'Narrowed object scope (latched)' },
			expires: { datatype: 'int', control: true, description: 'Advisory expiry in v1 — Dacar tuples carry no TTL (latched)' },
			audience: { datatype: 'string', control: true, description: '32-hex identity hash of the grantee (latched)' },
			attenuate: { datatype: 'bang', description: 'Mint the attenuated token' },
		},
		outPorts: {
			token: { datatype: 'buffer', description: 'Raw binary (MsgPack) attenuated Dacar capability token' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('attenuate')) return output.done()
		input.getData('attenuate')
		const run = async () => {
			if (!env.factotum) throw new Error('factotum/* component requires env.factotum (host booted without Factotum)')
			const engine = await env.factotum
			const audience = input.getData('audience')
			const scope = input.getData('scope')
			if (typeof audience !== 'string' || !/^[0-9a-fA-F]{32}$/.test(audience)) {
				throw Object.assign(new Error('audience must be a 32-hex identity hash'), { code: ERR_BAD_INPUT })
			}
			if (typeof scope !== 'string' || scope.length === 0) {
				throw Object.assign(new Error('scope must be a non-empty object scope'), { code: ERR_BAD_INPUT })
			}
			const cap = input.hasData('cap') ? input.getData('cap') : null
			// the dacar node provides the namespace salt + clock the token needs
			const { openDacarNode, recordOutboxOp } = await import('../../lib/dacar-env.js')
			const node = await openDacarNode(env, '.dacar/state')
			const token = await engine.attenuate({ scope, audience, cap: cap instanceof Uint8Array ? cap : null }, node)
			// the minted grant joins the store: local state learns it, and the
			// outbox ledger holds it for dacar/SyncDelta's grant sync
			const { Operation } = await import('../../../vendor/dacar/vendor/src/operation.js')
			await recordOutboxOp(env, node, Operation.fromPayload(token.payload))
			return { token: token.payload }
		}
		return run()
			.then((result) => output.sendDone(result))
			.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'factotum/Attenuate') }))
	})

	return c
}
