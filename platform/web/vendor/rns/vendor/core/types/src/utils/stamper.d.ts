/**
 * @module @reticulum/core/src/utils/stamper.js
 * @description Generic LXMF-style proof-of-work stamp primitives, mirroring
 *   `LXMF/LXStamper.py` (verified against LXMF 1.0.1).
 *
 *   A stamp is a proof-of-work value that lets a recipient gate inbound
 *   traffic against unsolicited senders (LXMF §5.7). The workblock is built
 *   by memory-inflating the material through rounds of 256-byte HKDF, then a
 *   32-byte value is searched such that SHA256(workblock || stamp) starts
 *   with `target_cost` leading zero bits.
 *
 *   These primitives are LXMF-agnostic — the same machinery backs LXMF
 *   message stamps (work doc #35: `@reticulum/lxmf`), rfed channel stamps
 *   (`@reticulum/rfed`), and interface-discovery announces at their own
 *   expansion-round counts — which is why they live in core. The
 *   LXMF-specific validators (peering keys, propagation-node stamps) live in
 *   `@reticulum/lxmf`'s `stamper.js`, which re-exports these primitives under
 *   the `LXStamper` namespace for API continuity.
 *
 *   The same engine seam also carries RNS 1.6.0 network stamps
 *   (`RNS/Stamps.py`, see {@link module:utils/stamps.js}): destination
 *   announces, path requests and interface discovery validate against the
 *   fractional 8.8 fixed-point target grid ({@link targetFromCost}). At
 *   whole-number costs that target is exactly `2^(256 - cost)` — the LXMF
 *   leading-zero-bit boundary — so a single generation entry point serves
 *   both stamp families: the installed engine mines off the calling thread
 *   (worker thread, WASM midstate or yield-sliced loop depending on the
 *   platform package), while `utils/stamps.js` keeps the single-core
 *   reference miner (Python `Stamps.job_simple` mode) for parity tests.
 *
 *   The fractional fixed-point machinery (mantissa table {@link TAB},
 *   quantization and target helpers) lives here so engine implementations
 *   need only this module to stay byte-compatible: they derive trial
 *   targets with {@link stampTargetBytesFromCost}. `utils/stamps.js`
 *   re-exports all of it under its historical names.
 *
 *   ## Pluggable engines (work doc #45)
 *
 *   The default engine is pure WebCrypto (WinterTC minimum common API only),
 *   so it runs everywhere — browsers included. On runtimes where WebCrypto
 *   hashing is slow (it re-hashes the entire workblock on every stamp
 *   trial), a platform package may install a faster engine via
 *   {@link setStamper} — e.g. `@reticulum/node`'s `node:crypto` engine with
 *   hash-state copying and worker-thread generation, or
 *   `@reticulum/wasm-stamper`'s hash-wasm engine for browsers (WASM SHA-256
 *   with `save()`/`load()` midstate cloning). The wire format and
 *   validation semantics are engine-invariant: any engine must produce
 *   byte-identical workblocks and agree on stamp validity.
 */
/**
 * Encodes a non-negative integer as MessagePack (positive fixint, uint8,
 * uint16, uint32, uint64). Used for the per-round stamp-workblock salt counter
 * so the workblock is byte-identical to the Python LXMF reference's at any
 * round count (rfed 16, LXMF PN 1000, LXMF message 3000).
 *
 * Exported so alternative {@link StamperEngine} implementations can build
 * byte-identical per-round salt inputs.
 *
 * @param {number} n
 * @returns {Uint8Array}
 */
export function msgpackUint(n: number): Uint8Array;
/**
 * Validates a requested stamp cost against the global cap.
 * @param {number} stampCost
 * @returns {void}
 * @throws {RangeError} if the cost is negative or above {@link STAMP_COST_CAP}.
 */
export function assertValidCost(stampCost: number): void;
/**
 * Quantizes a (possibly fractional) stamp cost to the 8.8 fixed-point
 * representation, clamped to `STAMP_COST_CAP`. Mirrors `cost_to_fp`.
 * @param {number} cost
 * @returns {number} The fixed-point value (cost × 256, rounded half-up).
 */
