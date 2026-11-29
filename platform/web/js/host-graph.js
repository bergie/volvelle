// SPDX-License-Identifier: EUPL-1.2
// Volvelle host-graph wiring for the web shell: adapts the shell's
// VolvelleFs (OPFS-backed snapshot) to the platform FsPort interface and
// boots the NoFlo host graph over it.
//
// Additive module: imported by the shell entry when host-graph support is
// turned on. Each app ROM runs in its own working directory (apps/<id>/
// SubFs view); the host graph serving an app binds the FsPort to that
// prefix, so `spool/out/<route>` and `spool/in/<route>` land inside the
// app's own working directory per docs/utility.md section 7.6.

// @ts-check

/**
 * Adapt a VolvelleFs-like filesystem into the platform FsPort interface
 * (noflo/lib/fs-port.js).
 *
 * @param {import('./volvelle-fs.js').VolvelleFs | import('./volvelle-fs.js').SubFs} fs
 * @returns {import('../noflo/lib/fs-port.js').FsPort}
 */
export function asFsPort(fs) {
	return {
		listFiles(path) {
			const entries = fs.list(path)
			if (!entries) return []
			return entries
				.map(([name]) => name)
				.filter((name) => !name.startsWith('.'))
				.sort()
		},
		read(path) {
			return fs.read(path)
		},
		write(path, data) {
			return fs.write(path, data)
		},
		remove(path) {
			return fs.remove(path)
		},
		exists(path) {
			return fs.stat(path) !== null
		},
	}
}
