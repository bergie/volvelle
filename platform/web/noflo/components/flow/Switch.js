// SPDX-License-Identifier: EUPL-1.2
// flow/Switch — if/else router: sends `in` to `trueOut` when `select` is
// true, else to `falseOut`. Platform component set, docs/components.md section 2.

// @ts-check
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Routes packets to one of two outputs by a boolean select',
		forwardBrackets: { in: ['trueOut', 'falseOut'] },
		inPorts: {
			select: { datatype: 'boolean', control: true, default: false, description: 'Route selector (latched)' },
			in: { datatype: 'all', description: 'Packets to route' },
		},
		outPorts: {
			trueOut: { datatype: 'all', description: 'Packets when select is true' },
			falseOut: { datatype: 'all', description: 'Packets when select is false' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('in')) return
		const select = input.hasData('select') ? input.getData('select') === true : false
		const value = input.getData('in')
		if (select === true) output.sendDone({ trueOut: value })
		else output.sendDone({ falseOut: value })
	})

	return c
}
