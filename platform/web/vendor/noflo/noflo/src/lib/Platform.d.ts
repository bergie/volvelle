/**
 * Run a function asynchronously. On runtimes exposing a `process` object this
 * uses `process.nextTick` (or `setImmediate` for same-loop scheduling);
 * browser-like runtimes fall back to `setTimeout`.
 *
 * The scheduling phase is deliberate and load-bearing: `process.nextTick`
 * runs before promise callbacks (ordering socket-event emission against the
 * promise-based Edge chain), while `setImmediate`/`setTimeout` are
 * macrotasks that give the event loop a turn before the callback runs (for
 * example initial Information Packets must not be sent until pending I/O of
 * the current iteration has had its chance). Do NOT replace these with
 * `queueMicrotask`: it is a microtask and would fire before the event loop
 * continues, reordering packet delivery and diverging from the browser
 * fallback, which is also a macrotask.
 *
 * @param {Function} func
 * @param {boolean} [sameLoop]
 * @returns {void}
 */
export function makeAsync(func: Function, sameLoop?: boolean): void;
