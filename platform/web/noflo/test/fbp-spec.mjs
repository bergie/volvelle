// SPDX-License-Identifier: EUPL-1.2
// Minimal fbp-spec runner for the Volvelle platform component set.
//
// Suites use the classic fbp-spec YAML schema (suites are stored as JSON,
// which is a valid YAML subset, so the same files can be fed to other
// runners — including MicroFlo's, when the MicroFlo component variant lands).
//
// Dialect alignment (noflo work document #56): the baseline vocabulary is
// the classic fbp-spec 0.8.0 semantics as implemented by @noflo/fbp-spec-runner —
// `equals` asserts deep equality of the single received packet, and an
// array-valued input or expectation is one packet whose payload is that
// array. The platform extensions below (`envelope`, silence, the pairs
// input form) collide with nothing in that baseline. This runner still
// implements two deprecated deviations pending the suite rewrite (they
// collide with the baseline): array-valued object-form inputs post one
// packet per element, and array-valued `equals` asserts a packet sequence.
// New suites must not use them; `subset` has been dropped as unused.
//
// Supported subset:
//
//   {
//     "name": "flow/Gate",
//     "component": "flow/Gate",        // suite-level component under test
//     "cases": [
//       {
//         "name": "forwards when open",
//         "inputs": { "open": true, "in": "hello" },  // posted in key order
//         "expect": { "out": { "equals": "hello" }, "error": [] }
//       }
//     ]
//   }
//
// Input values: strings, numbers, booleans, null (a Bang packet — MicroFlo
// bangs carry no payload); objects and arrays are single decoded-MsgPack
// payloads. DEPRECATED deviation: an array input value currently means a
// multi-packet sequence (a single-element array whose element is an array
// escapes to one array-shaped payload).
//
// Expectation expressions per outport:
//   { "equals": v }      DEPRECATED deviation: currently a sequence — the
//                        received data IPs equal [v] when v is a scalar, or
//                        equal v element-per-packet when v is an array
//                        (array-shaped payloads are wrapped: { "equals":
//                        [[1,2]] } means one [1,2] packet). Baseline
//                        semantics: the single received packet deep-equals v.
//   { "envelope": { "code": n, "source": s } }
//                        the single received packet, decoded as the standard
//                        error envelope [uint8 code, str source, str message];
//                        `code` is required, `source` optional (message
//                        wording is deliberately not asserted — it may
//                        differ between the NoFlo and MicroFlo variants)
//   []                   the port receives no data packets
//
// Input forms:
//   object form: { "in": "x" } — keys posted in key order
//   pairs form: [["in", "a"], ["reset", null], ["in", "b"]] — an ordered
//     interleaved sequence across ports (JSON cannot express duplicate keys)
//
// Bang ports carry null payloads in both directions.

import { IP, internalSocket } from '../lib/noflo.js'

/**
 * Structural deep equality for packet payloads (plain objects, arrays,
 * Uint8Array, scalars).
 *
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
export function packetEquals(a, b) {
	if (a === b) return true
	if (a instanceof Uint8Array && b instanceof Uint8Array) {
		if (a.length !== b.length) return false
		return a.every((byte, i) => byte === b[i])
	}
	if (a instanceof Uint8Array || b instanceof Uint8Array) return false
	if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) {
		const keysA = Object.keys(a)
		const keysB = Object.keys(b)
		if (keysA.length !== keysB.length) return false
		return keysA.every((key) =>
			packetEquals(/** @type {Record<string, unknown>} */ (a)[key], /** @type {Record<string, unknown>} */ (b)[key]),
		)
	}
	return false
}

/**
 * A single fbp-spec case result.
 * @typedef {Object} CaseResult
 * @property {string} name
 * @property {boolean} pass
 * @property {string} [reason]
 * @property {string} [detail]
 */

/**
 * @typedef {Object} SuiteResult
 * @property {string} name
 * @property {string} component
 * @property {CaseResult[]} cases
 */

/**
 * Run one fbp-spec suite against a component loader.
 *
 * @param {{ name?: string, component?: string, cases?: unknown[] }} suite
 * @param {(name: string) => Promise<import('../lib/noflo.js').Component> | import('../lib/noflo.js').Component} load
 *   resolves a component instance by platform component id, e.g. "flow/Gate"
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<SuiteResult>}
 */
