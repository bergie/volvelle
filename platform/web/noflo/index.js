// SPDX-License-Identifier: EUPL-1.2
// Component registry for the Volvelle platform component set (NoFlo 2.x
// variant). Component ids match the MicroFlo naming in docs/components.md
// ("<group>/<Component>"), so graph JSON stays identical across both
// variants.
//
// NoFlo 2.x loading: platform/web has no npm node_modules — this registry is
// the component loader. Pure components are loaded eagerly at import time
// (side-effect-free modules), so a network boot simply resolves ids to
// instances. Host-environment components (mailbox/*, storage/*, rns/*) are
// added with envLoader({ fs, ... }) once their adapters exist.

// @ts-check

import { getComponent as flowGate } from './components/flow/Gate.js'
import { getComponent as flowSwitch } from './components/flow/Switch.js'
import { getComponent as flowDemux } from './components/flow/Demux.js'
import { getComponent as flowMerge } from './components/flow/Merge.js'
import { getComponent as flowSplit } from './components/flow/Split.js'
import { getComponent as flowLatch } from './components/flow/Latch.js'
import { getComponent as flowOnce } from './components/flow/Once.js'
import { getComponent as flowDropRepeat } from './components/flow/DropRepeat.js'
import { getComponent as flowToBang } from './components/flow/ToBang.js'
import { getComponent as flowConst } from './components/flow/Const.js'

import { getComponent as logicNot } from './components/logic/Not.js'
import { getComponent as logicAnd } from './components/logic/And.js'
import { getComponent as logicOr } from './components/logic/Or.js'
import { getComponent as logicXor } from './components/logic/Xor.js'

import { getComponent as mathCompare } from './components/math/Compare.js'
import { getComponent as mathInRange } from './components/math/InRange.js'
import { getComponent as mathStrEqual } from './components/math/StrEqual.js'
import { getComponent as mathAdd } from './components/math/Add.js'
import { getComponent as mathSub } from './components/math/Sub.js'
import { getComponent as mathMul } from './components/math/Mul.js'
import { getComponent as mathDiv } from './components/math/Div.js'
import { getComponent as mathClamp } from './components/math/Clamp.js'
import { getComponent as mathCount } from './components/math/Count.js'

import { getComponent as msgGetInt } from './components/msg/GetInt.js'
import { getComponent as msgGetStr } from './components/msg/GetStr.js'
import { getComponent as msgGetBool } from './components/msg/GetBool.js'
import { getComponent as msgGetBytes } from './components/msg/GetBytes.js'
import { getComponent as msgSetField } from './components/msg/SetField.js'
import { getComponent as msgPackList } from './components/msg/PackList.js'

// Host-environment components: factories take the env object (fs port).
import { getComponent as rrcpScanTree } from './components/rrcp/ScanTree.js'
import { getComponent as rrcpApplyDelta } from './components/rrcp/ApplyDelta.js'
import { getComponent as rrcpEnqueue } from './components/rrcp/Enqueue.js'
import { getComponent as rrcpDrain } from './components/rrcp/Drain.js'
import { getComponent as rrcpReceive } from './components/rrcp/Receive.js'
import { getComponent as mailboxWatch } from './components/mailbox/Watch.js'
import { getComponent as mailboxPublish } from './components/mailbox/Publish.js'
import { getComponent as mailboxReadBlob } from './components/mailbox/ReadBlob.js'
import { getComponent as mailboxWriteBlob } from './components/mailbox/WriteBlob.js'

// Generator components: environment-independent but resource-holding.
import { getComponent as clockTick } from './components/clock/Tick.js'
import { getComponent as clockReadTime } from './components/clock/ReadTime.js'

// Pure formatting components.
import { getComponent as formatRecord } from './components/format/Record.js'
import { getComponent as formatTable } from './components/format/Table.js'

