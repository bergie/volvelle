// SPDX-License-Identifier: EUPL-1.2
// storage/DeleteKV — removes a durable key-value entry. Deleting an absent
// key still reports success (the end state is what matters).
// Platform component set, docs/components.md section 7.

// @ts-check
import { checkSegment, kvPath } from './common.js'
import { Component } from '../../lib/noflo.js'

/**
 * @param {{ fs: import('../../lib/fs-port.js').FsPort }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	if (!env?.fs) throw new Error('storage/DeleteKV requires env.fs')
	const fs = env.fs

	const c = new Component({
		description: 'Removes a durable key-value entry (side effects: deletes .kv state)',
		inPorts: {
			ns: { datatype: 'string', control: true, default: '', description: 'Namespace (latched)' },
			key: { datatype: 'string', description: 'Key to delete' },
		},
		outPorts: {
			deleted: { datatype: 'string', description: 'The deleted key' },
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
		fs.remove(kvPath(checked.value, checkedKey.value))
		output.sendDone({ deleted: key })
	})

	return c
}