export function costToFp(cost: number): number;
/**
 * Encodes a fixed-point cost as its 2-byte big-endian representation
 * (`[integer part, fractional part]`). Mirrors `fp_to_bytes`.
 * @param {number} fp
 * @returns {Uint8Array} 2 bytes.
 */
export function fpToBytes(fp: number): Uint8Array;
/**
 * Encodes a (possibly fractional) cost directly to wire bytes. Mirrors
 * `cost_to_bytes`.
 * @param {number} cost
 * @returns {Uint8Array} 2 bytes.
 */
export function costToBytes(cost: number): Uint8Array;
/**
 * Decodes a 2-byte fixed-point cost representation. Mirrors `fp_from_bytes`.
 * @param {Uint8Array} bytes
 * @returns {number}
 */
export function fpFromBytes(bytes: Uint8Array): number;
/**
 * Converts a fixed-point value back to a float cost. Mirrors `cost_from_fp`.
 * @param {number} fp
 * @returns {number}
 */
export function costFromFp(fp: number): number;
/**
 * Decodes a 2-byte wire cost back to a float. Mirrors `cost_from_bytes`.
 * @param {Uint8Array} bytes
 * @returns {number}
 */
export function costFromBytes(bytes: Uint8Array): number;
/**
 * Quantizes a cost onto the fixed-point grid and returns the resulting float.
 * Two costs comparing equal after quantization are interchangeable in
 * verification decisions. Mirrors `quantize_cost`.
 * @param {number} cost
 * @returns {number}
 */
export function quantizeCost(cost: number): number;
/**
 * Legacy integer (whole-number) representation of a fixed-point cost, used
 * for display. Mirrors `cost_int`.
 * @param {number} fp
 * @returns {number}
 */
export function costInt(fp: number): number;
/**
 * Computes the proof-of-work target for a fixed-point cost: the largest
 * value a stamp hash may take while remaining valid. Mirrors
 * `target_from_fp`:
 *
 * ```
 * i, f = divmod(256*COST_FP - fp, COST_FP)
 * target = (TAB[f] << i) >> MANTISSA_BITS
 * ```
 *
 * @param {number} fp Fixed-point cost (`costToFp(cost)`).
 * @returns {bigint} The inclusive upper bound for the stamp hash value.
 * @throws {RangeError} if `fp` is outside `[0, STAMP_COST_CAP × COST_FP]`.
 */
export function targetFromFp(fp: number): bigint;
/**
 * Computes the proof-of-work target for a (possibly fractional) cost.
 * Mirrors `target_from_cost`.
 * @param {number} cost
 * @returns {bigint}
 */
export function targetFromCost(cost: number): bigint;
/**
 * Computes the 32-byte big-endian proof-of-work target for a (possibly
 * fractional) cost — the encoding engine implementations compare candidate
 * digests against bytewise during {@link StamperEngine.generateStamp}
 * searches. The value mirrors Python `Stamps.target_from_cost`; the bytewise
 * encoding is the JS engine seam's form of the `LXMF.LXStamper`
 * `SHA256(workblock || stamp) <= 2^(256 - target_bits)` threshold.
 *
 * At whole-number costs this is exactly the `2^(256 - cost)` LXMF boundary
 * encoding, so engines previously mining integer-bit targets produce
 * byte-identical comparisons. Python compares BigInts, where a cost-0
 * target of `2^256` passes every digest; the all-ones encoding used here
 * for that case is exactly equivalent for 32-byte digests, since no digest
 * can exceed `2^256 - 1`.
 *
 * @param {number} cost
 * @returns {Uint8Array} 32 bytes, big-endian.
 * @throws {RangeError} if the cost is negative or above {@link STAMP_COST_CAP}
 *   (Python `generate_stamp` raises for the same range).
 */
export function stampTargetBytesFromCost(cost: number): Uint8Array;
/**
 * Normalizes the legacy engine call form — a bare `expandRounds` number as
 * the third argument of {@link StamperEngine.generateStamp} — into the
 * canonical {@link GenerateStampOptions} object. `undefined` and `null`
 * yield the empty options object (engines then apply their defaults).
 *
 * No Python counterpart: this exists so the work-doc-#45 engine seam can
 * grow the announce/path-request options without breaking the historical
 * positional call form.
 *
 * Exported so alternative engine implementations share the exact tolerance.
 *
 * @param {number|GenerateStampOptions|null} [expandRoundsOrOptions]
 * @returns {GenerateStampOptions}
 */
