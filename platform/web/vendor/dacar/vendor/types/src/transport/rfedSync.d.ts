/**
 * The minimal `RFedClient` surface this adapter relies on — the RFed v3 device
 * side (reticulum-js 0.11 `@reticulum/rfed`). The real client satisfies it;
 * tests inject a fake. One hello-gated link session per client (§3); calls
 * take the channel name only (the node hash is fixed by `connect`).
 *
 * @typedef {Object} RFedClientLike
 * @property {(nodeHash: Uint8Array) => Promise<void>} connect
 *   Opens the link to the node's `rfed.link` (§3.1): LINKREQUEST, proof,
 *   identify. Does not send the hello.
 * @property {(opts?: { active?: boolean, since?: number | null }) => Promise<unknown>} hello
 *   Sends the hello (§3.2); nothing else may be sent until it is answered.
 * @property {(channelName: string, wake?: boolean) => Promise<boolean>} subscribeRaw
 *   Subscribes and marks the channel raw so deliveries decode via
 *   `unwrapRawChannelMessage` (not the LXMF path).
 * @property {(channelName: string) => Promise<boolean>} [unsubscribe]
 * @property {(channelName: string, payload: Uint8Array, opts?: { stamp?: Uint8Array | null }) => Promise<boolean>} publishRaw
 *   Publishes a raw application payload as a §4.2 post (wrapped in the RTID
 *   prelude + EC-encrypted to the channel identity by the client). Throws on
 *   a node refusal; `true` on acceptance.
 * @property {(channelName: string) => Promise<{ posts: Uint8Array[], more: boolean }>} pull
 *   One page of this device's queued posts (§4.4); repeat while `more`.
 * @property {((decoded: RfedDecodedRaw) => void) | null} onMessage
 *   Settable callback; the client invokes it for each decoded delivery.
 *   Channels subscribed via `subscribeRaw` carry `kind: "raw"` with a
 *   `payload` field (the unwrapped application bytes). The client performs
 *   the EC-decrypt + RTID-prelude unwrap.
 * @property {() => number | null} [stampCost]
 *   The node's announced §4.2 post cost (from its `rfed.link` announce
 *   app_data), or `null` when none heard / the node asks none.
 * @property {() => Promise<void>} close
 *   Closes the link (§3.6 semantics: a registration with nothing in it ends
 *   at the node).
 */
/**
 * The shape of the decoded delivery callback argument from `RFedClient` for
 * a raw channel. Only `kind` and `payload` are consumed here.
 *
 * @typedef {Object} RfedDecodedRaw
 * @property {"raw"|"lxmf"} kind
 * @property {Uint8Array} [payload] Raw application payload (`kind === "raw"`).
 * @property {import("@reticulum/core").Identity} [senderIdentity]
 * @property {Uint8Array} [senderPub]
 * @property {Uint8Array} [channelHash]
 * @property {string} [channelName]
 */
/**
 * §11.1 RFed Delta broadcast + receive, routed through verify-on-ingest.
 */
