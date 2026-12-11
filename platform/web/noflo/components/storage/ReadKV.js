// SPDX-License-Identifier: EUPL-1.2
// storage/ReadKV — reads a durable key-value entry. Emits `missing` (true)
// when the key is absent. Values are MsgPack-decoded on the NoFlo side (see §1).
// Platform component set, docs/components.md section 7.

// @ts-check
import { msgpackDecode } from '../../lib/msgpack.js'
import { ERR_BAD_INPUT, errorEnvelope } from '../../lib/err.js'
import { checkSegment, kvPath } from './common.js'
import { Component } from '../../lib/noflo.js'

/**
 * @param {{ fs: import('../../lib/fs-port.js').FsPort }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	if (!env?.fs) throw new Error('storage/ReadKV requires env.fs')
	const fs = env.fs

	const c = new Component({
		description: 'Reads a durable key-value entry (side effects: reads .kv state)',
		inPorts: {
			ns: { datatype: 'string', control: true, default: '', description: 'Namespace (latched)' },
			key: { datatype: 'string', description: 'Key to read' },
		},
		outPorts: {
			value: { datatype: 'all', description: 'Decoded MsgPack value' },
			missing: { datatype: 'boolean', description: 'True when the key is absent' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('key')) return
		const key = input.getData('key')
		const ns = input.hasData('ns') ? input.getData('ns') : ''
		const checked = checkSegment(ns, 'ns')
		if (!checked.ok) return output.sendDone({ error: checked.error })
		const checkedKey = checkSegment(key, 'key')
		if (!checkedKey.ok) return output.sendDone({ error: checkedKey.error })
		const bytes = fs.read(kvPath(checked.value, checkedKey.value))
		if (bytes === null || bytes.length === 0) return output.sendDone({ missing: true })
		try {
			output.sendDone({ value: msgpackDecode(bytes) })
		} catch (error) {
			const message = error instanceof Error ? error.message : 'stored value is not valid MsgPack'
			return output.sendDone({ error: errorEnvelope(ERR_BAD_INPUT, 'storage/ReadKV', message) })
		}
	})

	return c
}
