// SPDX-License-Identifier: EUPL-1.2
// MsgPack codec for the Volvelle platform component set (docs/components.md).
//
// The platform port model (spec section 1) defines Bytes as "length-delimited
// binary slice carrying MsgPack-encoded maps/arrays or raw binary data". On
// the NoFlo side Bytes packets carry *decoded* MsgPack values: MsgPack map ->
// plain JS object, MsgPack array -> JS array, raw binary -> Uint8Array. The
// codec is what components use when a Bytes packet must cross to or from the
// wire (mailbox/* spool files, Reticulum packets) or when a record must be
// size-checked against the platform limits.
//
// Bounded by design: fixed output limits, capped decode depth, no ext types.
// The subset is the intersection of what MicroFlo's C++ decoder needs and
// what the ROM-facing spool format uses: nil, bool, int, float, str, bin,
// array, map. 64-bit integers outside the safe JS range decode to BigInt.

const MAX_DEPTH = 64

const UINT8_MAX = 0xff
const FIXMAP_MAX = 15
const FIXARRAY_MAX = 15
const FIXSTR_MAX = 31
const NEG_FIXNUM_MIN = -32

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

/**
 * Serialize a MsgPack value to bytes.
 *
 * Supported types: null, boolean, number (integer or float), BigInt (64-bit
 * unsigned/signed ints only), string (UTF-8), Uint8Array (bin), array, plain
 * object (map). Anything else throws RangeError.
 *
 * @param {unknown} value
 * @param {{ maxBytes?: number }} [options] encode output budget
 * @returns {Uint8Array}
 */
export function msgpackEncode(value, options = {}) {
	/** @type {number[]} */
	const bytes = []
	encodeValue(value, bytes, 0)
	if (bytes.length > MAX_DEPTH * 4294967295) {
		throw new RangeError('msgpack: output exceeds memory guard')
	}
	if (options.maxBytes != null && bytes.length > options.maxBytes) {
		throw new RangeError(`msgpack: output ${bytes.length} bytes exceeds limit ${options.maxBytes}`)
	}
	return Uint8Array.from(bytes)
}

/**
 * @param {unknown} value
 * @param {number[]} out
 * @param {number} depth
 * @returns {void}
 */
function encodeValue(value, out, depth) {
	if (depth > MAX_DEPTH) throw new RangeError('msgpack: nesting too deep')
	if (value === null || value === undefined) {
		out.push(0xc0)
		return
	}
	if (typeof value === 'boolean') {
		out.push(value ? 0xc3 : 0xc2)
		return
	}
	if (typeof value === 'number') {
		if (Number.isInteger(value) && value <= 2147483647 && value >= -2147483648) {
			encodeInt(value, out)
		} else if (Number.isFinite(value)) {
			encodeFloat64(value, out)
		} else {
			throw new RangeError(`msgpack: cannot encode number ${value}`)
		}
		return
	}
	if (typeof value === 'bigint') {
		encodeInt(value, out)
		return
	}
	if (typeof value === 'string') {
		encodeString(value, out)
		return
	}
	if (value instanceof Uint8Array) {
		encodeBin(value, out)
		return
	}
	if (Array.isArray(value)) {
		const len = value.length
		if (len <= FIXARRAY_MAX) {
			out.push(0x90 | len)
		} else if (len <= 0xffff) {
			out.push(0xdc, len >> 8, len & 0xff)
		} else if (len <= 0xffffffff) {
			out.push(0xdd, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff)
		} else {
			throw new RangeError('msgpack: array too long')
		}
		for (const item of value) encodeValue(item, out, depth + 1)
		return
	}
	if (typeof value === 'object') {
		const proto = Object.getPrototypeOf(value)
		if (proto !== Object.prototype && proto !== null) {
			throw new TypeError(`msgpack: cannot encode ${value.constructor?.name ?? 'object'} instances`)
		}
		const keys = Object.keys(value)
		if (keys.length > 0xffffffff) throw new RangeError('msgpack: map too long')
		const len = keys.length
		if (len <= FIXMAP_MAX) {
			out.push(0x80 | len)
		} else if (len <= 0xffff) {
			out.push(0xde, len >> 8, len & 0xff)
		} else {
			out.push(0xdf, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff)
		}
		for (const key of keys) {
			encodeString(key, out)
			encodeValue(/** @type {Record<string, unknown>} */ (value)[key], out, depth + 1)
		}
		return
	}
	throw new TypeError(`msgpack: cannot encode type ${typeof value}`)
}

