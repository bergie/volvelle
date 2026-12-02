// SPDX-License-Identifier: EUPL-1.2
// factotum/Verify — verifies an Ed25519 signature against a public key via
// the host Factotum engine (docs/components.md §6.1, factotum-like.md §4.1).

// @ts-check
import { errorFromException, ERR_BAD_INPUT } from '../../lib/err.js'
import { Component } from '../../lib/noflo.js'

/**
 * @param {{ factotum?: Promise<import('../../js/factotum.js').FactotumEngine> }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Verifies an Ed25519 signature via the host Factotum engine',
		forwardBrackets: { signed: [] },
		inPorts: {
			pub: { datatype: 'string', control: true, description: '64-hex public key (latched)' },
			signed: { datatype: 'buffer', description: '64-byte signature followed by the 32-byte digest' },
		},
		outPorts: {
			valid: { datatype: 'boolean', description: 'True when the signature verifies' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('signed')) return output.done()
		const signed = input.getData('signed')
		const run = async () => {
			if (!(signed instanceof Uint8Array) || signed.length !== 64 + 32) {
				throw Object.assign(new Error('signed must be a 64-byte signature followed by the 32-byte digest'), { code: ERR_BAD_INPUT })
			}
			if (!env.factotum) throw new Error('factotum/* component requires env.factotum (host booted without Factotum)')
			const engine = await env.factotum
			const pub = input.getData('pub')
			if (typeof pub !== 'string' || pub.length !== 128) {
				throw Object.assign(new Error('pub must be a 64-hex public key'), { code: ERR_BAD_INPUT })
			}
			return { valid: await engine.verifyDigest(pub, signed) }
		}
		return run()
			.then((result) => output.sendDone(result))
			.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'factotum/Verify') }))
	})

	return c
}
