// SPDX-License-Identifier: EUPL-1.2
// rrcp/Receive — ingests an inbound RRCP envelope (packet bytes, or a blob
// ref from rns/ReceiveResource), runs the §5 dispatch pipeline (replay
// check, expiry, Dacar authorization of the cap token, handler commit),
// records custody accounting, and emits the compressed custody reply plus
// the delivered payload (docs/components.md §6, RRCP SPEC.md §4–§5).
//
// Spec amendment (recorded in the doc): the link-attested sender identity
// rides in as the `senderHash` latch, per RRCP §4.1 — an unattested src
// claim never authorizes a link-delivered job.

// @ts-check
import { errorFromException, ERR_MISSING } from '../../lib/err.js'
import { rrcpSpool, rrcpPolicy } from '../../lib/rrcp-env.js'
import { Component } from '../../lib/noflo.js'

/**
 * Build a compressed custody signal (RRCP SPEC.md §4.2): a grade-0
 * administrative record replying to one received job's custody/report
 * flags. Payload lines carry `accepted=<id>[,<id>…]` and
 * `rejected=<id>:<reason>[,…]` — never header args.
 *
 * @param {any} envelope the received envelope
 * @param {{ id: string, status: string, reason?: string }} receipt
 * @param {string} srcHex our identity hash
 * @returns {Uint8Array} the CCS wire bytes
 */
function custodySignal(envelope, receipt, srcHex) {
	// delivered and duplicate both mean the sender's custody can release;
	// expired and rejected are terminal rejections with their reason
	const accepted = receipt.status === 'delivered' || receipt.status === 'duplicate'
	const payload = accepted
		? `accepted=${receipt.id}`
		: `rejected=${receipt.id}:${receipt.reason ?? receipt.status}`
	const lines = [
		'v=1',
		`id=${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`,
		'grade=0',
		`src=${srcHex}`,
		`dst=${envelope.fields.src ?? ''}`,
		`created=${Math.trunc(Date.now() / 1000)}`,
		'ttl=604800',
		'cmd=rrcp-ccs',
	]
	const header = lines.join('\n')
	const wire = new Uint8Array(header.length + 2 + payload.length)
	wire.set(new TextEncoder().encode(header), 0)
	wire.set([0x0a, 0x0a], header.length)
	wire.set(new TextEncoder().encode(payload), header.length + 2)
	return wire
}

/**
 * @param {{ rns?: Promise<{ rns: any, identity: any }>, fs?: import('../../lib/fs-port.js').FsPort, rrcpSpools?: any, rrcpPolicies?: any }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Receives RRCP envelopes: ingest, authorize, commit, and signal custody',
		forwardBrackets: { packetIn: [], resourceIn: [] },
		inPorts: {
			spoolDir: { datatype: 'string', control: true, default: 'spool/rrcp', description: 'Spool root under the working root (latched)' },
			senderHash: { datatype: 'string', control: true, description: 'Link-attested sender identity hash, 32-hex (from rns/ReceivePacket peerHash)' },
			packetIn: { datatype: 'buffer', description: 'One inbound envelope (RRCP wire form)' },
			resourceIn: { datatype: 'string', description: 'Blob ref of an envelope delivered as a Resource' },
		},
		outPorts: {
			reply: { datatype: 'buffer', description: 'The compressed custody signal (CCS) for the received job' },
			delivered: { datatype: 'buffer', description: 'MsgPack record {id, cmd, args, src, payload} of the delivered job' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	/**
	 * Ingest + dispatch one envelope.
	 *
	 * @param {Uint8Array} wire
	 * @param {string | undefined} senderHex
	 * @param {string} spoolDir
	 * @returns {Promise<{ reply?: Uint8Array, delivered?: Record<string, unknown> }>}
	 */
	async function ingest(wire, senderHex, spoolDir) {
		const spool = await rrcpSpool(env, spoolDir)
		const policy = await rrcpPolicy(env, spoolDir)
		const envelope = await spool.receive(wire)
		const senderHash = senderHex
			? Uint8Array.from(senderHex.match(/../g).map((h) => Number.parseInt(h, 16)))
			: null
		// dispatch: dedup, expiry, Dacar authorization, allowlisted handlers.
		// The §6.2 sync verbs pass through — the graph's sync logic (rrcp/
		// ApplyDelta) owns the actual processing; unknown commands are rejected
		const passthrough = async () => {}
		const { Dispatcher } = await import('../../../vendor/rrcp/vendor/rrcp/src/dispatcher.js')
		const dispatcher = new Dispatcher(spool, policy, { 'sync-manifest': passthrough, 'sync-delta': passthrough, 'sync-pull': passthrough }, Math.trunc(Date.now() / 1000))
		const receipts = await dispatcher.processRx({ bearer: 'link', senderHash })
		const receipt = receipts[receipts.length - 1]
		/** @type {Record<string, unknown>} */
		const result = {}
		if (receipt.custody || receipt.reportDelivery) {
			const { identity } = await (env.rns ?? Promise.reject(new Error('rrcp/Receive requires env.rns')))
			result.reply = custodySignal(envelope, { id: receipt.id, status: receipt.status, reason: receipt.reason }, [...identity.identityHash].map((b) => b.toString(16).padStart(2, '0')).join(''))
		}
		if (receipt.status === 'delivered') {
			result.delivered = {
				id: receipt.id,
				cmd: envelope.cmd,
				args: envelope.fields.args ?? '',
				src: envelope.fields.src ?? '',
				payload: envelope.payload,
			}
		}
		if (receipt.status === 'rejected' || receipt.status === 'expired') {
			return { error: errorFromException(new Error(`job ${receipt.id} ${receipt.status}${receipt.reason ? `: ${receipt.reason}` : ''}`), 'rrcp/Receive') }
		}
		return result
	}

	c.process((input, output) => {
		const spoolDir = input.hasData('spoolDir') ? input.getData('spoolDir') : 'spool/rrcp'
		const senderHash = input.hasData('senderHash') ? /** @type {string} */ (input.getData('senderHash')) : undefined

		if (input.hasData('resourceIn')) {
			const ref = input.getData('resourceIn')
			const run = async () => {
				if (!env.fs) throw new Error('rrcp/Receive requires env.fs (blob staging)')
				const wire = env.fs.read(`blobs/${ref}`)
				if (!wire) {
					return { error: errorFromException(new Error(`resource envelope ${ref} not found`), 'rrcp/Receive', ERR_MISSING) }
				}
				const result = await ingest(wire, senderHash, spoolDir)
				env.fs.remove(`blobs/${ref}`)
				return result
			}
			return run()
				.then((result) => Object.keys(result).length > 0 ? output.sendDone(result) : output.done())
				.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'rrcp/Receive') }))
		}
		if (input.hasData('packetIn')) {
			const packet = input.getData('packetIn')
			const run = async () => {
				if (!(packet instanceof Uint8Array) || packet.length === 0) {
					return { error: errorFromException(new Error('packetIn must be RRCP envelope bytes'), 'rrcp/Receive') }
				}
				return await ingest(packet, senderHash, spoolDir)
			}
			return run()
				.then((result) => Object.keys(result).length > 0 ? output.sendDone(result) : output.done())
				.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'rrcp/Receive') }))
		}
		output.done()
	})

	return c
}
