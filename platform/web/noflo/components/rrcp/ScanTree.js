// SPDX-License-Identifier: EUPL-1.2
// rrcp/ScanTree — walks a share root against its durable index and emits the
// sync-manifest item for rrcp/Enqueue (docs/components.md §6, RRCP SPEC
// §6.1 via the vendored @reticulum/rrcp sync engine). The share index
// persists at `<root>/.rrcp-index` (ndb text); the share name is the root's
// last path segment; the index is excluded from scans by the default ignore
// set (`.*`). Content changes bump version vectors, vanished files become
// tombstones, and the scan-changed count rides on `pending`.

// @ts-check
import { errorFromException, ERR_BAD_INPUT } from '../../lib/err.js'
import { adaptFsPort } from '../../lib/rrcp-fs.js'
import { SyncIndex } from '../../../vendor/rrcp/vendor/rrcp/src/sync/index.js'
import { SyncEngine } from '../../../vendor/rrcp/vendor/rrcp/src/sync/engine.js'
import { Component } from '../../lib/noflo.js'

const decoder = new TextDecoder()
const encoder = new TextEncoder()

/**
 * Open (or seed) the durable share index for a root, then wrap it in the
 * local sync engine.
 *
 * @param {import('../../lib/fs-port.js').FsPort} fs
 * @param {string} root
 * @param {string} nodeId
 * @returns {Promise<{ engine: import('../../../vendor/rrcp/vendor/rrcp/src/sync/engine.js').SyncEngine, persist: () => void }>}
 */
async function openShare(fs, root, nodeId) {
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
 * @param {{ fs?: import('../../lib/fs-port.js').FsPort }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Scans a share root and emits the sync-manifest item for rrcp/Enqueue',
		inPorts: {
			root: { datatype: 'string', control: true, description: 'Share root under the working root (latched)' },
			nodeId: { datatype: 'string', control: true, description: 'This node\u2019s name in the version vectors (latched)' },
			scan: { datatype: 'bang', description: 'Walk the share and emit the manifest' },
		},
		outPorts: {
			manifest: { datatype: 'buffer', description: 'MsgPack map {cmd: sync-manifest, share, payload} for rrcp/Enqueue' },
			pending: { datatype: 'int', description: 'Entries this scan changed (contents or tombstones)' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('scan')) return output.done()
		input.getData('scan')
		const root = input.hasData('root') ? input.getData('root') : ''
		const nodeId = input.hasData('nodeId') ? input.getData('nodeId') : ''
		const run = async () => {
			if (typeof root !== 'string' || root === '' || root.split('/').includes('..')) {
				throw Object.assign(new Error('root must be a non-empty path without traversal'), { code: ERR_BAD_INPUT })
			}
			if (typeof nodeId !== 'string' || !/^[0-9A-Za-z][0-9A-Za-z_-]*$/.test(nodeId)) {
				throw Object.assign(new Error('nodeId must be a share-index node name'), { code: ERR_BAD_INPUT })
			}
			if (!env.fs) throw new Error('rrcp/ScanTree requires env.fs (the working filesystem port)')
			const share = await openShare(env.fs, root, nodeId)
			const result = await share.engine.scan()
			share.persist()
			return {
				manifest: { cmd: 'sync-manifest', share: root.split('/').filter(Boolean).pop(), payload: share.engine.manifestPayload() },
				pending: result.changed.length,
			}
		}
		return run()
			.then((result) => output.sendDone(result))
			.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'rrcp/ScanTree') }))
	})

	return c
}
