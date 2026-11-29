// SPDX-License-Identifier: EUPL-1.2
// logic/Xor — emits a != b when `a` triggers.
// Platform component set, docs/components.md section 2.

// @ts-check
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Boolean XOR of two inputs',
		inPorts: {
			b: { datatype: 'boolean', control: true, default: false, description: 'Second operand (latched)' },
			a: { datatype: 'boolean', description: 'First operand (trigger)' },
		},
		outPorts: {
			out: { datatype: 'boolean', description: 'a != b' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('a')) return
		const a = input.getData('a') === true
		const b = input.hasData('b') ? input.getData('b') === true : false
		output.sendDone({ out: a !== b })
	})

	return c
}
