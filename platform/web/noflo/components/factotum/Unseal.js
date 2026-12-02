// SPDX-License-Identifier: EUPL-1.2
// factotum/Unseal — unseals an lxm:// URI or raw paper packet with the host
// identity via the Factotum engine, emitting the decrypted canonical payload
// and verified source hash (docs/components.md §6.1, factotum-like.md §4.3).

// @ts-check
import { errorFromException } from '../../lib/err.js'
import { Component } from '../../lib/noflo.js'

/**
 * @param {{ factotum?: Promise<import('../../js/factotum.js').FactotumEngine> }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Unseals an LXMF paper message with the host identity',
		forwardBrackets: { packet: [] },
		inPorts: {
			user: { datatype: 'string', control: true, default: 'user', description: 'Identity alias (v1: the host identity) (latched)' },
			packet: { datatype: 'buffer', description: 'lxm:// ASCII or raw paper packet bytes' },
		},
		outPorts: {
			payload: { datatype: 'buffer', description: 'Decrypted canonical LXMF payload bytes' },
			src: { datatype: 'string', description: '32-hex verified source hash' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('packet')) return output.done()
		const packet = input.getData('packet')
		const run = async () => {
			if (!(packet instanceof Uint8Array) || packet.length === 0) {
				throw new Error('packet must be lxm:// ASCII or raw paper bytes')
			}
			if (!env.factotum) throw new Error('factotum/* component requires env.factotum (host booted without Factotum)')
			const engine = await env.factotum
			const result = await engine.unsealCanonical(packet)
			return { payload: result.payload, src: result.src }
		}
		return run()
			.then((result) => output.sendDone(result))
			.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'factotum/Unseal') }))
	})

	return c
}
