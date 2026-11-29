// SPDX-License-Identifier: EUPL-1.2
// math/Sub — saturating 32-bit a - b.
// Platform component set, docs/components.md section 2.

// @ts-check
import { saturateInt32 } from '../../lib/int32.js'
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Saturating 32-bit subtraction',
		inPorts: {
			b: { datatype: 'int', control: true, default: 0, description: 'Subtrahend (latched)' },
			a: { datatype: 'int', description: 'Minuend (trigger)' },
		},
		outPorts: {
			out: { datatype: 'int', description: 'Saturating a - b' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('a')) return
		const a = input.getData('a')
		const b = input.hasData('b') ? input.getData('b') : 0
		output.sendDone({ out: saturateInt32(a - b) })
	})

	return c
}
