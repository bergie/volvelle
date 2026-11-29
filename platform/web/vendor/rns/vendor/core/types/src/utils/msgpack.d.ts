/**
 * Minimal, zero-dependency MessagePack encoder/decoder optimized for the
 * subset of types used by RNS and LXMF.
 */
export class MicroMsgPack {
    /**
     * Encodes a JavaScript value into a MessagePack Uint8Array.
     * @param {any} value
     * @returns {Uint8Array}
     */
    static encode(value: any): Uint8Array;
    /**
     * Encodes a number as a MessagePack float64.
     * @param {number} value
     * @returns {Uint8Array}
     */
    static encodeFloat64(value: number): Uint8Array;
    /**
     * Decodes a MessagePack Uint8Array into a JavaScript value.
     * @param {Uint8Array} uint8array
     * @returns {any}
     */
    static decode(uint8array: Uint8Array): any;
    /**
     * @param {any} value
     * @param {number[]} bytes
     * @private
     */
    private static _encodeValue;
    /**
     * @param {number} value
     * @param {number[]} bytes
     * @private
     */
    private static _encodeNumber;
    /**
     * @param {number} value
     * @param {number[]} bytes
     * @private
     */
    private static _encodeFloat64;
    /**
     * Encodes a BigInt as a big-endian 64-bit integer. Non-negative values use
     * uint64 (0xcf); negative values use int64 (0xd3). Throws a RangeError when
     * the magnitude does not fit in 64 bits, since MessagePack has no wider
     * integer type.
     * @param {bigint} value
     * @param {number[]} bytes
     * @private
     */
    private static _encodeBigInt;
    /**
     * @param {number} value - positive integer ≤ Number.MAX_SAFE_INTEGER
     * @param {number[]} bytes
     * @private
     */
    private static _encodeUint64;
    /**
     * @param {number} value - negative integer ≥ -Number.MAX_SAFE_INTEGER
     * @param {number[]} bytes
     * @private
     */
    private static _encodeInt64;
    /**
     * @param {string} value
     * @param {number[]} bytes
     * @private
     */
    private static _encodeString;
    /**
     * @param {Uint8Array} value
     * @param {number[]} bytes
     * @private
     */
    private static _encodeBinary;
    /**
     * @param {any[]} value
     * @param {number[]} bytes
     * @private
     */
    private static _encodeArray;
    /**
     * @param {Object<string, any>} value
     * @param {number[]} bytes
     * @private
     */
    private static _encodeMap;
    /**
     * @param {{view: DataView, offset: number}} state
     * @returns {any}
     * @private
     */
    private static _decodeValue;
    /**
     * @param {{view: DataView, offset: number}} state
     * @returns {number}
     * @private
     */
    private static _readUint8;
    /**
     * @param {{view: DataView, offset: number}} state
     * @returns {number}
     * @private
     */
    private static _readUint16;
    /**
     * @param {{view: DataView, offset: number}} state
     * @returns {number}
     * @private
     */
    private static _readUint32;
    /**
     * @param {{view: DataView, offset: number}} state
     * @returns {number}
     * @private
     */
    private static _readInt8;
    /**
     * @param {{view: DataView, offset: number}} state
     * @returns {number}
     * @private
     */
    private static _readInt16;
    /**
     * @param {{view: DataView, offset: number}} state
     * @returns {number}
     * @private
     */
    private static _readInt32;
    /**
     * Reads a big-endian unsigned 64-bit integer. Returns a JS Number when the
     * value is exactly representable (≤ Number.MAX_SAFE_INTEGER); otherwise
     * returns a BigInt so genuinely 64-bit values (e.g. packed HLC timestamps)
     * survive a round-trip without precision loss.
     * @param {{view: DataView, offset: number}} state
     * @returns {number|bigint}
     * @private
     */
    private static _readUint64;
    /**
     * Reads a big-endian signed 64-bit integer. Same Number / BigInt selection
     * rule as {@link _readUint64}: a Number when within the safe-integer range,
     * otherwise a BigInt.
     * @param {{view: DataView, offset: number}} state
     * @returns {number|bigint}
     * @private
     */
    private static _readInt64;
    /**
     * @param {{view: DataView, offset: number}} state
     * @returns {number}
     * @private
     */
    private static _readFloat64;
    /**
     * @param {{view: DataView, offset: number}} state
     * @param {number} length
     * @returns {string}
     * @private
     */
    private static _decodeString;
    /**
     * @param {{view: DataView, offset: number}} state
     * @param {number} length
     * @returns {Uint8Array}
     * @private
     */
    private static _decodeBinary;
    /**
     * @param {{view: DataView, offset: number}} state
     * @param {number} length
     * @returns {any[]}
     * @private
     */
    private static _decodeArray;
    /**
     * @param {{view: DataView, offset: number}} state
     * @param {number} length
     * @param {number} [depth=0]
     * @returns {Record<string, any>}
     * @private
     */
    private static _decodeMap;
}
