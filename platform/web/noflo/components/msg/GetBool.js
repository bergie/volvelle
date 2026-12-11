// SPDX-License-Identifier: EUPL-1.2
// msg/GetBool — extracts a boolean field from a MsgPack map record. Emits
// `missing` when the key is absent, `error` on a non-map record or a value
// of the wrong type.
// Platform component set, docs/components.md section 3.

// @ts-check
import { coerceMap } from '../../lib/bytes.js'
import { ERR_BAD_INPUT, errorEnvelope } from '../../lib/err.js'
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Extracts a boolean field from a MsgPack map',
		inPorts: {
			key: { datatype: 'string', control: true, default: '', description: 'Field name (latched)' },
			record: { datatype: 'all', description: 'MsgPack map record (decoded map or wire bytes)' },
		},
		outPorts: {
			value: { datatype: 'boolean', description: 'Extracted boolean' },
			missing: { datatype: 'boolean', description: 'True when the key is absent' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('key', 'record')) return
		const key = input.getData('key')
		const coerced = coerceMap(input.getData('record'), 'msg/GetBool')
		if (!coerced.ok) return output.sendDone({ error: coerced.error })
		if (!(key in coerced.value)) return output.sendDone({ missing: true })
		const value = coerced.value[key]
		if (typeof value !== 'boolean') {
			return output.sendDone({ error: errorEnvelope(ERR_BAD_INPUT, 'msg/GetBool', `field ${key} is not a boolean`) })
		}
		output.sendDone({ value })
	})

	return c
}