export class RfedDeltaSync {
    /** Default RFed channel (deployment-overridable, spec §11.1). */
    static DEFAULT_TOPIC: string;
    /**
     * @param {Object} opts
     * @param {import("../delta.d.ts").DeltaReceiver | null} [opts.receiver]
     *   The shared DeltaReceiver (state + key resolver). May be omitted on a
     *   publish-only node (then `listen`/`pull` throw if called).
     * @param {RFedClientLike} opts.client A `@reticulum/rfed` `RFedClient`.
     * @param {import("@reticulum/core").Reticulum} [opts.rns] The Reticulum
     *   instance owning the identity recall store. When given, each received
     *   Delta's transport sender is remembered into it
     *   (`rns.transport.rememberIdentity`) so future RNS recalls succeed without
     *   an announce. Best-effort: reception works without it.
     * @param {string} [opts.topic] RFed channel name (default `dacar.policy.v1`).
     */
    constructor({ receiver, client, rns, topic }: {
        receiver?: import("../delta.d.ts").DeltaReceiver | null;
        client: RFedClientLike;
        rns?: import("@reticulum/core").Reticulum;
        topic?: string;
    });
    /** @type {import("../delta.d.ts").DeltaReceiver | null} */
    _receiver: import("../delta.d.ts").DeltaReceiver | null;
    /** @type {RFedClientLike} */
    _client: RFedClientLike;
    /** @type {import("@reticulum/core").Reticulum | null} */
    _rns: import("@reticulum/core").Reticulum | null;
    /** @type {string} */
    _topic: string;
    /** @type {Uint8Array | null} The connected node's `rfed.link` hash. */
    _nodeHash: Uint8Array | null;
    /** @returns {string} The configured RFed channel name. */
    get topic(): string;
    /** @returns {boolean} Whether the adapter holds a connected node session. */
    get connected(): boolean;
    /**
     * The node's announced §4.2 post cost (best-effort, from the `rfed.link`
     * announce app_data), or `null` when unknown / the node asks none.
     * @returns {number | null}
     */
    stampCost(): number | null;
    /**
     * Opens the v3 session to a node: link (§3.1), hello (§3.2), and a raw-mode
     * subscription of the Dacar channel (§4.1). Call at least once per session
     * and again after the link drops (the client resets on link close; a
     * dropped subscription ends with the registration, §10).
     *
     * Uses `subscribeRaw` so incoming deliveries decode via
     * `unwrapRawChannelMessage` (the Dacar compact inner format), not the LXMF
     * path. Throws on any refusal — a failed session must not be mistaken for
     * a synced one.
     * @param {Uint8Array} nodeHash The node's `rfed.link` destination hash.
     * @returns {Promise<unknown>} The hello answer (§3.2 six-list; unused here
     *   beyond success, surfaced for callers that want the node's state).
     */
    connect(nodeHash: Uint8Array): Promise<unknown>;
    /**
     * Removes the Dacar subscription (the session itself stays).
     * @returns {Promise<boolean>}
     */
    unsubscribe(): Promise<boolean>;
    /**
     * Publishes a Delta to the channel (§4.2 post, fire-and-forget delivery).
     *
     * The client wraps the raw Delta in the RTID prelude + EC-encrypts it to
     * the channel identity (`publishRaw` → `wrapRawChannelMessage`) and sends
     * it as one §4.2 publish on the held link, stamped at the node's announced
     * cost when it asks one. Throws when no session is connected or the node
     * refuses the post (e.g. `stamp_invalid` — re-`connect` to pick up a newer
     * announced cost). Returns `true` on acceptance — acceptance ≠ fanout
     * reachability (store-and-forward semantics, §8).
     * @param {Uint8Array} deltaPayload
     * @returns {Promise<boolean>}
     */
    publish(deltaPayload: Uint8Array): Promise<boolean>;
    /**
     * Starts listening for live fanout Deltas and routes each through
     * verify-on-ingest (§11.1, §11.2).
     *
     * Because the channel was subscribed via `subscribeRaw`, the client decodes
     * each §3.4 link push with `unwrapRawChannelMessage` and the callback
     * receives `{ kind: "raw", payload }`. The `payload` is the carried §5.3
     * Delta, fed to `DeltaReceiver.applyPayload()`, which authenticates it by
     * signature and swallows any malformed/forged payload so a bad message can
     * never crash the transport or mutate state.
     * @returns {Promise<void>}
     */
    listen(): Promise<void>;
    /**
     * Remembers a fanout/pull sender into the RNS identity recall store so
     * future RNS recalls succeed without needing an announce (best-effort —
     * failure never affects correctness, and it is skipped entirely when no
     * `rns` instance was given).
     *
     * The delta's issuer hash (field [0]) is inspected to confirm the payload
     * is a Dacar Delta before caching the transport sender's key under the
     * sender's identity hash.
     * @param {RfedDecodedRaw} decoded A decoded fanout delivery.
     * @returns {Promise<void>}
     */
    _rememberSender(decoded: RfedDecodedRaw): Promise<void>;
    /**
     * Drains the node's queued posts for the channel (offline catch-up, §4.4)
     * and routes each through verify-on-ingest (§11.1).
     *
     * Each queued post is the EC-encrypted `inner_blob` (the node serves it
     * verbatim, as stored — posts are opaque to the node); it is EC-decrypted
     * with the derived channel identity and the recovered Dacar Delta
     * (`unwrapRawChannelMessage`) is applied. Foreign/undecryptable posts are
     * dropped, not fatal. Repeats until the node reports no more pending pages.
     * Returns the count of Deltas newly applied to the CRDT.
     * @returns {Promise<number>}
     */
    pull(): Promise<number>;
    /**
     * Closes the session: drops the link (the client's §3.6 semantics — a
     * registration with nothing in it ends at the node). Idempotent.
     * @returns {Promise<void>}
     */
    close(): Promise<void>;
}
/**
 * The minimal `RFedClient` surface this adapter relies on — the RFed v3 device
 * side (reticulum-js 0.11 `@reticulum/rfed`). The real client satisfies it;
 * tests inject a fake. One hello-gated link session per client (§3); calls
 * take the channel name only (the node hash is fixed by `connect`).
 */
