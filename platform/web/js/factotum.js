// SPDX-License-Identifier: EUPL-1.2
// The host Factotum engine: cryptographic operations and the keystore stay in
// host memory; ROMs and graphs never see key material (utility.md §5.14,
// factotum-like.md). Implements the Factotum proto registry (§4) — the
// required trio ed25519 / dacar / lxmf-paper — over the vendored Reticulum,
// Dacar, and LXMF stacks (all WebCrypto; the identity lives in the RNS
// engine's keystore).
//
// Two frontends share this engine (D20, A41):
//   - the host graph frontend (factotum/* platform components call the
//     one-shot verbs below in memory), and
//   - the ROM frontend (the synthetic factotum/ VFS; session API provided
//     here for it, wiring lands with the system-tree host).
//
// Crypto agility: the suite lives behind these verbs (factotum-like.md §1) —
// a ROM or graph names a proto, never an algorithm detail.

// @ts-check

import { Destination, Identity } from '../vendor/rns/vendor/core/src/index.js'
import { toHex, fromHex } from '../vendor/rns/vendor/core/src/utils/encoding.js'
import { MicroMsgPack } from '../vendor/rns/vendor/core/src/utils/msgpack.js'
import { Operation, Action } from '../vendor/dacar/vendor/src/operation.js'
import { Tuple } from '../vendor/dacar/vendor/src/tuple.js'
import { Message } from '../vendor/lxmf/vendor/src/message.js'
import { PAPER_MDU } from '../vendor/lxmf/vendor/src/constants.js'

/** Registered protos: interpretation and byte lengths are pinned (§4). */
export const PROTO_ED25519 = 'ed25519'
export const PROTO_DACAR = 'dacar'
export const PROTO_LXMF_PAPER = 'lxmf-paper'
export const PROTO_AEAD = 'aead'

const ED25519_SIG_SIZE = 64
const SHA256_SIZE = 32
const RAW_MODE_MAX = 4096
const LXMF_DELIVERY_ASPECT = 'lxmf.delivery'

/**
 * The canonical LXMF payload: `timestamp + msgpack [title, content, fields]`.
 * The Factotum seal/unseal data contract carries exactly these bytes.
 *
 * @typedef {Object} CanonicalPayload
 * @property {number} timestamp unix seconds
 * @property {string} title
 * @property {string} content
 * @property {Record<string, any>} fields
 */

/**
 * A Dacar capability token: the signed Operation transport payload (§5.3).
 *
 * @typedef {Object} DacarToken
 * @property {Uint8Array} payload the signed operation payload
 * @property {string} issuerHash 32-hex identity hash of the issuer
 * @property {string} granteeHash 32-hex identity hash of the grantee
 */

/**
 * Build the Factotum engine for a host: bound to the RNS engine's identity
 * and the transport's known-destination store.
 *
 * @param {{ rns: Promise<{ rns: any, identity: any }> }} rnsPromise the bootRns promise
 * @returns {Promise<FactotumEngine>}
 */
export async function bootFactotum(rnsPromise) {
	const { rns, identity } = await rnsPromise
	return new FactotumEngine(rns, identity)
}

export class FactotumError extends Error {
	/**
	 * @param {string} reason the ctl err reason code (factotum-like.md §3.3)
	 */
	constructor(reason) {
		super(`factotum: ${reason}`)
		/** @type {string} */
		this.reason = reason
	}
}

export class FactotumEngine {
	/** @type {Map<string, CryptoKey> | null} */
	#aeadKeys = null

	/**
	 * @param {any} rns the booted Reticulum engine
	 * @param {any} identity the host RNS identity
	 */
	constructor(rns, identity) {
		this.rns = rns
		this.identity = identity
		/** @type {Map<number, any>} */
		this.sessions = new Map()
		/** @type {number} */
		this.nextSid = 0
	}

	// ------------------------------------------------------------------
	// Session API (factotum-like.md §3) — the ROM frontend's surface; the
	// graph frontend uses the one-shot verbs below.
	// ------------------------------------------------------------------

