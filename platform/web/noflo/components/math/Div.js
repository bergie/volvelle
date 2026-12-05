// SPDX-License-Identifier: EUPL-1.2
// math/Div — saturating 32-bit truncating integer division a / b; b == 0 is
// an error envelope with code 2 (ERR_BAD_INPUT).
// Platform component set, docs/components.md section 2.

// @ts-check
import { errorFromException } from '../../lib/err.js'
import { saturateInt32 } from '../../lib/int32.js'
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Saturating 32-bit truncating integer division',
		inPorts: {
			b: { datatype: 'int', control: true, default: 1, description: 'Divisor (latched); zero is an error' },
			a: { datatype: 'int', description: 'Dividend (trigger)' },
		},
		outPorts: {
			out: { datatype: 'int', description: 'Saturating a / b truncated toward zero' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('a')) return
		const a = input.getData('a')
		const b = input.hasData('b') ? input.getData('b') : 1
		if (b === 0) {
			output.sendDone({ error: errorFromException(new Error('division by zero'), 'math/Div', 2) })
			return
		}
		output.sendDone({ out: saturateInt32(Math.trunc(a / b)) })
	})

	return c
}
