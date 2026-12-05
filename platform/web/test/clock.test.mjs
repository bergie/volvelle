// SPDX-License-Identifier: EUPL-1.2
// Node tests for clock/Tick: the timing component can't be pinned by a
// filesystem-free shared suite, so it gets runner-specific coverage — ticks
// fire on the latched interval, stop on enable=false, and the interval latch
// takes effect (docs/components.md §7).

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'

import { envLoader } from '../noflo/index.js'
import { internalSocket, IP } from '../vendor/noflo/noflo/src/lib/NoFlo.js'

/**
 * Attach capture sockets to the given outports.
 *
 * @param {import('../noflo/lib/noflo.js').Component} instance
 * @param {string[]} ports
 * @returns {Record<string, unknown[]>}
 */
function capture(instance, ports) {
	/** @type {Record<string, unknown[]>} */
	const out = {}
	for (const port of ports) {
		out[port] = []
		const socket = internalSocket.createSocket()
		socket.to = instance
		socket.addEventListener('ip', (event) => {
			if (event.detail?.type === 'data') out[port].push(event.detail.data)
		})
		instance.outPorts[port].attach(socket)
	}
	return out
}

/**
 * Post one IP into an inport.
 *
 * @param {import('../noflo/lib/noflo.js').Component} instance
 * @param {string} port
 * @param {unknown} data
 */
function post(instance, port, data) {
	const socket = internalSocket.createSocket()
	socket.from = instance
	instance.inPorts[port].attach(socket)
	socket.post(new IP('data', data))
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('clock/Tick fires tick and pulse on the latched interval', async () => {
	const loader = envLoader({})
	const tick = loader('clock/Tick')
	const out = capture(tick, ['tick', 'pulse'])
	await post(tick, 'intervalMs', 10)
	await post(tick, 'enable', true)
	await sleep(120)
	assert.ok(out.tick.length >= 5, `expected several ticks, got ${out.tick.length}`)
	assert.ok(out.pulse.length >= 5, `expected several pulses, got ${out.pulse.length}`)
	assert.equal(typeof out.tick[0], 'number')
	// unix seconds, not milliseconds
	assert.ok(Math.abs(/** @type {number} */ (out.tick[0]) - Math.trunc(Date.now() / 1000)) < 5)
	await post(tick, 'enable', false)
	const count = out.tick.length
	await sleep(100)
	assert.equal(out.tick.length, count, 'ticks stop after enable=false')
})

test('clock/Tick honours a latched interval change', async () => {
	const loader = envLoader({})
	const tick = loader('clock/Tick')
	const out = capture(tick, ['tick'])
	await post(tick, 'intervalMs', 200)
	await post(tick, 'enable', true)
	await sleep(250)
	assert.ok(out.tick.length <= 2, `a 200ms interval should fire at most twice in 250ms, got ${out.tick.length}`)
	await post(tick, 'enable', false)
})

test('clock/Tick stays silent until enabled', async () => {
	const loader = envLoader({})
	const tick = loader('clock/Tick')
	const out = capture(tick, ['tick', 'pulse'])
	await post(tick, 'intervalMs', 10)
	await sleep(80)
	assert.equal(out.tick.length, 0)
	assert.equal(out.pulse.length, 0)
})
