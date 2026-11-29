/**
 * @module @reticulum/core/src/utils/encoding.js
 * @description Minimal, zero-dependency encoding utilities for the Reticulum Network System.
 * Strictly utilizes standard ES6 TypedArrays and Strings.
 */
/**
 * Converts a Uint8Array to a lowercase hexadecimal string.
 * This is primarily used for indexing Routing Tables and displaying Destination Hashes.
 * * @param {Uint8Array} bytes - The raw byte array to convert.
 * @returns {string} The resulting hexadecimal string.
 */
export function toHex(bytes: Uint8Array): string;
/**
 * Constant-time-ish equality check for two Uint8Arrays.
 *
 * Used for comparing hashes / public keys where short-circuiting on the first
 * differing byte would leak timing information. Returns true only when both
 * arrays are the same length and every byte matches.
 *
 * @param {Uint8Array} a
 * @param {Uint8Array} b
 * @returns {boolean}
 */
export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean;
/**
 * Concatenates a variable number of Uint8Array (or array-like byte sources)
 * into a single new Uint8Array. Accepts Uint8Array values directly; anything
 * else is coerced via `new Uint8Array(source)`.
 *
 * @param {...Uint8Array | ArrayLike<number>} arrays
 * @returns {Uint8Array}
 */
export function concatBytes(...arrays: (Uint8Array | ArrayLike<number>)[]): Uint8Array;
/**
 * Encodes a Uint8Array into standard (RFC 4648) base64.
 *
 * Pure-JS implementation (no `Buffer`/`btoa`) so it runs unchanged on every
 * WinterTC-compatible runtime.
 *
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function bytesToBase64(bytes: Uint8Array): string;
/**
 * Decodes a (standard or URL-safe, padded or unpadded) base64 string.
 *
 * Tolerant in the same ways the Python LXMF reference is when ingesting paper
 * URIs: stray padding is ignored and missing padding is restored.
 *
 * @param {string} str
 * @returns {Uint8Array}
 */
export function base64ToBytes(str: string): Uint8Array;
/**
 * Encodes bytes as URL-safe base64 **without** padding, the exact form used by
 * the LXMF paper-message `lxm://` URI (`LXMessage.as_uri`).
 *
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function bytesToBase64Url(bytes: Uint8Array): string;
/**
 * Decodes a URL-safe (or standard) base64 string, tolerating missing padding —
 * the inverse of {@link bytesToBase64Url}.
 *
 * @param {string} str
 * @returns {Uint8Array}
 */
export function base64UrlToBytes(str: string): Uint8Array;
/**
 * Converts a hexadecimal string back into a raw Uint8Array.
 * Useful for parsing user-provided destination hashes or static routing configurations.
 *
 * @param {string} hexString - The hexadecimal string to convert.
 * @returns {Uint8Array} The resulting raw byte array.
 */
export function fromHex(hexString: string): Uint8Array;
