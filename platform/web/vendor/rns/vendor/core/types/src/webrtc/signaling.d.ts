/**
 * @module @reticulum/core/src/webrtc/signaling.js
 * @description WebRTC transport-upgrade signaling orchestrator (work doc #19).
 *
 * Bridges Reticulum's low-bandwidth discovery protocol with a high-bandwidth
 * WebRTC `RTCDataChannel`. Runs the two-stage connection lifecycle the work
 * document specifies:
 *
 *   1. **Discovery** — each peer owns a SINGLE destination named
 *      {@link DEFAULT_DESTINATION_NAME} (configurable) and announces with a
 *      one-byte capability flag as `app_data`. Peers hear each other through
 *      the standard transport `"announce"` event.
 *   2. **SDP exchange** — the initiator opens an encrypted Reticulum Link to
 *      the responder and exchanges WebRTC SDP (offer/answer) as Reticulum
 *      {@link Resource}s, which transparently fragment the multi-KB SDP across
 *      the 500-byte MTU.
 *   3. **Transport upgrade** — once the `RTCDataChannel` opens it is wrapped in
 *      a {@link WebRTCInterface} and registered with the transport; the
 *      signaling Link is then torn down (it existed only to carry the SDP).
 *
 * **Dependency-injection-first.** The core package stays browser-safe and
 * WinterTC-pure: this module never imports a WebRTC runtime. The concrete
 * `RTCPeerConnection` factory is injected via
 * {@link WebRTCSignalingOptions.createPeerConnection}; when omitted it
 * auto-detects the browser global. Node.js (which has no native WebRTC) gets
 * its `RTCPeerConnection` from the future WebRTC companion package and passes
 * it in — see work doc #19 update #3. This also makes the full negotiation
 * state machine mock-testable in Node with an injected fake.
 *
 * There is no Python reference for this transport; the wire format this module
 * implements is the canonical one and is documented in
 * `documents/WebRTC Transport.md` so other languages can interoperate.
 */
/**
 * Default destination name for the WebRTC signaling family. Both peers must
 * use the same name to discover each other. Override per-application to run
 * multiple isolated WebRTC peer meshes on one Reticulum instance.
 */
export const DEFAULT_DESTINATION_NAME: "rns.webrtc";
/**
 * `app_data` capability flag byte (version 1 = non-trickle WebRTC peer). Sent
 * as a one-byte `Uint8Array` in the announce so peers can cheaply identify
 * WebRTC-capable destinations. Higher bits are reserved for future capability
 * signalling (e.g. trickle ICE).
 */
export const CAPABILITY_FLAG: 1;
/** SDP Resource framing: the bytes following this type byte are an offer SDP. */
export const SDP_TYPE_OFFER: 1;
/** SDP Resource framing: the bytes following this type byte are an answer SDP. */
export const SDP_TYPE_ANSWER: 2;
/**
 * SDP Resource framing: reserved for a future trickle-ICE candidate message.
 * Kept in the type space now so adding trickle later stays wire-compatible.
 */
export const SDP_TYPE_CANDIDATE: 3;
/**
 * Cap on an inbound SDP Resource accepted over a signaling link (§10.4 bomb
 * defense). WebRTC SDP is a few KB; 64 KiB is generous and far below the
 * default 32 MiB Resource cap.
 */
export const MAX_SDP_SIZE: number;
/** `RTCDataChannel.label` used for the Reticulum data channel on both sides. */
export const CHANNEL_LABEL: "reticulum";
/**
 * @typedef {Object} WebRTCSignalingOptions
 * @property {import("../core/reticulum.js").Reticulum} rns - The owning
 *   Reticulum instance. Used for transport (announce events, addInterface),
 *   identity recall, and destination registration.
 * @property {Identity} [identity] - Identity for the signaling destination.
 *   Generated on {@link WebRTCSignaling#start} if omitted. The destination's
 *   announce is signed by this identity.
 * @property {string} [destinationName] - Destination name both peers must agree
 *   on (default {@link DEFAULT_DESTINATION_NAME}).
 * @property {(config?: RTCConfiguration) => any} [createPeerConnection] - Factory returning a new
 *   `RTCPeerConnection` (or a duck-typed mock). The DI seam that keeps this
 *   module runtime-agnostic: browsers use the global, Node.js injects one from
 *   the WebRTC companion package, tests inject a mock pair. When omitted,
 *   auto-detects the global `RTCPeerConnection` (browser). Throws on
 *   {@link WebRTCSignaling#connect} / link handling if no factory is available.
 * @property {RTCConfiguration} [rtcConfig] - Configuration passed to
 *   `createPeerConnection` (e.g. `{ iceServers: [...] }` for STUN/TURN).
 * @property {Uint8Array} [extraAppData] - Additional capability bytes appended
 *   after the {@link CAPABILITY_FLAG} in the announce `app_data`. Reserved for
 *   application-level signalling; peers that don't understand them ignore them.
 * @property {boolean} [announceOnInit=true] - Whether {@link WebRTCSignaling#start}
 *   announces immediately. Set false to stay silent until
 *   {@link WebRTCSignaling#announce} is called explicitly.
 * @property {number} [iceGatheringTimeoutMs=5000] - Per-connection cap on how
 *   long to wait for ICE gathering before shipping the local description.
 * @property {number} [channelOpenTimeoutMs=15000] - Per-connection cap on how
 *   long to wait for the data channel to open after SDP exchange.
 * @property {number} [answerTimeoutMs=20000] - How long the initiator waits
 *   for the responder's answer Resource before rejecting the connection.
 */
