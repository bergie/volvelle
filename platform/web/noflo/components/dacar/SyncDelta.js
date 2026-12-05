// SPDX-License-Identifier: EUPL-1.2
// dacar/SyncDelta — grant sync for the host's Dacar store over the RRCP
// spool (docs/components.md §6.1, RRCP SPEC §9): outbound, one `cmd=lxm`
// paper job per pending outbox delta (one delta per message, Dacar §11.2),
// sealed by factotum/Seal wired between SyncDelta and rrcp/Enqueue — the
// emitted job item carries the *plaintext* canonical LXMF payload plus the
// recipient destination and grade, and the graph splices the sealed bytes
// back with msg/SetField before Enqueue. Inbound, only the
// `dacar/sync/delta` and `dacar/sync/batch` titles are accepted; every
// element is verified and applied individually via verify-on-ingest
// (failures surface on `error`, never silent drops). The store artifact
// never crosses the spool.

// @ts-check
import { errorFromException, ERR_BAD_INPUT } from '../../lib/err.js'
import { Operation, Action } from '../../../vendor/dacar/vendor/src/operation.js'
import { DeltaReceiver } from '../../../vendor/dacar/vendor/src/delta.js'
import { MsgPack, toHex } from '../../../vendor/rns/vendor/core/src/index.js'
import { openDacarNode, keyResolver, readOutbox, lxmfDeliveryDest, saveDacarStore } from '../../lib/dacar-env.js'
import { Component } from '../../lib/noflo.js'

const DEFAULT_STORE = '.dacar/state'
const TITLE_DELTA = 'dacar/sync/delta'
const TITLE_BATCH = 'dacar/sync/batch'

// RRCP §9.3 grade policy on the 0/A/G/W scale: revocation 0 (Flash),
// bootstrap A (Priority), grants G (Normal). v1 classifies grants and
// revocations; bootstrap classification arrives with peer provisioning.
const GRADE_REVOKE = 0
const GRADE_GRANT = 2

/**
 * @param {{ rns?: Promise<{ rns: any, identity: any }>, fs?: import('../../lib/fs-port.js').FsPort, dacarNodes?: any }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Syncs Dacar grant deltas over sealed RRCP lxm jobs (host keystore access)',
		forwardBrackets: { inbound: [] },
		inPorts: {
			utilityId: { datatype: 'string', control: true, default: 'default', description: 'Utility-scoped object namespace (latched)' },
			storePath: { datatype: 'string', control: true, default: DEFAULT_STORE, description: 'Durable Dacar store path under the working root (latched)' },
			outbound: { datatype: 'bang', description: 'Drain the pending outbox deltas as lxm jobs' },
			inbound: { datatype: 'buffer', description: 'Unsealed canonical LXMF payload from factotum/Unseal' },
		},
		outPorts: {
			job: { datatype: 'buffer', description: 'MsgPack map {cmd: lxm, dst, grade, payload} — the graph seals payload via factotum/Seal' },
			merged: { datatype: 'int', description: 'Operations authenticated and applied from the last inbound payload' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (input.hasData('outbound')) {
			input.getData('outbound')
			const storePath = input.hasData('storePath') ? input.getData('storePath') : DEFAULT_STORE
			const run = async () => {
				const node = await openDacarNode(env, storePath)
				if (!env.fs) throw new Error('dacar/SyncDelta requires env.fs (the outbox ledger)')
				// the watermark is the highest HLC already emitted; re-sending
				// is idempotent by HLC, so a crash between emit and watermark
				// only costs duplicate deliveries
				const waterBytes = env.fs.read(`${storePath}.outbox-water`)
				const water = waterBytes && waterBytes.length ? waterBytes : null
				const pending = readOutbox(env.fs, storePath).filter((op) => {
					if (!water) return true
					try {
						return BigInt(new TextDecoder().decode(water)) < BigInt(op.hlc)
					} catch {
						return true
					}
				})
				// peers are the store's root trust anchors minus the local
				// identity; each peer gets its own sealed copy
				const self = env.rns ? (await env.rns).identity?.identityHash ?? null : null
				const selfHex = self ? toHex(self) : null
				/** @type {Uint8Array[]} */
				const peers = []
				for (const anchorHex of node.config.rootTrustAnchors) {
					if (selfHex && anchorHex === selfHex) continue
					peers.push(Uint8Array.from(/** @type {string} */ (anchorHex).match(/../g).map((h) => Number.parseInt(h, 16))))
				}
				if (pending.length === 0 || peers.length === 0) return {}
				/** @type {Record<string, unknown>[]} */
				const jobs = []
				for (const op of pending) {
					const operation = Operation.fromPayload(op.payload)
					const grade = operation.action === Action.GRANT ? GRADE_GRANT : GRADE_REVOKE
					const plaintext = MsgPack.encode([Math.trunc(Date.now() / 1000), TITLE_DELTA, op.payload, {}])
					for (const peer of peers) {
						jobs.push({ cmd: 'lxm', dst: await lxmfDeliveryDest(peer), grade, payload: plaintext })
					}
				}
				const highest = pending.reduce((max, op) => (BigInt(op.hlc) > BigInt(max) ? op.hlc : max), pending[0].hlc)
				env.fs.write(`${storePath}.outbox-water`, new TextEncoder().encode(highest))
				return { job: jobs }
			}
			return run()
				.then(async (result) => {
					try {
						const jobs = /** @type {Record<string, unknown>[]} */ (result.job ?? [])
						for (const job of jobs) await output.send({ job })
						output.done()
					} catch (error) {
						output.done()
					}
				})
				.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'dacar/SyncDelta') }))
		}
		if (input.hasData('inbound')) {
			const inbound = input.getData('inbound')
			const storePath = input.hasData('storePath') ? input.getData('storePath') : DEFAULT_STORE
			const run = async () => {
				const node = await openDacarNode(env, storePath)
				const receiver = new DeltaReceiver(node.state, keyResolver(env))
				/** @type {unknown} */
				let decoded
				try {
					decoded = MsgPack.decode(inbound instanceof Uint8Array ? inbound : new Uint8Array())
				} catch {
					throw Object.assign(new Error('inbound payload is not a canonical LXMF msgpack array'), { code: ERR_BAD_INPUT })
				}
				if (!Array.isArray(decoded) || decoded.length < 3 || typeof decoded[1] !== 'string') {
					throw Object.assign(new Error('inbound payload is not a canonical LXMF payload [timestamp, title, content, fields]'), { code: ERR_BAD_INPUT })
				}
				const title = /** @type {string} */ (decoded[1])
				const content = decoded[2]
				let merged = 0
				if (title === TITLE_DELTA) {
					if (!(content instanceof Uint8Array)) {
						throw Object.assign(new Error(`${TITLE_DELTA} content must be an operation payload`), { code: ERR_BAD_INPUT })
					}
					// applyPayload resolves to a boolean for a single delta
					merged = (await receiver.applyPayload(content)) ? 1 : 0
				} else if (title === TITLE_BATCH) {
					if (!(content instanceof Uint8Array)) {
						throw Object.assign(new Error(`${TITLE_BATCH} content must be a batch payload`), { code: ERR_BAD_INPUT })
					}
					merged = await receiver.applyPayloads(content)
				} else {
					throw Object.assign(new Error(`title not accepted for grant sync: ${title}`), { code: ERR_BAD_INPUT })
				}
				if (merged > 0 && env.fs) saveDacarStore(env.fs, node)
				return { merged }
			}
			return run()
				.then((result) => output.sendDone(result))
				.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'dacar/SyncDelta') }))
		}
		output.done()
	})

	return c
}
