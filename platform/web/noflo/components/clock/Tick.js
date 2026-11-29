// SPDX-License-Identifier: EUPL-1.2
// clock/Tick — cooperative timer: fires `tick` (unix seconds) and `pulse`
// (Bang) every `intervalMs` while `enable` is true. A generator component:
// it holds a timer resource and must be released at network shutdown.
//
// Platform component set, docs/components.md section 7. NoFlo note: the
// timer only starts when the component activates — host graphs must send an
// `enable` IIP (or wire `enable` from a component) to start it. MicroFlo
// latches the same values as IIPs at network start.

// @ts-check
import { Component, IP } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Periodic cooperative timer emitting tick and pulse',
		inPorts: {
			intervalMs: { datatype: 'int', control: true, default: 1000, description: 'Period between ticks (latched)' },
			enable: { datatype: 'boolean', default: true, description: 'Start or stop the timer' },
		},
		outPorts: {
			tick: { datatype: 'int', description: 'Unix time in seconds per period' },
			pulse: { datatype: 'bang', description: 'Bang per period' },
		},
	})

	/** @type {ReturnType<typeof setInterval> | null} */
	let timer = null
	/** @type {number} */
	let intervalMs = 1000

	const stop = () => {
		if (timer !== null) {
			clearInterval(timer)
			timer = null
		}
	}

	const fire = () => {
		// generator emission from the timer callback, not a stale activation
		const unix = Math.floor(Date.now() / 1000)
		c.outPorts.tick.sendIP(new IP('data', unix))
		c.outPorts.pulse.sendIP(new IP('data', null))
	}

	const start = () => {
		stop()
		timer = setInterval(fire, Math.max(1, intervalMs))
	}

	c.process((input, output) => {
		if (input.hasData('intervalMs')) {
			const requested = input.getData('intervalMs')
			if (typeof requested === 'number' && requested >= 1) intervalMs = requested
		}
		if (input.hasData('enable')) {
			const enable = input.getData('enable') === true
			if (enable) start()
			else stop()
		}
		output.done()
	})

	// release the held resource at network shutdown
	c.tearDown = () => {
		stop()
	}

	return c
}
