/**
 * @module @reticulum/core/src/interfaces/rnode.js
 * @description Transport-agnostic RNode interface base class.
 *
 * An RNode is a LoRa radio (typically over serial/USB/Bluetooth) that speaks
 * the **KISS** framing protocol to delineate packets and to carry radio
 * configuration/status commands. This module implements the entirety of that
 * KISS/RNode protocol — the read-loop state machine, the detect → configure →
 * validate handshake, flow control, and the radio-stats parsers — without any
 * I/O of its own. It is browser-safe: a concrete backend (Node.js serial,
 * Web Serial, Web Bluetooth, …) subclasses it and supplies a raw byte stream
 * via the {@link RNodeInterface#_openTransport} hook. The command set,
 * handshake, and flow-control behavior follow the RNode firmware KISS
 * protocol. See work doc #6.
 */
/**
 * The full KISS command byte table, exported for backends, tests, and tooling
 * (e.g. a future `rnodeconf`-equivalent).
 */
export const KISS: Readonly<{
    FEND: 192;
    FESC: 219;
    TFEND: 220;
    TFESC: 221;
    CMD_UNKNOWN: 254;
    CMD_DATA: 0;
    CMD_FREQUENCY: 1;
    CMD_BANDWIDTH: 2;
    CMD_TXPOWER: 3;
    CMD_SF: 4;
    CMD_CR: 5;
    CMD_RADIO_STATE: 6;
    CMD_RADIO_LOCK: 7;
    CMD_DETECT: 8;
    CMD_ST_ALOCK: 11;
    CMD_LT_ALOCK: 12;
    CMD_LEAVE: 10;
    CMD_READY: 15;
    CMD_STAT_RX: 33;
    CMD_STAT_TX: 34;
    CMD_STAT_RSSI: 35;
    CMD_STAT_SNR: 36;
    CMD_STAT_CHTM: 37;
    CMD_STAT_PHYPRM: 38;
    CMD_STAT_BAT: 39;
    CMD_STAT_CSMA: 40;
    CMD_STAT_TEMP: 41;
    CMD_RANDOM: 64;
    CMD_FB_EXT: 65;
    CMD_FB_READ: 66;
    CMD_FB_WRITE: 67;
    CMD_DISP_READ: 102;
    CMD_PLATFORM: 72;
    CMD_MCU: 73;
    CMD_FW_VERSION: 80;
    CMD_ERROR: 144;
    CMD_RESET: 85;
    RSSI_OFFSET: 157;
    DETECT_REQ: 115;
    DETECT_RESP: 70;
    RADIO_STATE_OFF: 0;
    RADIO_STATE_ON: 1;
    ERROR_INITRADIO: 1;
    ERROR_TXFAILED: 2;
    ERROR_MEMORY_LOW: 5;
    ERROR_MODEM_TIMEOUT: 6;
    PLATFORM_ESP32: 128;
    PLATFORM_NRF52: 112;
    FB_PIXEL_WIDTH: 64;
    FB_BITS_PER_PIXEL: 1;
    FB_PIXELS_PER_BYTE: number;
    FB_BYTES_PER_LINE: number;
    FB_SIZE_BYTES: 512;
    DISPLAY_READ_SIZE: 1024;
    DISPLAY_READ_INTERVAL: 1;
    CALLSIGN_MAX_LEN: 32;
}>;
/**
 * @typedef {Object} RNodeTransport
 * @property {ReadableStream<Uint8Array>} readable - Inbound raw byte stream
 *   from the radio (KISS-framed).
 * @property {(bytes: Uint8Array) => (Promise<void> | void)} write - Writes raw
 *   bytes (already KISS-framed by the caller) out to the radio.
 * @property {() => (Promise<void> | void)} close - Releases the transport
 *   (closes the serial port / GATT / socket).
 */
