/**
 * @module @reticulum/lxmf/src/constants.js
 * @description LXMF field constants, audio modes, renderers, and related
 *   specifiers. Mirrors `LXMF/LXMF.py` (verified against LXMF 1.0.1).
 */
/**
 * Application name for the LXMF delivery destination.
 */
export const APP_NAME: "lxmf";
/** Delivery via a single opportunistic encrypted packet (§5.1). */
export const DeliveryMethod: Readonly<{
    OPPORTUNISTIC: 1;
    DIRECT: 2;
    PROPAGATED: 3;
    PAPER: 5;
}>;
/** URI scheme prefixing URL-safe base64 paper messages (`as_uri`). */
export const URI_SCHEMA: "lxm";
/** Max raw byte capacity of an L-level QR code (qrcode lib, ERROR_CORRECT_L). */
export const QR_MAX_STORAGE: 2953;
/**
 * Maximum size (bytes) of a paper message's encrypted payload. Derived from the
 * 6-bits-per-base64-char QR capacity minus the `lxm://` scheme prefix,
 * matching the Python reference.
 */
export const PAPER_MDU: number;
/** Node-to-node sync offer (peer mesh). Client→node submit uses a Resource. */
export const OFFER_REQUEST_PATH: "/offer";
/** Client↔node message download: list, fetch, and purge-ack. */
export const MESSAGE_GET_PATH: "/get";
/**
 * TTL (seconds) for sync-dedup caches (processed transient ids, the
 * propagation node's locally-processed/delivered sets), matching the Python
 * reference's cleanup (`MESSAGE_EXPIRY * 6.0` with `MESSAGE_EXPIRY = 30`
 * days). Entries past the TTL can no longer collide with a live message.
 */
export const PROCESSED_TID_TTL_SECS: number;
/**
 * Minimum interval (seconds) between lazy in-line prunes of the sync-dedup
 * caches. Embedders that never run a maintenance tick still get bounded
 * growth: the caches prune themselves at most this often on the ingest path.
 */
export const PROCESSED_PRUNE_INTERVAL_SECS: 300;
/**
 * Upper bound (ms) for waiting on an outbound propagation Resource transfer
 * (submit, peer-mesh sync). The JS Resource has no sender-side watchdog, so
 * without this a stalled receiver — a link kept ACTIVE by keepalive pongs
 * while its application never pulls parts — would hold the transfer buffers
 * and the link forever.
 */
export const RESOURCE_TRANSFER_TIMEOUT_MS: 60000;
/** Per-transfer propagation limit (KB). */
export const PROPAGATION_LIMIT: 256;
/** Per-sync propagation limit (KB). */
export const SYNC_LIMIT: 10240;
/** Per-delivery-transfer limit (KB) for direct/link downloads. */
export const DELIVERY_LIMIT: 1000;
/** Minimum propagation cost (KB) for accepting a message onto a node. */
export const PROPAGATION_COST_MIN: 13;
/** Standard propagation cost (KB) for a message transfer. */
export const PROPAGATION_COST: 16;
/** Flexible propagation cost (KB) — adjusted by back-pressure. */
export const PROPAGATION_COST_FLEX: 3;
/** Per-peer peering cost (KB) for sync transfers. */
export const PEERING_COST: 18;
/** Maximum peering cost (KB) — a peer exceeding this is dropped. */
export const MAX_PEERING_COST: 26;
/** Sync strategy: sync only when explicitly requested (LXMPeer.STRATEGY_LAZY). */
export const SYNC_STRATEGY_LAZY: 1;
/** Sync strategy: keep syncing until the peer is up to date (default). */
export const SYNC_STRATEGY_PERSISTENT: 2;
/** Default peer sync strategy (`LXMPeer.DEFAULT_SYNC_STRATEGY`). */
export const DEFAULT_SYNC_STRATEGY: 2;
/** Peer error: the requesting identity was not supplied. */
export const PEER_ERROR_NO_IDENTITY: 240;
/** Peer error: the requesting identity has no access to the node. */
export const PEER_ERROR_NO_ACCESS: 241;
/** Peer error: the supplied identity key is invalid. */
export const PEER_ERROR_INVALID_KEY: 243;
/** Peer error: the submitted message data is invalid. */
export const PEER_ERROR_INVALID_DATA: 244;
/** Peer error: the supplied stamp is invalid or insufficient. */
export const PEER_ERROR_INVALID_STAMP: 245;
/** Peer error: the requester is being rate-limited / throttled. */
export const PEER_ERROR_THROTTLED: 246;
/**
 * Default cap on concurrent inbound peer-sync transfers the propagation node
 * accepts before replying `ERROR_THROTTLED` (Python `LXMRouter
 * .MAX_INBOUND_SYNCS`). This is the node-side admission control that bounds
 * how much ingest work (and buffer) the node carries at once; the throttled
 * peer postpones its next sync by {@link PN_STAMP_THROTTLE_SECS}.
 */
