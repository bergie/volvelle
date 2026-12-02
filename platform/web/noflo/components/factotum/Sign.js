// SPDX-License-Identifier: EUPL-1.2
// factotum/Sign — signs a SHA-256 digest with the user's Ed25519 key via the
// host Factotum engine in memory (D20, A41); private keys never leave the
// keystore (docs/components.md §6.1, factotum-like.md §4.1).

// @ts-check
import { errorFromException, ERR_BAD_INPUT } from '../../lib/err.js'
import { Component } from '../../lib/noflo.js'

/**
 * @param {{ factotum?: Promise<import('../../js/factotum.js').FactotumEngine> }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Signs a SHA-256 digest with the host Factotum engine',
		forwardBrackets: { digest: [] },
		inPorts: {
			user: { datatype: 'string', control: true, default: 'user', description: 'Identity alias (v1: the host identity) (latched)' },
			scope: { datatype: 'string', control: true, default: '', description: 'Optional scope tag for the policy engine (latched)' },
			digest: { datatype: 'buffer', description: 'Exact 32-byte SHA-256 digest' },
		},
		outPorts: {
			sig: { datatype: 'buffer', description: '64-byte raw Ed25519 signature' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('digest')) return output.done()
		const digest = input.getData('digest')
		const run = async () => {
			if (!(digest instanceof Uint8Array) || digest.length !== 32) {
				throw Object.assign(new Error('digest must be an exact 32-byte SHA-256 digest'), { code: ERR_BAD_INPUT })
			}
			if (!env.factotum) throw new Error('factotum/* component requires env.factotum (host booted without Factotum)')
			const engine = await env.factotum
			return { sig: await engine.signDigest(digest) }
		}
		return run()
			.then((result) => output.sendDone(result))
			.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'factotum/Sign') }))
	})

	return c
}