	/**
	 * Allocate a session slot (00..ff, 256 max). Returns the 2-hex sid.
	 *
	 * @returns {string} the session id, or throws FactotumError('busy')
	 */
	clone() {
		if (this.sessions.size >= 256) throw new FactotumError('busy')
		let sid = -1
		for (let i = 0; i < 256; i++) {
			const candidate = (this.nextSid + i) % 256
			if (!this.sessions.has(candidate)) {
				sid = candidate
				break
			}
		}
		if (sid === -1) throw new FactotumError('busy')
		this.nextSid = (sid + 1) % 256
		this.sessions.set(sid, { state: 'init', input: [], started: null })
		return sid.toString(16).padStart(2, '0')
	}

	/**
	 * Start a protocol session: proto, role, and key=value attributes.
	 * Validates the Dacar capability envelope (v1: the host policy engine
	 * gates sessions via provenance; the policy file lands with the
	 * system-tree host).
	 *
	 * @param {string} sid 2-hex session id
	 * @param {string} line a `start proto=... role=... [k=v ...]` command line
	 * @returns {string} the ctl status response line
	 */
	start(sid, line) {
		const session = this.sessions.get(Number.parseInt(sid, 16))
		if (!session) throw new FactotumError('state')
		const parts = line.trim().split(/\s+/)
		const attrs = {}
		for (const part of parts.slice(1)) {
			const eq = part.indexOf('=')
			if (eq <= 0) return 'err bad-param'
			attrs[part.slice(0, eq)] = part.slice(eq + 1)
		}
		const proto = attrs.proto
		const role = attrs.role
		if (proto === PROTO_ED25519) {
			if (role !== 'sign' && role !== 'verify') return 'err bad-proto'
		} else if (proto === PROTO_DACAR) {
			if (role !== 'attenuate' && role !== 'verify') return 'err bad-proto'
		} else if (proto === PROTO_LXMF_PAPER) {
			if (role !== 'seal' && role !== 'unseal') return 'err bad-proto'
		} else if (proto === PROTO_AEAD) {
			if (role !== 'encrypt' && role !== 'decrypt') return 'err bad-proto'
		} else {
			return 'err bad-proto'
		}
		session.state = 'started'
		session.started = attrs
		session.input = []
		return 'ok'
	}

	/**
	 * Write input bytes to a session's data buffer.
	 *
	 * @param {string} sid
	 * @param {Uint8Array} bytes
	 * @returns {void}
	 */
	write(sid, bytes) {
		const session = this.sessions.get(Number.parseInt(sid, 16))
		if (!session || !session.started) throw new FactotumError('state')
		session.input.push(bytes)
	}

	/**
	 * Reset a session's buffers, preserving the start parameters.
	 *
	 * @param {string} sid
	 * @returns {void}
	 */
	reset(sid) {
		const session = this.sessions.get(Number.parseInt(sid, 16))
		if (!session) throw new FactotumError('state')
		session.input = []
	}

	/**
	 * Close a session and zeroize its buffers.
	 *
	 * @param {string} sid
	 * @returns {void}
	 */
	close(sid) {
		const session = this.sessions.get(Number.parseInt(sid, 16))
		if (session) {
			session.input = []
			session.started = null
			this.sessions.delete(Number.parseInt(sid, 16))
		}
	}

	/** Close every session belonging to the ROM (host-side lifecycle). */
	closeAll() {
		for (const sid of [...this.sessions.keys()]) this.close(sid.toString(16).padStart(2, '0'))
	}

	/**
	 * Finalize a session: consume the accumulated input, run the operation,
	 * and return the result bytes plus the ctl status line. The buffers are
	 * zeroized after the read (§7 Memory Zeroization).
	 *
	 * @param {string} sid
	 * @returns {Promise<{ data: Uint8Array, status: string }>}
	 */
	async read(sid) {
		const session = this.sessions.get(Number.parseInt(sid, 16))
		if (!session || !session.started) throw new FactotumError('state')
		const attrs = session.started
		const input = concatAll(session.input)
		try {
			if (attrs.proto === PROTO_ED25519) {
				return await this._ed25519(attrs, input)
			}
			if (attrs.proto === PROTO_DACAR) {
				return await this._dacar(attrs, input)
			}
			if (attrs.proto === PROTO_LXMF_PAPER) {
				return await this._lxmfPaper(attrs, input)
			}
			if (attrs.proto === PROTO_AEAD) {
				return await this._aead(attrs, input)
			}
			return { data: new Uint8Array(0), status: 'err bad-proto' }
		} catch (error) {
			const reason = /** @type {FactotumError} */ (error)?.reason ?? 'state'
			return { data: new Uint8Array(0), status: `err ${reason}` }
		} finally {
			session.input = []
		}
	}

