// SPDX-License-Identifier: EUPL-1.2
// rns/ListenAnnounces — drains inbound announces: peers as a MsgPack array
// of [hash, alias] pairs sorted pinned-first, with non-pinned peers tagged
// UNVERIFIED; `heard` carries the most recent announce hash since the last
// poll (docs/components.md section 5).

// @ts-check
import { errorFromException } from '../../lib/err.js'
import { hexFrom, resolveRns } from '../../lib/rns-env.js'
import { coerceMap } from '../../lib/bytes.js'
import { Component } from '../../lib/noflo.js'

export const UNVERIFIED_TAG = 'UNVERIFIED'

/**
 * @typedef {{ hash: string, appData: string, heard: number }} AnnounceRecord
 */

/**
 * @param {{ rns?: Promise<{ rns: any, identity: any }> }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Drains inbound RNS announces (side effects: network listener)',
		forwardBrackets: { poll: [] },
		inPorts: {
			pinned: { datatype: 'bytes', control: true, description: 'MsgPack array of [hash, alias] pinned peers (latched)' },
			poll: { datatype: 'bang', description: 'Emit announces heard since the last poll' },
		},
		outPorts: {
			peers: { datatype: 'array', description: 'MsgPack array of [hash, alias] pairs, pinned first' },
			heard: { datatype: 'string', description: 'Hash of the most recent announce' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	/** @type {AnnounceRecord[]} */
	const buffer = []
	/** @type {boolean} */
	let listening = false

	/**
	 * @param {any} rns
	 * @returns {void}
	 */
	function ensureListener(rns) {
		if (listening) return
		listening = true
		rns.transport.addEventListener('announce', (/** @type {any} */ event) => {
			const detail = event.detail ?? {}
			if (!detail.destinationHash) return
			buffer.push({
				hash: hexFrom(detail.destinationHash),
				appData: detail.appData ? new TextDecoder().decode(detail.appData) : '',
				heard: Math.trunc(Date.now() / 1000),
			})
			if (buffer.length > 256) buffer.shift()
		})
	}

	c.process((input, output) => {
		if (!input.hasData('poll')) return
		input.getData('poll')
		const pinnedParse = input.hasData('pinned') ? coerceMap(input.getData('pinned'), 'rns/ListenAnnounces') : { ok: true, value: [] }
		if (!pinnedParse.ok) return output.sendDone({ error: pinnedParse.error })
		const pinned = /** @type {unknown[]} */ (pinnedParse.value)
		/** @type {Map<string, string>} */
		const pinnedByHash = new Map()
		for (const pair of pinned) {
			if (!Array.isArray(pair) || typeof pair[0] !== 'string' || typeof pair[1] !== 'string') {
				return output.sendDone({ error: errorFromException(new Error('pinned entries are [hash, alias] pairs'), 'rns/ListenAnnounces') })
			}
			pinnedByHash.set(pair[0].toLowerCase(), pair[1])
		}

		const run = async () => {
			ensureListener((await resolveRns(env)).rns)
			const drained = buffer.splice(0, buffer.length)
			const heard = drained.length > 0 ? drained[drained.length - 1].hash : null
			// deduplicate by hash, keeping the most recent announce per peer
			/** @type {Map<string, AnnounceRecord>} */
			const latest = new Map()
			for (const record of drained) latest.set(record.hash, record)
			const peers = [...latest.values()]
				.map((record) => /** @type {[string, string]} */ ([
					record.hash,
					pinnedByHash.get(record.hash) ?? UNVERIFIED_TAG,
				]))
				.sort((a, b) => {
					const pinnedA = pinnedByHash.has(a[0]) ? 0 : 1
					const pinnedB = pinnedByHash.has(b[0]) ? 0 : 1
					return pinnedA - pinnedB
				})
			/** @type {Record<string, unknown>} */
			const result = { peers }
			if (heard) result.heard = heard
			return result
		}
		return run().then((result) => output.sendDone(result)).catch((error) => output.done(errorFromException(/** @type {Error} */ (error), 'rns/ListenAnnounces')))
	})

	return c
}
