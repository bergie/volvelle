// SPDX-License-Identifier: EUPL-1.2
// storage/WriteKV — atomically writes a durable key-value entry.
// Values are MsgPack-encoded before hitting the backend so any wire-safe
// type round-trips. Platform component set, docs/components.md section 7.

// @ts-check
import { msgpackEncode } from '../../lib/msgpack.js'
import { errorFromException } from '../../lib/err.js'
import { checkSegment, kvPath } from './common.js'
import { Component } from '../../lib/noflo.js'

export function getComponent(env) {
	if (!env?.fs) throw new Error('storage/WriteKV requires env.fs')
	const fs = env.fs

	const c = new Component({
		description: 'Writes a durable key-value entry (side effects: writes .kv state)',
		inPorts: {
			ns: { datatype: 'string', control: true, default: '', description: 'Namespace (latched)' },
			key: { datatype: 'string', control: true, default: '', description: 'Key to write (latched)' },
			value: { datatype: 'all', description: 'Value to store (any wire-safe type)' },
		},
		outPorts: {
			written: { datatype: 'string', description: 'The written key' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('value', 'ns', 'key')) return
		const key = input.getData('key')
		const ns = input.getData('ns')
		const checked = checkSegment(ns, 'ns')
		if (!checked.ok) return output.sendDone({ error: checked.error })
		const checkedKey = checkSegment(key, 'key')
		if (!checkedKey.ok) return output.sendDone({ error: checkedKey.error })
		let bytes
		try {
			bytes = msgpackEncode(input.getData('value'))
		} catch (error) {
			return output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'storage/WriteKV') })
		}
		try {
			fs.write(kvPath(checked.value, checkedKey.value), bytes)
		} catch (error) {
			return output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'storage/WriteKV') })
		}
		output.sendDone({ written: key })
	})

	return c
}
