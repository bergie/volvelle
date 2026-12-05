/**
 * Sync state machine (mirrors `LXMPeer.IDLE … RESOURCE_TRANSFERRING`).
 */
export type PeerState = number;
/**
 * Sync state machine (mirrors `LXMPeer.IDLE … RESOURCE_TRANSFERRING`).
 * @enum {number}
 */
export const PeerState: Readonly<{
    IDLE: 0;
    LINK_ESTABLISHING: 1;
    LINK_READY: 2;
    REQUEST_SENT: 3;
    RESPONSE_RECEIVED: 4;
    RESOURCE_TRANSFERRING: 5;
}>;
/**
 * A peering relationship with another propagation node. One-way sync driver.
 */
export class LXMPeer {
    /**
     * @param {import("./router.js").LXMRouter} router
     * @param {Uint8Array} destinationHash Peer's `lxmf.propagation` dest hash.
     * @param {number} [syncStrategy] {@link DEFAULT_SYNC_STRATEGY}.
     */
    constructor(router: import("./router.js").LXMRouter, destinationHash: Uint8Array, syncStrategy?: number);
    router: import("./router.js").LXMRouter;
    destinationHash: Uint8Array<ArrayBufferLike>;
    alive: boolean;
    lastHeard: number;
    syncStrategy: number;
    peeringKey: (number | Uint8Array<ArrayBufferLike>)[] | null;
    /** @type {number|null} */
    peeringCost: number | null;
    /** @type {number|null} */
    propagationStampCost: number | null;
    /** @type {number|null} */
    propagationStampCostFlexibility: number | null;
    /** Per-message transfer limit (KB). @type {number|null} */
    propagationTransferLimit: number | null;
    /** Per-sync cumulative limit (KB). @type {number|null} */
    propagationSyncLimit: number | null;
    /** @type {Map<number, Uint8Array>|null} */
    metadata: Map<number, Uint8Array> | null;
    /** @type {import("@reticulum/core").Link|null} */
    link: import("@reticulum/core").Link | null;
    /** @type {number} */
    state: number;
    /** @type {Uint8Array[]} transient_ids carried by the last offer. */
    lastOffer: Uint8Array[];
    /**
     * Epoch seconds of the earliest next sync attempt (Python
     * `LXMPeer.next_sync_attempt`): failed syncs back off cumulatively, a
     * peer-reported throttle postpones, success resets both.
     */
    nextSyncAttempt: number;
    /**
     * Current cumulative backoff (seconds) — grows per attempt, reset when
     * the link becomes ready (Python `LXMPeer.sync_backoff`).
     */
    syncBackoff: number;
    /**
     * Upper bound (ms) for waiting on the outbound message transfer. The JS
     * Resource has no sender-side watchdog, so a stalled receiver — a link
     * kept ACTIVE by keepalive pings while its application never pulls the
     * parts — would otherwise hold this sync's container buffers and the
     * link forever. Override for tests.
     * @type {number}
     */
    transferTimeoutMs: number;
    offered: number;
    outgoing: number;
    incoming: number;
    /** Human-readable identifier. */
    get id(): string;
    /**
     * Whether a peering key of sufficient value has been generated for this peer.
     * @returns {boolean}
     */
    peeringKeyReady(): boolean;
    /**
     * Generates the peering key stamp over
     * `receivingIdentityHash ‖ offeringIdentityHash`
     * (`peerIdentity.hash ‖ this.router.identity.hash`), at the peer's advertised
     * peering cost. Returns true on success.
     * @returns {Promise<boolean>}
     */
    generatePeeringKey(): Promise<boolean>;
    /**
     * Runs one outbound sync pass: present peering key, offer unhandled messages,
     * transfer those the peer wants, then mark them handled.
     *
     * Resolves true if a transfer was attempted, false if the sync was postponed
     * (no peering key / nothing to offer / no link).
     * @returns {Promise<boolean>}
     */
    sync(): Promise<boolean>;
    /**
     * Interprets an `/offer` response (`LXMPeer.offer_response`):
     *   - `false` → peer has everything offered (mark all handled, want nothing).
     *   - `true`  → peer wants everything offered.
     *   - `[ids]` → peer wants that subset; ids absent from the response are
     *     marked handled (the peer already received them elsewhere).
     *   - error code / other → want nothing.
     *
     * @param {any} response
     * @param {import("./message_store.js").MessageStore} store
     * @returns {Uint8Array[]} wanted transient_ids.
     * @private
     */
    private _interpretOfferResponse;
    /** Tears down the sync link and returns to IDLE. @private */
    private _teardown;
    /** Operator name from advertised metadata, if present. @type {string|null} */
    get name(): string | null;
}
