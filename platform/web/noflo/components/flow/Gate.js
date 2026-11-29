// SPDX-License-Identifier: EUPL-1.2
// flow/Gate — forwards `in` to `out` only when `open` is true; drops otherwise.
// Platform component set, docs/components.md section 2.

// @ts-check
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Forwards packets only when the gate is open',
		inPorts: {
			open: { datatype: 'boolean', control: true, default: false, description: 'Gate state (latched)' },
			in: { datatype: 'all', description: 'Packets to gate' },
		},
		outPorts: {
			out: { datatype: 'all', description: 'Forwarded packets when open' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('in')) return
		const open = input.hasData('open') ? input.getData('open') === true : false
		const value = input.getData('in')
		if (open === true) output.sendDone({ out: value })
		else output.done()
	})

	return c
}
