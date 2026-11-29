/**
 * Serialize a JSON-able value to a canonical string: object keys sorted
 * alphabetically at every level, array element order preserved, cycles
 * rejected with a `GraphModelError`.
 *
 * @param {any} value
 * @returns {string}
 */
export function stableStringify(value: any): string;