/**
 * @typedef {import("./base.js").InterfaceStats & {
 *   bitrateKbps: number,
 *   frequency: number | null,
 *   bandwidth: number | null,
 *   txPower: number | null,
 *   spreadingFactor: number | null,
 *   codingRate: number | null,
 *   rssi: number | null,
 *   snr: number | null,
 *   signalQuality: number | null,
 *   airtimeShort: number,
 *   airtimeLong: number,
 *   channelLoadShort: number,
 *   channelLoadLong: number,
 *   currentRssi: number | null,
 *   noiseFloor: number | null,
 *   interference: number | null,
 *   batteryPercent: number,
 *   temperature: number | null,
 * }} RNodeStats
 *   RNode {@link RNodeInterface#getStats} snapshot. Extends the base traffic
 *   counters with the LoRa radio telemetry the firmware reports over KISS.
 *   `airtimeShort`/`airtimeLong` are the share of time the radio itself has
 *   been transmitting (percent); `channelLoadShort`/`channelLoadLong` are the
 *   share of time the channel was occupied by anyone (percent). `rssi` is the
 *   last received packet's RSSI; `currentRssi` is the live carrier-sense
 *   reading.
 */
/**
 * @typedef {Object} RNodeBaseOptions
 * @property {number} frequency - Centre frequency in Hz.
 * @property {number} bandwidth - LoRa bandwidth in Hz.
 * @property {number} txPower - TX power in dBm.
 * @property {number} spreadingFactor - LoRa spreading factor 5–12.
 * @property {number} codingRate - LoRa coding rate 5–8.
 * @property {boolean} [flowControl] - Gate outbound packets on the radio's
 *   CMD_READY signal (one in flight at a time). Defaults to `false`.
 * @property {number} [airtimeLimitShort] - Optional short-term airtime limit,
 *   0–100 percent.
 * @property {number} [airtimeLimitLong] - Optional long-term airtime limit,
 *   0–100 percent.
 * @property {number} [idInterval] - Optional ID beacon interval in seconds.
 *   When set together with `idCallsign`, the interface transmits the callsign
 *   as a raw KISS data frame that often after its first outbound packet, then
 *   again `idInterval` seconds after each subsequent first transmission in a
 *   quiet window.
 * @property {string | Uint8Array | number[]} [idCallsign] - Optional ID
 *   callsign to beacon. Strings are UTF-8 encoded; max 32 encoded bytes.
 * @property {number} [ifacSize] - Optional IFAC size in bytes. Defaults to 0.
 * @property {string} [networkName] - Shared IFAC network name
 *   (`ifac_netname`); both endpoints must match.
 * @property {string} [passphrase] - Shared IFAC passphrase (`ifac_netkey`);
 *   both endpoints must match.
 * @property {string} [name] - Human-readable interface name.
 * @property {number} [detectTimeout] - Seconds to wait for the detect
 *   handshake. Defaults to 15 — a warm device answers within milliseconds,
 *   but ESP32-S3 boards (e.g. Heltec LoRa32 v3) can take 10+ seconds to boot
 *   after the host opens the serial port (the open pulse resets them).
 * @property {number} [validateTimeout] - Seconds to wait for the post-config
 *   radio-state echo. Defaults to 2.
 * @property {number} [postOpenDelayMs] - Milliseconds to wait between opening
 *   the transport and probing the device, giving the firmware time to settle
 *   after the port opens. Defaults to 2000.
 * @property {boolean} [autoReconnect] - Reconnect after the port drops.
 *   Defaults to `true`.
 * @property {number} [reconnectWait] - Seconds between attempts (default 5).
 * @property {number|null} [maxReconnectTries] - Attempt cap, or `null` for
 *   unlimited. Defaults to unlimited.
 * @property {number} [connectTimeout] - Per-attempt open timeout in seconds.
 *   Defaults to 5.
 */
/**
 * Transport-agnostic RNode interface.
 *
 * Implements the full RNode-over-KISS protocol (read loop, handshake, radio
 * configuration, flow control, stats) and leaves only the raw byte transport
 * to a backend subclass via {@link RNodeInterface#_openTransport}. This base
 * class performs no I/O and is browser-safe.
 *
 * Concrete backends:
 * - `RNodeSerialInterface` (from the `@reticulum/node` package,
 *   Node.js serial via `stty` + `node:fs`).
 *
 * Future Web Serial / Web Bluetooth backends subclass this and override
 * `_openTransport`.
 * @extends Interface
 */
