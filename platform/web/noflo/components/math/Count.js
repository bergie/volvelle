// SPDX-License-Identifier: EUPL-1.2
// math/Count — increments a counter by `step` on `inc`, resets to 0 on
// `reset`. Saturating at the 32-bit bounds.
// Platform component set, docs/components.md section 2.

// @ts-check
import { saturateInt32 } from '../../lib/int32.js'
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Counting accumulator with reset',
		inPorts: {
			reset: { datatype: 'bang', description: 'Reset the counter to 0' },
			step: { datatype: 'int', control: true, default: 1, description: 'Increment per inc (latched)' },
			inc: { datatype: 'bang', description: 'Add one step to the counter' },
		},
		outPorts: {
			count: { datatype: 'int', description: 'Current counter value' },
		},
	})

	let count = 0

	c.process((input, output) => {
		if (input.hasData('reset')) {
			input.getData('reset')
			count = 0
			output.sendDone({ count })
			return
		}
		if (input.hasData('inc')) {
			input.getData('inc')
			const step = input.hasData('step') ? input.getData('step') : 1
			count = saturateInt32(count + step)
			output.sendDone({ count })
			return
		}
		output.done()
	})

	return c
}
