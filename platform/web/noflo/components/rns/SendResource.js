// SPDX-License-Identifier: EUPL-1.2
// rns/SendResource — streams blobs/<ref> from the working filesystem over an
// active link slot as a Reticulum Resource; the blob ref travels as the
// resource's metadata so the receiver can file it (docs/components.md
// section 5, blob conventions §4).

// @ts-check
import { Resource } from '../../../vendor/rns/vendor/core/src/core/resource.js'
import { errorFromException, ERR_LIMIT, ERR_MISSING, ERR_BAD_INPUT } from '../../lib/err.js'
import { validateRef, slotRecord, takeResourceSlot, freeResourceSlot } from '../../lib/rns-env.js'
import { Component } from '../../lib/noflo.js'

/**
 * @param {{ rns?: Promise<{ rns: any, identity: any }>, linkTable?: any, rnsResourceSlots?: any, fs?: import('../../lib/fs-port.js').FsPort }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Streams a blob over an RNS link as a Resource (side effects: network transfer)',
		inPorts: {
			link: { datatype: 'int', control: true, description: 'Link slot 1..4 (latched)' },
			ref: { datatype: 'string', description: 'Blob reference: blobs/<ref> path under the working root' },
		},
		outPorts: {
			sentBytes: { datatype: 'int', description: 'Bytes transferred' },
			totalBytes: { datatype: 'int', description: 'Total blob size' },
			done: { datatype: 'string', description: 'The ref once the transfer completed' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	/** @type {number} */
	let activeSlot = -1

	c.process((input, output) => {
		if (input.hasData('link')) {
			activeSlot = input.getData('link')
		}
		if (!input.hasData('ref')) return output.done()
		const ref = input.getData('ref')
		const slot = activeSlot
		if (!slot || slot < 1 || slot > 4) {
			return output.sendDone({ error: errorFromException(new Error(`no open link slot (got ${slot}); dial or accept a link first`), 'rns/SendResource', ERR_MISSING) })
		}
		const record = slotRecord(env, slot)
		if (!record?.link) {
			return output.sendDone({ error: errorFromException(new Error(`slot ${slot} holds no active link`), 'rns/SendResource', ERR_MISSING) })
		}
		if (!validateRef(ref)) {
			return output.sendDone({ error: errorFromException(new Error(`ref must be a relative blob path without '..': ${ref}`), 'rns/SendResource', ERR_BAD_INPUT) })
		}
		if (!env.fs) {
			return output.sendDone({ error: errorFromException(new Error('rns/SendResource requires the host filesystem (env.fs)'), 'rns/SendResource', ERR_MISSING) })
		}
		const data = env.fs.read(`blobs/${ref}`)
		if (!data) {
			return output.sendDone({ error: errorFromException(new Error(`blob ${ref} not found`), 'rns/SendResource', ERR_MISSING) })
		}
		const resSlot = takeResourceSlot(env)
		if (resSlot === -1) {
			return output.sendDone({ error: errorFromException(new Error('resource slot table full (2 concurrent transfers)'), 'rns/SendResource', ERR_LIMIT) })
		}
		const send = async () => {
			const resource = new Resource({ data, link: record.link, metadata: ref })
			await resource.advertise()
			await resource.whenComplete()
			return { sentBytes: data.length, totalBytes: data.length, done: ref }
		}
		return send()
			.then((result) => {
				freeResourceSlot(env, resSlot)
				output.sendDone(result)
			})
			.catch((error) => {
				freeResourceSlot(env, resSlot)
				output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'rns/SendResource') })
			})
	})

	return c
}