export const MAX_INBOUND_SYNCS: 3;
/**
 * Cumulative backoff step (seconds) added to a peered node's next sync
 * attempt each time a sync is attempted, reset when the sync link becomes
 * ready (Python `LXMPeer.SYNC_BACKOFF_STEP`). A failing or unreachable peer
 * is re-attempted at growing intervals instead of every sync pass.
 */
export const SYNC_BACKOFF_STEP_SECS: number;
/**
 * How long (seconds) a peer told us `ERROR_THROTTLED` (or that we throttled
 * for invalid stamps, server-side) before the next sync attempt (Python
 * `LXMRouter.PN_STAMP_THROTTLE`).
 */
export const PN_STAMP_THROTTLE_SECS: 180;
/** Maximum peered propagation nodes kept (Python `LXMRouter.MAX_PEERS`). */
export const MAX_PEERS: 20;
/** Maximum announce hop count a node is auto-peered at (Python
 * `LXMRouter.AUTOPEER_MAXDEPTH`). */
export const AUTOPEER_MAXDEPTH: 4;
/** Headroom (fraction of maxPeers) peer rotation restores when at cap
 * (Python `LXMRouter.ROTATION_HEADROOM_PCT`). */
export const ROTATION_HEADROOM_PCT: 10;
/** Acceptance rate (outgoing/offered) below which a peer is rotatable
 * (Python `LXMRouter.ROTATION_AR_MAX`). */
export const ROTATION_AR_MAX: 0.5;
/** Seconds since a peer was last heard before it is culled as unreachable
 * (Python `LXMPeer.MAX_UNREACHABLE`, 14 days). */
