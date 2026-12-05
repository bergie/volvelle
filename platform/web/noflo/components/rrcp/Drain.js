// SPDX-License-Identifier: EUPL-1.2
// rrcp/Drain — evaluates the outbound queue's batch thresholds, signals
// demand, and transmits one eligible job per tick/flush over the latched
// link slot: small envelopes as `packetOut`, oversized ones as
// `resourceOut` blob refs (the graph routes them to rns/SendPacket /
// rns/SendResource). `custodyIn` processes a CCS accepted signal, releasing
// the job's custody copy. Transmitted jobs move to custody until the peer's
// CCS releases them (RRCP SPEC.md §4.2).

// @ts-check
import { errorFromException } from '../../lib/err.js'
import { rrcpSpool, gradeLetter } from '../../lib/rrcp-env.js'
import { slotRecord } from '../../lib/rns-env.js'
import { Component } from '../../lib/noflo.js'

const GRADE_RANK = { '0': 0, A: 1, G: 2, W: 3 }
/* The §4.2 custody retransmit timeout: the engine's canonical default
   (vendor/rrcp transport.js CUSTODY_RETRY_SECONDS), mirrored here rather
   than imported — the vendored transport module stays untouched. */
const CUSTODY_RETRY_SECONDS = 300

/**
 * @param {{ rns?: Promise<{ rns: any, identity: any }>, fs?: import('../../lib/fs-port.js').FsPort, rrcpSpools?: any, linkTable?: any }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Drains the RRCP outbound queue over an RNS link (side effects: spool custody moves)',
		forwardBrackets: { tick: [], flush: [] },
		inPorts: {
			spoolDir: { datatype: 'string', control: true, default: 'spool/rrcp', description: 'Spool root under the working root (latched)' },
			minBytes: { datatype: 'int', control: true, default: 0, description: 'Batch byte threshold (latched)' },
			maxAge: { datatype: 'int', control: true, default: 0, description: 'Batch age threshold in seconds (latched)' },
			availGrade: { datatype: 'int', control: true, default: 3, description: "The link's RRCP max grade, 0..3 (latched)" },
			link: { datatype: 'int', control: true, description: 'Active link slot 1..4 (latched)' },
			tick: { datatype: 'int', description: 'Unix seconds from clock/Tick; evaluates the queue' },
			flush: { datatype: 'bang', description: 'Force a drain evaluation now' },
			custodyIn: { datatype: 'buffer', description: 'A CCS envelope releasing one custody job' },
		},
		outPorts: {
			demand: { datatype: 'int', description: '1 when the queue deserves a link, 0 otherwise' },
			dest: { datatype: 'string', description: 'Identity hash of the highest-priority job recipient' },
			packetOut: { datatype: 'buffer', description: 'One envelope, ready for rns/SendPacket' },
			resourceOut: { datatype: 'string', description: 'Blob ref of an oversized envelope, for rns/SendResource' },
			state: { datatype: 'buffer', description: 'MsgPack outbox-item state {id, grade, status, filename}' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	/** The link MDU: envelopes above this go out as blob Resources. */
	const LINK_MDU = 431

	c.process((input, output) => {
		if (input.hasData('custodyIn')) {
			const custodyIn = input.getData('custodyIn')
			const spoolDir = input.hasData('spoolDir') ? input.getData('spoolDir') : 'spool/rrcp'
			const run = async () => {
				const spool = await rrcpSpool(env, spoolDir)
				const text = new TextDecoder('utf-8', { fatal: false }).decode(custodyIn)
				// a CCS administrative record (RRCP SPEC.md §4.2): cmd=rrcp-ccs
				// grade=0, payload lines accepted=<id>[,<id>…] and
				// rejected=<id>:<reason>[,…] — accepted and terminal rejections
				// release custody; anything else requeues on the retry clock
				const parts = text.split('\n\n')
				const header = parts[0] ?? ''
				const fields = {}
				for (const line of header.split('\n')) {
					const eq = line.indexOf('=')
					if (eq > 0) fields[line.slice(0, eq)] = line.slice(eq + 1)
				}
				if (fields.cmd !== 'rrcp-ccs') return {}
				const payload = parts.slice(1).join('\n')
				/** @type {string[]} */
				const accepted = []
				/** @type {string[]} */
				const rejected = []
				for (const line of payload.split('\n')) {
					if (line.startsWith('accepted=')) accepted.push(...line.slice(9).split(',').filter(Boolean))
					else if (line.startsWith('rejected=')) rejected.push(...line.slice(9).split(',').filter(Boolean).map((token) => token.split(':')[0]))
				}
				if (accepted.length === 0 && rejected.length === 0) {
					return { error: errorFromException(new Error('CCS carries no receipt ids'), 'rrcp/Drain', 2) }
				}
				// release custody through the engine's canonical clear (SPEC
				// §4.2): accepted and terminal rejections both clear the queue
				const jobs = await spool.jobs('custody')
				const removed = await spool.clearCustody([...accepted, ...rejected])
				/** @type {Array<{ id: string, grade: string, status: string, filename: string }>} */
				const states = []
				for (const id of removed) {
					const job = jobs.find((j) => j.envelope.id === id)
					if (!job) continue
					states.push({ id, grade: job.envelope.grade, status: rejected.includes(id) ? 'rejected' : 'delivered', filename: job.envelope.filename })
				}
				// one outbox-item per packet, per the state port contract
				if (states.length === 1) return { state: states[0] }
				return states.length > 1 ? { state: states } : {}
			}
			return run()
				.then((result) => output.sendDone(result))
				.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'rrcp/Drain') }))
		}
		if (input.hasData('tick') || input.hasData('flush')) {
			if (input.hasData('tick')) input.getData('tick')
			if (input.hasData('flush')) input.getData('flush')
			const spoolDir = input.hasData('spoolDir') ? input.getData('spoolDir') : 'spool/rrcp'
			const minBytes = input.hasData('minBytes') ? input.getData('minBytes') : 0
			const maxAge = input.hasData('maxAge') ? input.getData('maxAge') : 0
			const availGrade = input.hasData('availGrade') ? input.getData('availGrade') : 3
			const now = Math.trunc(Date.now() / 1000)
			const run = async () => {
				const spool = await rrcpSpool(env, spoolDir)
				// the §4.2 retry clock: unacknowledged custody jobs past the
				// retransmit timeout requeue for another pass (the engine's
				// canonical default, 300 s; mtime-based, so re-sends reset it)
				const retried = await spool.retryStaleCustody(now, CUSTODY_RETRY_SECONDS)
				for (const envelope of retried) {
					output.send({ state: { id: envelope.id, grade: envelope.grade, status: 'requeued', filename: envelope.filename } })
				}
				const availRank = GRADE_RANK[gradeLetter(/** @type {number} */ (availGrade))] ?? 3
				const jobs = (await spool.jobs('tx')).filter((job) => (GRADE_RANK[job.envelope.grade] ?? 3) <= availRank)
				if (jobs.length === 0) {
					await spool.purgeExpired(now)
					return { demand: 0 }
				}
				const pendingBytes = jobs.reduce((n, job) => n + (job.envelope.payload.length || 1), 0)
				const oldest = jobs.reduce((old, job) => Math.min(old, job.envelope.created), now)
				const age = now - oldest
				// purge expired jobs while evaluating
				await spool.purgeExpired(now)
				const deserves = pendingBytes >= (minBytes > 0 ? minBytes : Number.POSITIVE_INFINITY) || age >= (maxAge > 0 ? maxAge : Number.POSITIVE_INFINITY)
				const demandValue = /** @type {boolean} */ (deserves) || minBytes === 0 && maxAge === 0 ? 1 : 0
				/** @type {Record<string, unknown>} */
				const result = { demand: demandValue }
				if (demandValue) result.dest = jobs[0].envelope.fields.dst
				// transmit one job per evaluation when the link is up
				const linkSlot = input.hasData('link') ? input.getData('link') : -1
				const record = linkSlot >= 1 && linkSlot <= 4 ? slotRecord(env, linkSlot) : null
				if (record?.link && jobs.length > 0) {
					const job = jobs[0]
					const envelope = job.envelope
					const wire = envelope.serialize()
					if (wire.length <= LINK_MDU) {
						result.packetOut = wire
					} else {
						const ref = `rrcp/${envelope.id}.rrcp`
						env.fs?.write(`blobs/${ref}`, wire)
						result.resourceOut = ref
					}
					await spool.toCustody(envelope)
					result.state = { id: envelope.id, grade: envelope.grade, status: 'custody', filename: envelope.filename }
				}
				return result
			}
			return run()
				.then((result) => output.sendDone(result))
				.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'rrcp/Drain') }))
		}
		output.done()
	})

	return c
}