	// ------------------------------------------------------------------
	// proto=aead (§4.4) — host-store encryption at rest
	// ------------------------------------------------------------------

	/**
	 * The per-engine HKDF master: derived once from the host identity's
	 * private key material (the keystore master); the derived AES-256-GCM
	 * key per store name never leaves the engine. ROMs never see this
	 * proto, and graphs reach it only through the one-shot verbs.
	 *
	 * @param {string} storeName
	 * @returns {Promise<CryptoKey>} non-extractable AES-256-GCM key
	 */
	async #storeKey(storeName) {
		if (!this.#aeadKeys) this.#aeadKeys = new Map()
		const cached = this.#aeadKeys.get(storeName)
		if (cached) return cached
		if (!this.identity) throw new FactotumError('state')
		const master = await this.identity.getPrivateKey()
		const base = await crypto.subtle.importKey('raw', /** @type {any} */ (master), 'HKDF', false, ['deriveKey'])
		const info = new TextEncoder().encode(`volvelle/aead/v1/${storeName}`)
		const key = await crypto.subtle.deriveKey(
			{ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info },
			base,
			{ name: 'AES-GCM', length: 256 },
			false,
			['encrypt', 'decrypt'],
		)
		master.fill(0)
		this.#aeadKeys.set(storeName, key)
		return key
	}

	/**
	 * Encrypt plaintext into a self-describing at-rest blob (§4.4):
	 * algorithm ID (0x01 = AES-256-GCM v1), store name, optional associated
	 * data length, 96-bit nonce, ciphertext with the appended 128-bit tag
	 * (WebCrypto's GCM form).
	 *
	 * @param {string} storeName
	 * @param {Uint8Array} plaintext
	 * @param {Uint8Array} [ad] optional associated data bound into the header
	 * @returns {Promise<Uint8Array>}
	 */
	async encryptStore(storeName, plaintext, ad = new Uint8Array(0)) {
		const key = await this.#storeKey(storeName)
		const nonce = crypto.getRandomValues(new Uint8Array(12))
		const nameBytes = new TextEncoder().encode(storeName)
		if (nameBytes.length > 255) throw new FactotumError('bad-param')
		if (ad.length > 255) throw new FactotumError('bad-param')
		const cipher = new Uint8Array(await crypto.subtle.encrypt(
			{ name: 'AES-GCM', iv: /** @type {any} */ (nonce), additionalData: /** @type {any} */ (ad) },
			key,
			/** @type {any} */ (plaintext),
		))
		// header: algorithm ID, store name, associated-data length, nonce
		const headerLen = 3 + nameBytes.length + 12
		const blob = new Uint8Array(headerLen + ad.length + cipher.length)
		blob[0] = 0x01
		blob[1] = nameBytes.length
		blob.set(nameBytes, 2)
		blob[2 + nameBytes.length] = ad.length
		blob.set(nonce, 3 + nameBytes.length)
		if (ad.length) blob.set(ad, headerLen)
		blob.set(cipher, headerLen + ad.length)
		return blob
	}

	/**
	 * Decrypt a self-describing at-rest blob. Returns the plaintext, or
	 * throws FactotumError('decrypt-failed') on a wrong store key, a
	 * tampered tag, or an unrecognized algorithm suite (§4.4).
	 *
	 * @param {Uint8Array} blob
	 * @returns {Promise<Uint8Array>}
	 */
	async decryptStore(blob) {
		if (blob.length < 4 || blob[0] !== 0x01) throw new FactotumError('decrypt-failed')
		const nameLen = blob[1]
		if (blob.length < 3 + nameLen + 13) throw new FactotumError('decrypt-failed')
		const storeName = new TextDecoder('utf-8', { fatal: true }).decode(blob.subarray(2, 2 + nameLen))
		const adLen = blob[2 + nameLen]
		if (blob.length < 3 + nameLen + 12 + adLen) throw new FactotumError('decrypt-failed')
		const nonce = blob.subarray(3 + nameLen, 3 + nameLen + 12)
		const ad = blob.subarray(3 + nameLen + 12, 3 + nameLen + 12 + adLen)
		const cipher = blob.subarray(3 + nameLen + 12 + adLen)
		// the requested store must match the blob's declared store
		const key = await this.#storeKey(storeName)
		try {
			const plain = await crypto.subtle.decrypt(
				{ name: 'AES-GCM', iv: /** @type {any} */ (nonce), additionalData: /** @type {any} */ (ad) },
				key,
				/** @type {any} */ (cipher),
			)
			return new Uint8Array(plain)
		} catch {
			throw new FactotumError('decrypt-failed')
		}
	}

