// SPDX-License-Identifier: EUPL-1.2
// flow/Once — emits the first `in` packet after start or `reset`, then
// blocks subsequent packets until reset fires again.
// Platform component set, docs/components.md section 2.

// @ts-check
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Passes only the first packet after start or reset',
		forwardBrackets: { in: ['out'] },
		inPorts: {
			reset: { datatype: 'bang', description: 'Re-arm the one-shot gate' },
			in: { datatype: 'all', description: 'Packets to gate' },
		},
		outPorts: {
			out: { datatype: 'all', description: 'Emitted once per arm' },
		},
	})

	/** @type {boolean} */
	let primed = true

	c.process((input, output) => {
		if (input.hasData('reset')) {
			input.getData('reset')
			primed = true
		}
		if (input.hasData('in')) {
			const value = input.getData('in')
			if (primed) {
				primed = false
				output.sendDone({ out: value })
				return
			}
		}
		output.done()
	})

	return c
}