/**
 * Orchestrates the announce → link → SDP-exchange → data-channel lifecycle and
 * registers each resulting `RTCDataChannel` as a {@link WebRTCInterface}.
 *
 * @extends EventTarget
 * @fires WebRTCSignaling#peer
 * @fires WebRTCSignaling#channel
 */
export class WebRTCSignaling extends EventTarget {
    /**
     * @param {WebRTCSignalingOptions} options
     */
    constructor(options: WebRTCSignalingOptions);
    /** @type {boolean} */
    _started: boolean;
    /** @type {((event: Event) => void) | null} */
    _announceListener: ((event: Event) => void) | null;
    /** @type {((event: Event) => void) | null} */
    _linkRequestListener: ((event: Event) => void) | null;
    /** @type {Set<string>} hex peer destination hashes with an active connection attempt. */
    _pending: Set<string>;
    rns: import("../core/reticulum.js").Reticulum;
    identity: Identity | null;
    destinationName: string;
    createPeerConnection: ((config?: RTCConfiguration) => any) | null;
    rtcConfig: RTCConfiguration;
    extraAppData: Uint8Array<ArrayBufferLike> | null;
    announceOnInit: boolean;
    iceGatheringTimeoutMs: number;
    channelOpenTimeoutMs: number;
    answerTimeoutMs: number;
    /** @type {import("../core/destination.js").Destination | null} */
    destination: import("../core/destination.js").Destination | null;
    /**
     * Creates the signaling destination, registers it, subscribes to transport
     * announce events and incoming link requests, and (unless
     * {@link WebRTCSignalingOptions.announceOnInit} is false) announces. Must be
     * called (and awaited, or via {@link WebRTCSignaling#startPromise}) before
     * {@link WebRTCSignaling#connect} or the responder role will work.
     *
     * Idempotent.
     * @returns {Promise<void>}
     */
    start(): Promise<void>;
    /**
     * (Re)broadcasts the capability announce. Also called from {@link start} when
     * {@link WebRTCSignalingOptions.announceOnInit} is true.
     * @returns {Promise<void>}
     */
    announce(): Promise<void>;
    /**
     * Tears down the signaling destination and detaches listeners. Already-open
     * WebRTC interfaces are unaffected (they live independently in the transport
     * once registered).
     */
    stop(): void;
    /**
     * Initiates a WebRTC connection to a peer whose destination hash was learned
     * from a `"peer"` event (or otherwise known). Runs the initiator half of the
     * lifecycle: recall the peer identity, open a link, create the data channel,
     * gather ICE, send the offer as a Resource, await the answer Resource, set
     * the remote description, and adopt the opened channel as an interface.
     *
     * Rejects if the peer identity is unknown (wait for its announce), the
     * `RTCPeerConnection` factory is missing, or any negotiation step fails.
     *
     * @param {Uint8Array} peerDestinationHash - The peer's signaling destination hash.
     * @returns {Promise<WebRTCInterface>} The registered interface wrapping the
     *   opened data channel.
     */
    connect(peerDestinationHash: Uint8Array): Promise<WebRTCInterface>;
    /**
     * The actual initiator flow, isolated so {@link connect} can always clear the
     * pending-connection guard via `finally`.
     * @param {Uint8Array} peerDestinationHash
     * @param {string} peerHex
     * @returns {Promise<WebRTCInterface>}
     * @private
     */
    private _connectOnce;
    /**
     * Accepts an incoming LINKREQUEST on the signaling destination and prepares
     * to receive the offer Resource. The actual SDP processing happens in
     * {@link WebRTCSignaling#_handleOffer}.
     * @param {CustomEvent} event
     * @returns {Promise<void>}
     * @private
     */
    private _onLinkRequest;
    /**
     * Responder: parse the offer, create a peer connection, answer, and adopt the
     * negotiated data channel once it opens.
     * @param {import("../transport/link.js").Link} link
     * @param {import("../core/resource.js").Resource} offerResource
     * @returns {Promise<void>}
     * @private
     */
    private _handleOffer;
    /**
     * Frames and sends an SDP as an uncompressed Resource over the link, awaiting
     * the receiver's completion proof so the caller knows it was delivered.
     * @param {import("../transport/link.js").Link} link
     * @param {number} type One of the {@link SDP_TYPE_OFFER}/{@link SDP_TYPE_ANSWER} constants.
     * @param {string} sdp
     * @returns {Promise<void>}
     * @private
     */
    private _sendSDP;
    /**
     * Awaits a single SDP Resource of the expected type on the link. Registered
     * before the matching SDP is sent so a loopback/same-tick responder can't
     * drop its resource before the listener attaches.
     *
     * Returns the waiter split into its `promise` and a `cancel()` settle so a
     * caller whose send fails after arming (see {@link WebRTCSignaling#_connectOnce})
     * can settle the waiter instead of leaving its timeout to reject a promise
     * nobody holds — an unhandled rejection that crashes the process.
     * @param {import("../transport/link.js").Link} link
     * @param {number} expectedType
     * @returns {{ promise: Promise<string>, cancel: () => void }} `cancel()` is
     *   idempotent; after it runs the promise resolves (never rejects) and the
     *   timeout timer and resource listener are released.
     * @private
     */
    private _receiveSDP;
    /**
     * Parses a framed SDP Resource payload.
     * @param {Uint8Array} bytes
     * @returns {{type: number, sdp: string} | null} `null` for empty/invalid input.
     * @private
     */
    private _parseSDP;
    /**
     * Filters transport announce events to our destination name and dispatches a
     * `"peer"` event for each fresh WebRTC-capable peer. Does not auto-connect —
     * the application decides whether to call {@link connect} for a given peer.
     * @param {CustomEvent} event
     * @private
     */
    private _onAnnounce;
    /**
     * Wraps an opened `RTCDataChannel` in a {@link WebRTCInterface}, registers it
     * with the transport, dispatches `"channel"`, and tears down the signaling
     * link (it existed only to carry the SDP).
     * @param {any} channel
     * @param {any} pc
     * @param {Uint8Array | null} peerDestinationHash
     * @param {import("../transport/link.js").Link} link
     * @returns {Promise<WebRTCInterface>}
     * @private
     */
    private _adoptChannel;
    /**
     * Builds the `app_data` payload for the capability announce.
     * @returns {Uint8Array}
     * @private
     */
    private _buildAppData;
    /**
     * Returns a new peer connection from the injected (or browser-global) factory.
     * @returns {any}
     * @private
     */
    private _newPeerConnection;
    /**
     * @private
     */
    private _requireStarted;
    /**
     * @private
     */
    private _requirePeerConnectionFactory;
    /**
     * Constant-time-ish byte compare. Small hashes only.
     * @param {Uint8Array} a
     * @param {Uint8Array} b
     * @returns {boolean}
     * @private
     */
    private _bytesEqual;
}
export type WebRTCSignalingOptions = {
    /**
     * - The owning
     * Reticulum instance. Used for transport (announce events, addInterface),
     * identity recall, and destination registration.
     */
    rns: import("../core/reticulum.js").Reticulum;
    /**
     * - Identity for the signaling destination.
     * Generated on {@link WebRTCSignaling#start} if omitted. The destination's
     * announce is signed by this identity.
     */
    identity?: Identity | undefined;
    /**
     * - Destination name both peers must agree
     * on (default {@link DEFAULT_DESTINATION_NAME}).
     */
    destinationName?: string | undefined;
    /**
     * - Factory returning a new
     * `RTCPeerConnection` (or a duck-typed mock). The DI seam that keeps this
     * module runtime-agnostic: browsers use the global, Node.js injects one from
     * the WebRTC companion package, tests inject a mock pair. When omitted,
     * auto-detects the global `RTCPeerConnection` (browser). Throws on
     * {@link WebRTCSignaling#connect} / link handling if no factory is available.
     */
    createPeerConnection?: ((config?: RTCConfiguration) => any) | undefined;
    /**
     * - Configuration passed to
     * `createPeerConnection` (e.g. `{ iceServers: [...] }` for STUN/TURN).
     */
    rtcConfig?: RTCConfiguration | undefined;
    /**
     * - Additional capability bytes appended
     * after the {@link CAPABILITY_FLAG} in the announce `app_data`. Reserved for
     * application-level signalling; peers that don't understand them ignore them.
     */
    extraAppData?: Uint8Array<ArrayBufferLike> | undefined;
    /**
     * - Whether {@link WebRTCSignaling#start}
     * announces immediately. Set false to stay silent until
     * {@link WebRTCSignaling#announce} is called explicitly.
     */
    announceOnInit?: boolean | undefined;
    /**
     * - Per-connection cap on how
     * long to wait for ICE gathering before shipping the local description.
     */
    iceGatheringTimeoutMs?: number | undefined;
    /**
     * - Per-connection cap on how
     * long to wait for the data channel to open after SDP exchange.
     */
    channelOpenTimeoutMs?: number | undefined;
    /**
     * - How long the initiator waits
     * for the responder's answer Resource before rejecting the connection.
     */
    answerTimeoutMs?: number | undefined;
};
import { Identity } from "../core/identity.js";
import { WebRTCInterface } from "../interfaces/webrtc.js";
