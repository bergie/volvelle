// SPDX-License-Identifier: EUPL-1.2
// rns/DialLink — opens an outbound encrypted link to the destination,
// identifies with the host identity, and assigns a link slot 1..4
// (docs/components.md section 5). The slot table lives on the env so
// SendPacket / ReceivePacket / AcceptLink see the same links.

// @ts-check
import { Destination } from '../../../vendor/rns/vendor/core/src/core/destination.js'
import { DestType } from '../../../vendor/rns/vendor/core/src/core/packet.js'
import { Link } from '../../../vendor/rns/vendor/core/src/transport/link.js'
import { errorFromException } from '../../lib/err.js'
import { parseHex, hexFrom, resolveRns, takeSlot, freeSlot } from '../../lib/rns-env.js'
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
			destination: { datatype: 'string', description: 'Peer identity hash, 32-hex (from rns/ListenAnnounces)' },
			open: { datatype: 'bang', description: 'Open the link' },
			close: { datatype: 'bang', description: 'Close the link in the slot' },
			poll: { datatype: 'bang', description: 'Re-emit the current slot state' },
		},
		outPorts: {
			link: { datatype: 'byte', description: 'Link slot 1..4' },
			peerHash: { datatype: 'string', description: 'Peer identity hash' },
			layer: { datatype: 'byte', description: 'Connectivity layer (4 = LINK)' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	/** @type {number} */
	let activeSlot = -1
	/** @type {string} */
	let activeDestination = ''

	c.process((input, output) => {
		if (input.hasData('close')) {
			input.getData('close')
			const slot = activeSlot
			const record = slot > 0 ? freeSlot(env, slot) : null
			activeSlot = -1
			try {
				/** @type {any} */ (record)?.link?.teardown?.()
			} catch {
				// teardown failures are not fatal
			}
			return output.done()
		}
		if (input.hasData('open')) {
			input.getData('open')
			if (!input.hasData('destination')) return output.done()
			const destination = input.getData('destination')
			const hash = parseHex(destination)
			if (!hash || hash.length !== 16) {
				return output.sendDone({ error: errorFromException(new Error('destination must be a 32-hex identity hash'), 'rns/DialLink') })
			}
			const dial = async () => {
				const { rns, identity } = await resolveRns(env)
				// idempotent: an open link to the same destination keeps its slot
				if (activeSlot > 0 && activeDestination === destination) {
					return { link: activeSlot, peerHash: destination, layer: LAYER_LINK }
				}
				const remoteIdentity = await rns.transport.recallIdentity(hash, true)
				if (!remoteIdentity) {
					throw new Error(`no announced identity known for ${hexFrom(hash)}; wait for rns/ListenAnnounces`)
				}
				const outbound = await Destination.OUT('volvelle.fbp.runtime', DestType.SINGLE, remoteIdentity, rns)
				const link = await Link.initiate(outbound, outbound.interfaceLayer.transport)
				await link.whenActive(30000)
				await link.identify(identity)
				const slot = takeSlot(env, { link, peerHash: hexFrom(hash) })
				if (slot === -1) {
					await link.teardown?.().catch?.(() => {})
					throw new Error('link slot table full')
				}
				activeSlot = slot
				activeDestination = destination
				return { link: slot, peerHash: hexFrom(hash), layer: LAYER_LINK }
			}
			return dial()
				.then((result) => output.sendDone(result))
				.catch((error) => output.done(errorFromException(/** @type {Error} */ (error), 'rns/DialLink')))
		}
		if (input.hasData('poll')) {
			input.getData('poll')
			if (activeSlot > 0) {
				return output.sendDone({ link: activeSlot, peerHash: activeDestination, layer: LAYER_LINK })
			}
			return output.done()
		}
		output.done()
	})

	return c
}
