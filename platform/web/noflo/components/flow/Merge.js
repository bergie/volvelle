// SPDX-License-Identifier: EUPL-1.2
// flow/Merge — deterministic fan-in of up to 4 wires onto `out`. Every
// connected input forwards; packets keep their arrival order per input.
// Platform component set, docs/components.md section 2.

// @ts-check
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Merges up to four inputs onto one output',
		forwardBrackets: { in0: ['out'], in1: ['out'], in2: ['out'], in3: ['out'] },
		inPorts: {
			in0: { datatype: 'all', description: 'Input lane 0' },
			in1: { datatype: 'all', description: 'Input lane 1' },
			in2: { datatype: 'all', description: 'Input lane 2' },
			in3: { datatype: 'all', description: 'Input lane 3' },
		},
		outPorts: {
			out: { datatype: 'all', description: 'Merged output' },
		},
	})

	c.process((input, output) => {
		for (const port of ['in0', 'in1', 'in2', 'in3']) {
			if (!input.hasData(port)) continue
			output.send({ out: input.getData(port) })
		}
		output.done()
	})

	return c
}