export const PEER_MAX_UNREACHABLE_SECS: number;
/** Lifecycle states of a propagation transfer (`LXMRouter.py` `PR_*`). */
export const TransferState: Readonly<{
    IDLE: 0;
    PATH_REQUESTED: 1;
    LINK_ESTABLISHING: 2;
    LINK_ESTABLISHED: 3;
    REQUEST_SENT: 4;
    RECEIVING: 5;
    COMPLETE: 7;
    LINK_FAILED: 241;
}>;
/** Sentinel for `request_messages_from_propagation_node`: fetch everything. */
export const ALL_MESSAGES: 0;
/** Fixed overhead of a packed LXMF message (dest+src+signature). */
export const LXMF_OVERHEAD: 112;
/** Size of a proof-of-work stamp appended to the payload. */
export const STAMP_SIZE: 32;
/** A list of further LXMF messages embedded inside this one. */
export const FIELD_EMBEDDED_LXMS: 1;
/** A single telemetry snapshot. */
export const FIELD_TELEMETRY: 2;
/** A list of telemetry snapshots (history flush). */
export const FIELD_TELEMETRY_STREAM: 3;
/** Sender-supplied avatar / appearance hint. */
export const FIELD_ICON_APPEARANCE: 4;
/** A list of attached files (§5.9.7). */
export const FIELD_FILE_ATTACHMENTS: 5;
/** Single embedded image — `[extension, image_bytes]` (§5.9.2). */
export const FIELD_IMAGE: 6;
/** Single embedded audio clip — `[mode_byte, audio_bytes]` (§5.9.3). */
export const FIELD_AUDIO: 7;
/** Conversation thread ID (links related messages). */
export const FIELD_THREAD: 8;
/** List of commands the sender requests the receiver execute. */
export const FIELD_COMMANDS: 9;
/** List of results for commands previously requested. */
export const FIELD_RESULTS: 10;
/** Group / channel association metadata. */
export const FIELD_GROUP: 11;
/** Stamp ticket grant — `[expires_unix_seconds, ticket_bytes]` (§5.7). */
export const FIELD_TICKET: 12;
/** Event-style payload (alert, state change). */
export const FIELD_EVENT: 13;
/** Reticulum Node Registry references. */
export const FIELD_RNR_REFS: 14;
/** Renderer hint for the message content body (§5.9.4). */
export const FIELD_RENDERER: 15;
/** Raw 32-byte LXMessage.hash being replied to (§5.9.9). */
export const FIELD_REPLY_TO: 48;
/** Optional UTF-8 quoted content bytes (§5.9.9). */
export const FIELD_REPLY_QUOTE: 49;
/** Reaction dict (§5.9.8). */
export const FIELD_REACTION: 64;
/** Comment dict containing `COMMENT_FOR`. */
export const FIELD_COMMENT: 65;
/** Continuation dict containing `CONTINUATION_OF`. */
export const FIELD_CONTINUATION: 66;
/** App-defined type identifier accompanying FIELD_CUSTOM_DATA. */
export const FIELD_CUSTOM_TYPE: 251;
/** App-defined opaque data — meaning given by FIELD_CUSTOM_TYPE. */
export const FIELD_CUSTOM_DATA: 252;
/** App-defined metadata alongside FIELD_CUSTOM_DATA. */
export const FIELD_CUSTOM_META: 253;
/** Development / unstructured payload — not for production. */
export const FIELD_NON_SPECIFIC: 254;
/** Debug payload — not for production. */
export const FIELD_DEBUG: 255;
/** Codec2 450PWB audio mode. */
export const AM_CODEC2_450PWB: 1;
/** Codec2 450 audio mode. */
export const AM_CODEC2_450: 2;
/** Codec2 700C audio mode. */
export const AM_CODEC2_700C: 3;
/** Codec2 1200 audio mode. */
export const AM_CODEC2_1200: 4;
/** Codec2 1300 audio mode. */
export const AM_CODEC2_1300: 5;
/** Codec2 1400 audio mode. */
export const AM_CODEC2_1400: 6;
/** Codec2 1600 audio mode. */
export const AM_CODEC2_1600: 7;
/** Codec2 2400 audio mode. */
export const AM_CODEC2_2400: 8;
/** Codec2 3200 audio mode. */
export const AM_CODEC2_3200: 9;
/** Opus OGG audio mode. */
export const AM_OPUS_OGG: 16;
/** Opus low-bandwidth audio mode. */
export const AM_OPUS_LBW: 17;
/** Opus medium-bandwidth audio mode. */
export const AM_OPUS_MBW: 18;
/** Opus push-to-talk audio mode. */
export const AM_OPUS_PTT: 19;
/** Opus real-time half-duplex audio mode. */
export const AM_OPUS_RT_HDX: 20;
/** Opus real-time full-duplex audio mode. */
export const AM_OPUS_RT_FDX: 21;
/** Opus standard audio mode. */
export const AM_OPUS_STANDARD: 22;
/** Opus high-quality audio mode. */
export const AM_OPUS_HQ: 23;
/** Opus broadcast audio mode. */
export const AM_OPUS_BROADCAST: 24;
/** Opus lossless audio mode. */
export const AM_OPUS_LOSSLESS: 25;
/** Custom audio mode — client must inspect the data to determine codec. */
export const AM_CUSTOM: 255;
/** Plain text — no formatting. */
export const RENDERER_PLAIN: 0;
/** NomadNet Micron markup. */
export const RENDERER_MICRON: 1;
/** CommonMark / GitHub-flavored Markdown. */
export const RENDERER_MARKDOWN: 2;
/** BBCode-style tags. */
export const RENDERER_BBCODE: 3;
/** Bytes — full LXMessage.hash the reaction targets. */
export const REACTION_TO: 0;
/** Bytes — the reaction content in UTF-8 encoding. */
export const REACTION_CONTENT: 1;
/** Bytes — full LXMessage.hash the comment is for. */
export const COMMENT_FOR: 0;
/** Bytes — full LXMessage.hash this message continues. */
export const CONTINUATION_OF: 0;
/** Propagation protocol version. */
export const PN_META_VERSION: 0;
/** Operator-supplied node name. */
export const PN_META_NAME: 1;
/** Sync tier in the propagation mesh. */
export const PN_META_SYNC_STRATUM: 2;
/** Operator-imposed sync throttle. */
export const PN_META_SYNC_THROTTLE: 3;
/** Auth requirement (open / restricted / private). */
export const PN_META_AUTH_BAND: 4;
/** Utilization back-pressure hint. */
export const PN_META_UTIL_PRESSURE: 5;
/** Operator-defined extensions. */
export const PN_META_CUSTOM: 255;
/** Sender supports compressed message bodies. */
export const SF_COMPRESSION: 0;
