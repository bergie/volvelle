/**
 * Open a `ReadableStream<Uint8Array>` that receives byte-stream frames
 * addressed to `streamId`. See {@link Channel#openReadable}.
 * @param {Channel} channel
 * @param {number} streamId
 * @param {{ bz2?: any }} [options]
 * @returns {ReadableStream<Uint8Array>}
 */
export function openReadable(channel: Channel, streamId: number, options?: {
    bz2?: any;
}): ReadableStream<Uint8Array>;
/**
 * Open a `WritableStream<Uint8Array>` that sends byte-stream frames to the
 * peer's `streamId`. See {@link Channel#openWritable}.
 * @param {Channel} channel
 * @param {number} streamId
 * @param {{ bz2?: any }} [options]
 * @returns {WritableStream<Uint8Array>}
 */
export function openWritable(channel: Channel, streamId: number, options?: {
    bz2?: any;
}): WritableStream<Uint8Array>;
/**
 * Open a duplex `{ readable, writable }` pair: `readable` receives
 * `receiveStreamId`, `writable` sends `sendStreamId`. See
 * {@link Channel#openDuplex}.
 * @param {Channel} channel
 * @param {number} receiveStreamId
 * @param {number} sendStreamId
 * @param {{ bz2?: any }} [options]
 * @returns {{ readable: ReadableStream<Uint8Array>, writable: WritableStream<Uint8Array> }}
 */
export function openDuplex(channel: Channel, receiveStreamId: number, sendStreamId: number, options?: {
    bz2?: any;
}): {
    readable: ReadableStream<Uint8Array>;
    writable: WritableStream<Uint8Array>;
};
import { Channel } from "./channel.js";