// Host-environment components: factories take the env object (fs port).
import { getComponent as rnsAnnounce } from './components/rns/Announce.js'
import { getComponent as rnsListenAnnounces } from './components/rns/ListenAnnounces.js'
import { getComponent as rnsRequestPath } from './components/rns/RequestPath.js'
import { getComponent as rnsDialLink } from './components/rns/DialLink.js'
import { getComponent as rnsAcceptLink } from './components/rns/AcceptLink.js'
import { getComponent as rnsSendPacket } from './components/rns/SendPacket.js'
import { getComponent as rnsReceivePacket } from './components/rns/ReceivePacket.js'
import { getComponent as rnsSendResource } from './components/rns/SendResource.js'
import { getComponent as rnsReceiveResource } from './components/rns/ReceiveResource.js'
import { getComponent as rnsLoadIdentity } from './components/rns/LoadIdentity.js'
import { getComponent as rnsBackupIdentity } from './components/rns/BackupIdentity.js'
import { getComponent as dacarAuthorize } from './components/dacar/Authorize.js'
import { getComponent as dacarSyncDelta } from './components/dacar/SyncDelta.js'
import { getComponent as factotumSign } from './components/factotum/Sign.js'
import { getComponent as factotumVerify } from './components/factotum/Verify.js'
import { getComponent as factotumSeal } from './components/factotum/Seal.js'
import { getComponent as factotumUnseal } from './components/factotum/Unseal.js'
import { getComponent as factotumAttenuate } from './components/factotum/Attenuate.js'

import { getComponent as storageReadKv } from './components/storage/ReadKV.js'
import { getComponent as storageWriteKv } from './components/storage/WriteKV.js'
import { getComponent as storageDeleteKv } from './components/storage/DeleteKV.js'

/**
 * @typedef {(name: string) => import('./lib/noflo.js').Component} ComponentLoaderFn
 */

/**
 * @typedef {Record<string, () => import('./lib/noflo.js').Component>} ComponentMap
 */

/**
 * @typedef {Object} HostEnv
 * @property {import('./lib/fs-port.js').FsPort} fs filesystem port shared with the ROM working directory
 */

const COMPONENTS = /** @type {ComponentMap} */ ({
	'flow/Gate': flowGate,
	'flow/Switch': flowSwitch,
	'flow/Demux': flowDemux,
	'flow/Merge': flowMerge,
	'flow/Split': flowSplit,
	'flow/Latch': flowLatch,
	'flow/Once': flowOnce,
	'flow/DropRepeat': flowDropRepeat,
	'flow/ToBang': flowToBang,
	'flow/Const': flowConst,

	'logic/Not': logicNot,
	'logic/And': logicAnd,
	'logic/Or': logicOr,
	'logic/Xor': logicXor,

	'math/Compare': mathCompare,
	'math/InRange': mathInRange,
	'math/StrEqual': mathStrEqual,
	'math/Add': mathAdd,
	'math/Sub': mathSub,
	'math/Mul': mathMul,
	'math/Div': mathDiv,
	'math/Clamp': mathClamp,
	'math/Count': mathCount,

	'msg/GetInt': msgGetInt,
	'msg/GetStr': msgGetStr,
	'msg/GetBool': msgGetBool,
	'msg/GetBytes': msgGetBytes,
	'msg/SetField': msgSetField,
	'msg/PackList': msgPackList,

	'clock/Tick': clockTick,
	'clock/ReadTime': clockReadTime,

	'format/Record': formatRecord,
	'format/Table': formatTable,
})

/**
 * The static component map. Returns a fresh map so callers can extend it
 * with host-environment components.
 *
 * @returns {ComponentMap}
 */
export function componentsById() {
	return { ...COMPONENTS }
}

/**
 * Registry with host-environment components bound to an env (fs port).
 *
 * @param {HostEnv} env
 * @returns {ComponentMap}
 */
