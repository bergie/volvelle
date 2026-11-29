// SPDX-License-Identifier: EUPL-1.2
// flow/Split — clones `in` sequentially to all connected out0..out3 ports.
// Unconnected legs vanish silently (consumer opted out).
// Platform component set, docs/components.md section 2.

// @ts-check
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Sends each input packet to all connected outputs',
		forwardBrackets: { in: ['out0', 'out1', 'out2', 'out3'] },
		inPorts: {
			in: { datatype: 'all', description: 'Packets to broadcast' },
		},
		outPorts: {
			out0: { datatype: 'all', description: 'Broadcast leg 0' },
			out1: { datatype: 'all', description: 'Broadcast leg 1' },
			out2: { datatype: 'all', description: 'Broadcast leg 2' },
			out3: { datatype: 'all', description: 'Broadcast leg 3' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('in')) return
		const value = input.getData('in')
		// fan-out legs share the decoded payload reference; single IP per
		// leg is fire-and-forget safe, multi-IP fan-out awaits admission
		output.sendDone({ out0: value, out1: value, out2: value, out3: value })
	})

	return c
}