export async function runSuite(suite, load, options = {}) {
	const timeoutMs = options.timeoutMs ?? 2000
	const componentName = /** @type {string} */ (suite.component ?? '')
	const results = []
	for (const rawCase of suite.cases ?? []) {
		const spec = /** @type {{ name: string, component?: string, inputs?: Record<string, unknown>, expect?: Record<string, unknown> }} */ (rawCase)
		try {
			const component = await load(spec.component ?? componentName)
			await runCase(component, spec, timeoutMs)
			results.push({ name: spec.name, pass: true })
		} catch (error) {
			results.push({
				name: spec.name,
				pass: false,
				reason: error instanceof Error ? error.message : String(error),
			})
		}
	}
	return { name: suite.name ?? componentName, component: componentName, cases: results }
}

/**
 * Drive one case: attach sockets, post inputs in order, evaluate expects.
 *
 * @param {import('../lib/noflo.js').Component} component
 * @param {{ name: string, inputs?: Record<string, unknown>, expect?: Record<string, unknown> }} spec
 * @param {number} timeoutMs
 * @returns {Promise<void>} rejects with an Error describing the failure
 */
export async function runCase(component, spec, timeoutMs) {
	const debug = process.env.VOLVELLE_FBPSPEC_DEBUG === '1'
	/** @type {Map<string, unknown[]>} */
	const received = new Map()
	/** @type {internalSocket.InternalSocket[]} */
	const outSockets = []
	for (const [port, expr] of Object.entries(spec.expect ?? {})) {
		if (!component.outPorts[port]) throw new Error(`no such outport: ${port}`)
		const socket = internalSocket.createSocket()
		socket.to = component
		const list = []
		received.set(port, list)
		socket.addEventListener('ip', (event) => {
			if (debug) console.log(`[fbpspec] ${spec.name} <- ${port} ${event.detail?.type} ${JSON.stringify(event.detail?.data)}`)
			if (event.detail?.type === 'data') list.push(event.detail.data)
		})
		component.outPorts[port].attach(socket)
		outSockets.push(socket)
	}
	/** @type {Map<string, internalSocket.InternalSocket>} */
	const inSockets = new Map()
	const inputSpec = spec.inputs ?? {}
	const inputPorts = Array.isArray(inputSpec)
		? /** @type {[string, unknown][]} */ (inputSpec).map(([port]) => port)
		: Object.keys(inputSpec)
	for (const port of inputPorts) {
		if (!component.inPorts[port]) throw new Error(`no such inport: ${port}`)
		const socket = internalSocket.createSocket()
		socket.from = component
		component.inPorts[port].attach(socket)
		inSockets.set(port, socket)
	}
	try {
		const inputs = spec.inputs ?? {}
		const steps = Array.isArray(inputs)
			? /** @type {[string, unknown][]} */ (inputs)
			: Object.entries(inputs)
		for (const [port, value] of steps) {
			const socket = inSockets.get(port)
			if (!socket) throw new Error(`no such inport in inputs: ${port}`)
			// top-level array = packet sequence; a single-element array whose
			// element is an array is an escaped single array-shaped payload
			const isWrappedArrayPayload = Array.isArray(value) && value.length === 1 && Array.isArray(value[0])
			const packets = isWrappedArrayPayload ? [value[0]] : Array.isArray(value) ? value : [value]
			for (const packet of packets) {
				await postPacket(component, socket, packet, timeoutMs)
			}
		}
	} finally {
		// sockets stay attached; component instances are per-case
	}
	// wait out any final async delivery
	await new Promise((resolve) => setImmediate(resolve))
	evaluateExpect(spec.expect ?? {}, received)
}

/**
 * Post one input IP and wait for the activation to settle. Bangs post as
 * null data packets.
 *
 * @param {import('../lib/noflo.js').Component} component
 * @param {internalSocket.InternalSocket | undefined} socket
 * @param {unknown} value
 * @param {number} timeoutMs
 * @returns {Promise<void>}
 */
