// SPDX-License-Identifier: EUPL-1.2
// rns/ReceivePacket — drains one inbound link data packet per poll from the
// env-wide ring buffer fed by every observed link slot (docs/components.md
// section 5). Caps handshake packets are control traffic and never surface
// here.

// @ts-check
import { errorFromException } from '../../lib/err.js'
import { packetBuffer } from '../../lib/rns-env.js'
import { Component } from '../../lib/noflo.js'

/**
 * @param {{ rns?: Promise<{ rns: any, identity: any }>, linkTable?: any, rnsPacketBuffer?: any }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Receives inbound RNS link data packets (poll-driven)',
		forwardBrackets: { poll: [] },
		inPorts: {
			poll: { datatype: 'bang', description: 'Deliver the next buffered packet' },
		},
		outPorts: {
			link: { datatype: 'int', description: 'Link slot the packet arrived on' },
			peerHash: { datatype: 'string', description: 'Peer identity hash' },
			data: { datatype: 'buffer', description: 'Packet payload' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('poll')) return output.done()
		input.getData('poll')
		const next = packetBuffer(env).shift()
		if (!next) return output.done()
		try {
			output.send({ link: next.slot, peerHash: next.peerHash, data: next.data })
			output.done()
		} catch (error) {
			output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'rns/ReceivePacket') })
		}
	})

	return c
}
