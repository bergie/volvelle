/**
 * @file hmac.js
 * @description HMAC implementation using Web Crypto API
 */
/**
 * Computes an HMAC-SHA256 signature.
 * @param {any} key - The key for HMAC.
 * @param {any} data - The data to sign.
 * @returns {Promise<Uint8Array>} The resulting HMAC signature.
 */
export function hmac(key: any, data: any): Promise<Uint8Array>;