async function postPacket(component, socket, value, timeoutMs) {
	if (!socket) throw new Error('socket missing')
	const debug = process.env.VOLVELLE_FBPSPEC_DEBUG === '1'
	if (debug) console.log(`[fbpspec] posting ${JSON.stringify(value)} load=${component.load}`)
	socket.post(new IP('data', value))
	// NoFlo 2.x schedules activations through macrotask "offers"
	// (makeAsync), so await one macrotask, then (when an activation is
	// running) its deactivation, then one more macrotask for async
	// delivery stragglers.
	await new Promise((resolve) => setImmediate(resolve))
	if (component.load > 0) {
		await new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				component.removeEventListener('deactivate', onDeactivate)
				reject(new Error(`case stalled: no deactivation within ${timeoutMs}ms (activation left open?)`))
			}, timeoutMs)
			const onDeactivate = () => {
				clearTimeout(timer)
				resolve()
			}
			component.addEventListener('deactivate', onDeactivate)
		})
	}
	await new Promise((resolve) => setImmediate(resolve))
}

/**
 * @param {Record<string, unknown>} expect
 * @param {Map<string, unknown[]>} received
 * @returns {void}
 */
function evaluateExpect(expect, received) {
	for (const [port, expr] of Object.entries(expect)) {
		const got = received.get(port) ?? []
		if (Array.isArray(expr) && expr.length === 0) {
			if (got.length !== 0) {
				throw new Error(`${port}: expected no packets, got ${JSON.stringify(got)}`)
			}
			continue
		}
		const obj = /** @type {{ equals?: unknown, subset?: unknown[], envelope?: { code?: number, source?: string } }} */ (expr ?? {})
		if ('envelope' in obj) {
			const want = /** @type {{ code?: number, source?: string }} */ (obj.envelope ?? {})
			if (got.length !== 1 || !Array.isArray(got[0])) {
				throw new Error(`${port}: expected one error envelope; got ${JSON.stringify(got)}`)
			}
			const [code, source] = /** @type {[number, string, string]} */ (got[0])
			if (want.code !== undefined && code !== want.code) {
				throw new Error(`${port}: expected error code ${want.code}, got ${code} in ${JSON.stringify(got[0])}`)
			}
			if (want.source !== undefined && source !== want.source) {
				throw new Error(`${port}: expected error source ${want.source}, got ${source} in ${JSON.stringify(got[0])}`)
			}
			continue
		}
		if ('subset' in obj) {
			const wanted = /** @type {unknown[]} */ (obj.subset)
			let cursor = 0
			for (const item of wanted) {
				while (cursor < got.length && !packetEquals(got[cursor], item)) cursor += 1
				if (cursor >= got.length) {
					throw new Error(`${port}: expected ${JSON.stringify(item)} in order; got ${JSON.stringify(got)}`)
				}
				cursor += 1
			}
			continue
		}
		if ('equals' in obj) {
			const wanted = obj.equals
			const packets = Array.isArray(wanted) ? wanted : [wanted]
			// a scalar expectation expects exactly one packet; an array
			// expectation expects one packet per element — unless the wanted
			// list itself is wrapped in another array, meaning a single
			// array-shaped payload (handled by callers via the wrapped form)
			const isWrappedArrayPayload = Array.isArray(wanted) && wanted.length === 1 && Array.isArray(wanted[0])
			if (isWrappedArrayPayload) {
				if (got.length !== 1 || !packetEquals(got[0], wanted[0])) {
					throw new Error(`${port}: expected one packet ${JSON.stringify(wanted[0])}; got ${JSON.stringify(got)}`)
				}
				continue
			}
			if (got.length !== packets.length) {
				throw new Error(`${port}: expected ${packets.length} packet(s) ${JSON.stringify(packets)}, got ${got.length}: ${JSON.stringify(got)}`)
			}
			for (let i = 0; i < packets.length; i++) {
				if (!packetEquals(got[i], packets[i])) {
					throw new Error(`${port}: packet ${i} expected ${JSON.stringify(packets[i])}, got ${JSON.stringify(got[i])}`)
				}
			}
			continue
		}
		// bare value: implicit equals
		if (got.length !== 1 || !packetEquals(got[0], expr)) {
			throw new Error(`${port}: expected ${JSON.stringify(expr)}, got ${JSON.stringify(got)}`)
		}
	}
}