export function normalizeGenerateStampOptions(expandRoundsOrOptions?: number | GenerateStampOptions | null): GenerateStampOptions;
/**
 * Returns the currently installed {@link StamperEngine}. The default is the
 * pure-WebCrypto engine; platform packages may replace it via
 * {@link setStamper}.
 *
 * @returns {StamperEngine}
 */
export function getStamper(): StamperEngine;
/**
 * Installs a {@link StamperEngine} (or resets to the WebCrypto default with
 * `null`). Callers must pass an object providing all five engine functions;
 * otherwise a `TypeError` is thrown and the current engine is left untouched.
 *
 * This is an explicit opt-in: importing `@reticulum/core` never changes the
 * engine, and the default keeps the library browser-safe.
 *
 * @param {StamperEngine | null} next - The engine to install, or `null` to
 *   restore the WebCrypto default.
 * @returns {void}
 */
export function setStamper(next: StamperEngine | null): void;
/**
 * Computes SHA-256 of the input.
 * @param {Uint8Array} data
 * @returns {Promise<Uint8Array>}
 */
export function fullHash(data: Uint8Array): Promise<Uint8Array>;
/**
 * Builds the memory-hard workblock used for stamp proof-of-work.
 *
 * @param {Uint8Array} material - The 32-byte message_id (or peering_id).
 * @param {number} [expandRounds] - Number of HKDF expansion rounds.
 * @returns {Promise<Uint8Array>} The concatenated workblock.
 */
export function stampWorkblock(material: Uint8Array, expandRounds?: number): Promise<Uint8Array>;
/**
 * Returns the number of leading zero bits in SHA256(workblock || stamp).
 *
 * This is the actual proof-of-work value achieved, which may exceed the
 * recipient's required cost.
 *
 * @param {Uint8Array} workblock
 * @param {Uint8Array} stamp
 * @returns {Promise<number>}
 */
export function stampValue(workblock: Uint8Array, stamp: Uint8Array): Promise<number>;
/**
 * Validates a stamp against a target proof-of-work cost.
 *
 * @param {Uint8Array} stamp
 * @param {number} targetCost
 * @param {Uint8Array} workblock
 * @returns {Promise<boolean>}
 */
export function stampValid(stamp: Uint8Array, targetCost: number, workblock: Uint8Array): Promise<boolean>;
/**
 * Searches for a valid stamp by random trial through the installed engine
 * (Python `Stamps.generate_stamp`). The search never blocks the calling
 * thread when the installed engine mines off-thread (e.g. `@reticulum/node`'s
 * worker-thread engine).
 *
 * The third argument keeps its historical positional form — a bare
 * `expandRounds` number (default {@link WORKBLOCK_EXPAND_ROUNDS}) — and also
 * accepts a {@link GenerateStampOptions} object for the RNS 1.6.0 call sites
 * (`expandRounds: 0`, `size: STAMP_LENGTH`, optional `signal`). The engine is
 * dispatched in whichever form the caller supplied, so engines built for the
 * positional contract keep working unchanged.
 *
 * @param {Uint8Array} messageId - The 32-byte LXMF message_id (or any stamp
 *   material, e.g. `dest_hash ‖ public_key ‖ name_hash` for announces).
 * @param {number} stampCost - Required fractional 8.8 fixed-point cost (at
 *   whole-number costs identical to the historical leading-zero-bit target).
 * @param {number|GenerateStampOptions} [expandRoundsOrOptions]
 * @returns {Promise<[Uint8Array, number]|null>} `[stamp, value]` (value =
 *   leading-zero-bit count), or `null` when aborted via a supplied signal.
 * @throws {RangeError} if `stampCost` is negative or above the cost cap.
 */
