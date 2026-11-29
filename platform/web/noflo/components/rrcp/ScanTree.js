// SPDX-License-Identifier: EUPL-1.2
// rrcp/ScanTree — walks a share root, updates the durable share index, and
// emits the sync-manifest payload for rrcp/Enqueue (docs/components.md
// section 6; SPEC.md section 6 via the vendored @reticulum/rrcp scanner).
//
// Share state convention: the share index persists at <root>/.rrcp-index
// (ndb text); the share name is the root's last path segment. The index is
// excluded from scans via the default ignore set (".*").
//
// Platform component set, docs/components.md section 6.

// @ts-check
import { adaptFsPort } from '../../lib/rrcp-fs.js'
import { DEFAULT_IGNORE, SyncIndex } from '../../../vendor/rrcp/vendor/rrcp/src/sync/index.js'
import { SyncEngine } from '../../../vendor/rrcp/vendor/rrcp/src/sync/engine.js'
import { errorFromException } from '../../lib/err.js'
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
	if (!env?.fs) throw new Error('rrcp/ScanTree requires env.fs')
	const fs = adaptFsPort(env.fs)

	const c = new Component({
		description: 'Scans a share root into a sync manifest (side effects: reads/writes the share index)',
		forwardBrackets: { scan: [] },
		inPorts: {
			root: { datatype: 'string', control: true, default: '', description: 'Share root path under the working directory (latched)' },
			nodeId: { datatype: 'string', control: true, default: '', description: 'Local node name for version vectors (latched)' },
			scan: { datatype: 'bang', description: 'Walk the tree and emit the manifest' },
		},
		outPorts: {
			manifest: { datatype: 'buffer', description: 'Sync-manifest payload for rrcp/Enqueue' },
			pending: { datatype: 'int', description: 'Entries this scan changed' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('root', 'nodeId', 'scan')) return
		const root = input.getData('root')
		const nodeId = input.getData('nodeId')
		input.getData('scan')
		const run = async () => {
			const index = await loadIndex(fs, root, nodeId)
			const engine = new SyncEngine(index, root, fs)
			const result = await engine.scan()
			await fs.writeFile(`${root}/.rrcp-index`, new TextEncoder().encode(index.serialize()))
			return { manifest: engine.manifestPayload(), pending: result.changed.length }
		}
		return run().catch((error) => ({ error: errorFromException(/** @type {Error} */ (error), 'rrcp/ScanTree') }))
	})

	return c
}