export function componentsWithEnv(env) {
	return {
		...COMPONENTS,
		'mailbox/Watch': /** @type {() => import('./lib/noflo.js').Component} */ (() => mailboxWatch(env)),
		'mailbox/Publish': /** @type {() => import('./lib/noflo.js').Component} */ (() => mailboxPublish(env)),
		'mailbox/ReadBlob': /** @type {() => import('./lib/noflo.js').Component} */ (() => mailboxReadBlob(env)),
		'mailbox/WriteBlob': /** @type {() => import('./lib/noflo.js').Component} */ (() => mailboxWriteBlob(env)),
		'rns/Announce': /** @type {() => import('./lib/noflo.js').Component} */ (() => rnsAnnounce(env)),
		'rns/ListenAnnounces': /** @type {() => import('./lib/noflo.js').Component} */ (() => rnsListenAnnounces(env)),
		'rns/RequestPath': /** @type {() => import('./lib/noflo.js').Component} */ (() => rnsRequestPath(env)),
		'rns/DialLink': /** @type {() => import('./lib/noflo.js').Component} */ (() => rnsDialLink(env)),
		'rns/AcceptLink': /** @type {() => import('./lib/noflo.js').Component} */ (() => rnsAcceptLink(env)),
		'rns/SendPacket': /** @type {() => import('./lib/noflo.js').Component} */ (() => rnsSendPacket(env)),
		'rns/ReceivePacket': /** @type {() => import('./lib/noflo.js').Component} */ (() => rnsReceivePacket(env)),
		'rns/SendResource': /** @type {() => import('./lib/noflo.js').Component} */ (() => rnsSendResource(env)),
		'rns/ReceiveResource': /** @type {() => import('./lib/noflo.js').Component} */ (() => rnsReceiveResource(env)),
		'rns/LoadIdentity': /** @type {() => import('./lib/noflo.js').Component} */ (() => rnsLoadIdentity(env)),
		'rns/BackupIdentity': /** @type {() => import('./lib/noflo.js').Component} */ (() => rnsBackupIdentity(env)),
		'dacar/Authorize': /** @type {() => import('./lib/noflo.js').Component} */ (() => dacarAuthorize(env)),
		'dacar/SyncDelta': /** @type {() => import('./lib/noflo.js').Component} */ (() => dacarSyncDelta(env)),
		'factotum/Sign': /** @type {() => import('./lib/noflo.js').Component} */ (() => factotumSign(env)),
		'factotum/Verify': /** @type {() => import('./lib/noflo.js').Component} */ (() => factotumVerify(env)),
		'factotum/Seal': /** @type {() => import('./lib/noflo.js').Component} */ (() => factotumSeal(env)),
		'factotum/Unseal': /** @type {() => import('./lib/noflo.js').Component} */ (() => factotumUnseal(env)),
		'factotum/Attenuate': /** @type {() => import('./lib/noflo.js').Component} */ (() => factotumAttenuate(env)),
		'rrcp/ScanTree': /** @type {() => import('./lib/noflo.js').Component} */ (() => rrcpScanTree(env)),
		'rrcp/ApplyDelta': /** @type {() => import('./lib/noflo.js').Component} */ (() => rrcpApplyDelta(env)),
		'rrcp/Enqueue': /** @type {() => import('./lib/noflo.js').Component} */ (() => rrcpEnqueue(env)),
		'rrcp/Drain': /** @type {() => import('./lib/noflo.js').Component} */ (() => rrcpDrain(env)),
		'rrcp/Receive': /** @type {() => import('./lib/noflo.js').Component} */ (() => rrcpReceive(env)),
		'storage/ReadKV': /** @type {() => import('./lib/noflo.js').Component} */ (() => storageReadKv(env)),
		'storage/WriteKV': /** @type {() => import('./lib/noflo.js').Component} */ (() => storageWriteKv(env)),
		'storage/DeleteKV': /** @type {() => import('./lib/noflo.js').Component} */ (() => storageDeleteKv(env)),
	}
}

/**
 * Build a loader function over a component map.
 *
 * @param {ComponentMap} map
 * @returns {ComponentLoaderFn}
 */
export function createLoader(map) {
	return (name) => {
		const factory = map[name]
		if (!factory) throw new Error(`unknown component: ${name}`)
		return factory()
	}
}

/**
 * The default loader over the static component set.
 *
 * @returns {ComponentLoaderFn}
 */
export function defaultLoader() {
	return createLoader(componentsById())
}

/**
 * Loader with host-environment components bound to an env (fs port).
 *
 * @param {HostEnv} env
 * @returns {ComponentLoaderFn}
 */
export function envLoader(env) {
	return createLoader(componentsWithEnv(env))
}
