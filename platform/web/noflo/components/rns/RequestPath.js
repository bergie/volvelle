// SPDX-License-Identifier: EUPL-1.2
// rns/RequestPath — checks whether a path to the destination is known;
// broadcasts a path request when missing (rate-limited by the cooldown
// latch) and emits `resolved` with the hop count once known
// (docs/components.md section 5).

// @ts-check
import { errorFromException } from '../../lib/err.js'
import { parseHex, hexFrom, resolveRns } from '../../lib/rns-env.js'
import { Component } from '../../lib/noflo.js'

/** Connectivity layer: 2 = identity heard (no path), 3 = path known. */
export const LAYER_HEARD = 2
export const LAYER_PATH = 3

/**
 * @param {{ rns?: Promise<{ rns: any, identity: any }> }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Resolves a path to a destination over RNS (side effects: path request broadcast)',
		forwardBrackets: { poll: [] },
		inPorts: {
			destination: { datatype: 'string', description: 'Destination hash, 32-hex' },
			cooldownSec: { datatype: 'int', control: true, default: 30, description: 'Minimum seconds between path requests (latched)' },
			probe: { datatype: 'bang', description: 'Request a path immediately, ignoring the cooldown' },
			poll: { datatype: 'bang', description: 'Check resolution state' },
		},
		outPorts: {
			hops: { datatype: 'byte', description: 'Hops of the known path' },
			resolved: { datatype: 'string', description: 'The resolved destination hash' },
			layer: { datatype: 'byte', description: '2 = identity heard, 3 = path known' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	/** @type {number} */
	let lastRequest = 0

	c.process((input, output) => {
		if (!input.hasData('destination')) return
		const destination = input.getData('destination')
		const hash = parseHex(destination)
		if (!hash || hash.length !== 16) {
			return output.sendDone({ error: errorFromException(new Error('destination must be a 32-hex identity hash'), 'rns/RequestPath') })
		}
		const cooldownSec = input.hasData('cooldownSec') ? input.getData('cooldownSec') : 30
		const probe = input.hasData('probe')

		const run = async () => {
			const { rns } = await resolveRns(env)
			const transport = rns.transport
			const hasPath = typeof transport.hasPath === 'function' ? transport.hasPath(hash) : false
			if (!hasPath) {
				const now = Math.trunc(Date.now() / 1000)
				const cooldown = typeof cooldownSec === 'number' ? cooldownSec : 30
				if (probe || now - lastRequest >= cooldown) {
					lastRequest = now
					await transport.requestPath(hash).catch(() => {})
				}
				// heard but no path yet: the identity may be known from announces
				const identity = typeof transport.recallIdentity === 'function'
					? await transport.recallIdentity(hash).catch(() => null)
					: null
				if (identity) {
					return { hops: 0, resolved: hexFrom(hash), layer: LAYER_HEARD }
				}
				return {}
			}
			const hops = typeof transport.recallPathHops === 'function'
				? /** @type {number} */ (transport.recallPathHops(hash) ?? 0)
				: 0
			return { hops, resolved: hexFrom(hash), layer: LAYER_PATH }
		}
		return run()
			.then((result) => output.sendDone(result))
			.catch((error) => output.done(errorFromException(/** @type {Error} */ (error), 'rns/RequestPath')))
	})

	return c
}
