// SPDX-License-Identifier: EUPL-1.2
// msg/SetField — sets or replaces a key in a MsgPack map record and emits
// the updated map. Records are capped at 512 bytes of encoded MsgPack.
// Platform component set, docs/components.md section 3.

// @ts-check
import { msgpackEncode } from '../../lib/msgpack.js'
import { ERR_BAD_INPUT, ERR_LIMIT, errorEnvelope } from '../../lib/err.js'
import { coerceMap } from '../../lib/bytes.js'
import { Component } from '../../lib/noflo.js'

export const RECORD_MAX_BYTES = 512

export function getComponent() {
	const c = new Component({
		description: 'Sets or replaces one field in a MsgPack map record',
		inPorts: {
			record: { datatype: 'all', control: true, default: {}, description: 'Record to update (latched)' },
			key: { datatype: 'string', control: true, default: '', description: 'Field name (latched)' },
			value: { datatype: 'all', description: 'Field value (Bool, Int, Byte, Str, or Bytes)' },
		},
		outPorts: {
			record: { datatype: 'object', description: 'Updated MsgPack map' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('key', 'value')) return
		const key = input.getData('key')
		const coerced = input.hasData('record')
			? coerceMap(input.getData('record'), 'msg/SetField')
			: { ok: true, value: {} }
		if (!coerced.ok) return output.sendDone({ error: coerced.error })
		const value = input.getData('value')
		if (typeof key !== 'string' || key === '') {
			return output.sendDone({ error: errorEnvelope(ERR_BAD_INPUT, 'msg/SetField', 'key must be a non-empty string') })
		}
		const updated = { ...coerced.value, [key]: value }
		try {
			msgpackEncode(updated, { maxBytes: RECORD_MAX_BYTES })
		} catch (error) {
			const message = error instanceof Error ? error.message : 'record does not encode'
			return output.sendDone({ error: errorEnvelope(ERR_LIMIT, 'msg/SetField', message) })
		}
		// emit the decoded form per the Bytes convention; the 512-byte check
		// above still guarantees wire parity with the MicroFlo variant
		output.sendDone({ record: updated })
	})

	return c
}