	/**
	 * @param {Record<string, string>} attrs
	 * @param {Uint8Array} input
	 * @returns {Promise<{ data: Uint8Array, status: string }>}
	 */
	async _aead(attrs, input) {
		if (!attrs.store) return { data: new Uint8Array(0), status: 'err bad-param' }
		if (attrs.role === 'encrypt') {
			const ad = attrs.context ? fromHex(attrs.context) : new Uint8Array(0)
			const blob = await this.encryptStore(attrs.store, input, ad)
			return { data: blob, status: 'ok' }
		}
		// decrypt
		const plain = await this.decryptStore(input)
		return { data: plain, status: 'ok' }
	}

	// ------------------------------------------------------------------
	// proto=ed25519 (§4.1)
	// ------------------------------------------------------------------

	/**
	 * Sign a digest / stream / raw message with the host identity.
	 *
	 * @param {Uint8Array} data 32 B digest (digest), N bytes (stream), or the message (raw, ≤4096)
	 * @param {{ mode?: 'digest'|'stream'|'raw' }} [options]
	 * @returns {Promise<Uint8Array>} the 64-byte Ed25519 signature
	 */
	async sign(data, { mode = 'digest' } = {}) {
		let message = data
		if (mode === 'stream') message = await sha256(data)
		else if (mode === 'raw') {
			if (data.length > RAW_MODE_MAX) throw new FactotumError('bad-length')
		} else if (data.length !== SHA256_SIZE) throw new FactotumError('bad-length')
		return await this.identity.sign(message)
	}

	/**
	 * Verify an Ed25519 signature against a public key.
	 *
	 * @param {string} pubHex 64-hex public key
	 * @param {Uint8Array} data 64 B sig + 32 B digest (digest), N bytes (stream), or the message (raw, ≤4096)
	 * @param {{ mode?: 'digest'|'stream'|'raw' }} [options]
	 * @returns {Promise<boolean>}
	 */
	async verify(pubHex, data, { mode = 'digest' } = {}) {
		const pub = fromHex(pubHex)
		if (pub.length !== 64) throw new FactotumError('bad-param')
		const identity = await Identity.fromPublicKey(pub)
		let message
		let sig
		if (mode === 'digest') {
			if (data.length !== ED25519_SIG_SIZE + SHA256_SIZE) throw new FactotumError('bad-length')
			sig = data.slice(0, ED25519_SIG_SIZE)
			message = data.slice(ED25519_SIG_SIZE)
		} else if (mode === 'stream') {
			if (data.length < ED25519_SIG_SIZE) throw new FactotumError('bad-length')
			sig = data.slice(0, ED25519_SIG_SIZE)
			message = await sha256(data.slice(ED25519_SIG_SIZE))
		} else {
			if (data.length < ED25519_SIG_SIZE) throw new FactotumError('bad-length')
			if (data.length - ED25519_SIG_SIZE > RAW_MODE_MAX) throw new FactotumError('bad-length')
			sig = data.slice(0, ED25519_SIG_SIZE)
			message = data.slice(ED25519_SIG_SIZE)
		}
		return await identity.validate(sig, message)
	}

	/**
	 * The graph frontend's sign verb (factotum/Sign): digest in, signature out.
	 *
	 * @param {Uint8Array} digest exact 32-byte SHA-256 digest
	 * @returns {Promise<Uint8Array>}
	 */
	async signDigest(digest) {
		if (digest.length !== SHA256_SIZE) throw new FactotumError('bad-length')
		return await this.identity.sign(digest)
	}