export function generateStamp(messageId: Uint8Array, stampCost: number, expandRoundsOrOptions?: number | GenerateStampOptions): Promise<[Uint8Array, number] | null>;
/** Standard message-stamp HKDF expansion rounds (regular stamps). */
export const WORKBLOCK_EXPAND_ROUNDS: 3000;
/** Propagation-node stamp expansion rounds (cheaper — store-and-forward throttles). */
export const WORKBLOCK_EXPAND_ROUNDS_PN: 1000;
/** Peering-key expansion rounds (cheapest — between propagation nodes). */
export const WORKBLOCK_EXPAND_ROUNDS_PEERING: 25;
/** Stamp size in bytes: HASHLENGTH//8 = 256//8 = 32. */
export const STAMP_SIZE: 32;
/**
 * Global hard cap on stamp cost. Keeps the search space viable for 14-byte
 * stamps (`RNS.Transport.STAMP_COST_CAP` in the Python reference).
 * @type {number}
 */
export const STAMP_COST_CAP: number;
/** Mantissa bit count of the fixed-point target mantissa table. @type {number} */
export const MANTISSA_BITS: number;
/** Fractional bits of the 8.8 fixed-point cost representation. @type {number} */
export const COST_FP_BITS: number;
/** Fixed-point scale factor (`1 << COST_FP_BITS` = 256). @type {number} */
export const COST_FP: number;
export const TAB_DIGEST: "55ba3ce1df224895b0dfdc102eb4359fc2f5a7efefee68df0cc90c8a8ac24f48";
export const PRM_DIGEST: "21436fc98e76a12cad7c52ebeb6ab76c2ae93b4cd768949df7fdd4e2f98c378d";
export const TAB: number[];
/**
 * Options for the engine {@link StamperEngine.generateStamp} search.
 *
 * Engines must also tolerate the legacy call form where the third argument
 * is a bare `expandRounds` number (see {@link normalizeGenerateStampOptions}).
 */
export type GenerateStampOptions = {
    /**
     * - HKDF workblock expansion rounds.
     * Defaults to {@link WORKBLOCK_EXPAND_ROUNDS} (3000, LXMF message stamps).
     * RNS 1.6.0 announce and path request stamps pass `0` — their proof hashes
     * the raw material (Python passes `expand_rounds=0` explicitly).
     */
    expandRounds?: number | undefined;
    /**
     * - Stamp length in bytes. Defaults to
     * {@link STAMP_SIZE} (32, the LXMF/Python `generate_stamp` default). RNS
     * detached stamps pass {@link module :utils/stamps.js}.STAMP_LENGTH (14,
     * Python `Identity.STAMPLENGTH`).
     */
    size?: number | undefined;
    /**
     * - Cancels the search: the call resolves
     * to `null` once the signal is aborted. Engines check the signal at their
     * natural suspension points; a worker-thread engine cannot interrupt a
     * search already dispatched to its worker.
     */
    signal?: AbortSignal | undefined;
};
/**
 * Pluggable proof-of-work stamp engine. All methods are asynchronous and
 * return promises; semantics must match the WebCrypto default engine exactly
 * (byte-identical workblocks, identical validity boundary
 * `SHA256(workblock || stamp) <= 2^(256 - targetCost)`).
 */
export type StamperEngine = {
    /**
     *   Computes SHA-256 of the input.
     */
    fullHash: (data: Uint8Array) => Promise<Uint8Array>;
    /**
     *   Builds the memory-hard workblock for the given material.
     */
    stampWorkblock: (material: Uint8Array, expandRounds?: number) => Promise<Uint8Array>;
    /**
     *   Validates a stamp against a target proof-of-work cost.
     */
    stampValid: (stamp: Uint8Array, targetCost: number, workblock: Uint8Array) => Promise<boolean>;
    /**
     *   Returns the leading-zero-bit value of a stamp.
     */
    stampValue: (workblock: Uint8Array, stamp: Uint8Array) => Promise<number>;
    /**
     *   Searches for a valid stamp (Python `Stamps.generate_stamp`), returning
     *   `[stamp, value]` where `value` is the stamp's leading-zero-bit count, or
     *   `null` when a supplied {@link GenerateStampOptions.signal} aborted the
     *   search. `stampCost` is a fractional 8.8 fixed-point cost quantized onto
     *   the {@link TAB} target grid — at whole-number costs the target is
     *   byte-identical to the `2^(256 - cost)` LXMF boundary, so integer-cost
     *   callers are unaffected.
     */
    generateStamp: (messageId: Uint8Array, stampCost: number, expandRoundsOrOptions?: number | GenerateStampOptions) => Promise<[Uint8Array, number] | null>;
};
