// SPDX-License-Identifier: EUPL-1.2
// rns/Announce — emits Reticulum announces for the host destination: on
// `trigger`, or on `tick` when the jittered interval has elapsed
// (docs/components.md section 5).

// @ts-check
import { errorFromException } from '../../lib/err.js'
import { resolveRns, hostDestination, DEFAULT_ASPECT } from '../../lib/rns-env.js'
import { Component } from '../../lib/noflo.js'

export { DEFAULT_ASPECT } from '../../lib/rns-env.js'

/**
 * @param {{ rns?: Promise<{ rns: any, identity: any }> }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Announces the host destination over RNS (side effects: network announce)',
		inPorts: {
			aspect: { datatype: 'string', control: true, default: DEFAULT_ASPECT, description: 'Destination aspect (latched)' },
			nodeName: { datatype: 'string', control: true, default: '', description: 'Human-readable node name in the announce app data (latched)' },
			interval: { datatype: 'int', control: true, description: 'Seconds between jittered announces (latched)' },
			trigger: { datatype: 'bang', description: 'Announce immediately' },
			tick: { datatype: 'int', description: 'Unix seconds from clock/Tick; announces when the interval elapsed' },
		},
		outPorts: {
			announced: { datatype: 'int', description: 'Unix seconds of the last announce' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	/** @type {string} */
	let destinationAspect = ''
	/** @type {number} */
	let lastAnnounced = 0

	c.process((input, output) => {
		const announce = async () => {
			await resolveRns(env)
			const aspect = input.hasData('aspect') ? input.getData('aspect') : DEFAULT_ASPECT
			const nodeName = input.hasData('nodeName') ? input.getData('nodeName') : ''
			if (destinationAspect !== aspect) destinationAspect = aspect
			const destination = await hostDestination(env, aspect)
			if (nodeName) destination.appData = new TextEncoder().encode(nodeName)
			await destination.announce()
			lastAnnounced = Math.trunc(Date.now() / 1000)
			return { announced: lastAnnounced }
		}
		const fail = (/** @type {Error} */ error) => ({ error: errorFromException(error, 'rns/Announce') })

		if (input.hasData('trigger')) {
			input.getData('trigger')
			return announce().catch(fail)
		}
		if (input.hasData('tick')) {
			const now = input.getData('tick')
			const interval = input.hasData('interval') ? input.getData('interval') : 0
			if (typeof interval !== 'number' || interval <= 0 || typeof now !== 'number') {
				return output.done()
			}
			// jittered interval: ±10% around the configured period
			const period = interval * (0.9 + Math.random() * 0.2)
			if (now - lastAnnounced < period) return output.done()
			return announce().catch(fail)
		}
		output.done()
	})

	return c
}
