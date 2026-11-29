// SPDX-License-Identifier: EUPL-1.2
// clock/ReadTime — emits monotonic wall time: unix seconds, ISO-8601 UTC,
// and local ship time (YYYY-MM-DD HH:MM, no zone specifier, per uxn-app.md).
// Fails with CLOCK_UNSET when the host clock is invalid (kept for device
// parity; web and Node hosts always have a valid clock).
// Platform component set, docs/components.md section 7.

// @ts-check
import { errorEnvelope } from '../../lib/err.js'
import { Component } from '../../lib/noflo.js'

export const ERR_CLOCK_UNSET = 7

/**
 * Format local time as YYYY-MM-DD HH:MM without a zone specifier.
 *
 * @param {Date} date
 * @returns {string}
 */
export function formatLocal(date) {
	const pad = (n) => String(n).padStart(2, '0')
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function getComponent() {
	const c = new Component({
		description: 'Emits wall time (unix, ISO UTC, local)',
		forwardBrackets: { trigger: [] },
		inPorts: {
			trigger: { datatype: 'bang', description: 'Read the clock' },
		},
		outPorts: {
			unix: { datatype: 'int', description: 'Unix time in seconds' },
			isoUtc: { datatype: 'string', description: 'YYYY-MM-DDTHH:MM:SSZ' },
			local: { datatype: 'string', description: 'YYYY-MM-DD HH:MM local, no zone' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('trigger')) return
		input.getData('trigger')
		const now = new Date()
		const unix = Math.floor(now.getTime() / 1000)
		if (!Number.isSafeInteger(unix) || unix <= 0) {
			return output.sendDone({ error: errorEnvelope(ERR_CLOCK_UNSET, 'clock/ReadTime', 'CLOCK_UNSET: host clock is not set') })
		}
		output.sendDone({
			unix,
			isoUtc: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
			local: formatLocal(now),
		})
	})

	return c
}
