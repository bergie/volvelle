// SPDX-License-Identifier: EUPL-1.2
// math/InRange — inclusive bounds check (min <= value && value <= max).
// Platform component set, docs/components.md section 2.

// @ts-check
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Inclusive range check on an integer',
		forwardBrackets: { value: ['inside', 'outside'] },
		inPorts: {
			min: { datatype: 'int', control: true, default: 0, description: 'Lower inclusive bound (latched)' },
			max: { datatype: 'int', control: true, default: 0, description: 'Upper inclusive bound (latched)' },
			value: { datatype: 'int', description: 'Value to check' },
		},
		outPorts: {
			inside: { datatype: 'boolean', description: 'min <= value <= max' },
			outside: { datatype: 'boolean', description: 'value outside the range' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('min', 'max', 'value')) return
		const min = input.getData('min')
		const max = input.getData('max')
		const value = input.getData('value')
		const inside = value >= min && value <= max
		output.sendDone({ inside, outside: !inside })
	})

	return c
}