/**
 * @param {number|bigint} value
 * @param {number[]} out
 * @returns {void}
 */
function encodeInt(value, out) {
	const n = value
	if (typeof n === 'bigint') {
		if (n >= 0n && n <= 0xffffffffffffffffn) {
			encodeUint64(n, out, 0xcf)
			return
		}
		if (n < 0n && n >= -0x8000000000000000n) {
			// two's complement: n + 2^64
			encodeUint64(n + 0x10000000000000000n, out, 0xd3)
			return
		}
		throw new RangeError('msgpack: bigint out of 64-bit range')
	}
	if (n >= 0) {
		if (n <= 0x7f) {
			out.push(n)
		} else if (n <= UINT8_MAX) {
			out.push(0xcc, n)
		} else if (n <= 0xffff) {
			out.push(0xcd, n >> 8, n & 0xff)
		} else {
			out.push(0xce, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff)
		}
		return
	}
	if (n >= NEG_FIXNUM_MIN) {
		out.push(n & 0xff)
	} else if (n >= -128) {
		out.push(0xd0, n & 0xff)
	} else if (n >= -32768) {
		out.push(0xd1, (n >> 8) & 0xff, n & 0xff)
	} else {
		out.push(0xd2, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff)
	}
}

/**
 * @param {bigint} value in [0, 2^64)
 * @param {number[]} out
 * @param {number} prefix the msgpack marker for the 64-bit form (0xcf uint64 or 0xd3 int64)
 * @returns {void}
 */
function encodeUint64(value, out, prefix) {
	let n = value
	/** @type {number[]} */
	const digits = []
	for (let i = 0; i < 8; i++) {
		digits.unshift(Number(n & 0xffn))
		n >>= 8n
	}
	out.push(prefix, ...digits)
}

/**
 * @param {number} value
 * @param {number[]} out
 * @returns {void}
 */
function encodeFloat64(value, out) {
	const view = new DataView(new ArrayBuffer(8))
	view.setFloat64(0, value)
	out.push(0xcb)
	for (let i = 0; i < 8; i++) out.push(view.getUint8(i))
}

/**
 * @param {string} value
 * @param {number[]} out
 * @returns {void}
 */
function encodeString(value, out) {
	const bytes = encoder.encode(value)
	const len = bytes.length
	if (len <= FIXSTR_MAX) {
		out.push(0xa0 | len)
	} else if (len <= UINT8_MAX) {
		out.push(0xd9, len)
	} else if (len <= 0xffff) {
		out.push(0xda, len >> 8, len & 0xff)
	} else if (len <= 0xffffffff) {
		out.push(0xdb, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff)
	} else {
		throw new RangeError('msgpack: string too long')
	}
	for (const byte of bytes) out.push(byte)
}

/**
 * @param {Uint8Array} value
 * @param {number[]} out
 * @returns {void}
 */
function encodeBin(value, out) {
	const len = value.length
	if (len <= UINT8_MAX) {
		out.push(0xc4, len)
	} else if (len <= 0xffff) {
		out.push(0xc5, len >> 8, len & 0xff)
	} else {
		out.push(0xc6, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff)
	}
	for (const byte of value) out.push(byte)
}

