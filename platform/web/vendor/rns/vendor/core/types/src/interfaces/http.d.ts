/**
 * @module @reticulum/core/src/interfaces/http.js
 * @description HTTP POST exchange interface (client + Node.js server)
 *
 * A non-canonical transport: the Python reference RNS has no HTTP interface.
 * This implements the HTTP exchange protocol used by the third-party
 * "Reticulum-post" project, where a client and a router exchange batches of
 * raw RNS packets over plain HTTP POST requests. Packets are carried as
 * base64-encoded strings inside JSON; no HDLC (0x7E) framing or byte-stuffing
 * is applied, exactly like the {@link WebSocketClientInterface}.
 *
 * The protocol has two endpoints:
 *   - `POST /v1/interfaces/register`  → obtain `interface_id` + `session_token`
 *   - `POST /v1/interfaces/exchange`  → upload queued packets, receive delivery
 *
 * The client side is platform-neutral (WinterTC `fetch`); the server side is
 * Node.js (`node:http`) and is a drop-in replacement for the PHP router.
 */
/**
 * The conservative default per-packet byte ceiling shared by the HTTP POST
 * client and server (`maxPacketBytes`/`max_packet_bytes`). Equal to the
 * protocol MTU (500), so the default is a signalling no-op; operators raising
 * the server's `maxPacketBytes` get the advertised value reported as the
 * interface `hwMtu` for link MTU discovery. JS-specific transport (no Python
 * reference equivalent).
 * @type {number}
 */
export const HTTP_MAX_PACKET_BYTES: number;
/**
 * @typedef {Object} HttpPostClientInterfaceOptions
 * @property {string} baseUrl - Base URL of the HTTP exchange server, e.g.
 *   `https://node.example.com/reticulum`. A trailing slash is stripped.
 * @property {string} [name] - Interface name. A descriptive name is generated
 *   from `baseUrl` if omitted.
 * @property {number} [pollIntervalMs] - Initial poll interval in milliseconds.
 *   The server may adapt this via `idle_exchange_interval_ms`. Defaults to
 *   1000.
 * @property {number} [bitrate] - Interface bitrate reported at registration.
 *   Defaults to 1000000.
 * @property {number} [mtu] - Interface MTU reported at registration. Defaults
 *   to 500 (the Reticulum default).
 * @property {number} [maxBatchPackets] - Maximum packets sent per exchange.
 *   Defaults to 64; the server may lower it.
 * @property {number} [ifacSize] - Optional IFAC field size. Reserved for the
 *   future IFAC name + passphrase enhancement; not yet applied.
 * @property {string} [networkName] - Shared IFAC network name (`ifac_netname`).
 * @property {string} [passphrase] - Shared IFAC passphrase (`ifac_netkey`).
 */
/**
 * Reticulum interface that connects to a remote node over an HTTP POST
 * exchange.
 *
 * Operates in **pull-poll** mode: the client initiates every exchange, POSTing
 * queued outbound packets and receiving any queued inbound packets in the HTTP
 * response. This works through NAT, firewalls and proxies and needs no open
 * ports on the client.
 *
 * The poll model is bridged into RNS Web Streams: outbound `Packet`s written to
 * {@link HttpPostClientInterface#writable} are serialized and queued; an
 * adaptive poll loop drains the queue over `POST /exchange`, and delivery
 * packets from the response are deserialized and pushed onto
 * {@link HttpPostClientInterface#readable}.
 * @extends Interface
 */
export class HttpPostClientInterface extends Interface {
    /**
     * Creates an HTTP POST client interface.
     * @param {HttpPostClientInterfaceOptions} options
     */
    constructor(options: HttpPostClientInterfaceOptions);
    baseUrl: string;
    mtu: number;
    _maxBatchPackets: number;
    _pollIntervalMs: number;
    /** @type {string | null} */
    _interfaceId: string | null;
    /** @type {string | null} */
    _sessionToken: string | null;
    /** @type {Uint8Array[]} queued raw outbound packets */
    _outboundQueue: Uint8Array[];
    /** @type {string[]} delivery batch ids awaiting acknowledgement */
    _pendingAckIds: string[];
    /** @type {number} */
    _batchSeq: number;
    /** @type {ReturnType<typeof setTimeout> | null} */
    _pollTimer: ReturnType<typeof setTimeout> | null;
    /** @type {boolean} */
    _polling: boolean;
    /** @type {boolean} */
    _running: boolean;
    /** @type {any} */
    _readable: any;
    /** @type {any} */
    _writable: any;
    /** @type {ReadableStreamDefaultController | null} */
    _inboundController: ReadableStreamDefaultController | null;
    /** @type {Promise<void> | null} */
    _loopPromise: Promise<void> | null;
    /** @returns {any} */
    get readable(): any;
    /** @returns {any} */
    get writable(): any;
    /** Whether the interface holds valid registration credentials. */
    get isRegistered(): boolean;
    /**
     * Registers the interface with the server, storing the returned credentials
     * and limits.
     * @private
     */
    private _register;
    /**
     * Creates the inbound/outbound Web Streams and starts the inbound loop.
     * @private
     */
    private _setupStreams;
    /**
     * Serializes a packet and queues it for the next exchange, then triggers an
     * immediate exchange when idle so latency stays low.
     * @param {import("../core/packet.js").Packet} packet
     * @private
     */
    private _pushOutbound;
    /**
     * If idle, cancels the pending poll timer and exchanges immediately so a
     * just-queued packet leaves without waiting for the next tick.
     * @private
     */
    private _triggerSend;
    /**
     * Reads packets from the inbound stream and dispatches them.
     * @private
     */
    private _startInboundLoop;
    /**
     * Performs one exchange cycle, then reschedules itself. Handles transient
     * failures and re-registers on auth errors.
     * @private
     */
    private _poll;
    /**
     * Drains the outbound queue into one POST and feeds any delivery packets
     * into the inbound stream.
     * @private
     */
    private _doExchange;
    /**
     * POSTs a JSON body to `path` under `baseUrl` and returns the parsed JSON
     * response. Non-2xx responses are thrown with a `.status` property.
     * @param {string} path
     * @param {Record<string, any>} body
     * @returns {Promise<any>}
     * @private
     */
    private _post;
}
export type HttpPostClientInterfaceOptions = {
    /**
     * - Base URL of the HTTP exchange server, e.g.
     * `https://node.example.com/reticulum`. A trailing slash is stripped.
     */
    baseUrl: string;
    /**
     * - Interface name. A descriptive name is generated
     * from `baseUrl` if omitted.
     */
    name?: string | undefined;
    /**
     * - Initial poll interval in milliseconds.
     * The server may adapt this via `idle_exchange_interval_ms`. Defaults to
     * 1000.
     */
    pollIntervalMs?: number | undefined;
    /**
     * - Interface bitrate reported at registration.
     * Defaults to 1000000.
     */
    bitrate?: number | undefined;
    /**
     * - Interface MTU reported at registration. Defaults
     * to 500 (the Reticulum default).
     */
    mtu?: number | undefined;
    /**
     * - Maximum packets sent per exchange.
     * Defaults to 64; the server may lower it.
     */
    maxBatchPackets?: number | undefined;
    /**
     * - Optional IFAC field size. Reserved for the
     * future IFAC name + passphrase enhancement; not yet applied.
     */
    ifacSize?: number | undefined;
    /**
     * - Shared IFAC network name (`ifac_netname`).
     */
    networkName?: string | undefined;
    /**
     * - Shared IFAC passphrase (`ifac_netkey`).
     */
    passphrase?: string | undefined;
};
import { Interface } from "./base.js";
