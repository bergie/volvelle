/** Default deletion horizon H (days), see §9. */
export const DEFAULT_DELETION_HORIZON_DAYS: 180;
/** §4.1.1: PQ commitments are the full SHA-256 (32 bytes), not the truncated
 * 16-byte identity-hash convention. */
export const PQ_COMMITMENT_SIZE: 32;
/**
 * @typedef {Object} ConfigInit
 * @property {Iterable<Uint8Array>} rootTrustAnchors One or more 16-byte hashes.
 * @property {Uint8Array} [primarySalt] 32-byte Primary Privacy Salt.
 * @property {Uint8Array[]} [legacySalts] Ordered Legacy Salts (≤ MAX_LEGACY_SALTS).
 * @property {import("./threshold.d.ts").ThresholdGroup[]} [thresholdGroups]
 * @property {Uint8Array} [authoritativeIdentity] One identity for §8, or omit.
 * @property {number} [deletionHorizonDays] Deletion horizon H (§9).
 * @property {Map<string, Uint8Array>} [anchorPqCommitments] §4.1.1 out-of-band PQ commitments: anchor hex → 32-byte full SHA-256.
 * @property {Set<string>} [anchorSoftTransition] §4.1.1 per-anchor soft-transition flags (anchor hex).
 */
export class Config {
    /** @param {ConfigInit} init */
    constructor({ rootTrustAnchors, primarySalt, legacySalts, thresholdGroups, authoritativeIdentity, deletionHorizonDays, anchorPqCommitments, anchorSoftTransition, }: ConfigInit);
    /** @type {Set<string>} hex of each Root Trust Anchor. */
    rootTrustAnchors: Set<string>;
    /** @type {Uint8Array} */
    primarySalt: Uint8Array;
    /** @type {Uint8Array[]} */
    legacySalts: Uint8Array[];
    /** @type {import("./threshold.d.ts").ThresholdGroup[]} */
    thresholdGroups: import("./threshold.d.ts").ThresholdGroup[];
    authoritativeIdentity: Uint8Array<ArrayBufferLike>;
    /** @type {number} */
    deletionHorizonDays: number;
    /** @type {Map<string, Uint8Array>} anchor hex → 32-byte full SHA-256 PQ commitment. */
    anchorPqCommitments: Map<string, Uint8Array>;
    /** @type {Set<string>} anchors whose pin is suspended during migration (§4.1.1). */
    anchorSoftTransition: Set<string>;
    /** Primary hasher, then Legacy hashers in order (§10.2). @returns {NamespaceHasher[]} */
    get hashers(): NamespaceHasher[];
    /** @returns {NamespaceHasher} */
    get primaryHasher(): NamespaceHasher;
    /** @param {Uint8Array} identityHash @returns {boolean} */
    isRootAnchor(identityHash: Uint8Array): boolean;
    /** The out-of-band PQ commitment for a single-identity anchor (§4.1.1). @param {Uint8Array} anchorHash @returns {Uint8Array | undefined} */
    pqCommitmentFor(anchorHash: Uint8Array): Uint8Array | undefined;
    /** True if the anchor's pin is suspended by a soft transition (§4.1.1). @param {Uint8Array} anchorHash @returns {boolean} */
    isSoftTransition(anchorHash: Uint8Array): boolean;
    /**
     * §4.1.1: reject commitments configured for Threshold-Group anchors
     * (fail-closed) until Group ID v2. Async because Group IDs are SHA-256
     * hashes (Web Crypto); store loaders call this after construction.
     * @returns {Promise<void>}
     */
    validateAnchorPqCommitments(): Promise<void>;
    /**
     * The Threshold Group with the given Group ID, or undefined (§4.1). Async
     * because Group IDs are SHA-256 hashes (Web Crypto).
     * @param {Uint8Array} groupIdBytes
     * @returns {Promise<import("./threshold.d.ts").ThresholdGroup | undefined>}
     */
    groupFor(groupIdBytes: Uint8Array): Promise<import("./threshold.d.ts").ThresholdGroup | undefined>;
    /** Deletion horizon in milliseconds. @returns {number} */
    get deletionHorizonMs(): number;
}
export type ConfigInit = {
    /**
     * One or more 16-byte hashes.
     */
    rootTrustAnchors: Iterable<Uint8Array>;
    /**
     * 32-byte Primary Privacy Salt.
     */
    primarySalt?: Uint8Array;
    /**
     * Ordered Legacy Salts (≤ MAX_LEGACY_SALTS).
     */
    legacySalts?: Uint8Array[];
    thresholdGroups?: import("./threshold.d.ts").ThresholdGroup[];
    /**
     * One identity for §8, or omit.
     */
    authoritativeIdentity?: Uint8Array;
    /**
     * Deletion horizon H (§9).
     */
    deletionHorizonDays?: number;
    /**
     * §4.1.1 out-of-band PQ commitments: anchor hex → 32-byte full SHA-256.
     */
    anchorPqCommitments?: Map<string, Uint8Array>;
    /**
     * §4.1.1 per-anchor soft-transition flags (anchor hex).
     */
    anchorSoftTransition?: Set<string>;
};
import { NamespaceHasher } from "./namespace.d.ts";