/**
 * Decode a MsgPack payload. Trailing bytes after a complete value are an
 * error; depth is capped to keep hostile input bounded.
 *
 * @param {Uint8Array} bytes
 * @param {{ maxDepth?: number }} [options]
 * @returns {unknown} decoded value; 64-bit ints beyond the JS safe range come back as BigInt
 * @throws {RangeError|TypeError} on truncated, malformed, or unsupported payloads
 */
export function msgpackDecode(bytes, options = {}) {
	const maxDepth = options.maxDepth ?? MAX_DEPTH
	if (!(bytes instanceof Uint8Array)) throw new TypeError('msgpack: decode expects Uint8Array')
	const state = { pos: 0 }
	const value = decodeValue(bytes, state, maxDepth, 0)
	if (state.pos !== bytes.length) {
		throw new RangeError(`msgpack: ${bytes.length - state.pos} trailing bytes`)
	}
	return value
}

/**
 * @param {Uint8Array} bytes
 * @param {{ pos: number }} state
 * @param {number} maxDepth
 * @param {number} depth
 * @returns {unknown}
 */
function decodeValue(bytes, state, maxDepth, depth) {
	if (depth > maxDepth) throw new RangeError('msgpack: nesting too deep')
	if (state.pos >= bytes.length) throw new RangeError('msgpack: truncated payload')
	const b = bytes[state.pos]
	state.pos += 1
	if (b <= 0x7f) return b // positive fixnum
	if (b >= 0xe0) return b - 256 // negative fixnum
	if (b >= 0x80 && b <= 0x8f) return decodeMap(bytes, state, b & 0x0f, depth)
	if (b >= 0x90 && b <= 0x9f) return decodeArray(bytes, state, b & 0x0f, depth)
	if (b >= 0xa0 && b <= 0xbf) return decodeStr(bytes, state, b & 0x1f)
	switch (b) {
		case 0xc0: return null
		case 0xc1: throw new RangeError('msgpack: never-used code 0xc1')
		case 0xc2: return false
		case 0xc3: return true
		case 0xc4: return decodeBin(bytes, state, readUint(bytes, state, 1))
		case 0xc5: return decodeBin(bytes, state, readUint(bytes, state, 2))
		case 0xc6: return decodeBin(bytes, state, readUint(bytes, state, 4))
		case 0xc7: case 0xc8: case 0xc9:
			throw new RangeError('msgpack: ext types not supported')
		case 0xca: {
			const view = new DataView(bytes.buffer, bytes.byteOffset + state.pos, 4)
			const value = view.getFloat32(0)
			state.pos += 4
			return value
		}
		case 0xcb: {
			const view = new DataView(bytes.buffer, bytes.byteOffset + state.pos, 8)
			const value = view.getFloat64(0)
			state.pos += 8
			return value
		}
		case 0xcc: return readUint(bytes, state, 1)
		case 0xcd: return readUint(bytes, state, 2)
		case 0xce: return readUint(bytes, state, 4)
		case 0xcf: return readUint64(bytes, state)
		case 0xd0: return readInt(bytes, state, 1)
		case 0xd1: return readInt(bytes, state, 2)
		case 0xd2: return readInt(bytes, state, 4)
		case 0xd3: return readInt64(bytes, state)
		case 0xd4: case 0xd5: case 0xd6: case 0xd7: case 0xd8:
			throw new RangeError('msgpack: ext types not supported')
		case 0xd9: return decodeStr(bytes, state, readUint(bytes, state, 1))
		case 0xda: return decodeStr(bytes, state, readUint(bytes, state, 2))
		case 0xdb: return decodeStr(bytes, state, readUint(bytes, state, 4))
		case 0xdc: return decodeArray(bytes, state, readUint(bytes, state, 2), depth)
		case 0xdd: return decodeArray(bytes, state, readUint(bytes, state, 4), depth)
		case 0xde: return decodeMap(bytes, state, readUint(bytes, state, 2), depth)
		case 0xdf: return decodeMap(bytes, state, readUint(bytes, state, 4), depth)
		default:
			throw new RangeError(`msgpack: unknown code 0x${b.toString(16)}`)
	}
}