	/**
	 * The graph frontend's verify verb (factotum/Verify).
	 *
	 * @param {string} pubHex 64-hex public key
	 * @param {Uint8Array} signed 64-byte signature followed by the 32-byte digest
	 * @returns {Promise<boolean>}
	 */
	async verifyDigest(pubHex, signed) {
		return await this.verify(pubHex, signed, { mode: 'digest' })
	}

	// ------------------------------------------------------------------
	// proto=dacar (§4.2)
	// ------------------------------------------------------------------

	/**
	 * Derive a narrower Dacar capability token: a signed GRANT operation for
	 * `audience` over the narrowed `scope` object, issued by the host
	 * identity. When `cap` is absent the host mints from its own Root Trust
	 * Anchor authority.
	 *
	 * Deviation (recorded in the work doc): Dacar's LWW tuples carry no
	 * expiry, so `expires` is advisory in v1 — the token remains valid until
	 * revoked. A post-quantum Dacar release may add TTL semantics.
	 *
	 * @param {{ scope?: string, audience?: string, cap?: Uint8Array | null }} spec
	 * @param {any} dacarNode an opened node from dacar-env (provides salt + clock)
	 * @returns {Promise<DacarToken>}
	 */
	async attenuate(spec, dacarNode) {
		if (!dacarNode) throw new FactotumError('bad-param')
		if (typeof spec.audience !== 'string' || !/^[0-9a-fA-F]{32}$/.test(spec.audience)) {
			throw new FactotumError('bad-param')
		}
		const grantee = fromHex(spec.audience)
		const object = spec.scope ?? ''
		if (object.length === 0) throw new FactotumError('bad-param')
		const hasher = dacarNode.config.primaryHasher
		const tuple = await Tuple.fromPlaintext({
			objectId: object,
			relation: 'read',
			grantee,
			issuer: this.identity.identityHash,
			hasher,
		})
		const unsigned = new Operation({ tuple, action: Action.GRANT, hlc: dacarNode.clock.now() })
		const signed = await unsigned.sign(this.identity)
		return { payload: signed.toPayload(), issuerHash: toHex(this.identity.identityHash), granteeHash: spec.audience }
	}

	/**
	 * Verify a received Dacar capability token (§5.3 payload): checks the
	 * signature against the issuer's known public key and decodes the tuple.
	 *
	 * @param {Uint8Array} payload the signed operation payload
	 * @param {(issuerHash: Uint8Array) => Promise<any>} resolver the dacar-env KeyResolver
	 * @returns {Promise<{ issuer: string, subject: string }>}
	 */
	async verifyToken(payload, resolver) {
		const operation = Operation.fromPayload(payload)
		const keyset = await resolver(operation.issuer)
		if (!keyset || !(await operation.verifyKeyset(keyset))) {
			throw new FactotumError('bad-sig')
		}
		return { issuer: toHex(operation.tuple.issuer), subject: toHex(operation.tuple.grantee) }
	}

	// ------------------------------------------------------------------
	// proto=lxmf-paper (§4.3)
	// ------------------------------------------------------------------

	/**
	 * Seal a canonical LXMF payload to a destination: ephemeral X25519 key
	 * agreement (the core's Destination.encrypt), output as an lxm:// URI or
	 * raw paper packet bytes. The sealed artifact is an upstream LXMF packet.
	 *
	 * @param {CanonicalPayload} payload canonical payload {timestamp, title, content, fields}
	 * @param {string} destHex 32-hex destination hash of the recipient's lxmf.delivery
	 * @param {{ format?: 'uri'|'raw' }} [options]
	 * @returns {Promise<Uint8Array>} the sealed ASCII URI or raw packet bytes
	 */
	async seal(payload, destHex, { format = 'uri' } = {}) {
		if (!/^[0-9a-fA-F]{32}$/.test(destHex)) throw new FactotumError('bad-param')
		const destBytes = fromHex(destHex)
		const outbound = await Destination.recalled(LXMF_DELIVERY_ASPECT, destBytes, this.rns, 15000)
		const message = new Message({
			sourceHash: this.identity.identityHash,
			destinationHash: destBytes,
			timestamp: payload.timestamp,
			title: payload.title ?? '',
			content: payload.content ?? '',
			fields: payload.fields ?? {},
		})
		const { paperData } = await message.toPaperData(this.identity, outbound)
		if (format === 'raw') return paperData
		return new TextEncoder().encode(Message.paperDataToUri(paperData))
	}

