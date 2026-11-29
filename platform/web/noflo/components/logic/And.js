// SPDX-License-Identifier: EUPL-1.2
// logic/And — emits a && b when `a` triggers, and re-evaluates when `b`
// changes after `a` has fired once.
// Platform component set, docs/components.md section 2.
//
// Note: `b` is configured via IIP per the spec table (latched), but on NoFlo
// hosts it also re-evaluates when wired from a component, per the spec's
// re-evaluation clause. MicroFlo keeps `b` as a static IIP.

// @ts-check
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Boolean AND of two inputs, re-evaluated when either changes',
		inPorts: {
			b: { datatype: 'boolean', default: false, description: 'Second operand (latched)' },
			a: { datatype: 'boolean', description: 'First operand (trigger)' },
		},
		outPorts: {
			out: { datatype: 'boolean', description: 'a && b' },
		},
	})

	/** @type {boolean} */
	let hasA = false
	/** @type {boolean} */
	let lastA = false
	/** @type {boolean} */
	let lastB = false

	c.process((input, output) => {
		/** @type {boolean[]} */
		const emits = []
		if (input.hasData('b')) {
			lastB = input.getData('b') === true
			if (hasA) emits.push(lastA && lastB)
		}
		if (input.hasData('a')) {
			const a = input.getData('a')
			lastA = a === true
			hasA = true
			emits.push(lastA && lastB)
		}
		if (emits.length === 0) return output.done()
		const sendAll = async () => {
			for (const value of emits) {
				await output.send({ out: value })
			}
			output.done()
		}
		sendAll().catch((err) => output.done(err))
	})

	return c
}
