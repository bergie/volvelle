// SPDX-License-Identifier: EUPL-1.2
// rrcp/Enqueue — persists an outbound item (job/manifest/delta) as an RRCP
// envelope into the durable spool, carrying the Dacar provenance cap for the
// item's command (docs/components.md §6, RRCP SPEC.md §3).

// @ts-check
import { errorFromException, ERR_BAD_INPUT } from '../../lib/err.js'
import { rrcpSpool, rrcpAuthority, rrcpAuth, gradeLetter } from '../../lib/rrcp-env.js'
import { coerceMap } from '../../lib/bytes.js'
import { Component } from '../../lib/noflo.js'

/**
 * @param {{ rns?: Promise<{ rns: any, identity: any }>, fs?: import('../../lib/fs-port.js').FsPort, rrcpSpools?: any, rrcpAuthorities?: any }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Persists an outbound RRCP item into the durable spool (side effects: writes the spool)',
		inPorts: {
			spoolDir: { datatype: 'string', control: true, default: 'spool/rrcp', description: 'Spool root under the working root (latched)' },
			grade: { datatype: 'int', control: true, default: 2, description: 'RRCP grade 0..3 (0=flash A=priority G=normal W=bulk) (latched)' },
			ttl: { datatype: 'int', control: true, default: 604800, description: 'Job TTL in seconds (latched)' },
			item: { datatype: 'buffer', description: 'MsgPack map {cmd, dst, payload?, args?, share?}' },
		},
		outPorts: {
			id: { datatype: 'string', description: 'The queued job id (16-hex)' },
			state: { datatype: 'buffer', description: 'MsgPack outbox-item record {id, grade, filename, created, ttl, bytes}' },
			error: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (!input.hasData('item')) return output.done()
		const raw = input.getData('item')
		const spoolDir = input.hasData('spoolDir') ? input.getData('spoolDir') : 'spool/rrcp'
		const grade = input.hasData('grade') ? input.getData('grade') : 2
		const ttl = input.hasData('ttl') ? input.getData('ttl') : 604800
		const parsed = coerceMap(raw, 'rrcp/Enqueue')
		if (!parsed.ok) return output.sendDone({ error: parsed.error })
		const item = /** @type {Record<string, unknown>} */ (parsed.value)

		const run = async () => {
			if (typeof item.cmd !== 'string' || item.cmd.length === 0) {
				throw Object.assign(new Error('item.cmd must be a non-empty command name'), { code: ERR_BAD_INPUT })
			}
			const dst = item.dst
			if (typeof dst !== 'string' || !/^[0-9a-fA-F]{32}$/.test(dst)) {
				throw Object.assign(new Error('item.dst must be a 32-hex identity hash'), { code: ERR_BAD_INPUT })
			}
			const { identity } = await (env.rns ?? Promise.reject(new Error('rrcp/Enqueue requires env.rns (the envelope src and cap)')))
			const spool = await rrcpSpool(env, spoolDir)
			const share = typeof item.share === 'string' && item.share.length > 0 ? item.share : 'default'
			const authority = await rrcpAuthority(env, spoolDir, share)
			const payload = item.payload instanceof Uint8Array ? item.payload : null
			const args = typeof item.args === 'string' && item.args.length > 0
				? item.args
				: typeof item.share === 'string' && item.share.length > 0 ? `share=${item.share}` : ''
			const created = Math.trunc(Date.now() / 1000)
			const { Envelope } = await import('../../../vendor/rrcp/vendor/rrcp/src/envelope.js')
			const { requiredRelation } = await rrcpAuth()
			const relation = requiredRelation(item.cmd)
			const envelope = new Envelope(
				{
					v: '1',
					id: crypto.randomUUID().replaceAll('-', '').slice(0, 8),
					grade: gradeLetter(/** @type {number} */ (grade)),
					src: [...identity.identityHash].map((b) => b.toString(16).padStart(2, '0')).join(''),
					dst,
					created: String(created),
					ttl: String(/** @type {number} */ (ttl)),
					cmd: item.cmd,
					args,
					flags: 'custody,report-deliv',
					cap: relation ? await authority.mint(relation, identity.identityHash) : '',
				},
				payload ?? new Uint8Array(0),
			)
			await spool.enqueue(envelope)
			return {
				id: envelope.id,
				state: {
					id: envelope.id,
					grade: envelope.grade,
					filename: envelope.filename,
					created,
					ttl: /** @type {number} */ (ttl),
					bytes: (payload?.length ?? 0) + envelope.serialize().length,
				},
			}
		}
		return run()
			.then((result) => output.sendDone(result))
			.catch((error) => output.sendDone({ error: errorFromException(/** @type {Error} */ (error), 'rrcp/Enqueue') }))
	})

	return c
}