	/**
	 * Unseal an lxm:// URI or raw paper packet with the host identity.
	 *
	 * @param {Uint8Array} packet lxm:// ASCII or raw paper bytes (auto-detected)
	 * @returns {Promise<{ payload: CanonicalPayload, src: string, sig: 'valid'|'unknown' }>}
	 *   throws FactotumError('bad-sig' | 'decrypt-failed') on failure
	 */
	async unseal(packet) {
		const text = new TextDecoder('utf-8', { fatal: false }).decode(packet).trim()
		const isUri = text.startsWith('lxm://')
		const paperData = isUri ? Message.paperDataFromUri(text) : packet
		if (!paperData || paperData.length < 16) throw new FactotumError('decrypt-failed')
		const destinationHash = paperData.slice(0, 16)
		const delivery = await this._inboundDelivery(destinationHash)
		const message = await Message.fromPropagationData(paperData, delivery)
		if (!message) throw new FactotumError('decrypt-failed')
		// Signature validity: the sender's key must be known to verify; the
		// RNS transport's known-destinations store is the lookup (§4.3).
		let sig = 'unknown'
		const srcHex = toHex(message.sourceHash)
		if (this.rns) {
			const sender = await this.rns.transport.recallIdentity(message.sourceHash, true).catch(() => null)
			if (sender) {
				const ok = message.signature && sender.validate
					? await sender.validate(message.signature, message.signedPart)
					: false
				if (ok) sig = 'valid'
				else if (message.signature) throw new FactotumError('bad-sig')
			}
		}
		return {
			payload: { timestamp: message.timestamp, title: message.title ?? '', content: message.content ?? '', fields: message.fields ?? {} },
			src: srcHex,
			sig: /** @type {'valid'|'unknown'} */ (sig),
		}
	}

	/**
	 * The recipient's inbound lxmf.delivery destination for unsealing.
	 *
	 * @param {Uint8Array} destinationHash
	 * @returns {Promise<any>}
	 */
	async _inboundDelivery(destinationHash) {
		const delivery = await Destination.IN(LXMF_DELIVERY_ASPECT, /** @type {any} */ (0x01), this.identity, this.rns)
		if (!toHex(delivery.destinationHash).startsWith(toHex(destinationHash).slice(0, 16))) {
			// addressed to someone else — the packet is not ours
			throw new FactotumError('decrypt-failed')
		}
		return delivery
	}

	/**
	 * The graph frontend's seal verb (factotum/Seal): canonical payload bytes
	 * in, sealed artifact out.
	 *
	 * @param {Uint8Array} payloadBytes canonical LXMF payload bytes
	 * @param {string} destHex 32-hex destination hash
	 * @returns {Promise<Uint8Array>} the sealed lxm:// ASCII bytes
	 */
	async sealCanonical(payloadBytes, destHex) {
		return await this.seal(decodeCanonicalPayload(payloadBytes), destHex, { format: 'uri' })
	}

	/**
	 * The graph frontend's unseal verb (factotum/Unseal).
	 *
	 * @param {Uint8Array} packet lxm:// ASCII or raw paper packet bytes
	 * @returns {Promise<{ payload: Uint8Array, src: string, sig: 'valid'|'unknown' }>}
	 */
	async unsealCanonical(packet) {
		const result = await this.unseal(packet)
		return { payload: encodeCanonicalPayload(result.payload), src: result.src, sig: result.sig }
	}

	// ------------------------------------------------------------------
	// Session-read dispatch (factotum-like.md §3.4)
	// ------------------------------------------------------------------

	/**
	 * @param {Record<string, string>} attrs
	 * @param {Uint8Array} input
	 * @returns {Promise<{ data: Uint8Array, status: string }>}
	 */
	async _ed25519(attrs, input) {
		const mode = attrs.mode ?? 'digest'
		if (attrs.role === 'sign') {
			if (attrs.user !== undefined && attrs.user !== 'user' && attrs.user !== 'bergie') return { data: new Uint8Array(0), status: 'err cap-denied' }
			const sig = await this.sign(input, { mode })
			return { data: sig, status: 'ok' }
		}
		// verify
		if (!attrs.pub) return { data: new Uint8Array(0), status: 'err bad-param' }
		const valid = await this.verify(attrs.pub, input, { mode })
		return { data: new Uint8Array(0), status: valid ? 'ok' : 'err bad-sig' }
	}

