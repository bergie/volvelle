// SPDX-License-Identifier: EUPL-1.2
// Host-graph runtime: boots a NoFlo 2.x network from FBP JSON over the
// Volvelle component registry (noflo/index.js). Used by the browser shell
// (env backed by the OPFS filesystem snapshot) and by Node tests and CLI
// hosts (env backed by real files or the memory backend).

// @ts-check
import { createNetwork, importFbpJson } from '../../vendor/noflo/noflo/src/lib/NoFlo.js'
import { componentsWithEnv } from '../index.js'
import { getComponent as clockTick } from '../components/clock/Tick.js'

/**
 * @typedef {Object} HostEnv
 * @property {import('./fs-port.js').FsPort} fs filesystem port shared with the ROM working directory
 */

/**
 * Boot a host graph.
 *
 * @param {Record<string, unknown>} graphJson FBP JSON document (case-sensitive ports)
 * @param {HostEnv} env host environment (fs port, later adapters)
 * @returns {Promise<import('../../vendor/noflo/noflo/src/lib/NoFlo.js').Network>}
 */
export async function startHostGraph(graphJson, env) {
	const model = importFbpJson(graphJson)
	const factories = {
		...componentsWithEnv(env),
		'clock/Tick': () => clockTick(),
	}
	/** @type {Record<string, { getComponent: () => import('../lib/noflo.js').Component }>} */
	const catalog = {}
	for (const [name, factory] of Object.entries(factories)) {
		catalog[name] = { getComponent: /** @type {() => import('../lib/noflo.js').Component} */ (factory) }
	}
	const registry = {
		list: () => catalog,
		get: async (name) => catalog[name],
	}
	return createNetwork(model, { registry })
}

/**
 * Tear down a host graph cleanly.
 *
 * NoFlo networks auto-"end" when quiescent (e.g. a graph whose only live
 * traffic is generator emissions on unattached ports), which makes
 * network.stop() a no-op — so the runner also shuts every component down
 * directly, releasing generator resources like clock/Tick's timer.
 *
 * @param {import('../../vendor/noflo/noflo/src/lib/NoFlo.js').Network} network
 * @returns {Promise<void>}
 */
export async function stopHostGraph(network) {
	await network.stop()
	const processes = network.processes ?? {}
	await Promise.all(
		Object.keys(processes).map((id) => {
			const component = processes[id].component
			return component?.shutdown ? component.shutdown() : Promise.resolve()
		}),
	)
}
