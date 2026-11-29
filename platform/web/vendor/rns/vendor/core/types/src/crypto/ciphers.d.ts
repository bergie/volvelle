/**
 * Performs HKDF to derive bits.
 * @param {any} masterKey
 * @param {any} salt
 * @param {any} info
 * @param {number} lengthInBytes
 * @returns {Promise<Uint8Array>}
 */
export function hkdf(masterKey: any, salt: any, info: any, lengthInBytes: number): Promise<Uint8Array>;
/**
 * Derives a key using HKDF.
 * @param {CryptoKey} masterKey
 * @param {Uint8Array} salt
 * @param {Uint8Array} info
 * @param {number} lengthInBits
 * @param {string} algorithm
 * @param {Array<string>} usages
 * @returns {Promise<CryptoKey>}
 */
export function deriveKey(masterKey: CryptoKey, salt: Uint8Array, info: Uint8Array, lengthInBits: number, algorithm: string, usages: Array<string>): Promise<CryptoKey>;
/**
 * Encrypts a Uint8Array using AES-CBC.
 * @param {CryptoKey} key - The AES-CBC key.
 * @param {Uint8Array} iv - 16-byte initialization vector.
 * @param {Uint8Array} data - Plaintext data.
 * @returns {Promise<Uint8Array>}
 */
export function encryptAES(key: CryptoKey, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array>;
/**
 * Decrypts a Uint8Array using AES-CBC.
 * @param {CryptoKey} key - The AES-CBC key.
 * @param {Uint8Array} iv - 16-byte initialization vector.
 * @param {Uint8Array} data - Ciphertext data.
 * @returns {Promise<Uint8Array>}
 */
export function decryptAES(key: CryptoKey, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array>;
