// SPDX-License-Identifier: EUPL-1.2
// math/StrEqual — exact string equality check; emits match plus Bang
// conveniences yes/no for direct routing of command names or status labels.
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
			yes: { datatype: 'bang', description: 'Bang when equal' },
			no: { datatype: 'bang', description: 'Bang when different' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('expected', 'value')) return
		const expected = input.getData('expected')
		const value = input.getData('value')
		const equal = value === expected
		if (equal) {
			output.sendDone({ match: true, yes: null })
		} else {
			output.sendDone({ match: false, no: null })
		}
	})

	return c
}
