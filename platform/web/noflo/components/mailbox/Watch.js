// SPDX-License-Identifier: EUPL-1.2
// mailbox/Watch — drains plaintext <seq>.msg job files from a spool/out/
// route and emits them as validated MsgPack-decoded records. One file per
// poll; `empty` (true) when the route has no pending files.
//
// The filesystem port is injected by the registry (env.fs); see lib/fs-port.js
// for the interface. Spool layout: spool/out/<port>/<seq>.msg with a
// host-managed spool/out/<port>/.seq counter.
//
// Platform component set, docs/components.md section 4.

// @ts-check
import { parseMsgFile } from '../../lib/msgfile.js'
import { errorEnvelope, ERR_BAD_INPUT, ERR_PARSE } from '../../lib/err.js'
import { Component } from '../../lib/noflo.js'

/**
 * @param {{ fs: import('../../lib/fs-port.js').FsPort }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	if (!env?.fs) throw new Error('mailbox/Watch requires env.fs')
	const fs = env.fs

	const c = new Component({
		description: 'Drains a spool/out route into decoded MsgPack records (side effects: reads and deletes spool files)',
		inPorts: {
			port: { datatype: 'string', control: true, default: '', description: 'Spool route name (latched)' },
			schema: { datatype: 'string', control: true, default: '', description: 'Expected schema header (latched; empty accepts any)' },
			poll: { datatype: 'bang', description: 'Drain one pending file' },
		},
		outPorts: {
			record: { datatype: 'object', description: 'Decoded MsgPack map: seq, headers, and body fields' },
			empty: { datatype: 'boolean', description: 'True when the route has no pending files' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('poll')) return
		input.getData('poll')
		if (!input.hasData('port')) return output.done()
		const port = input.getData('port')
		if (typeof port !== 'string' || port === '' || port.split('/').includes('..')) {
			return output.sendDone({ error: errorEnvelope(ERR_BAD_INPUT, 'mailbox/Watch', 'port must be a non-empty route name') })
		}
		const dir = `spool/out/${port}`
		const files = fs.listFiles(dir).filter((name) => name.endsWith('.msg'))
		if (files.length === 0) return output.sendDone({ empty: true })
		const filename = files[0]
		const path = `${dir}/${filename}`
		const bytes = fs.read(path)
		if (bytes === null) return output.sendDone({ error: errorEnvelope(ERR_PARSE, 'mailbox/Watch', `cannot read ${path}`) })
		const parsed = parseMsgFile(bytes, 'mailbox/Watch')
		if (!parsed.ok) {
			// drop malformed files rather than looping on them; the envelope
			// names the file for triage
			fs.remove(path)
			return output.sendDone({ error: errorEnvelope(ERR_PARSE, 'mailbox/Watch', parsed.reason) })
		}
		const schema = input.hasData('schema') ? input.getData('schema') : ''
		if (schema !== '' && parsed.value.headers.schema !== schema) {
			// drained and rejected: the file is removed so a wrong-schema job
			// cannot loop the route
			fs.remove(path)
			return output.sendDone({
				error: errorEnvelope(ERR_BAD_INPUT, 'mailbox/Watch', `schema mismatch: ${parsed.value.headers.schema ?? 'none'}`),
			})
		}
		const record = { seq: filename.replace(/\.msg$/, ''), ...parsed.value.headers, ...parsed.value.body }
		fs.remove(path)
		output.sendDone({ record })
	})

	return c
}
