// SPDX-License-Identifier: EUPL-1.2
// mailbox/WriteBlob — accumulates raw Bytes chunks into blobs/<ref> and
// commits on the empty-chunk close. Chunks are held in memory until close;
// the whole blob lands atomically. Platform component set,
// docs/components.md section 4.

// @ts-check
import { ERR_BAD_INPUT, errorEnvelope, errorFromException } from '../../lib/err.js'
import { Component } from '../../lib/noflo.js'

/**
 * @param {{ fs: import('../../lib/fs-port.js').FsPort }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	if (!env?.fs) throw new Error('mailbox/WriteBlob requires env.fs')
	const fs = env.fs

	const c = new Component({
		description: 'Writes a blob from Bytes chunks, committed on the empty close (side effects: writes blobs/)',
		inPorts: {
			ref: { datatype: 'string', control: true, default: '', description: 'Blob reference: blobs/<ref> path under the working root (latched)' },
			chunk: { datatype: 'buffer', description: 'Raw Bytes chunk; an empty chunk closes and commits' },
		},
		outPorts: {
			ref: { datatype: 'string', description: 'The committed blob reference' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	/** @type {number[]} */
	let pending = []

	c.process((input, output) => {
		if (!input.hasData('chunk')) return
		const ref = input.hasData('ref') ? input.getData('ref') : ''
		if (typeof ref !== 'string' || ref === '' || ref.split('/').includes('..')) {
			return output.sendDone({ error: errorEnvelope(ERR_BAD_INPUT, 'mailbox/WriteBlob', 'ref must be a relative blob path') })
		}
		const chunk = input.getData('chunk')
		if (!(chunk instanceof Uint8Array)) {
			return output.sendDone({ error: errorEnvelope(ERR_BAD_INPUT, 'mailbox/WriteBlob', 'chunk must be raw Bytes') })
		}
		if (chunk.length > 0) {
			for (const byte of chunk) pending.push(byte)
			return output.done()
		}
		// empty chunk: close and commit
		const data = new Uint8Array(pending)
		pending = []
		try {
			fs.write(`blobs/${ref}`, data)
		} catch (error) {
			return output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'mailbox/WriteBlob') })
		}
		output.sendDone({ ref })
	})

	return c
}
