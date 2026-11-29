/**
 * @module @reticulum/core/src/core/identity.js
 * @description Identity creation, signing, and verification
 */
/**
 * Result of a successful announce validation (SPEC.md §4.5).
 *
 * @typedef {Object} AnnounceValidation
 * @property {Identity} identity - Identity reconstructed from the announced public key.
 * @property {Uint8Array} nameHash - 10-byte name_hash from the announce body.
 * @property {Uint8Array} randomHash - 10-byte random_hash (5 random || 5-byte BE uint40 timestamp).
 * @property {Uint8Array|null} ratchet - 32-byte ratchet X25519 pub if context_flag was set, else null.
 * @property {Uint8Array} signature - 64-byte Ed25519 signature.
 * @property {Uint8Array|null} appData - app_data bytes if present in the announce, else null.
 * @property {Uint8Array|null} stamp - 14-byte announce stamp from the RNS 1.6.0
 *   extension payload, when the announce carries a valid one.
 * @property {number|null} stampValue - Achieved fractional stamp value
 *   (RNS 1.6.0), when the announce carries a valid stamp.
 * @property {number|null} linkCost - The announce's signalled link request
 *   stamp cost (RNS 1.6.0), when the extension payload parsed successfully.
 * @property {boolean} stampValidated - Whether the stamp met the required
 *   value. True for unstamped announces only when stamp checking is off.
 */
/**
 * Represents a Reticulum Identity.
 * @description Identity creation, signing, and verification
 */
