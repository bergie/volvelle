// SPDX-License-Identifier: EUPL-1.2
// Volvelle host-graph wiring for the web shell: adapts the shell's
// VolvelleFs (OPFS-backed snapshot) to the platform FsPort interface and
// boots the NoFlo host graph over it.
//
// Each app ROM runs in its own working directory (apps/<id>/ SubFs view);
// a bundle ships its host graph at graphs/host.json inside that directory
// and the runner boots it with the FsPort rooted at the app prefix, so
// `spool/out/<route>` and `spool/in/<route>` land inside the app's own
// working directory per docs/utility.md section 7.6.

// @ts-check

import { SubFs } from './volvelle-fs.js'
import { startHostGraph, stopHostGraph } from '../noflo/lib/runtime.js'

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

/**
 * Boot the host graph belonging to an app working directory. Reads
 * `graphs/host.json` from the app's SubFs view; returns null when the
 * bundle ships no graph or the graph fails to boot (the ROM keeps running
 * standalone, per the standalone-first rule).
 *
 * @param {import('./volvelle-fs.js').VolvelleFs} envFs shared host filesystem
 * @param {{ workdir?: string }} app app working directory (e.g. "apps/edit")
 * @returns {Promise<{ network: import('../vendor/noflo/noflo/src/lib/NoFlo.js').Network, stop: () => Promise<void> } | null>}
 */
export async function startAppHostGraph(envFs, { workdir = '' } = {}) {
	const appFs = workdir ? new SubFs(envFs, workdir) : envFs
	const bytes = appFs.read('graphs/host.json')
	if (!bytes || bytes.length === 0) return null
	let graphJson
	try {
		graphJson = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
	} catch (error) {
		console.warn(`volvelle: host graph for ${workdir || '/'} is not valid JSON`, error)
		return null
	}
	try {
		const network = await startHostGraph(graphJson, { fs: asFsPort(appFs) })
		return {
			network,
			stop: async () => {
				await stopHostGraph(network)
			},
		}
	} catch (error) {
		console.warn(`volvelle: host graph for ${workdir || '/'} failed to boot`, error)
		return null
	}
}

/**
 * Stop a running app host graph (safe on null).
 *
 * @param {{ stop: () => Promise<void> } | null | undefined} handle
 * @returns {Promise<void>}
 */
export async function stopAppHostGraph(handle) {
	if (!handle) return
	await handle.stop()
}