/**
 * @param {Uint8Array} bytes
 * @param {{ pos: number }} state
 * @param {number} count
 * @returns {number}
 */
function readUint(bytes, state, count) {
	if (state.pos + count > bytes.length) throw new RangeError('msgpack: truncated payload')
	let value = 0
	for (let i = 0; i < count; i++) value = value * 256 + bytes[state.pos + i]
	state.pos += count
	return value
}

/**
 * @param {Uint8Array} bytes
 * @param {{ pos: number }} state
 * @returns {bigint}
 */
function readUint64(bytes, state) {
	if (state.pos + 8 > bytes.length) throw new RangeError('msgpack: truncated payload')
	let value = 0n
	for (let i = 0; i < 8; i++) value = (value << 8n) | BigInt(bytes[state.pos + i])
	state.pos += 8
	return value
}

/**
 * @param {Uint8Array} bytes
 * @param {{ pos: number }} state
 * @param {number} count
 * @returns {number}
 */
function readInt(bytes, state, count) {
	const value = readUint(bytes, state, count)
	// sign extend without bitwise ops (JS bitwise coerces to int32 and 1 << 32 wraps)
	const bits = count * 8
	const signBit = 2 ** (bits - 1)
	return value >= signBit ? value - 2 ** bits : value
}

/**
 * @param {Uint8Array} bytes
 * @param {{ pos: number }} state
 * @returns {number|bigint}
 */
function readInt64(bytes, state) {
	const value = readUint64(bytes, state)
	if (value < 0x8000000000000000n) return Number(value)
	// negative int64: value holds the two's-complement representation
	return value - 0x10000000000000000n
}

/**
 * @param {Uint8Array} bytes
 * @param {{ pos: number }} state
 * @param {number} count
 * @returns {string}
 */
function decodeStr(bytes, state, count) {
	if (state.pos + count > bytes.length) throw new RangeError('msgpack: truncated payload')
	const slice = bytes.subarray(state.pos, state.pos + count)
	state.pos += count
	let text
	try {
		text = decoder.decode(slice)
	} catch {
		throw new RangeError('msgpack: invalid UTF-8 in string')
	}
	return text
}

/**
 * @param {Uint8Array} bytes
 * @param {{ pos: number }} state
 * @param {number} count
 * @returns {Uint8Array}
 */
function decodeBin(bytes, state, count) {
	if (state.pos + count > bytes.length) throw new RangeError('msgpack: truncated payload')
	const slice = bytes.slice(state.pos, state.pos + count)
	state.pos += count
	return slice
}

/**
 * @param {Uint8Array} bytes
 * @param {{ pos: number }} state
 * @param {number} count
 * @param {number} depth
 * @returns {unknown[]}
 */
function decodeArray(bytes, state, count, depth) {
	const out = new Array(count)
	for (let i = 0; i < count; i++) {
		out[i] = decodeValue(bytes, state, maxDepthOf(depth), depth + 1)
	}
	return out
}

/**
 * @param {Uint8Array} bytes
 * @param {{ pos: number }} state
 * @param {number} count
 * @param {number} depth
 * @returns {Record<string, unknown>}
 */
function decodeMap(bytes, state, count, depth) {
	/** @type {Record<string, unknown>} */
	const out = {}
	for (let i = 0; i < count; i++) {
		const key = decodeValue(bytes, state, maxDepthOf(depth), depth + 1)
		const value = decodeValue(bytes, state, maxDepthOf(depth), depth + 1)
		if (typeof key !== 'string' && typeof key !== 'number') {
			throw new TypeError('msgpack: only string/number map keys decode to JS objects')
		}
		out[String(key)] = value
	}
	return out
}

/**
 * Depth tracking: each nesting level consumes one depth unit.
 * @param {number} _depth
 * @returns {number}
 */
function maxDepthOf(_depth) {
	return MAX_DEPTH
}
