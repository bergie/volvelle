// SPDX-License-Identifier: EUPL-1.2
// rns/BackupIdentity — exports the host RNS identity key out of the keystore:
// either encrypted (PBKDF2-SHA256 + AES-256-GCM over the 64-byte key blob) or
// raw, writes it to exportPath (which must live outside the `.rns/`
// exchange root), and records the backup at `.rns/backup`
// (docs/components.md section 5, utility.md §10).

// @ts-check
import { errorFromException, ERR_BAD_INPUT } from '../../lib/err.js'
import { resolveRns, BACKUP_MARKER } from '../../lib/rns-env.js'
import { Component } from '../../lib/noflo.js'

const PBKDF2_ITERATIONS = 210_000
const SALT_BYTES = 16
const IV_BYTES = 12

/**
 * @param {{ rns?: Promise<{ rns: any, identity: any }>, fs?: import('../../lib/fs-port.js').FsPort }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Exports the host RNS identity key (side effects: writes the backup file)',
		forwardBrackets: { export: [] },
		inPorts: {
			keyPath: { datatype: 'string', control: true, default: '.rns/identity', description: 'Keystore path of the identity key (latched)' },
			mode: { datatype: 'int', control: true, default: 0, description: '0 = encrypted (passphrase), 1 = raw bytes (latched)' },
			passphrase: { datatype: 'string', control: true, default: '', description: 'Encryption passphrase, required for mode 0 (latched)' },
			exportPath: { datatype: 'string', description: 'Where to write the backup; must be outside `.rns/`' },
			export: { datatype: 'bang', description: 'Run the export' },
		},
		outPorts: {
			done: { datatype: 'boolean', description: 'True when the backup was written' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('export')) return output.done()
		input.getData('export')
		const keyPath = input.hasData('keyPath') ? input.getData('keyPath') : '.rns/identity'
		const mode = input.hasData('mode') ? input.getData('mode') : 0
		const passphrase = input.hasData('passphrase') ? input.getData('passphrase') : ''
		const exportPath = input.hasData('exportPath') ? input.getData('exportPath') : null

		const run = async () => {
			if (!env.fs) throw new Error('rns/BackupIdentity requires the host filesystem (env.fs)')
			if (typeof exportPath !== 'string' || exportPath.length === 0) {
				throw Object.assign(new Error('exportPath is required'), { code: ERR_BAD_INPUT })
			}
			if (exportPath.startsWith('.rns/') || exportPath === '.rns' || exportPath.includes('/../')) {
				throw Object.assign(new Error('the backup must live outside the .rns/ exchange root'), { code: ERR_BAD_INPUT })
			}
			const key = env.fs.read(keyPath)
			if (!key) throw Object.assign(new Error(`no identity key at ${keyPath}`), { code: 3 })
			let blob = key
			if (mode !== 1) {
				if (typeof passphrase !== 'string' || passphrase.length === 0) {
					throw Object.assign(new Error('mode 0 (encrypted) requires a passphrase'), { code: ERR_BAD_INPUT })
				}
				blob = await encryptKey(key, passphrase)
			}
			env.fs.write(exportPath, blob)
			env.fs.write(BACKUP_MARKER, new TextEncoder().encode(`${exportPath}\n`))
			return { done: true }
		}
		return run()
			.then((result) => output.sendDone(result))
			.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'rns/BackupIdentity') }))
	})

	return c
}

/**
 * Encrypt the 64-byte key blob: output = salt(16) || iv(12) || AES-256-GCM
 * ciphertext (GCM tag appended by the implementation). Key derived with
 * PBKDF2-SHA256, 210k iterations, from the passphrase + salt.
 *
 * @param {Uint8Array} key
 * @param {string} passphrase
 * @returns {Promise<Uint8Array>}
 */
async function encryptKey(key, passphrase) {
	const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
	const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
	const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey'])
	const aesKey = await crypto.subtle.deriveKey(
		{ name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
		base,
		{ name: 'AES-GCM', length: 256 },
		false,
		['encrypt'],
	)
	const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, key)
	const out = new Uint8Array(SALT_BYTES + IV_BYTES + ciphertext.byteLength)
	out.set(salt, 0)
	out.set(iv, SALT_BYTES)
	out.set(new Uint8Array(ciphertext), SALT_BYTES + IV_BYTES)
	return out
}
