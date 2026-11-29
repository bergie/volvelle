// SPDX-License-Identifier: EUPL-1.2
// flow/DropRepeat — emits `in` only when its value differs from the last
// emitted value. `reset` clears the memory so the next packet emits again.
// Platform component set, docs/components.md section 2.

// @ts-check
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Drops packets equal to the last emitted value',
		forwardBrackets: { in: ['out'] },
		inPorts: {
			reset: { datatype: 'bang', description: 'Clear the last-emitted memory' },
			in: { datatype: 'all', description: 'Bool, Int, Byte, or Str packets to deduplicate' },
		},
		outPorts: {
			out: { datatype: 'all', description: 'Packets that differ from the last emitted value' },
		},
	})

	/** @type {unknown} */
	let lastEmitted
	/** @type {boolean} */
	let hasEmitted = false

	c.process((input, output) => {
		if (input.hasData('reset')) {
			input.getData('reset')
			hasEmitted = false
		}
		if (input.hasData('in')) {
			const value = input.getData('in')
			if (!hasEmitted || !packetEquals(value, lastEmitted)) {
				hasEmitted = true
				lastEmitted = value
				output.sendDone({ out: value })
				return
			}
		}
		output.done()
	})

	return c
}

/**
 * Structural equality for the scalar packet types DropRepeat carries
 * (Bool, Int, Byte, Str).
 *
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
function packetEquals(a, b) {
	if (a === b) return true
	if (typeof a === 'number' && typeof b === 'number') {
		// Int/Byte comparisons: NaN never repeats
		return Number.isNaN(a) && Number.isNaN(b)
	}
	return false
}
