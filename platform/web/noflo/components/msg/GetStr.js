// SPDX-License-Identifier: EUPL-1.2
// msg/GetStr — extracts a UTF-8 string field from a MsgPack map record,
// truncated safely to 64 bytes when longer. Emits `missing` when the key is
// absent, `error` on a non-map record or a value of the wrong type.
// Platform component set, docs/components.md section 3.

// @ts-check
import { coerceMap, truncateUtf8 } from '../../lib/bytes.js'
import { ERR_BAD_INPUT, errorEnvelope } from '../../lib/err.js'
import { Component } from '../../lib/noflo.js'

export const STR_FIELD_MAX_BYTES = 64

export function getComponent() {
	const c = new Component({
		description: 'Extracts a string field from a MsgPack map (truncated to 64 bytes)',
		inPorts: {
			key: { datatype: 'string', control: true, default: '', description: 'Field name (latched)' },
			record: { datatype: 'all', description: 'MsgPack map record (decoded map or wire bytes)' },
		},
		outPorts: {
			value: { datatype: 'string', description: 'Extracted string, max 64 bytes' },
			missing: { datatype: 'boolean', description: 'True when the key is absent' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('key', 'record')) return
		const key = input.getData('key')
		const coerced = coerceMap(input.getData('record'), 'msg/GetStr')
		if (!coerced.ok) return output.sendDone({ error: coerced.error })
		if (!(key in coerced.value)) return output.sendDone({ missing: true })
		const value = coerced.value[key]
		if (typeof value !== 'string') {
			return output.sendDone({ error: errorEnvelope(ERR_BAD_INPUT, 'msg/GetStr', `field ${key} is not a string`) })
		}
		output.sendDone({ value: truncateUtf8(value, STR_FIELD_MAX_BYTES) })
	})

	return c
}
