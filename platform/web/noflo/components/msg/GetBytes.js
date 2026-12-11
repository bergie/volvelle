// SPDX-License-Identifier: EUPL-1.2
// msg/GetBytes — extracts a binary or nested-record field from a MsgPack map
// record. Emits `missing` (true) when the key is absent, `error` on a non-map
// record. The value may be raw binary (Uint8Array) or any MsgPack value.
// Platform component set, docs/components.md section 3.

// @ts-check
import { coerceMap } from '../../lib/bytes.js'
import { Component } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Extracts a binary field from a MsgPack map',
		inPorts: {
			key: { datatype: 'string', control: true, default: '', description: 'Field name (latched)' },
			record: { datatype: 'all', description: 'MsgPack map record (decoded map or wire bytes)' },
		},
		outPorts: {
			value: { datatype: 'all', description: 'Extracted value (binary or decoded MsgPack)' },
			missing: { datatype: 'boolean', description: 'True when the key is absent' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('key', 'record')) return
		const key = input.getData('key')
		const coerced = coerceMap(input.getData('record'), 'msg/GetBytes')
		if (!coerced.ok) return output.sendDone({ error: coerced.error })
		if (!(key in coerced.value)) return output.sendDone({ missing: true })
		output.sendDone({ value: coerced.value[key] })
	})

	return c
}
