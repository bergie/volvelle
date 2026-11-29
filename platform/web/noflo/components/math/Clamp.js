// SPDX-License-Identifier: EUPL-1.2
// math/Clamp — clamps value into [min, max].
// Platform component set, docs/components.md section 2.

// @ts-check
import { saturateInt32 } from '../../lib/int32.js'
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Clamps an integer into a range',
		inPorts: {
			min: { datatype: 'int', control: true, default: 0, description: 'Lower bound (latched)' },
			max: { datatype: 'int', control: true, default: 0, description: 'Upper bound (latched)' },
			value: { datatype: 'int', description: 'Value to clamp' },
		},
		outPorts: {
			out: { datatype: 'int', description: 'Clamped value' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('min', 'max', 'value')) return
		const min = input.getData('min')
		const max = input.getData('max')
		const value = input.getData('value')
		const lo = Math.min(min, max)
		const hi = Math.max(min, max)
		output.sendDone({ out: saturateInt32(Math.min(Math.max(value, lo), hi)) })
	})

	return c
}
