/**
 * @module @reticulum/core/src/utils/log.js
 * @description Logging utilities for the Reticulum Network System: log levels,
 * threshold control, and the `log()` emitter. Log levels and names follow
 * RNS conventions (the familiar `LOG_*` levels).
 */
/**
 * Parses a log level from a name (case-insensitive, e.g. `"DEBUG"`) or a
 * number. Out-of-range numbers are clamped to `[CRITICAL, EXTREME]`.
 * Unknown names fall back to `fallback`.
 * @param {string | number | undefined} value - name, number, or empty.
 * @param {number} [fallback] - {@link LogLevel} used when `value` is
 *   missing or unrecognised. Defaults to {@link LogLevel.NOTICE}.
 * @returns {number} a {@link LogLevel} value.
 */
export function parseLogLevel(value: string | number | undefined, fallback?: number): number;
/**
 * Sets the active log level (the threshold above which messages are dropped).
 *
 * Accepts a {@link LogLevel} value, a level name, or a numeric level; see
 * {@link parseLogLevel}. Takes precedence over the `RETICULUM_LOG_LEVEL`
 * environment variable.
 * @param {number | string} level
 * @returns {void}
 */
export function setLogLevel(level: number | string): void;
/**
 * Returns the currently active {@link LogLevel} threshold.
 * @returns {number}
 */
export function getLogLevel(): number;
/**
 * Emits a log message if `level` is at or below the active threshold.
 *
 * The default message level is {@link LogLevel.DEBUG}, so bare
 * `log("Mod", msg)` calls stay quiet unless the operator raises the
 * threshold to `DEBUG` (or higher). Call sites that should appear at the
 * default `NOTICE` verbosity pass an explicit level.
 *
 * @param {string} module - short tag identifying the emitting subsystem.
 * @param {string} message - the message body.
 * @param {number} [level=LogLevel.DEBUG] - {@link LogLevel} of this message.
 * @returns {void}
 */
export function log(module: string, message: string, level?: number): void;
/**
 * Log levels, following RNS conventions (the familiar `LOG_*` levels).
 *
 * Names, ordering and numeric values match the Python reference so that
 * `RETICULUM_LOG_LEVEL` / `setLogLevel` accept familiar names
 * (`ERROR`, `NOTICE`, `DEBUG`, …) and behave as Reticulum users expect.
 */
export type LogLevel = number;
/**
 * Log levels, following RNS conventions (the familiar `LOG_*` levels).
 *
 * Names, ordering and numeric values match the Python reference so that
 * `RETICULUM_LOG_LEVEL` / `setLogLevel` accept familiar names
 * (`ERROR`, `NOTICE`, `DEBUG`, …) and behave as Reticulum users expect.
 */
export namespace LogLevel {
    let NONE: number;
    let CRITICAL: number;
    let ERROR: number;
    let WARNING: number;
    let NOTICE: number;
    let INFO: number;
    let VERBOSE: number;
    let DEBUG: number;
    let PATHING: number;
    let EXTREME: number;
}
/** Environment variable consulted at module load for the initial threshold. */
export const LOG_LEVEL_ENV: "RETICULUM_LOG_LEVEL";
