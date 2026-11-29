// SPDX-License-Identifier: EUPL-1.2
// format/Table — pages a MsgPack array of records into a snapshot of
// tab-separated display rows per the schema latch (docs/components.md
// section 4, schema in noflo/lib/format.js). The snapshot fits the mailbox
// boundary (2048 B).
//
// Platform component set, docs/components.md section 4.

// @ts-check
import { parseSchema, formatValue } from '../../lib/format.js'
import { msgpackEncode, msgpackDecode } from '../../lib/msgpack.js'
import { ERR_BAD_INPUT, ERR_LIMIT, errorEnvelope } from '../../lib/err.js'
import { Component } from '../../lib/noflo.js'

export const SNAPSHOT_MAX_BYTES = 2048

export function getComponent() {
	const c = new Component({
		description: 'Formats records into a paged, tab-separated snapshot',
		forwardBrackets: { rows: [] },
		inPorts: {
			schema: { datatype: 'string', control: true, default: '', description: 'Column schema: key|key:type|... (latched)' },
			now: { datatype: 'int', control: true, default: 0, description: 'Current unix seconds for age cues (latched)' },
			offset: { datatype: 'int', control: true, default: 0, description: 'First row to include (latched)' },
			count: { datatype: 'int', control: true, default: 10, description: 'Rows per snapshot (latched)' },
			rows: { datatype: 'all', description: 'MsgPack array of MsgPack map records' },
		},
		outPorts: {
			snapshot: { datatype: 'object', description: '{rows: [tab-separated strings], offset, total}' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('schema', 'rows')) return
		const parsed = parseSchema(input.getData('schema'), 'format/Table')
		if (!parsed.ok) return output.sendDone({ error: parsed.error })
		const now = input.hasData('now') ? input.getData('now') : 0
		const offset = input.hasData('offset') ? input.getData('offset') : 0
		const count = input.hasData('count') ? input.getData('count') : 10
		if (typeof offset !== 'number' || offset < 0 || typeof count !== 'number' || count < 1) {
			return output.sendDone({ error: errorEnvelope(ERR_BAD_INPUT, 'format/Table', 'offset must be >= 0 and count >= 1') })
		}
		// rows may arrive as a decoded array or wire-shaped MsgPack bytes
		let rows = input.getData('rows')
		if (rows instanceof Uint8Array) {
			try {
				rows = msgpackDecode(rows)
			} catch (error) {
				const message = error instanceof Error ? error.message : 'undecodable rows'
				return output.sendDone({ error: errorEnvelope(ERR_BAD_INPUT, 'format/Table', message) })
			}
		}
		if (!Array.isArray(rows)) {
			return output.sendDone({ error: errorEnvelope(ERR_BAD_INPUT, 'format/Table', 'rows is not a MsgPack array') })
		}
		/** @type {string[]} */
		const lines = []
		for (let i = offset; i < rows.length && lines.length < count; i++) {
			const row = rows[i]
			if (row === null || typeof row !== 'object' || Array.isArray(row)) {
				return output.sendDone({ error: errorEnvelope(ERR_BAD_INPUT, 'format/Table', `row ${i} is not a MsgPack map`) })
			}
			const cells = []
			for (const field of parsed.value) {
				cells.push(formatValue(/** @type {Record<string, unknown>} */ (row)[field.key], field.type, typeof now === 'number' ? now : 0))
			}
			lines.push(cells.join('\t'))
		}
		const snapshot = { rows: lines, offset, total: rows.length }
		try {
			msgpackEncode(snapshot, { maxBytes: SNAPSHOT_MAX_BYTES })
		} catch (error) {
			const message = error instanceof Error ? error.message : 'snapshot exceeds the mailbox boundary'
			return output.sendDone({ error: errorEnvelope(ERR_LIMIT, 'format/Table', message) })
		}
		output.sendDone({ snapshot })
	})

	return c
}
