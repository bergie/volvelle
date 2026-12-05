/**
 * Installs the WASM stamp engine via `@reticulum/core`'s `setStamper()`.
 * Importing this module has no side effects — only an explicit
 * `useWasmStamper()` call changes the engine.
 *
 *     import { useWasmStamper } from "@reticulum/wasm-stamper";
 *     useWasmStamper();
 *
 * @returns {StamperEngine} The installed engine ({@link wasmStamper}).
 */
export function useWasmStamper(): StamperEngine;
/**
 * The WASM stamp engine. Hybrid: workblock build and stamp search run on
 * `hash-wasm` WASM SHA-256 (with save/load midstate cloning), one-shot
 * hashing and validation stay on the native Web Crypto API.
 *
 * @type {StamperEngine}
 */
export const wasmStamper: StamperEngine;
export type StamperEngine = import("@reticulum/core/src/utils/stamper.js").StamperEngine;
export type GenerateStampOptions = import("@reticulum/core/src/utils/stamper.js").GenerateStampOptions;
/**
 * A hash-wasm SHA-256 hasher (wasm-backed, with `save()`/`load()` state
 * cloning — the capability WebCrypto lacks and this engine's stamp search
 * relies on).
 */
export type Sha256Hasher = Awaited<ReturnType<typeof import("hash-wasm").createSHA256>>;