export type RFedClientLike = {
    /**
     *   Opens the link to the node's `rfed.link` (§3.1): LINKREQUEST, proof,
     *   identify. Does not send the hello.
     */
    connect: (nodeHash: Uint8Array) => Promise<void>;
    /**
     *   Sends the hello (§3.2); nothing else may be sent until it is answered.
     */
    hello: (opts?: {
        active?: boolean;
        since?: number | null;
    }) => Promise<unknown>;
    /**
     *   Subscribes and marks the channel raw so deliveries decode via
     *   `unwrapRawChannelMessage` (not the LXMF path).
     */
    subscribeRaw: (channelName: string, wake?: boolean) => Promise<boolean>;
    unsubscribe?: (channelName: string) => Promise<boolean>;
    /**
     *   Publishes a raw application payload as a §4.2 post (wrapped in the RTID
     *   prelude + EC-encrypted to the channel identity by the client). Throws on
     *   a node refusal; `true` on acceptance.
     */
    publishRaw: (channelName: string, payload: Uint8Array, opts?: {
        stamp?: Uint8Array | null;
    }) => Promise<boolean>;
    /**
     *   One page of this device's queued posts (§4.4); repeat while `more`.
     */
    pull: (channelName: string) => Promise<{
        posts: Uint8Array[];
        more: boolean;
    }>;
    /**
     *   Settable callback; the client invokes it for each decoded delivery.
     *   Channels subscribed via `subscribeRaw` carry `kind: "raw"` with a
     *   `payload` field (the unwrapped application bytes). The client performs
     *   the EC-decrypt + RTID-prelude unwrap.
     */
    onMessage: ((decoded: RfedDecodedRaw) => void) | null;
    /**
     * The node's announced §4.2 post cost (from its `rfed.link` announce
     * app_data), or `null` when none heard / the node asks none.
     */
    stampCost?: () => number | null;
    /**
     *   Closes the link (§3.6 semantics: a registration with nothing in it ends
     *   at the node).
     */
    close: () => Promise<void>;
};
/**
 * The shape of the decoded delivery callback argument from `RFedClient` for
 * a raw channel. Only `kind` and `payload` are consumed here.
 */
export type RfedDecodedRaw = {
    kind: "raw" | "lxmf";
    /**
     * Raw application payload (`kind === "raw"`).
     */
    payload?: Uint8Array;
    senderIdentity?: import("@reticulum/core").Identity;
    senderPub?: Uint8Array;
    channelHash?: Uint8Array;
    channelName?: string;
};
