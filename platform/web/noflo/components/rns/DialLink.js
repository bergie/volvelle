// SPDX-License-Identifier: EUPL-1.2
// rns/DialLink — opens an outbound encrypted link to a peer destination hash,
// identifies with the host identity, assigns a link slot 1..4, and takes part
// in the host-link capabilities handshake (docs/components.md section 5,
// utility.md §7.13). The slot table lives on the env so SendPacket /
// ReceivePacket / AcceptLink see the same links.

// @ts-check
import { Destination } from '../../../vendor/rns/vendor/core/src/core/destination.js'
import { Link } from '../../../vendor/rns/vendor/core/src/transport/link.js'
import { errorFromException } from '../../lib/err.js'
import { parseHex, hexFrom, resolveRns, takeSlot, freeSlot, slotRecord, observeLink, sendCaps } from '../../lib/rns-env.js'
import { Component } from '../../lib/noflo.js'

/** Connectivity layer for an established link. */
export const LAYER_LINK = 4

/**
 * @param {{ rns?: Promise<{ rns: any, identity: any }>, linkTable?: any }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Opens an encrypted link to a peer over RNS (side effects: network link)',
		forwardBrackets: { poll: [] },
		inPorts: {
			destination: { datatype: 'string', description: 'Peer destination hash, 32-hex (from rns/ListenAnnounces)' },
			open: { datatype: 'bang', description: 'Open the link' },
			close: { datatype: 'bang', description: 'Close the link in the slot' },
			poll: { datatype: 'bang', description: 'Re-emit the current slot state' },
		},
		outPorts: {
			link: { datatype: 'int', description: 'Link slot 1..4' },
			peerHash: { datatype: 'string', description: 'Peer identity hash, 32-hex' },
			caps: { datatype: 'buffer', description: 'Peer capability body (after the 0x02 marker)' },
			layer: { datatype: 'int', description: 'Connectivity layer (4 = LINK)' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	/** @type {number} */
	let activeSlot = -1
	/** @type {string} */
	let destinationInput = ''
	/** @type {string} */
	let activeDestination = ''
	/** @type {string} */
	let activePeerHash = ''

	c.process((input, output) => {
		if (input.hasData('destination')) {
			destinationInput = input.getData('destination')
		}
		if (input.hasData('close')) {
			input.getData('close')
			const slot = activeSlot
			const record = slot > 0 ? freeSlot(env, slot) : null
			activeSlot = -1
			try {
				/** @type {any} */ (record)?.link?.teardown?.().catch?.(() => {})
			} catch {
				// teardown failures are not fatal
			}
			return output.done()
		}
		if (input.hasData('open')) {
			input.getData('open')
			if (!destinationInput) return output.done()
			const destination = destinationInput
			const hash = parseHex(destination)
			if (!hash || hash.length !== 16) {
				return output.sendDone({ error: errorFromException(new Error('destination must be a 32-hex destination hash (from rns/ListenAnnounces)'), 'rns/DialLink') })
			}
			const dial = async () => {
				const { rns, identity } = await resolveRns(env)
				// idempotent: an open link to the same destination keeps its slot
				if (activeSlot > 0 && activeDestination === destination) {
					return { link: activeSlot, peerHash: activePeerHash, layer: LAYER_LINK }
				}
				const outbound = await Destination.recalled('volvelle.fbp.runtime', hash, rns, 30000)
				const peerHash = hexFrom(outbound.identity.identityHash)
				const link = await Link.initiate(outbound, outbound.interfaceLayer.transport)
				const record = { link, peerHash, caps: null }
				const slot = takeSlot(env, record)
				if (slot === -1) {
					await link.teardown().catch(() => {})
					throw new Error('link slot table full')
				}
				// observe before establishment: inbound caps/data must not race the
				// handshake tail
				observeLink(env, slot, record)
				await link.whenActive(30000)
				await link.identify(identity)
				sendCaps(record).catch(() => {})
				activeSlot = slot
				activeDestination = destination
				activePeerHash = peerHash
				return { link: slot, peerHash, layer: LAYER_LINK }
			}
			return dial()
				.then((result) => output.sendDone(result))
				.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'rns/DialLink') }))
		}
		if (input.hasData('poll')) {
			input.getData('poll')
			if (activeSlot > 0) {
				const record = slotRecord(env, activeSlot)
				const caps = record?.caps ?? null
				if (caps) return output.sendDone({ link: activeSlot, peerHash: activePeerHash, layer: LAYER_LINK, caps })
				return output.sendDone({ link: activeSlot, peerHash: activePeerHash, layer: LAYER_LINK })
			}
			return output.done()
		}
		output.done()
	})

	return c
}
