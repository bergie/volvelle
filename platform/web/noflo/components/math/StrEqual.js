// SPDX-License-Identifier: EUPL-1.2
// math/StrEqual — exact string equality check; emits match plus the
// convenience yes/no routing booleans (each emits true when its branch fires).
// Platform component set, docs/components.md section 2.

// @ts-check
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Exact string equality check',
		forwardBrackets: { value: ['match', 'yes', 'no'] },
		inPorts: {
			expected: { datatype: 'string', control: true, default: '', description: 'Expected string (latched)' },
			value: { datatype: 'string', description: 'String to compare' },
		},
		outPorts: {
			match: { datatype: 'boolean', description: 'value == expected' },
			yes: { datatype: 'boolean', description: 'True when equal' },
			no: { datatype: 'boolean', description: 'True when different' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('expected', 'value')) return
		const expected = input.getData('expected')
		const value = input.getData('value')
		const equal = value === expected
		if (equal) {
			output.sendDone({ match: true, yes: true })
		} else {
			output.sendDone({ match: false, no: true })
		}
	})

	return c
}
