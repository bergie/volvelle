// SPDX-License-Identifier: EUPL-1.2
// rns/AcceptLink — accepts inbound identified links onto the host's
// `fbp.runtime` destination, assigns link slots 1..4, and answers the
// host-link capabilities handshake (docs/components.md section 5,
// utility.md §7.13). Poll re-emits the current slot table.

// @ts-check
import { errorFromException } from '../../lib/err.js'
import { hexFrom, resolveRns, hostDestination, linkTable, takeSlot, freeSlot, observeLink, sendCaps, DEFAULT_ASPECT } from '../../lib/rns-env.js'
import { Component } from '../../lib/noflo.js'

/** Connectivity layer for an established link. */
export const LAYER_LINK = 4

/**
 * @param {{ rns?: Promise<{ rns: any, identity: any }>, linkTable?: any }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Accepts inbound identified RNS links (side effects: network listener)',
		forwardBrackets: { poll: [] },
		inPorts: {
			closeSlot: { datatype: 'int', control: true, description: 'Close the link in this slot (latched)' },
			poll: { datatype: 'bang', description: 'Emit the current slot table' },
		},
		outPorts: {
			link: { datatype: 'int', description: 'Link slot 1..4' },
			peerHash: { datatype: 'string', description: 'Peer identity hash, 32-hex' },
			caps: { datatype: 'buffer', description: 'Peer capability body (after the 0x02 marker)' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	/** @type {boolean} */
	let listening = false

	c.process((input, output) => {
		if (input.hasData('closeSlot')) {
			const slot = input.getData('closeSlot')
			const record = freeSlot(env, slot)
			try {
				/** @type {any} */ (record)?.link?.teardown?.().catch?.(() => {})
			} catch {
				// teardown failures are not fatal
			}
			output.done()
			return
		}
		if (input.hasData('poll')) {
			input.getData('poll')
			const run = async () => {
				const { rns } = await resolveRns(env)
				const destination = await hostDestination(env, DEFAULT_ASPECT)
				if (!listening) {
					listening = true
					const accept = async (/** @type {any} */ event) => {
						const detail = event.detail ?? {}
						const link = await /** @type {any} */ (destination).acceptLink(detail.packet, detail.receivingInterface)
						if (!link) return
						await link.whenActive?.(30000).catch(() => {})
						const record = { link, peerHash: hexFrom(link.remoteIdentity?.identityHash ?? new Uint8Array(0)), caps: null }
						const slot = takeSlot(env, record)
						if (slot === -1) {
							await link.teardown().catch(() => {})
							return
						}
						observeLink(env, slot, record)
						// answer the caps handshake once the initiator identifies: the
						// initiator's link registers only after its LRPROOF round-trip, so
						// a caps packet sent at accept time can arrive before it exists
						link.addEventListener('identify', () => {
							sendCaps(record).catch(() => {})
						})
					}
					/** @type {any} */ (destination).addEventListener('link_request', (/** @type {any} */ event) => {
						accept(event).catch(() => {})
					})
				}
				// poll: emit every occupied slot
				const slots = linkTable(env)
				for (let slot = 1; slot <= 4; slot++) {
					const record = slots.slots[slot]
					if (!record) continue
					output.send({ link: slot, peerHash: record.peerHash })
					if (record.caps) output.send({ caps: record.caps })
				}
				return {}
			}
			return run().then(() => output.done()).catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'rns/AcceptLink') }))
		}
		output.done()
	})

	return c
}
