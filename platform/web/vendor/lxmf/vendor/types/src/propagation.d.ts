/**
 * Parsed propagation container.
 *
 * @typedef {Object} PropagationContainer
 * @property {number} sendTime Originator send time (unix seconds, float).
 * @property {Uint8Array[]} messages List of `lxmf_data` blobs.
 */
/**
 * Packs a propagation submit/sync container: `msgpack([sendTime, [lxmfData...]])`.
 *
 * @param {Uint8Array[]} lxmfDataList One or more `lxmf_data` blobs.
 * @param {number} [sendTime=Date.now()/1000] Originator send time (unix sec).
 * @returns {Uint8Array}
 */
export function packPropagationContainer(lxmfDataList: Uint8Array[], sendTime?: number): Uint8Array;
/**
 * Unpacks a propagation submit/sync container.
 *
 * @param {Uint8Array} bytes
 * @returns {PropagationContainer|null} `null` if the bytes are not the
 *   expected `[float, [bin...]]` shape.
 */
export function unpackPropagationContainer(bytes: Uint8Array): PropagationContainer | null;
/**
 * Parsed propagation container.
 */
export type PropagationContainer = {
    /**
     * Originator send time (unix seconds, float).
     */
    sendTime: number;
    /**
     * List of `lxmf_data` blobs.
     */
    messages: Uint8Array[];
};
