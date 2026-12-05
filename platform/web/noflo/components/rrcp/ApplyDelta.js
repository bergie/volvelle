// SPDX-License-Identifier: EUPL-1.2
// rrcp/ApplyDelta — the share-side half of folder sync (docs/components.md
// §6, RRCP SPEC §6.2 via the vendored @reticulum/rrcp sync engine). One
// delivery in, three shapes dispatched:
//  - `#! rncp-file` / `#! rncp-del` delta records are applied to the share
//    (synced = applied files, `.sync-conflict-*` losers on `conflict`);
//  - a newline-delimited path list is a sync-pull request, answered with
//    the file delta on `enqueue`;
//  - `path=` manifest lines are compared against the local index,
//    producing a sync-pull request and/or a push delta on `enqueue` (one
//    job per packet) and incomparable version vectors on `conflict`.
// The share index persists at `<root>/.rrcp-index`; applying a delta adopts
// the incoming version vector verbatim and never bumps the local counter.

// @ts-check
import { errorFromException, ERR_BAD_INPUT } from '../../lib/err.js'
import { adaptFsPort } from '../../lib/rrcp-fs.js'
import { SyncIndex } from '../../../vendor/rrcp/vendor/rrcp/src/sync/index.js'
import { SyncEngine } from '../../../vendor/rrcp/vendor/rrcp/src/sync/engine.js'
import { Component } from '../../lib/noflo.js'

const decoder = new TextDecoder()
const encoder = new TextEncoder()

/**
 * @param {import('../../lib/fs-port.js').FsPort} fs
 * @param {string} root
 * @param {string} nodeId
 * @returns {{ engine: import('../../../vendor/rrcp/vendor/rrcp/src/sync/engine.js').SyncEngine, persist: () => void }}
 */
function openShare(fs, root, nodeId) {
	const stored = fs.read(`${root}/.rrcp-index`)
	const share = root.split('/').filter(Boolean).pop() ?? ''
	const index = stored && stored.length ? SyncIndex.parse(decoder.decode(stored)) : new SyncIndex(share, root, nodeId)
	const engine = new SyncEngine(index, root, adaptFsPort(fs))
	return {
		engine,
		persist: () => fs.write(`${root}/.rrcp-index`, encoder.encode(index.serialize())),
	}
}

/**
 * Classify a delivery payload into its §6.2 shape.
 *
 * @param {Uint8Array} payload
 * @returns {'delta' | 'manifest' | 'pull'}
 */
function deliveryShape(payload) {
	const text = decoder.decode(payload)
	const firstLine = text.split('\n', 1)[0] ?? ''
	if (firstLine.startsWith('#! ')) return 'delta'
	if (firstLine.startsWith('path=')) return 'manifest'
	return 'pull'
}

/**
 * @param {{ fs?: import('../../lib/fs-port.js').FsPort }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Applies inbound folder-sync deliveries and answers with sync jobs',
		inPorts: {
			root: { datatype: 'string', control: true, description: 'Share root under the working root (latched)' },
			nodeId: { datatype: 'string', control: true, description: 'This node\u2019s name in the version vectors (latched)' },
			delivery: { datatype: 'buffer', description: 'One delivery payload from rrcp/Receive' },
		},
		outPorts: {
			enqueue: { datatype: 'buffer', description: 'MsgPack map {cmd: sync-delta|sync-pull, share, payload} for rrcp/Enqueue' },
			conflict: { datatype: 'buffer', description: 'MsgPack array of conflicted or preserved paths' },
			synced: { datatype: 'int', description: 'Files applied from a delta delivery' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('delivery')) return output.done()
		const delivery = input.getData('delivery')
		const root = input.hasData('root') ? input.getData('root') : ''
		const nodeId = input.hasData('nodeId') ? input.getData('nodeId') : ''
		const run = async () => {
			if (!(delivery instanceof Uint8Array) || delivery.length === 0) {
				throw Object.assign(new Error('delivery must be a non-empty payload'), { code: ERR_BAD_INPUT })
			}
			if (typeof root !== 'string' || root === '' || root.split('/').includes('..')) {
				throw Object.assign(new Error('root must be a non-empty path without traversal'), { code: ERR_BAD_INPUT })
			}
			if (!env.fs) throw new Error('rrcp/ApplyDelta requires env.fs (the working filesystem port)')
			const share = openShare(env.fs, root, nodeId)
			const shareName = root.split('/').filter(Boolean).pop() ?? ''
			const shape = deliveryShape(delivery)
			if (shape === 'delta') {
				const result = await share.engine.applyDelta(delivery)
				share.persist()
				/** @type {unknown[] | undefined} */
				let conflicts
				if (result.conflicts.length > 0) conflicts = result.conflicts.map(([, preserved]) => preserved)
				return { synced: result.written.length + result.deleted.length, ...(conflicts ? { conflict: conflicts } : {}) }
			}
			if (shape === 'manifest') {
				const decision = await share.engine.receiveManifest(delivery)
				/** @type {Record<string, unknown>[]} */
				const jobs = []
				if (decision.pull.length > 0) {
					jobs.push({ cmd: 'sync-pull', share: shareName, payload: encoder.encode(`${decision.pull.join('\n')}\n`) })
				}
				if (decision.delta.length > 0) {
					jobs.push({ cmd: 'sync-delta', share: shareName, payload: decision.delta })
				}
				return { jobs, ...(decision.conflicts.length > 0 ? { conflict: decision.conflicts } : {}) }
			}
			// sync-pull request: answer with the file delta for the paths
			const paths = decoder.decode(delivery).split('\n').map((line) => line.trim()).filter(Boolean)
			if (paths.length === 0) {
				throw Object.assign(new Error('pull delivery carries no paths'), { code: ERR_BAD_INPUT })
			}
			const delta = await share.engine.buildPullDelta(paths)
			if (delta.length === 0) return {}
			return { jobs: [{ cmd: 'sync-delta', share: shareName, payload: delta }] }
		}
		return run()
			.then((result) => {
				const jobs = /** @type {Record<string, unknown>[] | undefined} */ (result.jobs)
				if (jobs) {
					for (const job of jobs) output.send({ enqueue: job })
					delete result.jobs
				}
				output.sendDone(/** @type {any} */ (result))
			})
			.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'rrcp/ApplyDelta') }))
	})

	return c
}
