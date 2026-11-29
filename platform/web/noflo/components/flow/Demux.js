// SPDX-License-Identifier: EUPL-1.2
// flow/Demux — routes `in` to `out<index>` (0..3); drops when index > 3.
// Platform component set, docs/components.md section 2.

// @ts-check
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Routes packets to one of four outputs by byte index',
		forwardBrackets: { in: ['out0', 'out1', 'out2', 'out3'] },
		inPorts: {
			index: { datatype: 'int', control: true, default: 0, description: 'Target output 0..3 (latched)' },
			in: { datatype: 'all', description: 'Packets to route' },
		},
		outPorts: {
			out0: { datatype: 'all', description: 'Packets routed to index 0' },
			out1: { datatype: 'all', description: 'Packets routed to index 1' },
			out2: { datatype: 'all', description: 'Packets routed to index 2' },
			out3: { datatype: 'all', description: 'Packets routed to index 3' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('in')) return
		const index = input.hasData('index') ? input.getData('index') : 0
		const value = input.getData('in')
		if (typeof index !== 'number' || index < 0 || index > 3) return output.done()
		/** @type {Record<string, unknown>} */
		const routes = {}
		routes[`out${index}`] = value
		output.sendDone(routes)
	})

	return c
}
