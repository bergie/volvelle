/**
 * @module @reticulum/core/src/core/packet.js
 * @description Binary serialization/deserialization for Reticulum packets
 */
/**
 * Returns the key name for a given value in an enum object.
 * @param {Record<string, any>} enumObj
 * @param {number} value
 * @returns {string}
 */
export function getEnumName(enumObj: Record<string, any>, value: number): string;
/**
 * Packet types.
 */
export type PacketType = number;
/**
 * Packet types.
 */
export namespace PacketType {
    let DATA: number;
    let ANNOUNCE: number;
    let LINKREQUEST: number;
    let PROOF: number;
}
/**
 * Transport types
 */
export type TransportType = number;
/**
 * Transport types
 */
export namespace TransportType {
    let BROADCAST: number;
    let TRANSPORT: number;
    let RELAY: number;
}
/**
 * Header types.
 */
export type HeaderType = number;
/**
 * Header types.
 */
export namespace HeaderType {
    let HEADER_1: number;
    let HEADER_2: number;
}
/**
 * Context types.
 */
export type ContextType = number;
/**
 * Context types.
 */
export namespace ContextType {
    let NONE: number;
    let RESOURCE: number;
    let RESOURCE_ADV: number;
    let RESOURCE_REQ: number;
    let RESOURCE_HMU: number;
    let RESOURCE_PRF: number;
    let RESOURCE_ICL: number;
    let RESOURCE_RCL: number;
    let CACHE_REQUEST: number;
    let REQUEST: number;
    let RESPONSE: number;
    let PATH_RESPONSE: number;
    let COMMAND: number;
    let COMMAND_STATUS: number;
    let CHANNEL: number;
    let KEEPALIVE: number;
    let LINKIDENTIFY: number;
    let LINKCLOSE: number;
    let LINKPROOF: number;
    let LRRTT: number;
    let LRPROOF: number;
}
/**
 * Destination types.
 */
export type DestType = number;
/**
 * Destination types.
 */
export namespace DestType {
    let SINGLE: number;
    let GROUP: number;
    let PLAIN: number;
    let LINK: number;
}
/**
 * Maximum hop count before a packet is rejected as looping / invalid.
 *
 * Protocol-fixed at 128: a packet whose hop count has reached this ceiling
 * has traversed too many transports to be valid and is dropped at
 * deserialize time (and refused at send time). Defined here (rather than on
 * `Transport`) so `deserialize` can apply the guard without a circular
 * import.
 */
export const PATHFINDER_M: 128;
/**
 * Represents a Reticulum packet.
 *
 * Holds the parsed header fields, destination hash, context byte and payload,
 * and provides serialization/deserialization to and from the wire format.
 */
export class Packet {
    /**
     * Parses a raw Reticulum wire-format packet into a {@link Packet}.
     * @param {Uint8Array} data
     * @returns {Packet}
     */
    static deserialize(data: Uint8Array): Packet;
    /**
     * Constructs a Reticulum packet from header, destination and payload fields.
     * @param {Object} options
     * @param {HeaderType} [options.headerType]
     * @param {number} [options.hops]
     * @param {number} [options.transportType]
     * @param {DestType} [options.destinationType]
     * @param {PacketType} options.packetType
     * @param {boolean} [options.contextFlag]
     * @param {Uint8Array} options.destinationHash
     * @param {number} [options.contextByte]
     * @param {Uint8Array} [options.payload]
     * @param {Uint8Array} [options.transportId]
     * @param {Uint8Array} [options.raw]
     */
    constructor(options: {
        headerType?: number | undefined;
        hops?: number | undefined;
        transportType?: number | undefined;
        destinationType?: number | undefined;
        packetType: PacketType;
        contextFlag?: boolean | undefined;
        destinationHash: Uint8Array;
        contextByte?: number | undefined;
        payload?: Uint8Array<ArrayBufferLike> | undefined;
        transportId?: Uint8Array<ArrayBufferLike> | undefined;
        raw?: Uint8Array<ArrayBufferLike> | undefined;
    });
    headerType: number;
    hops: number;
    transportType: number;
    destinationType: number;
    packetType: number;
    contextFlag: boolean;
    destinationHash: Uint8Array<ArrayBufferLike>;
    contextByte: number;
    payload: Uint8Array<ArrayBufferLike>;
    transportId: Uint8Array<ArrayBufferLike> | undefined;
    raw: Uint8Array<ArrayBufferLike>;
    /**
     * Returns the canonical bytes used to compute the packet hash
     * (flags byte followed by the destination/context/payload portion),
     * matching `RNS.Packet.get_hashable_part` and microReticulum's
     * `Packet::get_hashable_part`.
     *
     * The masked flags byte (low nibble) is prefixed to the raw packet with the
     * flags and hops bytes skipped — and, for HEADER_2, the 16-byte transport_id
     * as well (it is rewritten per hop, so it must not participate in the hash):
     *   HEADER_1: (flags & 0x0F) ‖ raw[2:]
     *   HEADER_2: (flags & 0x0F) ‖ raw[18:]
     *
     * @returns {Uint8Array<ArrayBuffer>}
     */
    getHashablePart(): Uint8Array<ArrayBuffer>;
    /**
     * Computes the SHA-256 packet hash over {@link getHashablePart}.
     * @returns {Promise<Uint8Array>}
     */
    getHash(): Promise<Uint8Array>;
    /**
     * Encodes header type, context flag, transport/destination type, packet type
     * and context byte into the single Reticulum flags byte.
     * @returns {number}
     * @private
     */
    private _buildFlagsByte;
    /**
     * Serializes the Packet into the exact Reticulum wire format.
     * @returns {Uint8Array}
     */
    serialize(): Uint8Array;
}
