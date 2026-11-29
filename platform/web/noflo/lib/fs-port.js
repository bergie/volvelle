// SPDX-License-Identifier: EUPL-1.2
// Filesystem port for host-environment components (mailbox/*, storage/*, and
// later rns/*). Components never touch the environment directly — the
// registry binds an adapter at network boot:
//
//   - browser: an adapter over the OPFS-backed VolvelleFs snapshot
//   - Node tests and CLI hosts: FspFs (real files) or the memory backend
//   - MicroFlo: the device FS
//
// The interface is intentionally synchronous: the browser adapter serves
// from the in-memory snapshot and persists asynchronously (the same split
// the ROM's File device uses), while Node adapters are naturally synchronous
// through fs.readFileSync-style calls. Components stay side-effect free at
// import time regardless.
//
// All paths are relative to the working root; adapters reject escapes.

// @ts-check

/**
 * @typedef {Object} FsEntry
 * @property {string} name
 * @property {boolean} dir
 */

/**
 * @typedef {Object} FsPort
 * @property {(path: string) => string[]} listFiles file names only, sorted; dotfiles skipped
 * @property {(path: string) => FsEntry[]} listEntries direct children with a dir flag, sorted; dotfiles skipped
 * @property {(path: string) => Uint8Array | null} read null when missing
 * @property {(path: string, data: Uint8Array) => void} write creates parent directories
 * @property {(path: string) => void} remove
 * @property {(path: string) => boolean} exists
 */

/**
 * In-memory FsPort used by tests and as a browser fallback when OPFS is
 * unavailable.
 *
 * @implements {FsPort}
 */
export class MemoryFs {
	constructor() {
		/** @type {Map<string, Uint8Array>} */
		this.files = new Map()
	}

	/**
	 * @param {string} path
	 * @returns {string[]}
	 */
	listFiles(path) {
		return this.listEntries(path).filter((entry) => !entry.dir).map((entry) => entry.name)
	}

	/**
	 * @param {string} path
	 * @returns {{ name: string, dir: boolean }[]}
	 */
	listEntries(path) {
		const prefix = path === '' ? '' : `${path}/`
		/** @type {Map<string, boolean>} */
		const seen = new Map()
		for (const key of this.files.keys()) {
			if (!key.startsWith(prefix)) continue
			const rest = key.slice(prefix.length)
			if (rest === '' || rest.startsWith('.')) continue
			const first = rest.split('/')[0]
			if (!seen.has(first)) seen.set(first, rest.includes('/'))
		}
		return [...seen.entries()]
			.map(([name, dir]) => ({ name, dir }))
			.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
	}

	/**
	 * @param {string} path
	 * @returns {Uint8Array | null}
	 */
	read(path) {
		return this.files.get(path) ?? null
	}

	/**
	 * @param {string} path
	 * @param {Uint8Array} data
	 * @returns {void}
	 */
	write(path, data) {
		this.files.set(path, data)
	}

	/**
	 * @param {string} path
	 * @returns {void}
	 */
	remove(path) {
		this.files.delete(path)
	}

	/**
	 * @param {string} path
	 * @returns {boolean}
	 */
	exists(path) {
		return this.files.has(path)
	}
}
