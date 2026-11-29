// SPDX-License-Identifier: EUPL-1.2
// flow/ToBang — converts any arriving packet into a Bang pulse.
// Platform component set, docs/components.md section 2.

// @ts-check
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Converts any packet into a Bang pulse',
		inPorts: {
			in: { datatype: 'all', description: 'Any packet' },
		},
		outPorts: {
			out: { datatype: 'bang', description: 'Bang per arriving packet' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('in')) return
		input.getData('in')
		// Bangs carry no payload; null is the NoFlo-side representation
		output.sendDone({ out: null })
	})

	return c
}
