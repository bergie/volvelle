// SPDX-License-Identifier: EUPL-1.2
// logic/Not — boolean inversion (!in).
// Platform component set, docs/components.md section 2.

// @ts-check
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Inverts a boolean packet',
		inPorts: {
			in: { datatype: 'boolean', description: 'Boolean input' },
		},
		outPorts: {
			out: { datatype: 'boolean', description: 'Inverted boolean' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('in')) return
		const value = input.getData('in')
		output.sendDone({ out: typeof value === 'boolean' ? !value : false })
	})

	return c
}
