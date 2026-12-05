/**
 * Validates a peering key between two propagation nodes (§5.8.4).
 *
 * The peering_id is `receiving_identity.hash || offering_identity.hash`
 * (32 bytes), and the workblock uses the cheaper peering expansion rounds.
 *
 * @param {Uint8Array} peeringId - `receiving_hash || offering_hash` (32 bytes).
 * @param {Uint8Array} peeringKey - The 32-byte candidate peering key.
 * @param {number} targetCost - Required leading zero bits.
 * @returns {Promise<boolean>}
 */
export function validatePeeringKey(peeringId: Uint8Array, peeringKey: Uint8Array, targetCost: number): Promise<boolean>;
/**
 * A propagation blob split into its base `lxmf_data` and the trailing stamp,
 * with the derived `transient_id` and validated stamp value.
 *
 * @typedef {Object} ValidatedPnStamp
 * @property {Uint8Array} transientId SHA-256(lxmfData) — the store/dedup key.
 * @property {Uint8Array} lxmfData Base `dest_hash || E(...)` (stamp stripped).
 * @property {Uint8Array} stampData The trailing 32-byte stamp.
 * @property {number} stampValue Leading-zero-bit value of the stamp.
 */
/**
 * Validates a single propagation-node stamp from a received propagation blob
 * (`LXStamper.validate_pn_stamp`). The blob is `lxmf_data || stamp`; the
 * trailing {@link STAMP_SIZE} bytes are the stamp and `transient_id` is
 * SHA-256 over the base `lxmf_data` (so it is stable across stamp changes).
 *
 * @param {Uint8Array} transientData The propagation blob (lxmf_data + stamp).
 * @param {number} targetCost Minimum required stamp value (leading zero bits).
 * @returns {Promise<ValidatedPnStamp|null>} `null` when the blob is too short
 *   or the stamp does not meet `targetCost`.
 */
export function validatePnStamp(transientData: Uint8Array, targetCost: number): Promise<ValidatedPnStamp | null>;
/**
 * Validates a list of propagation blobs (`LXStamper.validate_pn_stamps`),
 * dropping any whose stamp is missing or below `targetCost`.
 *
 * @param {Uint8Array[]} transientList
 * @param {number} targetCost
 * @returns {Promise<ValidatedPnStamp[]>}
 */
export function validatePnStamps(transientList: Uint8Array[], targetCost: number): Promise<ValidatedPnStamp[]>;
/**
 * A propagation blob split into its base `lxmf_data` and the trailing stamp,
 * with the derived `transient_id` and validated stamp value.
 */
export type ValidatedPnStamp = {
    /**
     * SHA-256(lxmfData) — the store/dedup key.
     */
    transientId: Uint8Array;
    /**
     * Base `dest_hash || E(...)` (stamp stripped).
     */
    lxmfData: Uint8Array;
    /**
     * The trailing 32-byte stamp.
     */
    stampData: Uint8Array;
    /**
     * Leading-zero-bit value of the stamp.
     */
    stampValue: number;
};
export { generateStamp, STAMP_SIZE, stampValid, stampValue, stampWorkblock, WORKBLOCK_EXPAND_ROUNDS, WORKBLOCK_EXPAND_ROUNDS_PEERING, WORKBLOCK_EXPAND_ROUNDS_PN } from "@reticulum/core/src/utils/stamper.js";
