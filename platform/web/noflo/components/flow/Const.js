// SPDX-License-Identifier: EUPL-1.2
// flow/Const — emits its latched value whenever `trigger` fires.
// Platform component set, docs/components.md section 2.

// @ts-check
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Emits the latched value on every trigger',
		inPorts: {
			value: { datatype: 'all', control: true, description: 'Value to emit (Bool, Int, Byte, or Str)' },
			trigger: { datatype: 'bang', description: 'Fire the constant' },
		},
		outPorts: {
			out: { datatype: 'all', description: 'The latched value' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('value', 'trigger')) return
		input.getData('trigger')
		output.sendDone({ out: input.getData('value') })
	})

	return c
}
