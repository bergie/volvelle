// SPDX-License-Identifier: EUPL-1.2
// mailbox/Publish — serializes a MsgPack map into a plaintext <seq>.msg
// response in spool/in/<port>/ and emits the sequence id. The sequence
// counter lives in spool/in/<port>/.seq (host-managed, single writer).
//
// The filesystem port is injected by the registry (env.fs); see lib/fs-port.js.
// Platform component set, docs/components.md section 4.

// @ts-check
import { serializeMsgFile, MSG_MAX_PENDING } from '../../lib/msgfile.js'
import { errorEnvelope, errorFromException, ERR_BAD_INPUT, ERR_LIMIT } from '../../lib/err.js'
import { coerceMap } from '../../lib/bytes.js'
import { Component } from '../../lib/noflo.js'

/**
 * @param {{ fs: import('../../lib/fs-port.js').FsPort }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	if (!env?.fs) throw new Error('mailbox/Publish requires env.fs')
	const fs = env.fs

	const c = new Component({
		description: 'Publishes a record as a plaintext spool message in spool/in (side effects: writes spool files)',
		inPorts: {
			port: { datatype: 'string', control: true, default: '', description: 'Spool route name (latched)' },
			schema: { datatype: 'string', control: true, default: '', description: 'Schema header when the record lacks one (latched)' },
			retain: { datatype: 'boolean', control: true, default: false, description: 'Emit a retain header (latched)' },
			record: { datatype: 'object', description: 'MsgPack map record to publish' },
		},
		outPorts: {
			sent: { datatype: 'string', description: 'Eight-digit sequence id of the published message' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('record')) return
		const port = input.hasData('port') ? input.getData('port') : ''
		if (typeof port !== 'string' || port === '' || port.split('/').includes('..')) {
			return output.sendDone({ error: errorEnvelope(ERR_BAD_INPUT, 'mailbox/Publish', 'port must be a non-empty route name') })
		}
		const coerced = coerceMap(input.getData('record'), 'mailbox/Publish')
		if (!coerced.ok) return output.sendDone({ error: coerced.error })
		const schema = input.hasData('schema') ? input.getData('schema') : ''
		const retain = input.hasData('retain') ? input.getData('retain') === true : false
		const record = { ...coerced.value }
		if (schema !== '' && typeof record.schema !== 'string') record.schema = schema

			const dir = `spool/in/${port}`
			if (fs.listFiles(dir).filter((name) => name.endsWith('.msg')).length >= MSG_MAX_PENDING) {
				return output.sendDone({ error: errorEnvelope(ERR_LIMIT, 'mailbox/Publish', `route ${port} is full`) })
			}
			let seq
			try {
				seq = nextSeq(dir)
			} catch (error) {
				return output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'mailbox/Publish') })
			}
			const serialized = serializeMsgFile(record, { retain })
			if (!serialized.ok) {
				return output.sendDone({ error: errorEnvelope(ERR_BAD_INPUT, 'mailbox/Publish', serialized.reason) })
			}
			fs.write(`${dir}/${seq}.msg`, new TextEncoder().encode(serialized.value))
			output.sendDone({ sent: seq })
		})

		/**
		 * Advance the per-route sequence counter. Dotfiles are skipped by
		 * listFiles, so .seq is private state.
		 *
		 * @param {string} dir
		 * @returns {string} eight-digit zero-padded sequence id
		 */
		function nextSeq(dir) {
			const seqPath = `${dir}/.seq`
			const raw = fs.read(seqPath)
			const last = raw === null ? 0 : Number.parseInt(new TextDecoder().decode(raw).trim(), 10)
			const next = Number.isSafeInteger(last) && last >= 0 && last < 99999999 ? last + 1 : 1
			const text = String(next).padStart(8, '0')
			fs.write(seqPath, new TextEncoder().encode(`${text}\n`))
			return text
		}

		return c
}
