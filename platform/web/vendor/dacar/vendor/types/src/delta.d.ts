/** §7.4: a batch (§11.2) carries at most this many Deltas. */
export const MAX_BATCH_SIZE: 32;
/** §7.4: verification units spendable per received message (cost-weighted). */
export const PER_MESSAGE_BUDGET_UNITS: 64;
/**
 * §7.4: the node-level rolling verification budget is spent. Thrown instead
 * of dropping: the caller (transport adapter) MUST retain the unprocessed
 * payload(s) for a later pass — silent drops lose legitimate grants on
 * store-and-forward paths.
 */
export class BudgetExhausted extends Error {
    /** @param {string} message */
    constructor(message: string);
}
/**
 * Cost-weighted verification budget (SPEC 1.8 §7.4).
 *
 * Weights: suite-`0x01` (Ed25519) verification costs **1 unit**; suites ≥
 * `0x02` register their own weights, derived from *measured* verification
 * times on the weakest supported hardware class (§7.4).
 *
 * Two budgets are enforced:
 *
 * - **Per message:** at most `perMessageUnits` (default 64) verification
 *   units within one received message / RFed inner_blob. Elements are
 *   processed in order until the budget is exhausted; the remainder is
 *   dropped individually — batches are never all-or-nothing (§11.2).
 * - **Node-level rolling window:** at most `windowUnits` (default 4096 —
 *   provisional, §7.4) units per `windowS` seconds across all messages. On
 *   exhaustion the receiver defers: `BudgetExhausted` is thrown so the
 *   transport retains the payload for a later pass instead of dropping.
 */
export class VerificationBudget {
    static ED25519_WEIGHT: number;
    /**
     * @param {Object} [opts]
     * @param {number} [opts.perMessageUnits]
     * @param {number} [opts.windowUnits]
     * @param {number} [opts.windowS]
     * @param {() => number} [opts.clock] monotonic seconds (injectable for tests)
     */
    constructor({ perMessageUnits, windowUnits, windowS, clock }?: {
        perMessageUnits?: number;
        windowUnits?: number;
        windowS?: number;
        clock?: () => number;
    });
    perMessageUnits: number;
    windowUnits: number;
    windowS: number;
    _clock: () => number;
    /** @type {Array<[number, number]>} (timestamp, units) */
    _spends: Array<[number, number]>;
    /** Verification cost of one decoded Operation, in units. @param {import("./operation.d.ts").Operation} operation @returns {number} */
    unitsFor(operation: import("./operation.d.ts").Operation): number;
    /** Units still spendable in the current rolling window. @returns {number} */
    remaining(): number;
    /**
     * Spend `units` from the rolling window. Throws `BudgetExhausted` if the
     * window cannot cover the cost — the caller must defer (retain) the payload
     * rather than drop it (§7.4).
     * @param {number} units
     * @returns {void}
     */
    reserve(units: number): void;
    _prune(): void;
}
export class DeltaReceiver {
    /**
     * Encode a list of §5.3 Operation payloads as a batch (§11.1). Inverse of
     * `applyPayloads()`: `MsgPack.encode([...])` of already-signed Operation
     * payload byte-strings, suitable for publishing as one bulk sync message.
     * @param {Uint8Array[]} operationPayloads
     * @returns {Uint8Array}
     */
    static packPayloads(operationPayloads: Uint8Array[]): Uint8Array;
    /**
     * Decode -> verify -> apply incoming Delta payloads (§11.2.4).
     * @param {import("./crdt.d.ts").StateVector} state
     * @param {import("./verifier.d.ts").KeyResolver | import("./verifier.d.ts").Keyring} keyResolver
     * @param {Object} [options]
     * @param {VerificationBudget} [options.budget] §7.4 budgets; without one,
     *   verification is unlimited (the local CLI/import paths are not network
     *   receivers).
     */
    constructor(state: import("./crdt.d.ts").StateVector, keyResolver: import("./verifier.d.ts").KeyResolver | import("./verifier.d.ts").Keyring, { budget }?: {
        budget?: VerificationBudget;
    });
    _state: import("./crdt.d.ts").StateVector;
    _resolver: import("./verifier.d.ts").Keyring | import("./verifier.d.ts").KeyResolver;
    /** @type {VerificationBudget | undefined} */
    _budget: VerificationBudget | undefined;
    /**
     * Apply one wire-format Delta.
     *
     * Returns `true` iff the payload decoded, authenticated, and was applied to
     * the CRDT. Malformed payloads are swallowed (return `false`) — a transport
     * callback must never crash on arbitrary bytes. Signature and CRDT-level
     * rejection (unknown Issuer, bad sig, stale/future) is delegated to
     * `StateVector.ingest()`.
     * @param {Uint8Array} payload
     * @param {Object} [options]
     * @param {number} [options.nowMs]
     * @param {number | null} [options.maxFutureMs]
     * @returns {Promise<boolean>}
     */
    applyPayload(payload: Uint8Array, options?: {
        nowMs?: number;
        maxFutureMs?: number | null;
    }): Promise<boolean>;
    /**
     * Authenticate and apply a *batch* of Deltas (§11.1, §11.2.4).
     *
     * The secure alternative to `StateVector.merge()` for network sync.
     * `payload` is a MessagePack array of §5.3 Operation payloads
     * (`MsgPack.encode([opA.toPayload(), opB.toPayload(), ...])`); each element
     * is decoded and run through `applyPayload()`, i.e. it is independently
     * Ed25519/threshold-authenticated before it may touch state. A single
     * forged, stale (§9), or future-skewed (§12) element is dropped without
     * affecting the rest of the batch.
     *
     * Returns the number of Deltas authenticated *and* applied. A malformed
     * outer payload (not a MessagePack array, undecodable) yields `0` and is
     * swallowed, so a transport callback can never crash on arbitrary bytes —
     * exactly like `applyPayload()`.
     *
     * > **Warning:** This is the *only* safe entry point for full-state / bulk
     * > convergence received over the network. `StateVector.merge()` /
     * > `StateVector.fromPayload()` are trusted-local snapshot primitives that
     * > perform **no** signature verification and **must not** be fed network
     * > bytes.
     *
     * @param {Uint8Array} payload A MessagePack array of Operation payloads.
     * @param {Object} [options]
     * @param {number} [options.nowMs]
     * @param {number | null} [options.maxFutureMs]
     * @returns {Promise<number>}
     */
    applyPayloads(payload: Uint8Array, options?: {
        nowMs?: number;
        maxFutureMs?: number | null;
    }): Promise<number>;
}
