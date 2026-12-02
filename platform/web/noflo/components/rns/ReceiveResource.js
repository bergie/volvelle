// SPDX-License-Identifier: EUPL-1.2
// rns/ReceiveResource — drains one inbound Reticulum Resource per poll from
// the env-wide ring buffer fed by every observed link slot, awaits its
// completion, and files it into blobs/<ref> (the ref travels as the sender's
// resource metadata; docs/components.md section 5, blob conventions §4).

// @ts-check
import { errorFromException, ERR_BAD_INPUT, ERR_MISSING } from '../../lib/err.js'
import { resourceBuffer, validateRef } from '../../lib/rns-env.js'
import { Component } from '../../lib/noflo.js'

/**
 * @param {{ rns?: Promise<{ rns: any, identity: any }>, linkTable?: any, rnsResourceBuffer?: any, fs?: import('../../lib/fs-port.js').FsPort }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Receives inbound Reticulum Resources into blobs/ (poll-driven)',
		forwardBrackets: { poll: [] },
		inPorts: {
			poll: { datatype: 'bang', description: 'Deliver the next completed resource' },
		},
		outPorts: {
			link: { datatype: 'int', description: 'Link slot the resource arrived on' },
			peerHash: { datatype: 'string', description: 'Peer identity hash' },
			ref: { datatype: 'string', description: 'Blob reference the resource was filed under' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('poll')) return output.done()
		input.getData('poll')
		const next = resourceBuffer(env).shift()
		if (!next) return output.done()
		const run = async () => {
			// the advertisement can precede the data; wait for completion
			await next.resource.whenComplete()
			const metadata = next.resource.metadata
			const ref = typeof metadata === 'string'
				? metadata
				: metadata instanceof Uint8Array ? new TextDecoder().decode(metadata) : ''
			if (!validateRef(ref)) {
				// an unnamed or unsafe ref is dropped: opaque payloads without a
				// filing instruction cannot be surfaced as files
				return { error: errorFromException(new Error(`inbound resource carried no valid blob ref (${ref || 'none'})`), 'rns/ReceiveResource', ERR_BAD_INPUT) }
			}
			if (!env.fs) {
				return { error: errorFromException(new Error('rns/ReceiveResource requires the host filesystem (env.fs)'), 'rns/ReceiveResource', ERR_MISSING) }
			}
			env.fs.write(`blobs/${ref}`, next.resource.data)
			return { link: next.slot, peerHash: next.peerHash, ref }
		}
		return run()
			.then((result) => output.sendDone(result))
			.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'rns/ReceiveResource') }))
	})

	return c
}
