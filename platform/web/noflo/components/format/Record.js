// SPDX-License-Identifier: EUPL-1.2
// format/Record — formats a MsgPack map into display strings per the schema
// latch: SI prefixes, 3-sig-digit precision, `--` for missing/stale values,
// age cues, ASCII sanitization (docs/components.md section 4, schema in
// noflo/lib/format.js).
//
// Platform component set, docs/components.md section 4.

// @ts-check
import { parseSchema, formatValue } from '../../lib/format.js'
import { msgpackEncode } from '../../lib/msgpack.js'
import { coerceMap } from '../../lib/bytes.js'
import { ERR_BAD_INPUT, ERR_LIMIT, errorEnvelope, errorFromException } from '../../lib/err.js'
import { Component } from '../../lib/noflo.js'

export const RECORD_MAX_BYTES = 512

export function getComponent() {
	const c = new Component({
		description: 'Formats a record into display strings per the schema',
		inPorts: {
			schema: { datatype: 'string', control: true, default: '', description: 'Field schema: key|key:type|... (latched)' },
			now: { datatype: 'int', control: true, default: 0, description: 'Current unix seconds for age cues (latched)' },
			raw: { datatype: 'all', description: 'MsgPack map record to format' },
		},
		outPorts: {
			formatted: { datatype: 'object', description: 'Formatted record: schema keys to display strings' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('schema', 'raw')) return
		const schema = input.getData('schema')
		const now = input.hasData('now') ? input.getData('now') : 0
		const parsed = parseSchema(schema, 'format/Record')
		if (!parsed.ok) return output.sendDone({ error: parsed.error })
		const coerced = coerceMap(input.getData('raw'), 'format/Record')
		if (!coerced.ok) return output.sendDone({ error: coerced.error })
		/** @type {Record<string, string>} */
		const formatted = {}
		for (const field of parsed.value) {
			formatted[field.key] = formatValue(coerced.value[field.key], field.type, typeof now === 'number' ? now : 0)
		}
		try {
			msgpackEncode(formatted, { maxBytes: RECORD_MAX_BYTES })
		} catch (error) {
			const message = error instanceof Error ? error.message : 'formatted record exceeds the limit'
			return output.sendDone({ error: errorEnvelope(ERR_LIMIT, 'format/Record', message) })
		}
		output.sendDone({ formatted })
	})

	return c
}
