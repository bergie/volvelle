// SPDX-License-Identifier: EUPL-1.2
// mailbox/ReadBlob — streams a blob from blobs/<ref> as ≤1024-byte raw
// Bytes chunks, emitting `done` (the ref) when fully consumed. One stream
// per instance; a new `ref` implicitly resets the stream.
// Platform component set, docs/components.md section 4.

// @ts-check
import { ERR_BAD_INPUT, errorEnvelope } from '../../lib/err.js'
import { Component } from '../../lib/noflo.js'

export const BLOB_CHUNK_MAX = 1024

/**
 * @param {{ fs: import('../../lib/fs-port.js').FsPort }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	if (!env?.fs) throw new Error('mailbox/ReadBlob requires env.fs')
	const fs = env.fs

	const c = new Component({
		description: 'Streams a blob as raw Bytes chunks (side effects: reads blobs/)',
		inPorts: {
			ref: { datatype: 'string', description: 'Blob reference: blobs/<ref> path under the working root' },
		},
		outPorts: {
			chunk: { datatype: 'buffer', description: 'Raw Bytes chunk, up to 1024 bytes' },
			done: { datatype: 'string', description: 'The ref once the blob is fully consumed' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('ref')) return
		const ref = input.getData('ref')
		if (typeof ref !== 'string' || ref === '' || ref.split('/').includes('..')) {
			return output.sendDone({ error: errorEnvelope(ERR_BAD_INPUT, 'mailbox/ReadBlob', 'ref must be a relative blob path') })
		}
		const bytes = fs.read(`blobs/${ref}`)
		if (bytes === null) {
			return output.sendDone({ error: errorEnvelope(3, 'mailbox/ReadBlob', `blob ${ref} not found`) })
		}
		const sendAll = async () => {
			for (let pos = 0; pos < bytes.length; pos += BLOB_CHUNK_MAX) {
				await output.send({ chunk: bytes.slice(pos, pos + BLOB_CHUNK_MAX) })
			}
			output.sendDone({ done: ref })
		}
		sendAll().catch((err) => output.done(err))
	})

	return c
}