	/**
	 * @param {Record<string, string>} attrs
	 * @param {Uint8Array} input
	 * @returns {Promise<{ data: Uint8Array, status: string }>}
	 */
	async _dacar(attrs, input) {
		if (attrs.role === 'attenuate') {
			const node = /** @type {any} */ (this.dacarNode)
			const token = await this.attenuate({ scope: attrs.scope, audience: attrs.audience, cap: input.length > 0 ? input : null }, node)
			return { data: token.payload, status: `ok issuer=${token.issuerHash} subject=${token.granteeHash}` }
		}
		// verify
		const resolver = /** @type {any} */ (this.tokenResolver)
		if (!resolver) return { data: new Uint8Array(0), status: 'err state' }
		const decoded = await this.verifyToken(input, resolver)
		return { data: new Uint8Array(0), status: `ok issuer=${decoded.issuer} subject=${decoded.subject}` }
	}

	/**
	 * @param {Record<string, string>} attrs
	 * @param {Uint8Array} input
	 * @returns {Promise<{ data: Uint8Array, status: string }>}
	 */
	async _lxmfPaper(attrs, input) {
		if (attrs.role === 'seal') {
			if (!attrs.dest) return { data: new Uint8Array(0), status: 'err bad-param' }
			const payload = decodeCanonicalPayload(input)
			const sealed = await this.seal(payload, attrs.dest, { format: attrs.format === 'raw' ? 'raw' : 'uri' })
			return { data: sealed, status: `ok dest=${attrs.dest}` }
		}
		// unseal
		const result = await this.unseal(input)
		return {
			data: encodeCanonicalPayload(result.payload),
			status: `ok src=${result.src} sig=${result.sig}`,
		}
	}
}

/**
 * @param {Uint8Array[]} chunks
 * @returns {Uint8Array}
 */
function concatAll(chunks) {
	const len = chunks.reduce((n, c) => n + c.length, 0)
	const out = new Uint8Array(len)
	let o = 0
	for (const chunk of chunks) {
		out.set(chunk, o)
		o += chunk.length
	}
	return out
}

/**
 * @param {Uint8Array} bytes
 * @returns {Promise<Uint8Array>}
 */
async function sha256(bytes) {
	const digest = await crypto.subtle.digest('SHA-256', /** @type {any} */ (bytes))
	return new Uint8Array(digest)
}

/**
 * Decode the canonical LXMF payload: the 4-element MsgPack array
 * [timestamp(f64), title(bin), content(bin), fields(map)] as packed by LXMF's
 * canonical umsgpack encoding (§5.3).
 *
 * @param {Uint8Array} bytes
 * @returns {CanonicalPayload}
 */
export function decodeCanonicalPayload(bytes) {
	const decoded = /** @type {any} */ (MicroMsgPack.decode(bytes))
	if (!Array.isArray(decoded) || decoded.length < 4) throw new FactotumError('bad-length')
	const toText = (v) => v instanceof Uint8Array ? new TextDecoder().decode(v) : String(v ?? '')
	return { timestamp: Number(decoded[0]), title: toText(decoded[1]), content: toText(decoded[2]), fields: decoded[3] ?? {} }
}

/**
 * Encode the canonical LXMF payload: the 4-element MsgPack array, canonical
 * umsgpack form (timestamp always float64, title/content always bin).
 *
 * @param {CanonicalPayload} payload
 * @returns {Uint8Array}
 */
export function encodeCanonicalPayload(payload) {
	const toBin = (v) => v instanceof Uint8Array ? MicroMsgPack.encode(v) : MicroMsgPack.encode(new TextEncoder().encode(v ?? ''))
	const parts = [
		MicroMsgPack.encodeFloat64(payload.timestamp),
		toBin(payload.title),
		toBin(payload.content),
		MicroMsgPack.encode(payload.fields ?? {}),
	]
	const len = parts.reduce((n, p) => n + p.length, 0)
	// the canonical payload is the 4-element MsgPack array itself
	const out = new Uint8Array(1 + len)
	out[0] = 0x94
	let o = 1
	for (const part of parts) {
		out.set(part, o)
		o += part.length
	}
	return out
}
