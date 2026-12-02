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
		listEntries(path) {
			const entries = fs.list(path)
			if (!entries) return []
			return entries
				.map(([name, entry]) => ({ name, dir: entry?.dir ?? false }))
				.filter((entry) => !entry.name.startsWith('.'))
				.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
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
 * Collect spool route names under `spool/out` by walking the route tree.
 *
 * @param {import('../noflo/lib/fs-port.js').FsPort} fs
 * @param {string} prefix path relative to the app root ("spool/out" to start)
 * @param {string[]} into accumulator
 * @returns {string[]}
 */
function collectRoutes(fs, prefix, into) {
	for (const entry of fs.listEntries(prefix)) {
		if (!entry.dir) continue
		const path = `${prefix}/${entry.name}`
		const route = path.slice('spool/out/'.length)
		if (fs.listFiles(path).some((name) => name.endsWith('.msg'))) {
			into.push(route)
		} else {
			collectRoutes(fs, path, into)
		}
	}
	return into
}

/**
 * Maintain `spool/ctl`, the ROM-facing capability file: written when a host
 * graph serves the app (status=local, one route line per pending spool/out
 * route) and removed when the host goes away, so ROMs can distinguish
 * `[ STANDALONE ]` from hosted operation (docs/utility.md section 7.6).
 *
 * @param {import('../noflo/lib/fs-port.js').FsPort} fs app-rooted fs port
 * @returns {void}
 */
export function writeSpoolCtl(fs) {
	const routes = collectRoutes(fs, 'spool/out', []).sort()
	const lines = ['status=local']
	for (const route of routes) lines.push(`route=${route} state=local`)
	fs.write('spool/ctl', new TextEncoder().encode(`${lines.join('\n')}\n`))
}

/**
 * Remove `spool/ctl` when the host stops serving the app.
 *
 * @param {import('../noflo/lib/fs-port.js').FsPort} fs app-rooted fs port
 * @returns {void}
 */
export function removeSpoolCtl(fs) {
	fs.remove('spool/ctl')
}

/**
 * Boot the host graph belonging to an app working directory. Reads
 * `graphs/host.json` from the app's SubFs view; returns null when the
 * bundle ships no graph or the graph fails to boot (the ROM keeps running
 * standalone, per the standalone-first rule).
 *
 * @param {import('./volvelle-fs.js').VolvelleFs} envFs shared host filesystem
 * @param {{ workdir?: string, rns?: Promise<{ rns: object, identity: object }>, factotum?: Promise<object> }} app app working directory (e.g. "apps/edit") and the host RNS/Factotum promises for the environment-bound components
 * @returns {Promise<{ network: import('../vendor/noflo/noflo/src/lib/NoFlo.js').Network, stop: () => Promise<void> } | null>}
 */
export async function startAppHostGraph(envFs, { workdir = '', rns = null, factotum = null } = {}) {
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
		const network = await startHostGraph(graphJson, { fs: asFsPort(appFs), rns, factotum })
		writeSpoolCtl(asFsPort(appFs))
		return {
			network,
			stop: async () => {
				await stopHostGraph(network)
				removeSpoolCtl(asFsPort(appFs))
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
