// SPDX-License-Identifier: EUPL-1.2
// rns/SendPacket — sends one bounded datagram over an active link slot and
// emits `delivered` when the peer's link proof confirms receipt
// (docs/components.md section 5).

// @ts-check
import { Packet, PacketType, ContextType, DestType } from '../../../vendor/rns/vendor/core/src/core/packet.js'
import { errorFromException, ERR_LIMIT, ERR_MISSING, ERR_BAD_INPUT } from '../../lib/err.js'
import { slotRecord, awaitProof } from '../../lib/rns-env.js'
import { Component } from '../../lib/noflo.js'

/** Proof wait budget (ms): generous over slow radio, bounded for graphs. */
const PROOF_TIMEOUT_MS = 15000

/**
 * @param {{ rns?: Promise<{ rns: any, identity: any }>, linkTable?: any }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Sends a bounded datagram over an RNS link slot (side effects: network packet)',
		inPorts: {
			link: { datatype: 'int', control: true, description: 'Link slot 1..4 (latched)' },
			data: { datatype: 'buffer', description: 'Payload, max 431 B (RNS link MDU)' },
		},
		outPorts: {
			delivered: { datatype: 'int', description: 'The link slot, once the proof arrived' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	/** @type {number} */
	let activeSlot = -1

	c.process((input, output) => {
		if (input.hasData('link')) {
			activeSlot = input.getData('link')
		}
		if (!input.hasData('data')) return output.done()
		const data = input.getData('data')
		const slot = activeSlot
		if (!slot || slot < 1 || slot > 4) {
			return output.sendDone({ error: errorFromException(new Error(`no open link slot (got ${slot}); dial or accept a link first`), 'rns/SendPacket', ERR_MISSING) })
		}
		const record = slotRecord(env, slot)
		if (!record?.link) {
			return output.sendDone({ error: errorFromException(new Error(`slot ${slot} holds no active link`), 'rns/SendPacket', ERR_MISSING) })
		}
		if (!(data instanceof Uint8Array)) {
			return output.sendDone({ error: errorFromException(new Error('data must be raw bytes'), 'rns/SendPacket', ERR_BAD_INPUT) })
		}
		const mdu = /** @type {any} */ (record.link).mdu ?? 431
		if (data.length > mdu) {
			return output.sendDone({ error: errorFromException(new Error(`payload of ${data.length} bytes exceeds the link MDU (${mdu})`), 'rns/SendPacket', ERR_LIMIT) })
		}
		const send = async () => {
			const packet = new Packet({
				packetType: PacketType.DATA,
				destinationType: DestType.LINK,
				contextByte: ContextType.NONE,
				payload: data,
			})
			const outbound = await record.link.send(packet)
			await awaitProof(record, await outbound.getHash(), PROOF_TIMEOUT_MS)
			return { delivered: slot }
		}
		return send()
			.then((result) => output.sendDone(result))
			.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'rns/SendPacket') }))
	})

	return c
}