export class Identity extends EventTarget {
    /**
     * Truncated-hash length in bytes. Destination, identity, and address
     * hashes are the first 16 bytes of a SHA-256 digest (the Python reference
     * expresses this as `RNS.Reticulum.TRUNCATED_HASHLENGTH//8`, in bits).
     */
    static TRUNCATED_HASH_LENGTH: number;
    /**
     * Attempts to load an identity from a storage adapter, or generates and
     * saves a new one.
     *
     * Fail-loud semantics: an identity *is* the node's cryptographic address, so
     * we never silently mint a fresh one over an existing key. Only a genuinely
     * absent key file (the adapter returns `null`) leads to generation; a read
     * error or an unusable/corrupt stored blob is surfaced to the operator
     * rather than quietly overwritten, which would break every peer that has
     * cached the old public key.
     *
     * @param {any} [storageAdapter] - Must implement async loadKey() and async saveKey(bytes)
     * @returns {Promise<Identity>}
     * @throws {Error} if a stored key exists but cannot be loaded, or if reading
     *   or persisting the key fails for any non-"missing file" reason.
     */
    static loadOrGenerate(storageAdapter?: any): Promise<Identity>;
    /**
     * Get a SHA-256 hash of passed data.
     * @param {Uint8Array} data
     * @returns {Promise<Uint8Array>}
     */
    static fullHash(data: Uint8Array): Promise<Uint8Array>;
    /**
     * Get a truncated SHA-256 hash of passed data.
     * @param {Uint8Array} data
     * @returns {Promise<Uint8Array>}
     */
    static truncatedHash(data: Uint8Array): Promise<Uint8Array>;
    /**
     * Returns `Identity.TRUNCATED_HASH_LENGTH` (16) fresh random bytes.
     *
     * Mirrors `RNS.Identity.get_random_hash()`. Despite the name this is plain
     * randomness, not a hash of anything. It is the source of the random half
     * of the announce `random_hash` (SPEC.md §4.1) and the Resource random-hash
     * prefix (§10.2 step 3).
     *
     * @returns {Uint8Array} 16 random bytes.
     */
    static getRandomHash(): Uint8Array;
    /**
     * Load an identity from a public key.
     * @param {Uint8Array} publicKey
     * @returns {Promise<Identity>}
     */
    static fromPublicKey(publicKey: Uint8Array): Promise<Identity>;
    /**
     * Create a new random identity.
     *
     * RNS 1.6.0: pass `{ value }` to create a *stamped* identity — the X25519
     * key is mined against the freshly generated Ed25519 signing key so
     * `SHA256(sig_pub ‖ x25519_pub)` meets the requested fractional stamp
     * value (Python `Identity.create_keys(value=…)`). Carries zero extra wire
     * bytes; anyone holding the public key can verify the work.
     * @param {Object} [options]
     * @param {number} [options.value] - Target fractional stamp value; omit
     *   for an unstamped identity.
     * @returns {Promise<Identity>}
     */
    static generate(options?: {
        value?: number | undefined;
    }): Promise<Identity>;
    /**
     * Build an identity from a 64-byte private-key blob.
     *
     * The input is **private key material only** — the first 32 bytes are the
     * X25519 private key, the last 32 bytes the Ed25519 private key — and the
     * public keys are derived from them. This is the Python reference's
     * canonical format (`RNS.Identity.from_bytes` / `get_private_key`), so a
     * key file saved by Python Reticulum loads here directly.
     * {@link Identity.fromBytes} accepts the same 64 bytes plus the legacy
     * 128-byte private+public export.
     *
     * Used to instantiate the {@link import("./ifac.js").deriveIfac IFAC
     * identity} from an HKDF-derived 64-byte key, matching upstream
     * `Identity.from_bytes(ifac_key)`. Returns `null` on invalid input.
     * @param {Uint8Array} bytes 64 bytes: `[x25519Priv(32) || ed25519Priv(32)]`.
     * @returns {Promise<Identity|null>}
     */
    static fromPrivateKey(bytes: Uint8Array): Promise<Identity | null>;
    /**
     * Load an identity from raw bytes.
     *
     * Accepts both on-disk key formats:
     *  - 64 bytes: `X25519_priv(32) || Ed25519_priv(32)` — the canonical format
     *    shared with the Python reference (`get_private_key` / `from_bytes`);
     *    the public keys are derived from the private ones.
     *  - 128 bytes: `X25519_priv || X25519_pub || Ed25519_priv || Ed25519_pub` —
     *    the legacy reticulum-js export written before the format was aligned;
     *    the embedded public halves are used as-is.
     * @param {Uint8Array} bytes 64 or 128 bytes of stored key material.
     * @returns {Promise<Identity|null>}
     */
    static fromBytes(bytes: Uint8Array): Promise<Identity | null>;
    /**
     * Validates an announce exactly like the Python reference's
     * `validate_announce` (SPEC.md §4.5 steps 1-3).
     *
     * Parses the announce body — branching on `contextFlag` so a ratchet-bearing
     * announce shifts the signature 32 bytes deeper (§4.5 step 1) — verifies the
     * Ed25519 signature over the §4.2 `signed_data` (step 2), and recomputes the
     * destination hash from `(name_hash, public_key)` to confirm it matches the
     * outer packet header (step 3).
     *
     * The caller is responsible for the §4.5 step 4 public-key collision check
     * and step 6 caching, since those touch the transport's identity cache.
     *
     * RNS 1.6.0 announce stamps: when the app_data ends with an 18-byte
     * extension payload (marker 0xC1 + flags + 14-byte stamp + fixed-point
     * link cost), the stamp is validated against `requiredStampValue` and, on
     * success, stripped from the returned app_data — mirroring Python's
     * `validate_announce`. The stamp, its fractional value and the signalled
     * link cost are returned alongside the parsed fields. Signature
     * verification always covers the *original* app_data (extension payload
     * included), exactly like the reference.
     *
     * @param {Uint8Array} destinationHash - 16-byte dest_hash from the outer packet header.
     * @param {boolean} contextFlag - the packet header's context_flag bit (ratchet present).
     * @param {Uint8Array} data - the announce body (packet payload).
     * @param {Object} [options]
     * @param {boolean} [options.checkStamps=true] - Parse and validate RNS 1.6.0
     *   announce stamps (`Transport.STAMPS_ENABLED` upstream, default on).
     * @param {number} [options.requiredStampValue] - Required stamp value; the
     *   Python reference takes this from the receiving interface's
     *   `destination_cost`, defaulting to `Transport.DESTINATION_COST` (23.5).
     * @param {boolean} [options.enforceStamps=false] - Reject announces without
     *   a valid stamp (`Transport.STAMPS_ENFORCED`, default off until upstream
     *   1.6.2 flips it).
     * @returns {Promise<AnnounceValidation|null>} null on any validation failure.
     */
    static validateAnnounce(destinationHash: Uint8Array, contextFlag: boolean, data: Uint8Array, options?: {
        checkStamps?: boolean | undefined;
        requiredStampValue?: number | undefined;
        enforceStamps?: boolean | undefined;
    }): Promise<AnnounceValidation | null>;
    /**
     * Low-level constructor. Prefer the static factories (`Identity.generate`,
     * `Identity.fromPublicKey`, `Identity.fromBytes`).
     * @param {CryptoKey|null} x25519Priv
     * @param {CryptoKey|null} ed25519Priv
     * @param {CryptoKey} x25519Pub
     * @param {CryptoKey} ed25519Pub
     * @param {Uint8Array} publicKey
     * @param {Uint8Array} identityHash
     */
    constructor(x25519Priv: CryptoKey | null, ed25519Priv: CryptoKey | null, x25519Pub: CryptoKey, ed25519Pub: CryptoKey, publicKey: Uint8Array, identityHash: Uint8Array);
    appData: Uint8Array<ArrayBuffer>;
    x25519Priv: CryptoKey | null;
    ed25519Priv: CryptoKey | null;
    x25519Pub: CryptoKey;
    ed25519Pub: CryptoKey;
    publicKey: Uint8Array<ArrayBufferLike>;
    identityHash: Uint8Array<ArrayBufferLike>;
    /**
     * Sets the application-specific metadata attached to announcements.
     * @param {string} data
     */
    setAppData(data: string): void;
    /**
     * Returns the application-specific metadata as a UTF-8 string.
     * @returns {string}
     */
    getAppData(): string;
    /**
     * This identity's RNS 1.6.0 stamp value as a float (Python
     * `Identity.stamp_value`): the proof-of-work carried by the X25519 key
     * against the Ed25519 signing key. `null` when no public key is held.
     * @returns {Promise<number|null>}
     */
    getStampValue(): Promise<number | null>;
    /**
     * Get the raw private key bytes.
     *
     * Matches upstream `RNS.Identity.get_private_key()`: 64 bytes =
     * `X25519_priv(32) || Ed25519_priv(32)`, without the public halves — these
     * are derived from the private scalars on load by
     * {@link Identity.fromPrivateKey}. Key files in this format are
     * interchangeable with Python Reticulum tooling.
     * @returns {Promise<Uint8Array>} 64 bytes of private key material.
     */
    getPrivateKey(): Promise<Uint8Array>;
    /**
     * Get the public key as bytes.
     * @returns {Promise<Uint8Array>}
     */
    getPublicKey(): Promise<Uint8Array>;
    /**
     * Get the salt for HKDF.
     * @returns {Uint8Array}
     */
    getSalt(): Uint8Array;
    /**
     * Get the context for HKDF.
     * @returns {Uint8Array|null}
     */
    getContext(): Uint8Array | null;
    /**
     * Encrypt information for the identity.
     * @param {Uint8Array} plaintext
     * @param {Uint8Array|null} ratchet
     * @returns {Promise<Uint8Array>}
     */
    encrypt(plaintext: Uint8Array, ratchet?: Uint8Array | null): Promise<Uint8Array>;
    /**
     * Decrypt information for the identity.
     * @param {Uint8Array} ciphertextToken
     * @param {Array<Uint8Array>|null} ratchets
     * @returns {Promise<Uint8Array|null>}
     */
    decrypt(ciphertextToken: Uint8Array, ratchets?: Array<Uint8Array> | null): Promise<Uint8Array | null>;
    /**
     * Signs information by the identity.
     * @param {Uint8Array} message
     * @returns {Promise<Uint8Array>}
     */
    sign(message: Uint8Array): Promise<Uint8Array>;
    /**
     * Validates the signature of a signed message.
     * @param {Uint8Array} signature
     * @param {Uint8Array} messageId
     * @returns {Promise<boolean>}
     */
    validate(signature: Uint8Array, messageId: Uint8Array): Promise<boolean>;
}
/**
 * Result of a successful announce validation (SPEC.md §4.5).
 */
