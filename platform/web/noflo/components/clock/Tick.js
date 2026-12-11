// SPDX-License-Identifier: EUPL-1.2
// clock/Tick — cooperative timer: fires `tick` (unix seconds) every
// `intervalMs` while `enable` is true. Bang trigger inports eat the tick
// regardless of payload, so the tick packet doubles as the per-period
// activation. A generator component: it holds a timer resource and must be
// released at network shutdown.
//
// Platform component set, docs/components.md section 7. NoFlo note: the
// timer only starts when the component activates — host graphs must send an
// `enable` IIP (or wire `enable` from a component) to start it. MicroFlo
// latches the same values as IIPs at network start.

// @ts-check
import { Component, IP } from '../../lib/noflo.js'

export function getComponent() {
	const c = new Component({
		description: 'Periodic cooperative timer emitting tick (unix seconds)',
		inPorts: {
			intervalMs: { datatype: 'int', control: true, default: 1000, description: 'Period between ticks (latched)' },
			enable: { datatype: 'boolean', default: true, description: 'Start or stop the timer' },
		},
		outPorts: {
			tick: { datatype: 'int', description: 'Unix time in seconds per period' },
		},
	})

	/** @type {ReturnType<typeof setInterval> | null} */
	let timer = null
	/** @type {Worker | null} */
	let worker = null
	/** @type {number} */
	let intervalMs = 1000

	const stop = () => {
		if (worker !== null) {
			worker.terminate()
			worker = null
		}
		if (timer !== null) {
			clearInterval(timer)
			timer = null
		}
	}

	const fire = () => {
		// generator emission from the timer callback, not a stale activation
		c.outPorts.tick.sendIP(new IP('data', Math.floor(Date.now() / 1000)))
	}

	const start = () => {
		stop()
		const period = Math.max(1, intervalMs)
		if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL?.createObjectURL === 'function') {
			// Worker timers are not throttled for hidden or occluded documents,
			// so hosted spoolers keep draining and answering when the tab is in
			// the background; setInterval remains for Node and MicroFlo runs
			worker = new Worker(URL.createObjectURL(new Blob([
				'let t=null;onmessage=(e)=>{if(e.data===0){clearInterval(t);t=null}else if(t==null)t=setInterval(()=>postMessage(0),'+period+')}'
			], { type: 'text/javascript' })))
			worker.onmessage = fire
			worker.postMessage(1)
		} else {
			timer = setInterval(fire, period)
		}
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
