// SPDX-License-Identifier: EUPL-1.2
// dacar/Authorize — evaluates authorization requests against the host's
// Dacar node: the LWW-Element-Set CRDT state at storePath, anchored on the
// host identity as Root Trust Anchor (utility.md §10, Dacar access control,
// docs/components.md §6.1). `grant` ingests a signed Dacar operation payload
// (§5.3 transport form), verified against the issuer's public key before it
// mutates state; the store persists after every accepted grant.

// @ts-check
import { errorFromException, ERR_BAD_INPUT } from '../../lib/err.js'
import { Operation } from '../../../vendor/dacar/vendor/src/operation.js'
import { coerceMap } from '../../lib/bytes.js'
import { openDacarNode, resolveGrantee, namespacedObject, keyResolver, saveDacarStore } from '../../lib/dacar-env.js'
import { Component } from '../../lib/noflo.js'

const DEFAULT_STORE = '.dacar/state'

/**
 * @param {{ rns?: Promise<{ rns: any, identity: any }>, fs?: import('../../lib/fs-port.js').FsPort, dacarNodes?: any }} env
 * @returns {import('../../lib/noflo.js').Component}
 */
export function getComponent(env) {
	const c = new Component({
		description: 'Authorizes requests against the host Dacar state (host keystore access)',
		forwardBrackets: { request: [] },
		inPorts: {
			utilityId: { datatype: 'string', control: true, default: 'default', description: 'Utility-scoped object namespace (latched)' },
			storePath: { datatype: 'string', control: true, default: DEFAULT_STORE, description: 'Durable Dacar store path under the working root (latched)' },
			request: { datatype: 'buffer', description: 'MsgPack map {object, relation, grantee}' },
			grant: { datatype: 'buffer', description: 'A signed Dacar operation payload (§5.3) to ingest' },
		},
		outPorts: {
			allowed: { datatype: 'buffer', description: 'MsgPack map {result, object, relation, grantee}' },
			denied: { datatype: 'array', description: 'Standard error envelope [code, source, message]' },
		},
	})

	c.process((input, output) => {
		if (input.hasData('request')) {
			const request = input.getData('request')
			const utilityId = input.hasData('utilityId') ? input.getData('utilityId') : 'default'
			const storePath = input.hasData('storePath') ? input.getData('storePath') : DEFAULT_STORE
			const parsed = coerceMap(request, 'dacar/Authorize')
			if (!parsed.ok) return output.sendDone({ denied: parsed.error })
			const record = /** @type {Record<string, unknown>} */ (parsed.value)
			const run = async () => {
				if (typeof record.object !== 'string' || record.object.length === 0) {
					throw Object.assign(new Error('request.object must be a non-empty string'), { code: ERR_BAD_INPUT })
				}
				if (typeof record.relation !== 'string' || record.relation.length === 0) {
					throw Object.assign(new Error('request.relation must be a non-empty string'), { code: ERR_BAD_INPUT })
				}
				const { identity } = await (env.rns ?? Promise.resolve({ rns: null, identity: null }))
				const node = await openDacarNode(env, storePath)
				const grantee = resolveGrantee(node, /** @type {string} */ (record.grantee ?? 'user'), identity)
				if (!grantee) {
					throw Object.assign(new Error(`request.grantee must be a 32-hex identity hash or 'user'`), { code: ERR_BAD_INPUT })
				}
				const object = namespacedObject(utilityId, record.object)
				const result = await node.engine.evaluate(object, record.relation, grantee)
				return { allowed: { result: result ? 'allow' : 'deny', object: record.object, relation: record.relation, grantee: record.grantee ?? 'user' } }
			}
			return run()
				.then((result) => output.sendDone(result))
				.catch((error) => output.sendDone({ denied: errorFromException(/** @type {Error} */ (error), 'dacar/Authorize') }))
		}
		if (input.hasData('grant')) {
			const grant = input.getData('grant')
			const storePath = input.hasData('storePath') ? input.getData('storePath') : DEFAULT_STORE
			const run = async () => {
				const node = await openDacarNode(env, storePath)
				const operation = Operation.fromPayload(grant instanceof Uint8Array ? grant : new Uint8Array())
				const resolver = keyResolver(env)
				const keyset = await resolver(operation.issuer)
				const applied = await node.state.ingest(operation, resolver)
				if (!applied) {
					// verification failure or intake rejection: never a silent drop
					return { denied: errorFromException(new Error('grant not applied: signature verification or intake check failed'), 'dacar/Authorize', ERR_BAD_INPUT) }
				}
				if (env.fs) saveDacarStore(env.fs, node)
				return {}
			}
			return run()
				.then((result) => Object.keys(result).length > 0 ? output.sendDone(result) : output.done())
				.catch((error) => output.sendDone({ denied: errorFromException(/** @type {Error} */ (error), 'dacar/Authorize') }))
		}
		output.done()
	})

	return c
}
