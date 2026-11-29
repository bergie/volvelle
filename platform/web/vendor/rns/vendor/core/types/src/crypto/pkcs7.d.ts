/**
 * @module @reticulum/core/src/crypto/pkcs7.js
 * @description PKCS7 padding and unpadding
 */
/**
 * PKCS7 padding helpers.
 * @namespace pkcs7
 */
export namespace pkcs7 {
    /**
     * Pads the data with PKCS7 padding.
     * @param {Uint8Array} data
     * @returns {Uint8Array}
     */
    function pad(data: Uint8Array): Uint8Array;
    /**
     * Removes PKCS7 padding from the data.
     * @param {Uint8Array} data
     * @returns {Uint8Array}
     * @throws {Error} if padding is invalid
     */
    function unpad(data: Uint8Array): Uint8Array;
}
