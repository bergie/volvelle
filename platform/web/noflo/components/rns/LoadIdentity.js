// SPDX-License-Identifier: EUPL-1.2
// rns/LoadIdentity — reports the host RNS identity: its 32-hex hash and
// whether the key has been backed up out of the keystore
// (docs/components.md section 5, utility.md §10). The engine itself loads or
// generates the key at boot (js/rns.js); this verb surfaces its state to
// graphs and pairing UIs.

// @ts-check
import { errorFromException } from '../../lib/err.js'
import { hexFrom, resolveRns, BACKUP_MARKER } from '../../lib/rns-env.js'
import { Component } from '../../lib/noflo.js'

/** Where BackupIdentity records that the key was exported. */
export { BACKUP_MARKER } from '../../lib/rns-env.js'

/**
 * @param {{ rns?: Promise<{ rns: any, identity: any }>, fs?: import('../../lib/fs-port.js').FsPort }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Reports the host RNS identity hash and backup state',
		forwardBrackets: { load: [] },
		inPorts: {
			keyPath: { datatype: 'string', control: true, default: '.rns/identity', description: 'Keystore path of the identity key (latched)' },
			load: { datatype: 'bang', description: 'Load/report the identity' },
		},
		outPorts: {
			hash: { datatype: 'string', description: 'Identity hash, 32-hex' },
			backedUp: { datatype: 'boolean', description: 'True once BackupIdentity exported the key' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('load')) return output.done()
		input.getData('load')
		const run = async () => {
			const { identity } = await resolveRns(env)
			const hash = hexFrom(identity.identityHash)
			const backedUp = env.fs ? env.fs.read(BACKUP_MARKER) != null : false
			return { hash, backedUp }
		}
		return run()
			.then((result) => output.sendDone(result))
			.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'rns/LoadIdentity') }))
	})

	return c
}
