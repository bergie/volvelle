// SPDX-License-Identifier: EUPL-1.2
// In-process loopback interface pair for rns/* component tests: two offline
// Reticulum engines wired to each other through a virtual interface, so
// announce/path/link/data flows run end-to-end without a network.

// @ts-check
import { MemoryFs } from '../noflo/lib/fs-port.js'
import { bootRns } from '../js/rns.js'
import { Interface } from '../vendor/rns/vendor/core/src/interfaces/base.js'
import { TransportCore } from '../vendor/rns/vendor/core/src/transport/transport.js'

// RNS 1.6.0 announce stamping mines proof-of-work under WebCrypto (minutes at
// the production cost). Every test engine runs with generation AND enforcement
// off (0.11.0 defaults both to on — enforced announces reject unstamped peers);
// the web shell keeps the engine default.
TransportCore.STAMP_DESTINATIONS = false
TransportCore.STAMPS_ENFORCED = false
TransportCore.LR_STAMPS_ENFORCED = false
TransportCore.STAMP_LINK_REQUESTS = false
TransportCore.STAMP_PATH_REQUESTS = false

/**
 * A virtual interface: packets written by one engine arrive at the peer
 * engine's transport on the next macrotask, mirroring a one-hop radio hop.
 */
class Loopback extends Interface {
	/**
	 * @param {string} name
	 * @param {{ peer: Loopback | null }} holder
	 */
	constructor(name, holder) {
		super()
		this.name = name
		this.online = true
		this.initiator = false
		this.stream = new WritableStream({
			write: (packet) => {
				this._recordOutbound(packet)
				const peer = holder.peer
				if (!peer) return
				setTimeout(() => peer._dispatchPacket(packet), 0)
			},
		})
	}

	get writable() {
		return this.stream
	}
}

/**
 * Boot two engines connected through one loopback pair.
 *
 * @returns {Promise<{ fsA: MemoryFs, fsB: MemoryFs, a: Promise<{ rns: any, identity: any }>, b: Promise<{ rns: any, identity: any }>, stop: () => Promise<void> }>}
 */
export async function bootPair() {
	const fsA = new MemoryFs()
	const fsB = new MemoryFs()
	const a = bootRns({ fs: fsA, gatewayUrl: null })
	const b = bootRns({ fs: fsB, gatewayUrl: null })
	const [A, B] = await Promise.all([a, b])
	/** @type {{ peer: Loopback | null }} */
	const holderA = { peer: null }
	/** @type {{ peer: Loopback | null }} */
	const holderB = { peer: null }
	const ifaceA = new Loopback('loopback-a', holderA)
	const ifaceB = new Loopback('loopback-b', holderB)
	holderA.peer = ifaceB
	holderB.peer = ifaceA
	A.rns.addInterface(ifaceA, true)
	B.rns.addInterface(ifaceB, true)
	return {
		fsA,
		fsB,
		a: a,
		b: b,
		async stop() {
			await A.rns.stop()
			await B.rns.stop()
		},
	}
}
