// SPDX-License-Identifier: EUPL-1.2
// rrcp/ApplyDelta — the local half of folder sync: applies inbound sync
// deliveries to a share with atomic staging and .conflict-loser
// preservation (docs/components.md section 6; SPEC.md section 6 via the
// vendored @reticulum/rrcp engine).
//
// Three delivery kinds are dispatched by payload shape:
//   sync delta  — `#! rncp-file` / `#! rncp-del` records: applied to the
//                 share; the applied file count goes to `synced`
//   sync pull   — newline-delimited relative paths: answered with the
//                 outbound file delta on `enqueue`
//   sync manifest — `path=` ndb lines: compared against the local index;
//                 missing files produce a pull request on `enqueue`, local
//                 newer changes produce a push delta on `enqueue`, and
//                 incomparable version vectors land on `conflict`
//
// Share state convention: the share index persists at <root>/.rrcp-index.
//
// Platform component set, docs/components.md section 6.

// @ts-check
import { adaptFsPort } from '../../lib/rrcp-fs.js'
import { DEFAULT_IGNORE, SyncIndex } from '../../../vendor/rrcp/vendor/rrcp/src/sync/index.js'
import { SyncEngine } from '../../../vendor/rrcp/vendor/rrcp/src/sync/engine.js'
import { errorEnvelope, ERR_BAD_INPUT, errorFromException } from '../../lib/err.js'
import { Component } from '../../lib/noflo.js'

/**
 * Load or create the durable share index under the fs port.
 *
 * @param {ReturnType<typeof adaptFsPort>} fs
 * @param {string} root
 * @param {string} nodeId
 * @returns {Promise<SyncIndex>}
 */
async function loadIndex(fs, root, nodeId) {
	const raw = await fs.readFile(`${root}/.rrcp-index`).catch(() => null)
	if (raw !== null) return SyncIndex.parse(new TextDecoder().decode(raw))
	const share = root.split('/').filter(Boolean).pop() ?? root
	return new SyncIndex(share, root, nodeId, 0, 65536, [...DEFAULT_IGNORE])
}

/**
 * @param {{ fs: import('../../lib/fs-port.js').FsPort }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	if (!env?.fs) throw new Error('rrcp/ApplyDelta requires env.fs')
	const fs = adaptFsPort(env.fs)

	const c = new Component({
		description: 'Applies inbound sync deliveries to a share (side effects: writes share files and index)',
		forwardBrackets: { delivery: [] },
		inPorts: {
			root: { datatype: 'string', control: true, default: '', description: 'Share root path under the working directory (latched)' },
			nodeId: { datatype: 'string', control: true, default: '', description: 'Local node name for version vectors (latched)' },
			delivery: { datatype: 'buffer', description: 'Sync delta, pull request, or manifest payload' },
		},
		outPorts: {
			enqueue: { datatype: 'buffer', description: 'Outbound payload for rrcp/Enqueue (pull request, push delta, or file delta)' },
			conflict: { datatype: 'all', description: 'MsgPack array of preserved conflict paths' },
			synced: { datatype: 'int', description: 'Files applied by an inbound delta' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('root', 'nodeId', 'delivery')) return
		const root = input.getData('root')
		const nodeId = input.getData('nodeId')
		const delivery = input.getData('delivery')
		if (!(delivery instanceof Uint8Array)) {
			return output.sendDone({ error: errorEnvelope(ERR_BAD_INPUT, 'rrcp/ApplyDelta', 'delivery must be raw Bytes') })
		}
		const run = async () => {
			const index = await loadIndex(fs, root, nodeId)
			const engine = new SyncEngine(index, root, fs)
			/** @type {Uint8Array[]} */
			const jobs = []
			/** @type {Record<string, unknown>} */
			const result = {}
			const head = new TextDecoder().decode(delivery.subarray(0, 10))
			if (head.startsWith('#! rncp-')) {
				// sync delta: apply and report
				const applied = await engine.applyDelta(delivery)
				await fs.writeFile(`${root}/.rrcp-index`, new TextEncoder().encode(index.serialize()))
				result.synced = applied.written.length + applied.deleted.length
				result.conflict = applied.conflicts.map(([path]) => path)
			} else if (!new TextDecoder().decode(delivery).startsWith('path=')) {
				// sync pull: newline-delimited relative paths → file delta
				const paths = new TextDecoder().decode(delivery).split('\n').map((line) => line.trim()).filter(Boolean)
				if (paths.length > 0) {
					jobs.push(await engine.buildPullDelta(paths))
				}
				await fs.writeFile(`${root}/.rrcp-index`, new TextEncoder().encode(index.serialize()))
			} else {
				// sync manifest: pull requests, push delta, conflicts
				const decision = await engine.receiveManifest(delivery)
				await fs.writeFile(`${root}/.rrcp-index`, new TextEncoder().encode(index.serialize()))
				result.conflict = decision.conflicts
				if (decision.pull.length > 0) {
					jobs.push(new TextEncoder().encode(`${decision.pull.join('\n')}\n`))
				}
				if (decision.delta.length > 0) {
					jobs.push(decision.delta)
				}
			}
			return { jobs, result }
		}
		return run()
			.then(async ({ jobs, result }) => {
				// each job is a separate outbound payload for rrcp/Enqueue;
				// fan-out awaits edge admission per the NoFlo backpressure rules
				const sendAll = async () => {
					for (const job of jobs) {
						await output.send({ enqueue: job })
					}
					output.sendDone(result)
				}
				sendAll().catch((error) => output.done(error))
			})
			.catch((error) => output.done(error))
	})

	return c
}
