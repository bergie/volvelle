/**
 * Token encryption cipher modes.
 */
export type MODE = string;
/**
 * Token encryption cipher modes.
 */
export namespace MODE {
    let AES_128_CBC: string;
    let AES_256_CBC: string;
}
/**
 * This class provides a slightly modified implementation of the Fernet spec.
 * Reticulum strips the version and timestamp fields from the token to reduce overhead.
 */
export class Token {
    /**
     * Generates a new random token key.
     * @param {string} [mode=MODE.AES_256_CBC]
     * @returns {Promise<Uint8Array>}
     */
    static generateKey(mode?: string): Promise<Uint8Array>;
    /**
     * @param {Uint8Array} key
     * @param {string} [mode=MODE.AES_256_CBC]
     */
    constructor(key: Uint8Array, mode?: string);
    mode: string;
    signingKey: Uint8Array<ArrayBuffer>;
    encryptionKey: Uint8Array<ArrayBuffer>;
    algorithm: string;
    /**
     * Verifies the HMAC of a token.
     * @param {Uint8Array} token
     * @returns {Promise<boolean>}
     */
    verifyHmac(token: Uint8Array): Promise<boolean>;
    /**
     * Encrypts the provided data.
     * @param {Uint8Array} data
     * @returns {Promise<Uint8Array>}
     */
    encrypt(data: Uint8Array): Promise<Uint8Array>;
    /**
     * Decrypts the provided token.
     * @param {Uint8Array} token
     * @returns {Promise<Uint8Array>}
     */
    decrypt(token: Uint8Array): Promise<Uint8Array>;
    /**
     * Performs a constant-time comparison of two Uint8Arrays.
     * @param {Uint8Array} a
     * @param {Uint8Array} b
     * @returns {boolean}
     * @private
     */
    private constantTimeCompare;
}
