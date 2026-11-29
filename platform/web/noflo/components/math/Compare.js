// SPDX-License-Identifier: EUPL-1.2
// math/Compare — threshold comparison on signed Int: emits value < threshold
// on `below`, value == threshold on `equal`, value > threshold on `above`.
// Platform component set, docs/components.md section 2.

// @ts-check
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Compares a value against a threshold',
		forwardBrackets: { value: ['below', 'equal', 'above'] },
		inPorts: {
			threshold: { datatype: 'int', control: true, default: 0, description: 'Comparison threshold (latched)' },
			value: { datatype: 'int', description: 'Value to compare' },
		},
		outPorts: {
			below: { datatype: 'boolean', description: 'value < threshold' },
			equal: { datatype: 'boolean', description: 'value == threshold' },
			above: { datatype: 'boolean', description: 'value > threshold' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('value')) return
		const threshold = input.hasData('threshold') ? input.getData('threshold') : 0
		const value = input.getData('value')
		const below = value < threshold
		const equal = value === threshold
		const above = value > threshold
		output.sendDone({ below, equal, above })
	})

	return c
}