export type AnnounceValidation = {
    /**
     * - Identity reconstructed from the announced public key.
     */
    identity: Identity;
    /**
     * - 10-byte name_hash from the announce body.
     */
    nameHash: Uint8Array;
    /**
     * - 10-byte random_hash (5 random || 5-byte BE uint40 timestamp).
     */
    randomHash: Uint8Array;
    /**
     * - 32-byte ratchet X25519 pub if context_flag was set, else null.
     */
    ratchet: Uint8Array | null;
    /**
     * - 64-byte Ed25519 signature.
     */
    signature: Uint8Array;
    /**
     * - app_data bytes if present in the announce, else null.
     */
    appData: Uint8Array | null;
    /**
     * - 14-byte announce stamp from the RNS 1.6.0
     * extension payload, when the announce carries a valid one.
     */
    stamp: Uint8Array | null;
    /**
     * - Achieved fractional stamp value
     * (RNS 1.6.0), when the announce carries a valid stamp.
     */
    stampValue: number | null;
    /**
     * - The announce's signalled link request
     * stamp cost (RNS 1.6.0), when the extension payload parsed successfully.
     */
    linkCost: number | null;
    /**
     * - Whether the stamp met the required
     * value. True for unstamped announces only when stamp checking is off.
     */
    stampValidated: boolean;
};
