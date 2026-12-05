/**
 * Builds the msgpack `app_data` blob for an `lxmf.delivery` announce.
 *
 * The display name is encoded as msgpack `bin` (0xc4), NOT `str`, matching
 * upstream (§4.3 / §9.3). A `str`-encoded name breaks peer-name display in
 * Sideband/Nomadnet/MeshChat because those clients read element 0 as bytes.
 *
 * @param {string} displayName - Human-readable node name.
 * @param {number|null} [stampCost=null] - Active stamp cost (upstream emits
 *   `nil` unless `1 ≤ N ≤ 254`); `null` signals stamping is disabled.
 * @param {number[]} [supportedFunctions] - Capability flags; defaults to
 *   `[SF_COMPRESSION]`.
 * @returns {Uint8Array}
 */
export function buildAnnounceAppData(displayName: string, stampCost?: number | null, supportedFunctions?: number[]): Uint8Array;
/**
 * Parsed `lxmf.delivery` announce `app_data`.
 *
 * @typedef {Object} AnnounceAppData
 * @property {string} displayName
 * @property {number|null} stampCost
 * @property {number[]} supportedFunctions
 */
/**
 * Parses an `lxmf.delivery` announce `app_data` blob, tolerating all four
 * legacy shapes documented in §4.3:
 *   - 3-element array  `[name, stamp_cost, supported_functions]`
 *   - 2-element array  `[name, stamp_cost]`
 *   - 1-element array  `[name]`
 *   - raw UTF-8 string ("original announce format")
 *
 * A missing capability list means compression support defaults to true for
 * backward compatibility (§4.3).
 *
 * @param {Uint8Array|null|undefined} appData
 * @returns {AnnounceAppData|null} `null` when appData is empty/absent or the
 *   bytes are neither valid msgpack nor decodable UTF-8.
 */
export function parseAnnounceAppData(appData: Uint8Array | null | undefined): AnnounceAppData | null;
/**
 * Parsed propagation-node announce `app_data`.
 *
 * @typedef {Object} PropagationNodeAppData
 * @property {number} timebase Node timebase (unix seconds).
 * @property {boolean} nodeState Whether this instance acts as a propagation node.
 * @property {number} perTransferLimitKb Per-transfer propagation limit (KB).
 * @property {number} perSyncLimitKb Per-sync propagation limit (KB).
 * @property {number} stampCost Required propagation stamp cost.
 * @property {number} stampCostFlexibility Stamp cost flexibility.
 * @property {number} peeringCost Peering cost.
 * @property {string|null} name Optional operator node name.
 */
/**
 * Builds the msgpack `app_data` blob for an `lxmf.propagation` announce.
 *
 * Wire layout (`LXMRouter.get_propagation_node_app_data`):
 *
 *   [ false,                    // 0: legacy LXMF PN support (always False)
 *     timebase(int),            // 1: current node timebase
 *     node_state(bool),         // 2: is a propagation node
 *     per_transfer_limit(int),  // 3: KB
 *     per_sync_limit(int),      // 4: KB
 *     [cost, flex, peering],    // 5: stamp-cost triplet
 *     metadata ]                // 6: {PN_META_NAME: bin} (integer keys)
 *
 * The metadata map uses **integer** keys to match upstream umsgpack, so it is
 * built from a `Map` rather than a plain object.
 *
 * @param {Object} options
 * @param {number} options.timebase
 * @param {boolean} options.nodeState
 * @param {number} options.perTransferLimitKb
 * @param {number} options.perSyncLimitKb
 * @param {number} options.stampCost
 * @param {number} options.stampCostFlexibility
 * @param {number} options.peeringCost
 * @param {string|null} [options.name=null]
 * @returns {Uint8Array}
 */
export function buildPropagationNodeAppData({ timebase, nodeState, perTransferLimitKb, perSyncLimitKb, stampCost, stampCostFlexibility, peeringCost, name, }: {
    timebase: number;
    nodeState: boolean;
    perTransferLimitKb: number;
    perSyncLimitKb: number;
    stampCost: number;
    stampCostFlexibility: number;
    peeringCost: number;
    name?: string | null | undefined;
}): Uint8Array;
/**
 * Parses an `lxmf.propagation` announce `app_data` blob.
 *
 * Tolerates a missing/trailing metadata map. Returns `null` when the bytes are
 * absent or not the expected 7-element `[bool, int, bool, int, int, [3 ints], map]`.
 *
 * @param {Uint8Array|null|undefined} bytes
 * @returns {PropagationNodeAppData|null}
 */
export function parsePropagationNodeAppData(bytes: Uint8Array | null | undefined): PropagationNodeAppData | null;
/**
 * Parsed `lxmf.delivery` announce `app_data`.
 */
export type AnnounceAppData = {
    displayName: string;
    stampCost: number | null;
    supportedFunctions: number[];
};
/**
 * Parsed propagation-node announce `app_data`.
 */
export type PropagationNodeAppData = {
    /**
     * Node timebase (unix seconds).
     */
    timebase: number;
    /**
     * Whether this instance acts as a propagation node.
     */
    nodeState: boolean;
    /**
     * Per-transfer propagation limit (KB).
     */
    perTransferLimitKb: number;
    /**
     * Per-sync propagation limit (KB).
     */
    perSyncLimitKb: number;
    /**
     * Required propagation stamp cost.
     */
    stampCost: number;
    /**
     * Stamp cost flexibility.
     */
    stampCostFlexibility: number;
    /**
     * Peering cost.
     */
    peeringCost: number;
    /**
     * Optional operator node name.
     */
    name: string | null;
};
