/**
 * @typedef {Object} IfacMaterial
 * @property {Uint8Array} ifacKey - 64-byte HKDF-derived IFAC key.
 * @property {import("./identity.js").Identity} ifacIdentity - Identity loaded
 *   from {@link ifacKey} via {@link Identity.fromPrivateKey}; only its Ed25519
 *   signing ability is used.
 * @property {Uint8Array} ifacSignature - 64-byte Ed25519 signature of
 *   `fullHash(ifacKey)`, published in the discovery announce so peers can
 *   recognise a matching key without revealing it.
 */
/**
 * Derives the IFAC key, identity and signature from a shared network name
 * and/or passphrase.
 *
 * Reproduces the reference implementations' interface setup and the per-peer
 * re-derivation on Auto/Backbone spawn: either secret may be
 * omitted, but at least one must be provided.
 *
 *   origin       = fullHash(netname?) || fullHash(netkey?)
 *   originHash   = fullHash(origin)
 *   ifacKey      = HKDF(deriveFrom=originHash, salt=IFAC_SALT, info="", L=64)
 *   ifacIdentity = Identity.fromPrivateKey(ifacKey)
 *   ifacSignature= ifacIdentity.sign(fullHash(ifacKey))
 *
 * @param {string|null|undefined} netname The interface `network_name`
 *   (`ifac_netname`). May be null/empty.
 * @param {string|null|undefined} netkey The interface `passphrase`
 *   (`ifac_netkey`). May be null/empty.
 * @returns {Promise<IfacMaterial|null>} The derived material, or `null` when
 *   neither secret is provided (IFAC disabled).
 */
export function deriveIfac(netname: string | null | undefined, netkey: string | null | undefined): Promise<IfacMaterial | null>;
/**
 * @typedef {Object} IfacConfig
 * @property {Identity} ifacIdentity
 * @property {Uint8Array} ifacKey
 * @property {number} ifacSize - IFAC field length in bytes
 *   (`>= IFAC_MIN_SIZE`, `<= 64`).
 */
/**
 * Seals a raw (un-IFACed) packet for an authenticated interface
 * (the transport transmit hook's IFAC step).
 *
 * The input **must** be an unsealed packet — i.e. header byte 0 has the
 * `ifac_flag` (bit 7) clear, which is the normal state of a freshly
 * serialised packet. The output has the flag set, the `ifacSize`-byte IFAC
 * inserted between the hops byte and the addresses, and every non-IFAC byte
 * XOR-masked with an HKDF keystream derived from the IFAC itself.
 * @param {Uint8Array} raw Unsealed wire bytes (header bit 7 clear).
 * @param {IfacConfig} cfg
 * @returns {Promise<Uint8Array>} The sealed wire bytes.
 */
export function seal(raw: Uint8Array, cfg: IfacConfig): Promise<Uint8Array>;
/**
 * Verifies and unseals an IFAC-sealed packet (the transport inbound hook's
 * IFAC step).
 *
 * Reverses {@link seal}: extracts the IFAC, regenerates the mask, unmasks,
 * clears the flag, strips the IFAC, re-signs the result and compares the last
 * `ifacSize` bytes. IFAC verification works by **re-signing** with the local
 * identity (both sides derived the same key) rather than public-key
 * verification, so only the Ed25519 private key is exercised.
 * @param {Uint8Array} raw Sealed wire bytes (header bit 7 set).
 * @param {IfacConfig} cfg
 * @returns {Promise<Uint8Array|null>} The unsealed wire bytes, or `null` if the
 *   packet is too short or the IFAC does not verify (drop silently).
 */
export function open(raw: Uint8Array, cfg: IfacConfig): Promise<Uint8Array | null>;
/**
 * Whether a raw packet carries the IFAC flag (header byte 0, bit 7). Used by
 * the transport inbound path to enforce the flag-presence rules: an IFAC
 * interface must drop a flag-clear packet, and a plain interface must drop a
 * flag-set packet.
 * @param {Uint8Array} raw
 * @returns {boolean}
 */
export function hasIfacFlag(raw: Uint8Array): boolean;
/**
 * Minimum IFAC size in bytes (`RNS.Reticulum.IFAC_MIN_SIZE`). Re-exported as a
 * `Reticulum` static for upstream parity.
 */
export const IFAC_MIN_SIZE: 1;
/**
 * The fixed IFAC salt (`RNS.Reticulum.IFAC_SALT`), shared by every node so the
 * same network name / passphrase derives the same key everywhere.
 */
export const IFAC_SALT: Uint8Array<ArrayBuffer>;
export type IfacMaterial = {
    /**
     * - 64-byte HKDF-derived IFAC key.
     */
    ifacKey: Uint8Array;
    /**
     * - Identity loaded
     * from {@link ifacKey} via {@link Identity.fromPrivateKey}; only its Ed25519
     * signing ability is used.
     */
    ifacIdentity: import("./identity.js").Identity;
    /**
     * - 64-byte Ed25519 signature of
     * `fullHash(ifacKey)`, published in the discovery announce so peers can
     * recognise a matching key without revealing it.
     */
    ifacSignature: Uint8Array;
};
export type IfacConfig = {
    ifacIdentity: Identity;
    ifacKey: Uint8Array;
    /**
     * - IFAC field length in bytes
     * (`>= IFAC_MIN_SIZE`, `<= 64`).
     */
    ifacSize: number;
};
import { Identity } from "./identity.js";
