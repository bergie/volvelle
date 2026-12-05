/**
 * @module @reticulum/core/src/interfaces/webrtc.js
 * @description Reticulum interface transport over a WebRTC `RTCDataChannel`.
 *
 * WebRTC gives two peers a direct, NAT-traversing, DTLS-encrypted data channel
 * with ≥64 KiB message sizes (`RTCDataChannel.maxMessageSize` ≥ 65536 on all
 * modern browsers and werift) — far above Reticulum's 500-byte MTU. This
 * interface is the "transport upgrade" half of work doc #19: once a signaling
 * orchestrator (a future `src/webrtc/signaling.js`) has exchanged SDP over a
 * Reticulum Link+Resource and opened an `RTCDataChannel`, that channel is
 * wrapped by this interface and registered with
 * {@link import("../transport/transport.js").TransportCore#addInterface}.
 *
 * Like the {@link WebSocketClientInterface} in raw framing, an
 * `RTCDataChannel` is message-oriented, so each binary message carries exactly
 * one RNS packet in its raw wire format — no HDLC (0x7E) byte-stuffing.
 *
 * The interface is written against the duck-typed `RTCDataChannel` shape
 * (`.send()`, `.binaryType`, `.readyState`, and `message`/`open`/`close`/
 * `error` events) so it runs in a browser **and** can be exercised in Node
 * tests with a mock channel pair (Node has no native WebRTC).
 */
/**
 * The WebRTC hardware MTU: the largest RNS packet one `RTCDataChannel`
 * message can carry. Each binary message carries exactly one unchunked RNS
 * packet, so this is a real per-message ceiling. 65536 is the WebRTC spec's
 * minimum `maxMessageSize` every modern endpoint (browser or werift, the
 * `@reticulum/webrtc-node` backend) guarantees, so it is a safe cross-impl
 * floor that is still far above the protocol MTU (500) — reported as a fixed
 * MTU (no Python reference equivalent; JS-specific transport).
 * @type {number}
 */
export const WEBRTC_HW_MTU: number;
/**
 * @typedef {Object} WebRTCInterfaceOptions
 * @property {RTCDataChannel} channel - An already-created `RTCDataChannel`
 *   (from an `RTCPeerConnection`). It may still be `"connecting"`; `connect()`
 *   resolves once it reaches `"open"`.
 * @property {RTCPeerConnection} [peerConnection] - The owning peer
 *   connection, closed alongside the channel on `disconnect()`. Keeping it
 *   lets the interface tear down the whole WebRTC session, not just the data
 *   channel.
 * @property {number} [bitrate] - Nominal bitrate in bits/s. Defaults to
 *   50000000 (~50 Mbit/s, matching the work doc's high-bandwidth assumption).
 * @property {string} [name] - Interface name.
 * @property {number} [ifacSize] - Optional IFAC field size. The channel is
 *   already DTLS-encrypted end-to-end, so IFAC is rarely needed; reserved for
 * @property {string} [networkName] - Shared IFAC network name (`ifac_netname`).
 * @property {string} [passphrase] - Shared IFAC passphrase (`ifac_netkey`).
 *   parity with other interfaces.
 */
/**
 * Reticulum interface bridging an open WebRTC `RTCDataChannel`.
 *
 * Each inbound binary message is parsed into a {@link Packet} and dispatched
 * as a `"packet"` event; each outbound {@link Packet} is serialized and sent
 * as one binary message. The channel is **not** a reconnecting dialer —
 * re-establishing WebRTC requires re-running signaling, so a channel close is
 * terminal (the orchestrator may build a fresh interface on a new channel).
 *
 * @extends Interface
 */
export class WebRTCInterface extends Interface {
    /**
     * Creates a WebRTC interface over an already-created data channel.
     * @param {WebRTCInterfaceOptions} options
     */
    constructor(options: WebRTCInterfaceOptions);
    /** @type {any} */
    channel: any;
    /** @type {any} */
    peerConnection: any;
    /** @type {any} */
    _readable: any;
    /** @type {any} */
    _writable: any;
    /** @type {Promise<void> | null} */
    _loopPromise: Promise<void> | null;
    /** @returns {any} */
    get readable(): any;
    /** @returns {any} */
    get writable(): any;
    /**
     * Marks the interface online and dispatches `"connected"` exactly once per
     * connection episode.
     * @private
     */
    private _markOnline;
    /**
     * Bridges the `RTCDataChannel` into RNS streams. Each inbound binary message
     * is one RNS packet (raw framing); each outbound packet is serialized and
     * sent as one binary message.
     * @private
     */
    private _setupStreams;
    /**
     * Reads packets from the inbound stream and dispatches them; on stream end
     * treats it as a connection loss (terminal, since WebRTC doesn't reconnect).
     * @private
     */
    private _startInboundLoop;
}
export type WebRTCInterfaceOptions = {
    /**
     * - An already-created `RTCDataChannel`
     * (from an `RTCPeerConnection`). It may still be `"connecting"`; `connect()`
     * resolves once it reaches `"open"`.
     */
    channel: RTCDataChannel;
    /**
     * - The owning peer
     * connection, closed alongside the channel on `disconnect()`. Keeping it
     * lets the interface tear down the whole WebRTC session, not just the data
     * channel.
     */
    peerConnection?: RTCPeerConnection | undefined;
    /**
     * - Nominal bitrate in bits/s. Defaults to
     * 50000000 (~50 Mbit/s, matching the work doc's high-bandwidth assumption).
     */
    bitrate?: number | undefined;
    /**
     * - Interface name.
     */
    name?: string | undefined;
    /**
     * - Optional IFAC field size. The channel is
     * already DTLS-encrypted end-to-end, so IFAC is rarely needed; reserved for
     */
    ifacSize?: number | undefined;
    /**
     * - Shared IFAC network name (`ifac_netname`).
     */
    networkName?: string | undefined;
    /**
     * - Shared IFAC passphrase (`ifac_netkey`).
     * parity with other interfaces.
     */
    passphrase?: string | undefined;
};
import { Interface } from "./base.js";
