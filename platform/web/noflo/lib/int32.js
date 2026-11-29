// SPDX-License-Identifier: EUPL-1.2
// Int32 helpers shared by math/* components. Saturating arithmetic matches
// MicroFlo's C++ int32 behavior; JS numbers would silently wrap past ±2^31.

// @ts-check

const INT32_MIN = -2147483648
const INT32_MAX = 2147483647

/**
 * Clamp a JS number to the signed 32-bit integer range, saturating.
 *
 * @param {number} value
 * @returns {number}
 */
export function saturateInt32(value) {
	if (!Number.isFinite(value)) return 0
	if (value < INT32_MIN) return INT32_MIN
	if (value > INT32_MAX) return INT32_MAX
	return Math.trunc(value)
}
