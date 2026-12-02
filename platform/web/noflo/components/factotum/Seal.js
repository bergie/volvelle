// SPDX-License-Identifier: EUPL-1.2
// factotum/Seal — seals a canonical LXMF payload into a single-use paper
// message (ephemeral X25519 + the recipient's public key, Ed25519-signed)
// addressed to dest, via the host Factotum engine (docs/components.md §6.1,
// factotum-like.md §4.3). The sealed artifact is an upstream LXMF packet.

// @ts-check
import { errorFromException, ERR_BAD_INPUT } from '../../lib/err.js'
import { Component } from '../../lib/noflo.js'

/**
 * @param {{ factotum?: Promise<import('../../js/factotum.js').FactotumEngine> }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Seals a canonical LXMF payload as a paper message',
		forwardBrackets: { payload: [] },
		inPorts: {
			dest: { datatype: 'string', control: true, description: '32-hex destination hash of the recipient lxmf.delivery (latched)' },
			user: { datatype: 'string', control: true, default: 'user', description: 'Identity alias (v1: the host identity) (latched)' },
			payload: { datatype: 'buffer', description: 'Canonical LXMF payload bytes (msgpack [timestamp, title, content, fields])' },
		},
		outPorts: {
			sealed: { datatype: 'buffer', description: 'Sealed lxm:// ASCII bytes (format=uri)' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('payload')) return output.done()
		const payload = input.getData('payload')
		const run = async () => {
			if (!(payload instanceof Uint8Array) || payload.length === 0) {
				throw Object.assign(new Error('payload must be canonical LXMF payload bytes'), { code: ERR_BAD_INPUT })
			}
			const dest = input.getData('dest')
			if (typeof dest !== 'string' || !/^[0-9a-fA-F]{32}$/.test(dest)) {
				throw Object.assign(new Error('dest must be a 32-hex destination hash'), { code: ERR_BAD_INPUT })
			}
			if (!env.factotum) throw new Error('factotum/* component requires env.factotum (host booted without Factotum)')
			const engine = await env.factotum
			return { sealed: await engine.sealCanonical(payload, dest) }
		}
		return run()
			.then((result) => output.sendDone(result))
			.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'factotum/Seal') }))
	})

	return c
}
