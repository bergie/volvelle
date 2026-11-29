// SPDX-License-Identifier: EUPL-1.2
// msg/PackList — accumulates up to `maxItems` MsgPack records into a MsgPack
// array and emits it on `flush` or when full. Flushing an empty accumulator
// emits an empty array.
// Platform component set, docs/components.md section 3.

// @ts-check
import { coerceMap } from '../../lib/bytes.js'
import { ERR_BAD_INPUT, errorEnvelope } from '../../lib/err.js'
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Accumulates records into a MsgPack array, emitted on flush or when full',
		inPorts: {
			maxItems: { datatype: 'int', control: true, description: 'Items per emitted list (latched, default 16)' },
			flush: { datatype: 'bang', description: 'Emit and clear the accumulator' },
			item: { datatype: 'all', description: 'MsgPack record to append' },
		},
		outPorts: {
			list: { datatype: 'array', description: 'MsgPack array of accumulated records' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	/** @type {unknown[]} */
	let items = []
	/** @type {number} */
	let limit = 16

	c.process((input, output) => {
		if (input.hasData('maxItems')) {
			const requested = input.getData('maxItems')
			if (typeof requested !== 'number' || requested < 1 || requested > 255) {
				return output.sendDone({ error: errorEnvelope(ERR_BAD_INPUT, 'msg/PackList', 'maxItems must be 1..255') })
			}
			limit = requested
		}
		if (input.hasData('item')) {
			const coerced = coerceMap(input.getData('item'), 'msg/PackList')
			if (!coerced.ok) return output.sendDone({ error: coerced.error })
			items.push(coerced.value)
		}
		const full = items.length >= limit
		if (input.hasData('flush') || full) {
			input.getData('flush')
			const sendAll = async () => {
				await output.send({ list: items })
				items = []
				output.done()
			}
			sendAll().catch((err) => output.done(err))
			return
		}
		output.done()
	})

	return c
}
