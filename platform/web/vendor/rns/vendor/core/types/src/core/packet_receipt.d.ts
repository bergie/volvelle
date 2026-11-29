/**
 * Packet-receipt lifecycle states.
 */
export type ReceiptStatus = number;
/**
 * Packet-receipt lifecycle states.
 */
export namespace ReceiptStatus {
    let SENDING: number;
    let DELIVERED: number;
    let FAILED: number;
    let CULLED: number;
}
/**
 * Tracks a single outbound packet's delivery receipt.
 */
export class PacketReceipt {
    /**
     * @param {Uint8Array} packetHash - 32-byte `SHA-256(get_hashable_part(packet))`.
     * @param {Uint8Array} destinationHash - 16-byte destination the proved packet was sent to;
     *   used to recall the verifying identity.
     * @param {Object} [callbacks]
     * @param {function(PacketReceipt): void|Promise<void>} [callbacks.delivered]
     *   Fired once when the PROOF validates.
     * @param {function(PacketReceipt): void|Promise<void>} [callbacks.failed]
     *   Fired once if the PROOF fails validation.
     */
    constructor(packetHash: Uint8Array, destinationHash: Uint8Array, callbacks?: {
        delivered?: ((arg0: PacketReceipt) => void | Promise<void>) | undefined;
        failed?: ((arg0: PacketReceipt) => void | Promise<void>) | undefined;
    });
    /** @type {Uint8Array} */
    packetHash: Uint8Array;
    /** @type {Uint8Array} */
    truncatedHash: Uint8Array;
    /** @type {Uint8Array} */
    destinationHash: Uint8Array;
    callbacks: {
        delivered?: ((arg0: PacketReceipt) => void | Promise<void>) | undefined;
        failed?: ((arg0: PacketReceipt) => void | Promise<void>) | undefined;
    };
    /**
     * Transport core owning this receipt's registry (work doc #37). Set by
     * `TransportCore.trackReceipt`; routes registry removal and identity
     * recall through the instance-scoped caches. A receipt without an owner
     * is not registered anywhere and cannot verify proofs.
     * @type {import("../transport/transport.js").TransportCore|null}
     */
    owner: import("../transport/transport.js").TransportCore | null;
    /** @type {ReceiptStatus} */
    status: ReceiptStatus;
    sentAt: number;
    /** Proof-wait timeout timer (cleared on delivery/failure). @type {ReturnType<typeof setTimeout> | null} */
    _timeoutTimer: ReturnType<typeof setTimeout> | null;
    /** @type {Promise<ReceiptStatus>|null} cached by {@link whenSettled}. */
    _settledPromise: Promise<ReceiptStatus> | null;
    /** @type {((status: ReceiptStatus) => void)|null} resolves {@link _settledPromise}. */
    _settledResolve: ((status: ReceiptStatus) => void) | null;
    /**
     * Removes this receipt from its owner transport's instance-scoped registry
     * (a no-op for untracked receipts — work doc #37).
     * @private
     */
    private _unregister;
    /**
     * Validates an inbound proof body (§6.5.1 / §6.5.5), dispatching purely on
     * length. The verifying identity is recalled by {@link destinationHash} —
     * the destination the original packet was addressed to — so receipt
     * creation never needs to thread the recipient identity through.
     *
     * @param {Uint8Array} proofData
     * @returns {Promise<boolean>} `true` if the signature verifies over the
     *   packet hash (and, for explicit proofs, the embedded hash matches).
     */
    validateProof(proofData: Uint8Array): Promise<boolean>;
    /**
     * Recalls the recipient identity and verifies an Ed25519 signature over `data`.
     *
     * @param {Uint8Array} signature
     * @param {Uint8Array} data
     * @returns {Promise<boolean>}
     * @private
     */
    private _verify;
    /**
     * Starts the proof-wait timeout: on expiry the receipt is removed from the
     * registry and marked failed (firing the `failed` callback, which a
     * transport wires to `markPathUnresponsive`). No-op if already resolved.
     * @param {number} timeoutMs
     */
    startTimeout(timeoutMs: number): void;
    /**
     * Cancels any pending proof-wait timeout. Idempotent.
     */
    clearTimeout(): void;
    /**
     * Resolves once the receipt reaches a terminal state, yielding the final
     * {@link ReceiptStatus} (`DELIVERED` or `FAILED`). Awaiting this is how a
     * caller learns whether the receiver actually proved the packet — the
     * transport's `startTimeout` guarantees settlement even when no PROOF ever
     * arrives. Resolves immediately for an already-settled receipt.
     *
     * @returns {Promise<ReceiptStatus>}
     */
    whenSettled(): Promise<ReceiptStatus>;
    /**
     * Marks the receipt delivered, removes it from the registry, and fires the
     * `delivered` callback once. Idempotent.
     */
    setDelivered(): void;
    /**
     * Marks the receipt failed and fires the `failed` callback once. Does not
     * remove from the registry (the caller decides whether to retry or cull).
     */
    setFailed(): void;
}
export { Identity };
import { Identity } from "./identity.js";
