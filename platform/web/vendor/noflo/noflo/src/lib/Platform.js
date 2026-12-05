//     NoFlo - Flow-Based Programming for JavaScript
//     (c) 2021-2026 Henri Bergius
//     (c) 2014-2017 Flowhub UG
//     NoFlo may be freely distributed under the MIT license
//
/* @ts-self-types="./Platform.d.ts" */

/* eslint-disable
    no-console,
    no-undef,
*/

/**
 * Run a function asynchronously. On runtimes exposing a `process` object this
 * uses `process.nextTick` (or `setImmediate` for same-loop scheduling);
 * browser-like runtimes use a MessageChannel macrotask, falling back to
 * `setTimeout` where MessageChannel is unavailable.
 *
 * The scheduling phase is deliberate and load-bearing: `process.nextTick`
 * runs before promise callbacks (ordering socket-event emission against the
 * promise-based Edge chain), while macrotasks give the event loop a turn
 * before the callback runs (for example initial Information Packets must not
 * be sent until pending I/O of the current iteration has had its chance). Do
 * NOT replace these with `queueMicrotask`: it is a microtask and would fire
 * before the event loop continues, reordering packet delivery.
 *
 * The browser fallback must be a macrotask that survives background throttling:
 * `setTimeout` collapses to ~1/minute for hidden or occluded documents, which
 * stalls every graph processing hop. MessageChannel postMessage is a macrotask
 * Chrome never throttles (the same primitive React's scheduler uses), so it
 * keeps hosted graphs running when the tab is in the background.
 *
 * @param {Function} func
 * @param {boolean} [sameLoop]
 * @returns {void}
 */
const backgroundChannel =
  typeof MessageChannel !== "undefined" ? new MessageChannel() : null;
const backgroundQueue = [];
if (backgroundChannel) {
  backgroundChannel.port1.onmessage = () => {
    const func = backgroundQueue.shift();
    if (func) func();
  };
  // In Node a subscribed MessagePort keeps the event loop alive forever,
  // hanging test and CLI processes after their work is done; unref both
  // ports so they deliver only while the loop has other work. Browsers
  // have no unref and never idle-exit, so the browser path is unchanged.
  if (typeof backgroundChannel.port1.unref === "function") {
    backgroundChannel.port1.unref();
    backgroundChannel.port2.unref();
  }
}

export function makeAsync(func, sameLoop = false) {
  if (
    typeof process !== "undefined" &&
    typeof process.nextTick === "function"
  ) {
    if (sameLoop && typeof setImmediate === "function") {
      setImmediate(() => {
        func();
      });
      return;
    }
    process.nextTick(func);
    return;
  }
  if (backgroundChannel) {
    backgroundQueue.push(func);
    backgroundChannel.port2.postMessage(null);
    return;
  }
  setTimeout(func, 0);
}
