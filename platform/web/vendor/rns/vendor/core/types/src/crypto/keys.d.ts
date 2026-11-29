/**
 * @module @reticulum/core/src/crypto/keys.js
 * @description X25519 / Ed25519 generation and parsing — Web Crypto
 *   import/export helpers for raw keys (the operations SubtleCrypto supports;
 *   used by key sealing and rfed channel derivation).
 */
/**
 * An asymmetric key pair (private + public CryptoKey).
 * @typedef KeyPair
 * @property {CryptoKey} privateKey
 * @property {CryptoKey} publicKey
 */
/**
 * Generates an Ed25519 key pair.
 * @returns {Promise<KeyPair>}
 */
export function generateEd25519KeyPair(): Promise<KeyPair>;
/**
 * Generates an X25519 key pair.
 * @returns {Promise<KeyPair>}
 */
export function generateX25519KeyPair(): Promise<KeyPair>;
/**
 * Exports the public key as a raw Uint8Array.
 * @param {CryptoKey} publicKey
 * @returns {Promise<Uint8Array>}
 */
export function exportPublicKey(publicKey: CryptoKey): Promise<Uint8Array>;
/**
 * Imports a raw Ed25519 public key.
 * @param {Uint8Array} rawKey
 * @returns {Promise<CryptoKey>}
 */
export function importEd25519PublicKey(rawKey: Uint8Array): Promise<CryptoKey>;
/**
 * Imports a raw X25519 public key.
 * @param {Uint8Array} rawKey
 * @returns {Promise<CryptoKey>}
 */
export function importX25519PublicKey(rawKey: Uint8Array): Promise<CryptoKey>;
/**
 * Exports the private key as PKCS#8.
 * @param {CryptoKey} privateKey
 * @returns {Promise<Uint8Array>}
 */
export function exportPrivateKey(privateKey: CryptoKey): Promise<Uint8Array>;
/**
 * Exports the private key as raw bytes (32 bytes).
 * @param {CryptoKey} privateKey
 * @returns {Promise<Uint8Array>}
 */
export function exportRawPrivateKey(privateKey: CryptoKey): Promise<Uint8Array>;
/**
 * Imports an Ed25519 private key (PKCS#8).
 * @param {Uint8Array} rawKey
 * @returns {Promise<CryptoKey>}
 */
export function importEd25519PrivateKey(rawKey: Uint8Array): Promise<CryptoKey>;
/**
 * Imports an X25519 private key (PKCS#8).
 * @param {Uint8Array} rawKey
 * @returns {Promise<CryptoKey>}
 */
export function importX25519PrivateKey(rawKey: Uint8Array): Promise<CryptoKey>;
/**
 * Imports an Ed25519 private key from raw bytes.
 * @param {Uint8Array} rawKey
 * @returns {Promise<CryptoKey>}
 */
export function importRawEd25519PrivateKey(rawKey: Uint8Array): Promise<CryptoKey>;
/**
 * Derives the public key corresponding to an OKP (X25519 / Ed25519) private
 * key.
 *
 * WebCrypto has no direct "give me my public key" call, but exporting an OKP
 * private key as JWK yields the public component in the `x` field
 * (RFC 8037), which we re-import as a raw public key. Used by
 * {@link import("../core/identity.js").Identity.fromPrivateKey} to build a
 * full identity from private-key material alone.
 * @param {CryptoKey} privateKey An extractable X25519 or Ed25519 private key.
 * @returns {Promise<{publicKey: CryptoKey, raw: Uint8Array}>} The matching
 *   public key, both as a CryptoKey and as 32 raw bytes.
 */
export function derivePublicKeyFromPrivate(privateKey: CryptoKey): Promise<{
    publicKey: CryptoKey;
    raw: Uint8Array;
}>;
/**
 * Imports an X25519 private key from raw bytes.
 * @param {Uint8Array} rawKey
 * @returns {Promise<CryptoKey>}
 */
export function importRawX25519PrivateKey(rawKey: Uint8Array): Promise<CryptoKey>;
/**
 * An asymmetric key pair (private + public CryptoKey).
 */
export type KeyPair = {
    privateKey: CryptoKey;
    publicKey: CryptoKey;
};