export class RNodeInterface extends Interface {
    /** Hardware MTU for the LoRa path (508 bytes). */
    static HW_MTU: number;
    /** Default IFAC size in bytes. */
    static DEFAULT_IFAC_SIZE: number;
    /** Minimum supported frequency in Hz. */
    static FREQ_MIN: number;
    /** Maximum supported frequency in Hz. */
    static FREQ_MAX: number;
    /** RSSI offset applied to raw radio RSSI readings. */
    static RSSI_OFFSET: number;
    /** Minimum required firmware major version. */
    static REQUIRED_FIRMWARE_MAJOR: number;
    /** Minimum required firmware minor version. */
    static REQUIRED_FIRMWARE_MINOR: number;
    /** Framebuffer width in pixels. */
    static FB_PIXEL_WIDTH: number;
    /** Framebuffer bits per pixel. */
    static FB_BITS_PER_PIXEL: number;
    /** Pixels packed per framebuffer byte. */
    static FB_PIXELS_PER_BYTE: number;
    /** Bytes per framebuffer line. */
    static FB_BYTES_PER_LINE: number;
    /** Full framebuffer size in bytes. */
    static FB_SIZE_BYTES: number;
    /** Display snapshot size in bytes (CMD_DISP_READ). */
    static DISPLAY_READ_SIZE: number;
    /** Default display-read poll interval in seconds. */
    static DISPLAY_READ_INTERVAL: number;
    /** Maximum encoded ID callsign beacon length in bytes. */
    static CALLSIGN_MAX_LEN: number;
    /**
     * Creates an RNode interface.
     *
     * Validates the radio configuration (throwing on invalid values) but
     * performs **no** I/O — call
     * {@link RNodeInterface#connect} to open the transport and bring the radio
     * up. Subclasses must implement {@link RNodeInterface#_openTransport}.
     * @param {RNodeBaseOptions} options
     */
    constructor(options: RNodeBaseOptions);
    frequency: number;
    bandwidth: number;
    txPower: number;
    sf: number;
    cr: number;
    flowControl: boolean;
    airtimeLimitShort: number | null;
    airtimeLimitLong: number | null;
    idInterval: number | null;
    idCallsign: Uint8Array<ArrayBufferLike> | null;
    shouldId: boolean;
    detectTimeout: number;
    validateTimeout: number;
    postOpenDelayMs: number;
    hwMtu: number;
    supportsDiscovery: boolean;
    /** @type {number | null} */ rFrequency: number | null;
    /** @type {number | null} */ rBandwidth: number | null;
    /** @type {number | null} */ rTxPower: number | null;
    /** @type {number | null} */ rSf: number | null;
    /** @type {number | null} */ rCr: number | null;
    /** @type {number | null} */ rState: number | null;
    /** @type {number | null} */ rLock: number | null;
    rStatRssi: number | null;
    rStatSnr: number | null;
    rStatQ: number | null;
    rStatRx: number | null;
    rStatTx: number | null;
    rRandom: number | null;
    rSymbolTimeMs: number | null;
    rSymbolRate: number | null;
    rAirtimeShort: number;
    rAirtimeLong: number;
    rChannelLoadShort: number;
    rChannelLoadLong: number;
    rCurrentRssi: number | null;
    rNoiseFloor: number | null;
    rInterference: number | null;
    rPreambleSymbols: number | null;
    rPreambleTimeMs: number | null;
    rCsmaSlotTimeMs: number | null;
    rCsmaDifsMs: number | null;
    rCsmaCwBand: number | null;
    rCsmaCwMin: number | null;
    rCsmaCwMax: number | null;
    rStAlock: number | null;
    rLtAlock: number | null;
    rBatteryState: number;
    rBatteryPercent: number;
    rTemperature: number | null;
    /** @type {Uint8Array | null} */ rDisp: Uint8Array | null;
    /** @type {number | null} */ rDispReadTime: number | null;
    /** @type {number | null} */ rDispLatency: number | null;
    /** @type {ReturnType<typeof setInterval> | null} */
    _displayUpdateTimer: ReturnType<typeof setInterval> | null;
    detected: boolean;
    fwVersionReceived: boolean;
    /** Total bytes received from the device since the last state reset. */
    _rxByteCount: number;
    /** @type {number | null} */ platform: number | null;
    /** @type {number | null} */ mcu: number | null;
    /** True once a display-capable device (ESP32/NRF52) has been detected. */
    display: boolean;
    /** @type {Uint8Array | null} */ rFrameBuffer: Uint8Array | null;
    /** @type {number | null} */ rFrameBufferReadTime: number | null;
    /** @type {number | null} */ rFrameBufferLatency: number | null;
    majVersion: number;
    minVersion: number;
    firmwareOk: boolean;
    /** @type {{error: number, description: string}[]} */ hwErrors: {
        error: number;
        description: string;
    }[];
    interfaceReady: boolean;
    /**
     * Outbound queue. Each entry is the already-serialized raw RNS payload plus
     * a flag distinguishing ordinary packets from the raw id-callsign beacon
     * (which is framed as a CMD_DATA payload without being a real Packet).
     * @type {{ raw: Uint8Array, isBeacon: boolean }[]}
     */
    _packetQueue: {
        raw: Uint8Array;
        isBeacon: boolean;
    }[];
    /** @type {number | null} */ firstTx: number | null;
    /** @type {ReturnType<typeof setTimeout> | null} */ _idTimer: ReturnType<typeof setTimeout> | null;
    _inFrame: boolean;
    _inEscape: boolean;
    _command: number;
    /** @type {number[]} */ _dataBuffer: number[];
    /** @type {number[]} */ _commandBuffer: number[];
    /** @type {ReadableStream<Uint8Array> | null} */ _readableBytes: ReadableStream<Uint8Array> | null;
    /** @type {((bytes: Uint8Array) => (Promise<void> | void)) | null} */
    _transportWrite: ((bytes: Uint8Array) => (Promise<void> | void)) | null;
    /** @type {(() => (Promise<void> | void)) | null} */
    _transportClose: (() => (Promise<void> | void)) | null;
    /** @type {Promise<void> | null} */ _loopPromise: Promise<void> | null;
    /** @type {AbortController | null} */ _readAbort: AbortController | null;
    /** @type {ReadableStreamDefaultReader<Uint8Array> | null} */
    _reader: ReadableStreamDefaultReader<Uint8Array> | null;
    _writable: WritableStream<Packet>;
    /**
     * Validates the radio configuration, throwing on any out-of-range value.
     * @private
     */
    private _validateConfig;
    /**
     * The outbound Packet stream. Transport acquires a writer in `addInterface`;
     * each written packet is KISS-framed as a data frame and sent once the radio
     * is online and ready (see {@link RNodeInterface#send}).
     * @returns {WritableStream<import("../core/packet.js").Packet> | null}
     */
    get writable(): WritableStream<import("../core/packet.js").Packet> | null;
    /**
     * Not used: RNode inbound is event-driven (the internal read loop dispatches
     * `packet` events directly). Returns `null`.
     * @returns {null}
     */
    get readable(): null;
    /**
     * Opens the raw byte transport to the RNode and returns the inbound readable,
     * outbound writer, and closer. The base class is transport-agnostic; a
     * backend subclass (Node.js serial, Web Serial, Web Bluetooth, …) must
     * override this. It may be `async` (e.g. Web Serial `port.open()`).
     * @returns {RNodeTransport | Promise<RNodeTransport>}
     * @protected
     */
    protected _openTransport(): RNodeTransport | Promise<RNodeTransport>;
    /**
     * Stops the read loop (if running) and closes the transport, swallowing
     * errors (best-effort teardown).
     * @returns {Promise<void>}
     * @private
     */
    private _closeTransportSafely;
    /**
     * Brings up the radio: starts the read loop, detects the hardware, applies
     * the radio configuration, and validates the echoed state. Throws on failure.
     * @returns {Promise<void>}
     * @private
     */
    private _configureDevice;
    /**
     * Sends the detect + firmware/platform/MCU query sequence (four frames
     * sharing FEND boundaries).
     */
    detect(): void;
    /** Sends the host-leave command. */
    leave(): void;
    /**
     * Forces a hardware reset of the RNode. Sends CMD_RESET with the 0xF8 reset
     * code, then waits for the device to reboot. A rebooting ESP32 reports
     * CMD_RESET 0xF8 once it is back, which the read loop treats as a connection
     * loss (→ reconnect). No-op before connect.
     * @returns {Promise<void>}
     */
    hardReset(): Promise<void>;
    /**
     * Applies the configured radio parameters and powers the radio on.
     * @private
     */
    private _initRadio;
    /** @private */
    private _setFrequency;
    /** @private */
    private _setBandwidth;
    /** @private */
    private _setTxPower;
    /** @private */
    private _setSpreadingFactor;
    /** @private */
    private _setCodingRate;
    /**
     * Sends a short/long-term airtime-limit command if configured.
     * @param {number} command - CMD_ST_ALOCK or CMD_LT_ALOCK.
     * @param {number | null} percent - The limit in percent, or null to skip.
     * @private
     */
    private _setAirtimeLock;
    /**
     * Sets the radio power state (on/off).
     * @param {number} state - RADIO_STATE_ON / RADIO_STATE_OFF.
     * @private
     */
    private _setRadioState;
    /**
     * Enables host control of the on-device display (external framebuffer mode)
     * so that {@link RNodeInterface#displayImage} output is shown. No-op on
     * headless devices.
     */
    enableExternalFramebuffer(): void;
    /**
     * Returns control of the display to the device firmware. No-op on headless
     * devices.
     */
    disableExternalFramebuffer(): void;
    /**
     * Writes one {@link RNodeInterface.FB_BYTES_PER_LINE}-byte line to the
     * framebuffer at the given line index (0-based). The payload
     * `[line, ...lineData]` is KISS-escaped.
     * @param {number} line
     * @param {Uint8Array | number[]} lineData
     */
    writeFramebuffer(line: number, lineData: Uint8Array | number[]): void;
    /**
     * Writes a full image to the framebuffer, one
     * {@link RNodeInterface.FB_BYTES_PER_LINE}-byte line at a time. Trailing
     * bytes that do not fill a complete line are ignored.
     * @param {Uint8Array | number[]} imageData
     * @returns {number} The number of complete lines written.
     */
    displayImage(imageData: Uint8Array | number[]): number;
    /**
     * Requests the current 512-byte framebuffer contents and resolves once the
     * device has echoed them back (or after `timeoutMs`). The image is also kept
     * on {@link RNodeInterface#rFrameBuffer}; the measured round-trip latency is
     * on {@link RNodeInterface#rFrameBufferLatency}.
     * @param {number} [timeoutMs=2000]
     * @returns {Promise<Uint8Array | null>} The framebuffer, or null on timeout
     *   or on a headless device.
     */
    readFramebuffer(timeoutMs?: number): Promise<Uint8Array | null>;
    /**
     * Requests the current 1024-byte on-device display snapshot and resolves once
     * the device echoes it back (or after `timeoutMs`). The image is kept on
     * {@link RNodeInterface#rDisp}; the round-trip latency is on
     * {@link RNodeInterface#rDispLatency}. This is
     * distinct from {@link RNodeInterface#readFramebuffer} (the host-writable
     * 512-byte framebuffer). No-op on headless devices.
     * @param {number} [timeoutMs=2000]
     * @returns {Promise<Uint8Array | null>} The display image, or null on timeout
     *   or on a headless device.
     */
    readDisplay(timeoutMs?: number): Promise<Uint8Array | null>;
    /**
     * Begins periodically polling the on-device display, refreshing
     * {@link RNodeInterface#rDisp} every `intervalSeconds`. No-op on headless
     * devices. Call
     * {@link RNodeInterface#stopDisplayUpdates} to stop.
     * @param {number} [intervalSeconds] - Poll interval in seconds; defaults to
     *   {@link RNodeInterface.DISPLAY_READ_INTERVAL} (1.0).
     */
    startDisplayUpdates(intervalSeconds?: number): void;
    /** Stops the periodic display-update poll started by `startDisplayUpdates`. */
    stopDisplayUpdates(): void;
    /**
     * True once a display-capable device (ESP32/NRF52) has been detected; until
     * then framebuffer methods are no-ops. Logs a warning on each ignored call.
     * @param {string} caller
     * @returns {boolean}
     * @private
     */
    private _hasDisplay;
    /**
     * Validates that the firmware meets the minimum required version. Throws if
     * it does not (the Python reference panics here; we surface a config error
     * instead).
     * @private
     */
    private _validateFirmware;
    /**
     * Waits for the radio to echo back its configured parameters, then compares
     * them against the requested configuration (a wait instead of the Python
     * reference's fixed sleep, for robustness).
     * @returns {Promise<boolean>}
     * @private
     */
    private _validateRadioState;
    /** Resets the echoed radio state and detect flags. @private */
    private _resetRadioState;
    /**
     * Frames already-serialized raw bytes as a KISS data frame and writes them to
     * the transport, counting `txb`. Used for both ordinary packets and the raw
     * id-callsign beacon.
     * @param {Uint8Array} raw
     * @returns {Promise<void>}
     * @private
     */
    private _writeRaw;
    /**
     * Updates the ID-beacon timestamp around a transmission: an ordinary packet
     * arms the beacon on its first transmission; the beacon itself clears the
     * timestamp (so it re-arms only on the next ordinary packet).
     * @param {boolean} isBeacon
     * @private
     */
    private _noteTransmission;
    /**
     * Drains one queued item on CMD_READY (or marks the interface ready when the
     * queue is empty).
     * @private
     */
    private _processQueue;
    /**
     * Transmits the configured id-callsign beacon as a raw KISS data frame,
     * honouring flow control exactly like an ordinary packet. No-op unless
     * `idCallsign` is set.
     * @private
     */
    private _sendIdBeacon;
    /**
     * Arms the id beacon to fire `idInterval` seconds after the first ordinary
     * outbound transmission. No-op if beacons are disabled or already armed.
     * @private
     */
    private _armIdBeacon;
    /** Cancels any pending id-beacon transmission. @private */
    private _cancelIdTimer;
    /**
     * Writes already-framed bytes to the transport. Throws if the transport is
     * not open.
     * @param {Uint8Array} frame
     * @private
     */
    private _rawWrite;
    /**
     * Builds and writes a single KISS command frame: `FEND | command | payload | FEND`.
     * The payload is KISS-escaped only when `escape` is set (frequency/bandwidth/
     * airtime-lock payloads carry bytes that may collide with FEND/FESC; the
     * single-byte commands and detect/leave do not).
     * @param {number} command
     * @param {number[]} payload
     * @param {boolean} [escapePayload=false]
     * @private
     */
    private _sendCommand;
    /**
     * Starts (or restarts) the inbound read loop that feeds the KISS state
     * machine. The loop runs until the transport closes or {@link RNodeInterface#_stopReadLoop}
     * aborts it.
     * @private
     */
    private _startReadLoop;
    /** @private */
    private _stopReadLoop;
    /**
     * Reads raw bytes from the transport and feeds them to the KISS state
     * machine. On an unintentional termination (not aborted) it triggers
     * connection-loss handling / reconnect.
     * @param {AbortSignal} signal
     * @private
     */
    private _readLoop;
    /**
     * Feeds a chunk of raw bytes through the KISS state machine, dispatching
     * `packet` events for CMD_DATA frames and updating radio state for every
     * other command. Handles KISS escaping, the HW_MTU guard, and per-command
     * payload lengths.
     *
     * Throws on `CMD_ERROR` `ERROR_INITRADIO`/`ERROR_TXFAILED` — the caller's
     * read loop turns that into a connection loss.
     * @param {Uint8Array} chunk
     * @private
     */
    private _feedBytes;
    /**
     * Dispatches a single in-frame byte to its command handler. Multi-byte
     * command payloads accumulate in `_commandBuffer` (with KISS unescaping) and
     * are acted on once they reach the command's expected length.
     * @param {number} command
     * @param {number} byte
     * @private
     */
    private _handleCommandByte;
    /**
     * Acts on a multi-byte command once its payload has reached the expected
     * length (otherwise just returns, waiting for more bytes).
     * @param {number} command
     * @private
     */
    private _handleMultiByteCommand;
    /**
     * Handles a CMD_ERROR byte. INITRADIO/TXFAILED abort the read loop;
     * MEMORY_LOW/MODEM_TIMEOUT are recorded.
     * @param {number} byte
     * @private
     */
    private _handleErrorByte;
    /**
     * Dispatches a complete CMD_DATA payload as a `packet` event.
     * @param {number[]} dataBuffer
     * @private
     */
    private _processIncoming;
    /**
     * Pushes a (possibly transposed) byte onto `buffer`, consuming KISS escape
     * sequences. Returns `true` when `byte` was an FESC marker (and the caller
     * should skip the push); `false` once the byte has been pushed.
     * @param {number[]} buffer
     * @param {number} byte
     * @returns {boolean}
     * @private
     */
    private _appendEscaped;
    /**
     * Resolves a transposed escape byte to its literal value (TFEND → FEND,
     * TFESC → FESC, anything else passes through).
     * @param {number} byte
     * @returns {number}
     * @private
     */
    private _transposeEscape;
    /** Recomputes the nominal on-air bitrate from the echoed LoRa params. */
    _updateBitrate(): void;
    /** Derives a 0–100 link-quality figure from the latest SNR reading. */
    _updateQuality(): void;
    /**
     * Returns a stats snapshot for this RNode, extending the base traffic
     * counters with the LoRa radio telemetry the firmware reports over KISS:
     * on-air bitrate, active radio parameters, signal quality (RSSI/SNR/Q),
     * channel airtime & load, and battery/temperature. Fields are `null` until
     * the radio has reported them.
     * @returns {RNodeStats}
     */
    getStats(): RNodeStats;
    /**
     * Resolves once `predicate` returns true, or after `timeoutMs`. Returns the
     * final predicate value (so callers can distinguish a real hit from a
     * timeout). Polls at 50ms.
     * While waiting, `retry` (if given) is invoked every `retryEveryMs` — used to
     * re-send probes whose response may have been lost (e.g. detect queries sent
     * to a device still booting after a port-open reset).
     * @param {() => boolean} predicate
     * @param {number} timeoutMs
     * @param {string} what
     * @param {(() => void) | null} [retry]
     * @param {number} [retryEveryMs]
     * @returns {Promise<boolean>}
     * @private
     */
    private _waitFor;
}
export type RNodeTransport = {
    /**
     * - Inbound raw byte stream
     * from the radio (KISS-framed).
     */
    readable: ReadableStream<Uint8Array>;
    /**
     * - Writes raw
     * bytes (already KISS-framed by the caller) out to the radio.
     */
    write: (bytes: Uint8Array) => (Promise<void> | void);
    /**
     * - Releases the transport
     * (closes the serial port / GATT / socket).
     */
    close: () => (Promise<void> | void);
};
/**
 * RNode {@link RNodeInterface#getStats} snapshot. Extends the base traffic
 * counters with the LoRa radio telemetry the firmware reports over KISS.
 * `airtimeShort`/`airtimeLong` are the share of time the radio itself has
 * been transmitting (percent); `channelLoadShort`/`channelLoadLong` are the
 * share of time the channel was occupied by anyone (percent). `rssi` is the
 * last received packet's RSSI; `currentRssi` is the live carrier-sense
 * reading.
 */
