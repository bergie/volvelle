/**
 * @module @reticulum/core
 * @description Reticulum Network System - JavaScript Implementation
 * Zero-dependency, EUPL-1.2 compliant protocol stack.
 */
export { Identity } from "./core/identity.js";
export { Reticulum } from "./core/reticulum.js";
export { Persistor } from "./storage/persistor.js";
export { UnknownIdentityError } from "./transport/transport.js";
export { MicroMsgPack as MsgPack } from "./utils/msgpack.js";
export { Allow, Destination, Direction } from "./core/destination.js";
export { ContextType, DestType, HeaderType, Packet, PacketType, TransportType } from "./core/packet.js";
export { PacketReceipt, ReceiptStatus } from "./core/packet_receipt.js";
export { Resource, ResourceStatus, SplitResourceAssembler } from "./core/resource.js";
export { ResourceAdvertisement, ResourceFlag } from "./core/resource_advertisement.js";
export { MemoryStorageAdapter, StorageNamespace } from "./storage/storage.js";
export { openDuplex, openReadable, openWritable } from "./transport/buffer.js";
export { CEType, Channel, ChannelException, Envelope, LinkChannelOutlet, MessageBase, MessageState, StreamDataMessage, SystemMessageTypes } from "./transport/channel.js";
export { CORE_INSTANCE_TOKEN, IdentityCache, warnIfFragmented } from "./transport/identity-cache.js";
export { ACCEPTED_INTERFACE_TYPES, APP_NAME as DISCOVERY_APP_NAME, ASPECT as DISCOVERY_ASPECT, aspectNameHash, buildConfigEntry as buildDiscoveryConfigEntry, buildDiscoveryAppData, DEFAULT_STAMP_VALUE as DISCOVERY_DEFAULT_STAMP_VALUE, DISCOVERABLE_TYPES, FLAG_ENCRYPTED as DISCOVERY_FLAG_ENCRYPTED, FLAG_SIGNED as DISCOVERY_FLAG_SIGNED, generateDiscoveryStamp, InterfaceDiscovery, isHostname, isIpAddress, parseDiscoveryAnnounce, STATUS_AVAILABLE as DISCOVERY_STATUS_AVAILABLE, STATUS_STALE as DISCOVERY_STATUS_STALE, STATUS_UNKNOWN as DISCOVERY_STATUS_UNKNOWN, sanitizeName as sanitizeDiscoveryName, THRESHOLD_REMOVE as DISCOVERY_THRESHOLD_REMOVE, THRESHOLD_STALE as DISCOVERY_THRESHOLD_STALE, THRESHOLD_UNKNOWN as DISCOVERY_THRESHOLD_UNKNOWN, WORKBLOCK_EXPAND_ROUNDS as DISCOVERY_WORKBLOCK_EXPAND_ROUNDS } from "./transport/discovery.js";
export { Link, LinkStatus, ResourceResponse } from "./transport/link.js";
export { base64ToBytes, base64UrlToBytes, bytesEqual, bytesToBase64, bytesToBase64Url, concatBytes, fromHex, toHex } from "./utils/encoding.js";
export { getLogLevel, LOG_LEVEL_ENV, LogLevel, log, parseLogLevel, setLogLevel } from "./utils/log.js";
export { CAPABILITY_FLAG as WEBRTC_CAPABILITY_FLAG, CHANNEL_LABEL as WEBRTC_CHANNEL_LABEL, DEFAULT_DESTINATION_NAME as WEBRTC_DEFAULT_DESTINATION_NAME, MAX_SDP_SIZE as WEBRTC_MAX_SDP_SIZE, SDP_TYPE_ANSWER as WEBRTC_SDP_TYPE_ANSWER, SDP_TYPE_CANDIDATE as WEBRTC_SDP_TYPE_CANDIDATE, SDP_TYPE_OFFER as WEBRTC_SDP_TYPE_OFFER, WebRTCSignaling } from "./webrtc/signaling.js";
