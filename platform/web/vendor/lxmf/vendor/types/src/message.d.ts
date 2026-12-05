/**
 * Represents an LXMF message.
 */
export class Message {
    /**
     * Creates a Message from wire data.
     *
     * Accepts both the direct layout (dest+source+signature+payload) and the
     * opportunistic layout (source+signature+payload, with the destination hash
     * supplied separately via `expectedDestinationHash`).
     *
     * If the payload carries an optional 5th stamp element (§5.7.1), it is
     * stripped and the first four elements are re-packed before the message_id
     * and signed_part are computed — exactly matching the Python reference's
     * unpack behaviour, so a stamp never invalidates the signature.
     *
     * @param {Uint8Array} wireData
     * @param {Uint8Array} [expectedDestinationHash] - Required for opportunistic delivery.
     * @returns {Promise<Message>}
     */
    static deserialize(wireData: Uint8Array, expectedDestinationHash?: Uint8Array): Promise<Message>;
    /**
     * Computes the propagation dedup key `transient_id = SHA-256(lxmf_data)`
     * (LXMRouter.lxmf_propagation). Identical on both client and node.
     *
     * @param {Uint8Array} lxmfData
     * @returns {Promise<Uint8Array>}
     */
    static transientIdFromPropagationData(lxmfData: Uint8Array): Promise<Uint8Array>;
    /**
     * Decrypts and reconstructs an LXMF message from its propagation
     * ("lxmf_data") form (§5.3). The destination hash is taken from the leading
     * 16 bytes; the remainder is decrypted with the recipient's inbound
     * `lxmf.delivery` destination (long-term key + owned ratchet ring, §7.4).
     *
     * @param {Uint8Array} lxmfData
     * @param {import("@reticulum/core").Destination} deliveryDestination
     *   recipient's inbound `lxmf.delivery` destination.
     * @returns {Promise<Message|null>} `null` when decryption fails (wrong
     *   recipient / unknown ratchet) or the input is too short.
     */
    static fromPropagationData(lxmfData: Uint8Array, deliveryDestination: import("@reticulum/core").Destination): Promise<Message | null>;
    /**
     * Formats raw paper data as an `lxm://` URI.
     *
     * @param {Uint8Array} paperData
     * @returns {string}
     */
    static paperDataToUri(paperData: Uint8Array): string;
    /**
     * Parses an `lxm://` URI back into the raw encrypted paper data.
     * The scheme match is case-insensitive and
     * any stray `/` characters in the body are tolerated, matching the Python
     * reference's lenient decoding.
     *
     * @param {string} uri
     * @returns {Uint8Array}
     * @throws {Error} when the URI does not use the `lxm` scheme.
     */
    static paperDataFromUri(uri: string): Uint8Array;
    /**
     * Decrypts and reconstructs an LXMF message from raw paper data. The paper
     * form is byte-identical to the propagation `lxmf_data` form, so this
     * delegates to {@link Message.fromPropagationData}
     * (`LXMRouter.lxmf_propagation` with `is_paper_message=True`).
     *
     * @param {Uint8Array} paperData
     * @param {import("@reticulum/core").Destination} deliveryDestination
     *   recipient's inbound `lxmf.delivery` destination.
     * @returns {Promise<Message|null>} `null` when decryption fails (wrong
     *   recipient / unknown ratchet) or the input is too short.
     */
    static fromPaperData(paperData: Uint8Array, deliveryDestination: import("@reticulum/core").Destination): Promise<Message | null>;
    /**
     * Decrypts and reconstructs an LXMF message from an `lxm://` URI — the
     * inverse of {@link Message.toPaperUri}
     * (`LXMRouter.ingest_lxm_uri` + `lxmf_propagation`).
     *
     * @param {string} uri
     * @param {import("@reticulum/core").Destination} deliveryDestination
     * @returns {Promise<Message|null>}
     */
    static fromPaperUri(uri: string, deliveryDestination: import("@reticulum/core").Destination): Promise<Message | null>;
    /**
     * Constructs an LXMF message.
     * @param {Object} options
     * @param {Uint8Array} options.sourceHash
     * @param {Uint8Array} options.destinationHash
     * @param {number} [options.timestamp]
     * @param {string} [options.title]
     * @param {string} [options.content]
     * @param {Record<string, any>|Map<string, any>} [options.fields]
     * @param {Uint8Array} [options.signature]
     * @param {Uint8Array} [options.signedPart]
     * @param {Uint8Array} [options.stamp] - Optional proof-of-work stamp (§5.7).
     * @param {Uint8Array} [options.messageId] - SHA-256 of the hashed part (§5.5).
     */
    constructor({ sourceHash, destinationHash, timestamp, title, content, fields, signature, signedPart, stamp, messageId, }: {
        sourceHash: Uint8Array;
        destinationHash: Uint8Array;
        timestamp?: number | undefined;
        title?: string | undefined;
        content?: string | undefined;
        fields?: Record<string, any> | Map<string, any> | undefined;
        signature?: Uint8Array<ArrayBufferLike> | undefined;
        signedPart?: Uint8Array<ArrayBufferLike> | undefined;
        stamp?: Uint8Array<ArrayBufferLike> | undefined;
        messageId?: Uint8Array<ArrayBufferLike> | undefined;
    });
    sourceHash: Uint8Array<ArrayBufferLike>;
    destinationHash: Uint8Array<ArrayBufferLike>;
    timestamp: number;
    title: string | undefined;
    content: string | undefined;
    fields: Record<string, any> | Map<string, any>;
    signature: Uint8Array<ArrayBufferLike> | undefined;
    signedPart: Uint8Array<ArrayBufferLike> | undefined;
    /** @type {Uint8Array|null} */
    stamp: Uint8Array | null;
    /** @type {Uint8Array|null} LXMF message_id = SHA256(dest||src||payload). */
    messageId: Uint8Array | null;
    /** @type {any[]|null} */
    _decodedPayload: any[] | null;
    /**
     * Serializes the Message into the LXMF wire format.
     *
     * A `Message` instance guarantees a stable `timestamp` (fixed at instantiation)
     * and a deterministic `messageId` (computed as SHA-256 over destination, source,
     * and 4-element payload) across repeated `serialize()` calls and send retries.
     * Consumers re-sending the same message instance across delivery fallbacks
     * (DIRECT link -> opportunistic -> propagation) will always produce the identical
     * wire message ID, preserving recipient-side deduplication.
     *
     * If `this.stamp` is set (e.g. a proof-of-work stamp from the Stamper, or a
     * ticket-derived stamp), it is appended as the 5th payload element. The
     * signature and message_id are always computed over the 4-element payload
     * (§5.5), so adding or removing a stamp never invalidates the signature.
     *
     * @param {import("@reticulum/core").Identity} sourceIdentity
     * @returns {Promise<{messageId: Uint8Array, wireData: Uint8Array}>}
     */
    serialize(sourceIdentity: import("@reticulum/core").Identity): Promise<{
        messageId: Uint8Array;
        wireData: Uint8Array;
    }>;
    /**
     * Verifies the message signature against a sender identity, tolerating
     * msgpack encoder variance per §5.6.
     *
     * Two candidate signed buffers are tried:
     *   1. `this.signedPart` — computed from the raw wire payload (unstamped) or
     *      the stamp-stripped re-pack (stamped).
     *   2. A freshly re-encoded 4-element payload, for messages that passed
     *      through a re-encoding relay whose bytes diverge from the signer's.
     *
     * @param {Identity} identity - The sender's identity.
     * @returns {Promise<boolean>}
     */
    verifySignature(identity: Identity): Promise<boolean>;
    /**
     * Packs this message into the propagation ("lxmf_data") form used when
     * submitting to a propagation node or syncing between nodes (§5.3):
     *
     *   lxmf_data = destination_hash(16)
     *             || E_outbound(source_hash(16) || signature(64) || payload)
     *
     * Only the leading destination hash is in cleartext (so the node can route
     * by recipient and compute the dedup key); the body is encrypted to the
     * recipient (using their recalled ratchet when one is known, §7.4). The
     * `transientId` is SHA-256 over the whole `lxmf_data` and is the store/
     * dedup key (LXMRouter.lxmf_propagation).
     *
     * Serializes first if needed.
     *
     * @param {import("@reticulum/core").Identity} sourceIdentity
     * @param {import("@reticulum/core").Destination} outboundDestination
     *   recipient `lxmf.delivery` destination (Direction.OUT; holds the
     *   recipient public key + recalled ratchet). Must share this message's
     *   `destinationHash`.
     * @returns {Promise<{lxmfData: Uint8Array, transientId: Uint8Array, wireData: Uint8Array}>}
     */
    toPropagationData(sourceIdentity: import("@reticulum/core").Identity, outboundDestination: import("@reticulum/core").Destination): Promise<{
        lxmfData: Uint8Array;
        transientId: Uint8Array;
        wireData: Uint8Array;
    }>;
    /**
     * Serializes and encrypts the message into the paper delivery form, ready to
     * be encoded as an `lxm://` URI or QR code (`LXMessage.pack()` PAPER branch).
     *
     * The encrypted paper payload must fit within {@link PAPER_MDU} bytes (the
     * QR-code capacity); a `TypeError` is thrown otherwise, mirroring the
     * Python reference.
     *
     * @param {import("@reticulum/core").Identity} sourceIdentity
     * @param {import("@reticulum/core").Destination} outboundDestination
     *   recipient `lxmf.delivery` destination (Direction.OUT; holds the
     *   recipient public key + recalled ratchet).
     * @returns {Promise<{paperData: Uint8Array, transientId: Uint8Array, wireData: Uint8Array}>}
     * @throws {TypeError} when the encrypted paper payload exceeds `PAPER_MDU`.
     */
    toPaperData(sourceIdentity: import("@reticulum/core").Identity, outboundDestination: import("@reticulum/core").Destination): Promise<{
        paperData: Uint8Array;
        transientId: Uint8Array;
        wireData: Uint8Array;
    }>;
    /**
     * Serializes, encrypts, and encodes the message as an `lxm://` URI
     * (`LXMessage.as_uri`): the URL-safe base64 of the paper payload, padding
     * stripped, prefixed with the `lxm` scheme.
     *
     * @param {import("@reticulum/core").Identity} sourceIdentity
     * @param {import("@reticulum/core").Destination} outboundDestination
     * @returns {Promise<string>}
     */
    toPaperUri(sourceIdentity: import("@reticulum/core").Identity, outboundDestination: import("@reticulum/core").Destination): Promise<string>;
}
import { Identity } from "@reticulum/core";
