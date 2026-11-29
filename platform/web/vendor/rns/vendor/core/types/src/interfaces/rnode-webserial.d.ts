/**
 * @typedef {import("./rnode.js").RNodeBaseOptions & {
 *   serialPort?: any,
 *   baudRate?: number,
 *   dataBits?: 7 | 8,
 *   stopBits?: 1 | 2,
 *   parity?: "none" | "even" | "odd",
 *   serialFlowControl?: "none" | "hardware",
 * }} RNodeWebSerialOptions
 */
/**
 * RNode interface over the Web Serial API.
 *
 * Pass an already-obtained `SerialPort` via `options.serialPort` (the
 * recommended pattern, since `navigator.serial.requestPort()` must be called
 * from a user gesture such as a click). If omitted, `_openTransport()` will call
 * `requestPort()` itself — which only works inside a user-gesture call stack.
 * @extends RNodeInterface
 */
export class RNodeWebSerialInterface extends RNodeInterface {
    /**
     * Creates a Web Serial RNode interface.
     *
     * `options.serialPort` is a `SerialPort` obtained via
     * `navigator.serial.requestPort()` (from a user gesture) or
     * `navigator.serial.getPorts()`. If omitted, `_openTransport()` calls
     * `requestPort()` itself.
     * @param {RNodeWebSerialOptions} options
     */
    constructor(options: RNodeWebSerialOptions);
    baudRate: number;
    dataBits: 8 | 7;
    stopBits: 2 | 1;
    parity: "none" | "even" | "odd";
    serialFlowControl: "none" | "hardware";
    /** @type {any} */ serialPort: any;
    /** @type {any} */ _writer: any;
    /**
     * Opens the Web Serial port and returns the transport handles for the base
     * class: `port.readable` is already a `ReadableStream<Uint8Array>`, and a
     * held writer wraps `port.writable`.
     * @returns {Promise<import("./rnode.js").RNodeTransport>}
     * @protected
     */
    protected _openTransport(): Promise<import("./rnode.js").RNodeTransport>;
    /**
     * Writes already-framed bytes to the held Web Serial writer.
     * @param {Uint8Array} bytes
     * @returns {Promise<void>}
     * @private
     */
    private _serialWrite;
    /**
     * Releases the writer and closes the port. The base releases its reader
     * (cancelling `port.readable`) before calling this, so the port is no longer
     * locked here.
     * @returns {Promise<void>}
     * @private
     */
    private _closePort;
}
export type RNodeWebSerialOptions = import("./rnode.js").RNodeBaseOptions & {
    serialPort?: any;
    baudRate?: number;
    dataBits?: 7 | 8;
    stopBits?: 1 | 2;
    parity?: "none" | "even" | "odd";
    serialFlowControl?: "none" | "hardware";
};
import { RNodeInterface } from "./rnode.js";
