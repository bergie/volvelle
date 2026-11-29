// SPDX-License-Identifier: EUPL-1.2
// flow/Latch — holds the latest value and emits it whenever `release` fires.
// Drops the release when no value has been latched yet.
// Platform component set, docs/components.md section 2.

// @ts-check
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Holds the latest value; emits it on release',
		inPorts: {
			value: { datatype: 'all', control: true, description: 'Value to hold (latched)' },
			release: { datatype: 'bang', description: 'Emit the held value' },
		},
		outPorts: {
			out: { datatype: 'all', description: 'Released value' },
		},
	})

	/** @type {unknown} */
	let held
	/** @type {boolean} */
	let hasHeld = false

	c.process((input, output) => {
		if (input.hasData('value')) {
			held = input.getData('value')
			hasHeld = true
		}
		if (input.hasData('release')) {
			input.getData('release')
			if (hasHeld) output.sendDone({ out: held })
			else output.done()
			return
		}
		output.done()
	})

	return c
}
