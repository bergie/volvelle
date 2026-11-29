/**
 * Bit layout of the RESOURCE_ADV `f` flags byte (PROTOCOL-SPEC.md §10.4):
 *
 * ```
 * bit 0 : e — encrypted
 * bit 1 : c — compressed
 * bit 2 : s — split (multi-segment)
 * bit 3 : u — is_request  (Resource carries a Link REQUEST body)
 * bit 4 : p — is_response (Resource carries a Link RESPONSE body)
 * bit 5 : x — has_metadata
 * bit 6 : a — app_flag    (RNS 1.6.0: application signalling)
 * ```
 */
export type ResourceFlag = number;
/**
 * Bit layout of the RESOURCE_ADV `f` flags byte (PROTOCOL-SPEC.md §10.4):
 *
 * ```
 * bit 0 : e — encrypted
 * bit 1 : c — compressed
 * bit 2 : s — split (multi-segment)
 * bit 3 : u — is_request  (Resource carries a Link REQUEST body)
 * bit 4 : p — is_response (Resource carries a Link RESPONSE body)
 * bit 5 : x — has_metadata
 * bit 6 : a — app_flag    (RNS 1.6.0: application signalling)
 * ```
 */
export namespace ResourceFlag {
    let ENCRYPTED: number;
    let COMPRESSED: number;
    let SPLIT: number;
    let IS_REQUEST: number;
    let IS_RESPONSE: number;
    let HAS_METADATA: number;
    let APP_FLAG: number;
}
/**
 * Represents a RESOURCE_ADV — the advertisement that opens a Resource transfer.
 *
 * The wire form is a single msgpack map (PROTOCOL-SPEC.md §10.4). The byte
 * fields (`h`, `r`, `o`, `m`, `q`) MUST be msgpack `bin`, not
 * arrays — encoding them via `Array.from(...)` produces a msgpack array and
 * silently breaks Python interop. Keys are emitted in a fixed order so the
 * packed bytes are deterministic.
 *
 * Note that `r` is the 4-byte integrity/hashmap salt (`get_random_hash()[:4]`),
 * NOT the leading wire prefix that the receiver strips (§10.2 step 3 / §10.8).
 */
export class ResourceAdvertisement {
    /**
     * Unpacks an advertisement from its msgpack wire form.
     * @param {Uint8Array} data
     * @returns {ResourceAdvertisement}
     */
    static unpack(data: Uint8Array): ResourceAdvertisement;
    /**
     * @param {Object} options
     * @param {number} [options.t] - Transfer size (encrypted byte length on wire).
     * @param {number} [options.d] - Total logical size (original uncompressed).
     * @param {number} [options.n] - Number of parts in this segment.
     * @param {Uint8Array} [options.h] - Resource hash `SHA-256(plaintext ‖ r)` (32B).
     * @param {Uint8Array} [options.r] - Random hash salt (4B).
     * @param {Uint8Array} [options.o] - Original hash of first segment (32B).
     * @param {number} [options.i] - Segment index (1-based).
     * @param {number} [options.l] - Total segments.
     * @param {Uint8Array} [options.q] - Associated REQUEST id, or undefined/None.
     * @param {number} [options.f] - Flags byte.
     * @param {Uint8Array} [options.m] - Hashmap fragment (concatenated 4B map_hashes).
     */
    constructor(options?: {
        t?: number | undefined;
        d?: number | undefined;
        n?: number | undefined;
        h?: Uint8Array<ArrayBufferLike> | undefined;
        r?: Uint8Array<ArrayBufferLike> | undefined;
        o?: Uint8Array<ArrayBufferLike> | undefined;
        i?: number | undefined;
        l?: number | undefined;
        q?: Uint8Array<ArrayBufferLike> | undefined;
        f?: number | undefined;
        m?: Uint8Array<ArrayBufferLike> | undefined;
    });
    t: number;
    d: number;
    n: number;
    h: Uint8Array<ArrayBufferLike>;
    r: Uint8Array<ArrayBufferLike>;
    o: Uint8Array<ArrayBufferLike>;
    i: number;
    l: number;
    q: Uint8Array<ArrayBufferLike> | undefined;
    f: number;
    m: Uint8Array<ArrayBufferLike>;
    /** @returns {boolean} */
    get encrypted(): boolean;
    /** @returns {boolean} */
    get compressed(): boolean;
    /** @returns {boolean} */
    get split(): boolean;
    /** @returns {boolean} */
    get isRequest(): boolean;
    /** @returns {boolean} */
    get isResponse(): boolean;
    /** @returns {boolean} */
    get hasMetadata(): boolean;
    /** RNS 1.6.0 app_flag (Python `ResourceAdvertisement.app_flag_set`). */
    /** @returns {boolean} */
    get appFlag(): boolean;
    /**
     * Packs the advertisement into a msgpack `bin`-correct Uint8Array.
     * @returns {Uint8Array}
     */
    pack(): Uint8Array;
}
