/**
 * @module @reticulum/core/src/interfaces/websocket.js
 * @description Reticulum interface transport over WebSocket (RFC 6455)
 *
 * A WebSocket is message-oriented, so the default (`raw`) framing sends each
 * RNS packet as one binary message in its raw wire format — no HDLC (0x7E)
 * byte-stuffing is applied. This matches the Python reference WebSocket
 * client/server interfaces and the upstream `rns.js` client.
 *
 * For peers that speak KISS over WebSocket (some RNode firmware versions
 * expose a KISS-framed WebSocket link), set `framing: "kiss"`. Each outbound
 * packet is then wrapped as `FEND | CMD_DATA | escaped | FEND` inside a single
 * binary message, and inbound message bytes are fed through the streaming
 * KISS unframer so frames split across (or coalesced within) messages still
 * parse correctly. See `PROTOCOL-SPEC.md` §8.1.
 *
 * The server spawns a client interface per accepted connection, and the
 * framing mode is inherited from the server configuration.
 */
/**
 * @typedef {Object} WebSocketClientInterfaceOptions
 * @property {string} [url] - Full WebSocket URL, e.g. `ws://host:port` or
 *   `wss://host/path`. Takes precedence over `host`/`port`.
 * @property {string} [host] - Target host. Used to build `ws://host:port` (or
 *   `wss://` when `ssl` is set) when `url` is omitted.
 * @property {number} [port] - Target port. Used to build `ws://host:port` (or
 *   `wss://` when `ssl` is set) when `url` is omitted.
 * @property {boolean} [ssl] - Enable TLS so the dial URL uses the `wss://`
 *   scheme. Only consulted
 *   when `url` is omitted; an explicit `url` scheme always wins. Browsers in
 *   a secure context (HTTPS) cannot open `ws://`, so a browser app needs this
 *   to reach a TLS-terminating peer. Default `false`.
 * @property {WebSocket} [websocket] - An already-open WebSocket to adopt
 *   instead of dialing. Used when a server spawns a client interface for an
 *   accepted connection.
 * @property {number} [ifacSize] - Optional IFAC field size, if the remote peer
 *   signs packets with an interface authentication code.
 * @property {string} [networkName] - Shared IFAC network name
 *   (`ifac_netname`); both endpoints must match.
 * @property {string} [passphrase] - Shared IFAC passphrase (`ifac_netkey`);
 *   both endpoints must match.
 * @property {"raw"|"kiss"} [framing] - Wire framing. Defaults to `"raw"`
 *   (one RNS packet per binary message). Set to `"kiss"` for peers that
 *   speak KISS over WebSocket (e.g. some RNode firmware versions): each
 *   packet is wrapped as `FEND | CMD_DATA | escaped | FEND` per message.
 * @property {string} [name] - Interface name.
 * @property {boolean} [autoReconnect] - Reconnect after drops (initiator
 *   only). Defaults to `true`.
 * @property {number} [reconnectWait] - Seconds between attempts. Defaults to 5.
 * @property {number|null} [maxReconnectTries] - Attempt cap, or `null` for
 *   unlimited. Defaults to unlimited.
 * @property {number} [connectTimeout] - Per-dial timeout in seconds. Defaults
 *   to 5.
 */
/**
 * Reticulum interface that connects to a remote node over a WebSocket.
 *
 * Wraps a `WebSocket` into RNS streams. In `raw` framing each binary message
 * is one RNS packet; in `kiss` framing messages carry KISS-framed bytes that
 * are parsed by the streaming unframer (so split/coalesced frames still
 * parse). Outbound packets are serialized (and optionally KISS-framed) and
 * sent as individual binary messages. The underlying connection may either
 * be dialed via {@link WebSocketClientInterface.connect} or adopted from an
 * already-open socket (e.g. one accepted by a server).
 * @extends Interface
 */
export class WebSocketClientInterface extends Interface {
    /**
     * Creates a WebSocket client interface.
     * @param {WebSocketClientInterfaceOptions} options
     */
    constructor(options: WebSocketClientInterfaceOptions);
    /**
     * The underlying WebSocket connection, when one has been opened or adopted.
     * Typed loosely (beyond the base `InterfaceSocket` structural shape) so
     * WebSocket-specific members like `readyState` stay reachable.
     * @type {any}
     */
    socket: any;
    /** Whether TLS is enabled (`wss://`). */
    ssl: boolean;
    url: string;
    /** @type {"raw"|"kiss"} */
    framing: "raw" | "kiss";
    /** @type {any} */
    _readable: any;
    /** @type {any} */
    _writable: any;
    /** @type {Promise<void> | null} */
    _loopPromise: Promise<void> | null;
    /** @type {any} */
    _adoptedWebSocket: any;
    /** @returns {any} */
    get readable(): any;
    /** @returns {any} */
    get writable(): any;
    /**
     * Bridges a `WebSocket` into RNS streams. In `raw` framing each binary
     * message is one RNS packet; in `kiss` framing messages carry KISS-framed
     * bytes that are parsed by the streaming unframer (so split/coalesced
     * frames still parse). Outbound packets are serialized (and optionally
     * KISS-framed) and sent as individual binary messages.
     * @param {any} ws
     * @private
     */
    private _setupStreams;
    /**
     * Reads packets from the inbound stream and dispatches them.
     * @private
     */
    private _startInboundLoop;
}
export type WebSocketClientInterfaceOptions = {
    /**
     * - Full WebSocket URL, e.g. `ws://host:port` or
     * `wss://host/path`. Takes precedence over `host`/`port`.
     */
    url?: string | undefined;
    /**
     * - Target host. Used to build `ws://host:port` (or
     * `wss://` when `ssl` is set) when `url` is omitted.
     */
    host?: string | undefined;
    /**
     * - Target port. Used to build `ws://host:port` (or
     * `wss://` when `ssl` is set) when `url` is omitted.
     */
    port?: number | undefined;
    /**
     * - Enable TLS so the dial URL uses the `wss://`
     * scheme. Only consulted
     * when `url` is omitted; an explicit `url` scheme always wins. Browsers in
     * a secure context (HTTPS) cannot open `ws://`, so a browser app needs this
     * to reach a TLS-terminating peer. Default `false`.
     */
    ssl?: boolean | undefined;
    /**
     * - An already-open WebSocket to adopt
     * instead of dialing. Used when a server spawns a client interface for an
     * accepted connection.
     */
    websocket?: WebSocket | undefined;
    /**
     * - Optional IFAC field size, if the remote peer
     * signs packets with an interface authentication code.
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
     * - Wire framing. Defaults to `"raw"`
     * (one RNS packet per binary message). Set to `"kiss"` for peers that
     * speak KISS over WebSocket (e.g. some RNode firmware versions): each
     * packet is wrapped as `FEND | CMD_DATA | escaped | FEND` per message.
     */
    framing?: "raw" | "kiss" | undefined;
    /**
     * - Interface name.
     */
    name?: string | undefined;
    /**
     * - Reconnect after drops (initiator
     * only). Defaults to `true`.
     */
    autoReconnect?: boolean | undefined;
    /**
     * - Seconds between attempts. Defaults to 5.
     */
    reconnectWait?: number | undefined;
    /**
     * - Attempt cap, or `null` for
     * unlimited. Defaults to unlimited.
     */
    maxReconnectTries?: number | null | undefined;
    /**
     * - Per-dial timeout in seconds. Defaults
     * to 5.
     */
    connectTimeout?: number | undefined;
};
import { Interface } from "./base.js";
