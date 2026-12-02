// SPDX-License-Identifier: EUPL-1.2
// Adapter from the platform FsPort (noflo/lib/fs-port.js) to the RRCP
// async filesystem contract (vendor/rrcp/vendor/rrcp/src/fs/node.js), so
// rrcp/* components run over the same working-directory snapshot the ROM
// and the mailbox components see.
//
// Atomicity note: the RRCP contract requires rename() to be atomic. The
// FsPort serves an in-memory snapshot (flushed to OPFS as a whole), so
// copy-then-delete inside the snapshot is atomic within the visible tree;
// adapters backed by POSIX filesystems should override rename with a real
// rename when available.

// @ts-check

/**
 * @param {string} path
 * @returns {string} parent directory ('' at the root)
 */
function dirname(path) {
	const index = path.lastIndexOf('/')
	return index === -1 ? '' : path.slice(0, index)
}

/**
 * @param {string} path
 * @returns {string}
 */
function basename(path) {
	const index = path.lastIndexOf('/')
	return index === -1 ? path : path.slice(index + 1)
}

/**
 * Adapt an FsPort into the RRCP async FS contract.
 *
 * @param {import('./fs-port.js').FsPort} port
 * @returns {import('../../vendor/rrcp/vendor/rrcp/src/fs/node.js').FS}
 */
export function adaptFsPort(port) {
	return {
		async mkdir(path) {
			// FsPort write() creates parent directories; nothing to do
		},
		async readdir(path) {
			// full listing including directories — the RRCP scanner stats each
			// name and recurses into directories itself
			return port.listEntries(path).map((entry) => entry.name)
		},
		async readFile(path) {
			const data = port.read(path)
			if (data === null) {
				const error = /** @type {any} */ (new Error(`ENOENT: ${path}`))
				error.code = 'ENOENT'
				throw error
			}
			return data
		},
		async writeFile(path, data) {
			port.write(path, data)
		},
		async appendFile(path, data) {
			const existing = port.read(path) ?? new Uint8Array(0)
			const merged = new Uint8Array(existing.length + data.length)
			merged.set(existing, 0)
			merged.set(data, existing.length)
			port.write(path, merged)
		},
		async stat(path) {
			const entries = port.listEntries(dirname(path))
			const entry = entries.find((e) => e.name === basename(path))
			if (!entry) {
				const error = /** @type {any} */ (new Error(`ENOENT: ${path}`))
				error.code = 'ENOENT'
				throw error
			}
			if (entry.dir) {
				return { isDirectory: () => true, size: 0 }
			}
			const data = port.read(path)
			return { isDirectory: () => false, size: data?.length ?? 0 }
		},
		async unlink(path) {
			port.remove(path)
		},
		async rename(from, to) {
			const data = port.read(from)
			if (data === null) {
				const error = /** @type {any} */ (new Error(`ENOENT: ${from}`))
				error.code = 'ENOENT'
				throw error
			}
			port.write(to, data)
			port.remove(from)
		},
	}
}