export type RNodeStats = import("./base.js").InterfaceStats & {
    bitrateKbps: number;
    frequency: number | null;
    bandwidth: number | null;
    txPower: number | null;
    spreadingFactor: number | null;
    codingRate: number | null;
    rssi: number | null;
    snr: number | null;
    signalQuality: number | null;
    airtimeShort: number;
    airtimeLong: number;
    channelLoadShort: number;
    channelLoadLong: number;
    currentRssi: number | null;
    noiseFloor: number | null;
    interference: number | null;
    batteryPercent: number;
    temperature: number | null;
};
export type RNodeBaseOptions = {
    /**
     * - Centre frequency in Hz.
     */
    frequency: number;
    /**
     * - LoRa bandwidth in Hz.
     */
    bandwidth: number;
    /**
     * - TX power in dBm.
     */
    txPower: number;
    /**
     * - LoRa spreading factor 5–12.
     */
    spreadingFactor: number;
    /**
     * - LoRa coding rate 5–8.
     */
    codingRate: number;
    /**
     * - Gate outbound packets on the radio's
     * CMD_READY signal (one in flight at a time). Defaults to `false`.
     */
    flowControl?: boolean | undefined;
    /**
     * - Optional short-term airtime limit,
     * 0–100 percent.
     */
    airtimeLimitShort?: number | undefined;
    /**
     * - Optional long-term airtime limit,
     * 0–100 percent.
     */
    airtimeLimitLong?: number | undefined;
    /**
     * - Optional ID beacon interval in seconds.
     * When set together with `idCallsign`, the interface transmits the callsign
     * as a raw KISS data frame that often after its first outbound packet, then
     * again `idInterval` seconds after each subsequent first transmission in a
     * quiet window.
     */
    idInterval?: number | undefined;
    /**
     * - Optional ID
     * callsign to beacon. Strings are UTF-8 encoded; max 32 encoded bytes.
     */
    idCallsign?: string | Uint8Array<ArrayBufferLike> | number[] | undefined;
    /**
     * - Optional IFAC size in bytes. Defaults to 0.
     */
    ifacSize?: number | undefined;
    /**
     * - Shared IFAC network name
     * (`ifac_netname`); both endpoints must match.
     */
    networkName?: string | undefined;
    /**
     * - Shared IFAC passphrase (`ifac_netkey`);
     * both endpoints must match.
     */
    passphrase?: string | undefined;
    /**
     * - Human-readable interface name.
     */
    name?: string | undefined;
    /**
     * - Seconds to wait for the detect
     * handshake. Defaults to 15 — a warm device answers within milliseconds,
     * but ESP32-S3 boards (e.g. Heltec LoRa32 v3) can take 10+ seconds to boot
     * after the host opens the serial port (the open pulse resets them).
     */
    detectTimeout?: number | undefined;
    /**
     * - Seconds to wait for the post-config
     * radio-state echo. Defaults to 2.
     */
    validateTimeout?: number | undefined;
    /**
     * - Milliseconds to wait between opening
     * the transport and probing the device, giving the firmware time to settle
     * after the port opens. Defaults to 2000.
     */
    postOpenDelayMs?: number | undefined;
    /**
     * - Reconnect after the port drops.
     * Defaults to `true`.
     */
    autoReconnect?: boolean | undefined;
    /**
     * - Seconds between attempts (default 5).
     */
    reconnectWait?: number | undefined;
    /**
     * - Attempt cap, or `null` for
     * unlimited. Defaults to unlimited.
     */
    maxReconnectTries?: number | null | undefined;
    /**
     * - Per-attempt open timeout in seconds.
     * Defaults to 5.
     */
    connectTimeout?: number | undefined;
};
import { Interface } from "./base.js";
import { Packet } from "../core/packet.js";
