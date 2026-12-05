// SPDX-License-Identifier: EUPL-1.2
// RNS transport for the Volvelle web host: boots the vendored @reticulum/core
// engine with the host identity and a WebSocket client interface to the
// configured RNS gateway (default wss://cloud.lille-oe.de).
//
// State layout under the shared working root (FsPort):
//   .rns/identity            the host identity key (64-byte private blob)
//   .rns/<namespace>/<key>   engine caches (path table, known dests, ratchets)
//
// The identity is the node's cryptographic address: loadOrGenerate fails
// loudly rather than overwriting an existing key, and never silently mints a
// fresh one (utility spec §10: one identity per install).

// @ts-check

import { Reticulum } from '../vendor/rns/vendor/core/src/core/reticulum.js'
import { Identity } from '../vendor/rns/vendor/core/src/core/identity.js'
import { WebSocketClientInterface } from '../vendor/rns/vendor/core/src/interfaces/websocket.js'
import { toHex } from '../vendor/rns/vendor/core/src/utils/encoding.js'
import { useWasmStamper } from '../vendor/rns/vendor/wasm-stamper/src/index.js'

export const DEFAULT_GATEWAY = 'wss://cloud.lille-oe.de'

/**
 * The gateway URL: `localStorage['volvelle.rns-gateway']` overrides the
 * default so deployments can point at their own RNS gateway.
 *
 * @param {string | null | undefined} [override]
 * @returns {string}
 */
export function gatewayUrl(override = undefined) {
	if (override !== undefined && override !== null) return override
	try {
		const stored = globalThis.localStorage?.getItem('volvelle.rns-gateway')
		if (stored) return stored
	} catch {
		// no localStorage (tests, non-secure context): fall back to the default
	}
	return DEFAULT_GATEWAY
}

/**
 * KV storage adapter for the engine over an FsPort: namespaces map to
 * directories under `.rns/`, keys to files, values to raw bytes.
 *
 * @param {import('../noflo/lib/fs-port.js').FsPort} fs
 * @returns {import('../vendor/rns/vendor/core/src/storage/storage.js').StorageAdapter}
 */
export function rnsStorageFromFs(fs) {
	const nsPath = (namespace) => `.rns/${namespace}`
	return {
		async get(namespace, key) {
			if (key.startsWith('.')) return null
			return fs.read(`${nsPath(namespace)}/${key}`)
		},
		async set(namespace, key, value) {
			if (key.startsWith('.')) throw new Error(`reserved key name: ${key}`)
			fs.write(`${nsPath(namespace)}/${key}`, value)
		},
		async delete(namespace, key) {
			fs.remove(`${nsPath(namespace)}/${key}`)
		},
		async keys(namespace) {
			return fs.listFiles(nsPath(namespace)).filter((name) => !name.startsWith('.'))
		},
	}
}

/**
 * Identity key adapter: the single 64-byte private blob at `.rns/identity`.
 *
 * @param {import('../noflo/lib/fs-port.js').FsPort} fs
 * @returns {{ loadKey: () => Promise<Uint8Array | null>, saveKey: (bytes: Uint8Array) => Promise<void> }}
 */
export function identityKeyAdapter(fs) {
	return {
		async loadKey() {
			return fs.read('.rns/identity')
		},
		async saveKey(bytes) {
			fs.write('.rns/identity', bytes)
		},
	}
}

/**
 * Boot the RNS engine for the web host.
 *
 * @param {Object} [options]
 * @param {import('../noflo/lib/fs-port.js').FsPort} [options.fs] host-rooted fs port for identity and caches
 * @param {string | null} [options.gatewayUrl] WebSocket gateway (null disables the interface)
 * @returns {Promise<{ rns: import('../vendor/rns/vendor/core/src/core/reticulum.js').Reticulum, identity: import('../vendor/rns/vendor/core/src/core/identity.js').Identity, gateway: string | null }>}
 */
export async function bootRns({ fs = null, gatewayUrl: gateway = undefined } = {}) {
	// core 0.11.0 enforces RNS 1.6.x announce stamps by default; the WebCrypto
	// default engine can't clone hash state, so install the WASM stamper
	// (hash-wasm SHA-256 midstate cloning) before any announce is mined
	useWasmStamper()
	const storageAdapter = fs ? rnsStorageFromFs(fs) : undefined
	const rns = new Reticulum({ storageAdapter })
	const identity = await Identity.loadOrGenerate(fs ? identityKeyAdapter(fs) : undefined)
	/** @type {WebSocketClientInterface | null} */
	let iface = null
	const url = gateway !== undefined ? gateway : gatewayUrl()
	if (url) {
		iface = new WebSocketClientInterface({ url, name: 'gateway' })
		try {
			await iface.connect()
		} catch {
			// the gateway is down or unreachable: the reconnect loop keeps
			// trying; RNS runs offline in the meantime
		}
		rns.addInterface(iface, true)
	}
	return { rns, identity, gateway: url || null }
}

/**
 * The host identity hash (32-hex), for pairing displays and logs.
 *
 * @param {import('../vendor/rns/vendor/core/src/core/identity.js').Identity} identity
 * @returns {string}
 */
export function identityHash(identity) {
	return toHex(identity.identityHash)
}
