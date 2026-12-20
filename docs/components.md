Platform Component Set & RRCP Spool Specification (100K)
=============
SPDX-License-Identifier: CC0-1.0
Status: Volvelle platform specification at Kelvin degree 100K (unreleased and not yet tested in use. The degree is provisional and changes in place until first release), following [Kelvin versioning](https://wiki.xxiivv.com/site/kelvin_versioning.html): the Volvelle specifications and platform ship together as one 100K layer, strictly cooler than the utility bundles (128K) they support and strictly warmer than Varvara (79K) they depend on.
1. Runtime Parity & Type Model (MicroFlo & NoFlo 2.x)
 * MicroFlo-Compatible Port Types: Every port uses one of five wire-safe types, a subset of the [FBP Protocol 2.0](https://flowbased.github.io/fbp-protocol/) core datatype vocabulary (bang, boolean, int, string, buffer). The types are representable identically in MicroFlo's C++ Packet union and NoFlo 2.x [MsgPack](https://msgpack.org/) streams:
   * Bang: a payload-less Information Packet (the FBP `null` convention). As a *port type*, Bang is only valid on (trigger) inports. It is the component declaring that it reacts to the arrival of an IP regardless of its payload. Outports never declare Bang: an outport declares the payload type it emits, Bool when the emitted packet carries a fact (for example `missing` = true, `yes` = true). There are no payload-less kick outports in this contract. Since Bang inports eat any IP regardless of payload, the data outport itself (for example clock/Tick `tick`) already serves as the per-period activation.
   * Bool: true or false.
   * Int: signed 32-bit integer (-2147483648 to 2147483647). Ports with a bounded numeric range (the former Byte type) are Int with an explicit range in the port contract, for example Int 0..255 or Int 0..3. Components reject out-of-range values with code 2 (ERR_BAD_INPUT).
   * Str: bounded UTF-8 string (max 255 bytes, with a uint8 length prefix bounding MicroFlo's static C++ slot, used for keys, hashes, labels, and paths). Individual components may declare tighter caps where their semantics demand it (for example msg/GetStr field values, as specified in their sections).
   * Bytes: length-delimited binary slice (max 512 bytes on wire, 2048 bytes at mailbox boundary) carrying MsgPack-encoded maps/arrays or raw binary data.
 * Firing Semantics (latch vs. trigger):
   * (latch) inport: Stores the incoming value in component state without producing output. Initial Information Packets (IIPs) target (latch) ports at network start.
   * (trigger) inport: Executes the component's single action using its latched inputs and emits output.
 * Standard Error Envelope (platform/error): Every error outport emits a Bytes packet containing a 3-element MsgPack array [uint8 code, str source, str message] (max 96 bytes).
 * Graph-Port Packet Representation (NoFlo 2.x): Bytes packets carry decoded MsgPack values. A MsgPack map is a plain JS object, a MsgPack array is a JS array, and raw binary is a Uint8Array. The error envelope is therefore a 3-element JS array. Bang packets carry null payloads. Int packets carry JS numbers. Graphs must not depend on the representation: they pass records as opaque values between graph ports, and components that consume map-typed Bytes must also accept a wire-shaped Uint8Array and decode it defensively, so a record produced on one variant is consumable on the other. Components producing opaque binary (never MsgPack) emit Uint8Array on NoFlo and raw bytes on MicroFlo.
 * Implementation Conventions (both variants): Port defaults listed in the tables are implemented inside the component (on NoFlo the port-level `default` option is advisory metadata only, so a latched value absent at trigger time falls back in code). (latch) inports also accept mid-run updates from components, storing the value without producing output. The logic/And and logic/Or re-evaluation clause is the defined behavior of this. Integer arithmetic in math/* is saturating at the Int32 bounds by specification. The MicroFlo variant must implement saturation explicitly (C++ overflow is not saturating). Component ids and port names are camelCase-exact and identical across variants. Graph JSON is case-sensitive and must not declare `caseSensitive: false`. Error codes are shared constants across variants so graphs can branch on them identically.
 * Network Limits on MicroFlo: Configure MICROFLO_MAX_NODES = 64, MICROFLO_MAX_EDGES = 128, MICROFLO_MAX_MESSAGES = 128. All I/O source components expose a poll (Bang) trigger driven by the main loop or clock/Tick so packet dispatch stays 100% cooperative inside Network::runTick().
2. Flow Control, Logic & Comparison (flow/*, logic/*, math/*)
Gives graphs full branching, gating, debouncing, and threshold logic without custom code or mode flags.
Routing & Gating (flow/*)
| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| flow/Gate | open (Bool, def false) | in (any) | out (any) | Forwards in to out only when open == true. Drops otherwise. |
| flow/Switch | select (Bool, def false) | in (any) | trueOut (any), falseOut (any) | If/else router: sends in to trueOut when select == true, else falseOut. |
| flow/Demux | index (Int, def 0) | in (any) | out0..out3 (any) | Routes in to out<index> (0..3). Drops if index > 3. |
| flow/Merge | none | in0..in3 (any) | out (any) | Deterministic fan-in of up to 4 wires onto out. |
| flow/Split | none | in (any) | out0..out3 (any) | Clones in sequentially to all connected out0..3 ports. |
| flow/Latch | value (any) | release (Bang) | out (any) | Holds the latest value and emits it whenever release fires. |
| flow/Once | reset (Bang) | in (any) | out (any) | Emits the first in packet after start or reset, then blocks subsequent packets. |
| flow/DropRepeat | reset (Bang) | in (Bool|Int|Str) | out (same) | Emits in only when its value differs from the last emitted value. |
| flow/Const | value (Bool|Int|Str) | trigger (Bang) | out (same) | Emits latched value whenever trigger fires. |
Boolean Logic (logic/*)
| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| logic/Not | none | in (Bool) | out (Bool) | Boolean inversion (!in). |
| logic/And | b (Bool, def false) | a (Bool) | out (Bool) | Emits a && b when a triggers (also re-evaluates if b changes after a has fired once). |
| logic/Or | b (Bool, def false) | a (Bool) | out (Bool) | Emits a || b when a triggers (also re-evaluates if b changes after a has fired once). | |
| logic/Xor | b (Bool, def false) | a (Bool) | out (Bool) | Emits a != b when a triggers. |
Comparison & Thresholds (math/*)
All comparisons operate on signed Int (32-bit).
| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| math/Compare | threshold (Int, def 0) | value (Int) | below (Bool), equal (Bool), above (Bool) | Emits value < threshold on below, value == threshold on equal, value > threshold on above. |
| math/InRange | min (Int), max (Int) | value (Int) | inside (Bool), outside (Bool) | Inclusive bounds check (min <= value && value <= max). |
| math/StrEqual | expected (Str) | value (Str) | match (Bool), yes (Bool), no (Bool) | Exact string equality check (useful for routing command names or status labels). |
| math/Add | b (Int, def 0) | a (Int) | out (Int) | Saturating 32-bit a + b (for offsets, counters, pagination). |
| math/Sub | b (Int, def 0) | a (Int) | out (Int) | Saturating 32-bit a - b. |
| math/Mul | b (Int, def 1) | a (Int) | out (Int) | Saturating 32-bit a * b. |
| math/Div | b (Int, def 1) | a (Int) | out (Int), error (Bytes) | Saturating 32-bit truncating integer division a / b. b == 0 is an error envelope with code 2 (ERR_BAD_INPUT). |
| math/Clamp | min (Int), max (Int) | value (Int) | out (Int) | Clamps value into [min, max]. |
| math/Count | reset (Bang), step (Int, def 1) | inc (Bang) | count (Int) | Increments counter by step on inc, resets to 0 on reset. |
3. MsgPack Record Codecs (msg/*)
Because structured records travel across MicroFlo wires as framed Bytes (MsgPack maps), graphs need pure, bounded-memory codecs to inspect fields or assemble records without custom JS/C++ components.
| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| msg/GetInt | key (Str) | record (Bytes) | value (Int), missing (Bool true), error (Bytes) | Extracts signed integer field key from MsgPack map. |
| msg/GetStr | key (Str) | record (Bytes) | value (Str), missing (Bool true), error (Bytes) | Extracts UTF-8 string field key (truncated safely to 64 B if longer, the component's tighter cap over the 255-byte Str limit, pinned by the shared suite). |
| msg/GetBool | key (Str) | record (Bytes) | value (Bool), missing (Bool true), error (Bytes) | Extracts boolean field key. |
| msg/GetBytes | key (Str) | record (Bytes) | value (Bytes), missing (Bool true), error (Bytes) | Extracts binary field key. |
| msg/SetField | record (Bytes, def {}), key (Str) | value (Bool|Int|Str|Bytes) | record (Bytes), error (Bytes) | Sets or replaces key in record and emits updated MsgPack map (max 512 B). |
| msg/PackList | maxItems (Int, def 16), flush (Bang) | item (Bytes) | list (Bytes), error (Bytes) | Accumulates up to maxItems MsgPack records into a MsgPack array and emits on flush or full. |

Component semantics for the msg/* set, normative for both variants:
 * Records are MsgPack maps at the graph level. Their representation follows §1 (decoded objects on NoFlo, wire bytes on MicroFlo), and only msg/* and mailbox/* ports may encode or decode them.
 * GetInt/GetStr/GetBool/GetBytes emit `missing` (Bool, true) when the key is absent, and an error envelope with code 2 (ERR_BAD_INPUT) when the record is not a map or the field has the wrong type. GetStr truncates at a UTF-8 code-point boundary at or before 64 bytes (the component’s declared cap, shared-suite-pinned), so the encoded form never exceeds the Str limit.
 * SetField replaces or adds the key and emits the updated record. An empty key or non-scalar-key record is an error (code 2). A record whose encoded form exceeds 512 bytes is an error with code 4 (ERR_LIMIT). The emitted record is the decoded map per §1. The 512-byte check still guarantees wire parity with the MicroFlo variant.
 * PackList emits the accumulated array when a `flush` fires or when the latched `maxItems` is reached, then clears its state. A flush on an empty accumulator emits an empty array. `maxItems` outside 1..255 is an error (code 2). Items that are not MsgPack maps are an error (code 2).
4. ROM Boundary & Formatting (mailbox/*, format/*)
mailbox/* components are the graph-side face of the ROM-boundary spool directories (utility.md §7.6). mailbox/Watch drains plaintext <seq>.msg job files from a spool/out/ route and emits them as validated MsgPack maps. mailbox/Publish serializes a MsgPack map back into a plaintext <seq>.msg response in spool/in/ (key: value headers, flat body, --end-- terminator, 2048 B max, 32 pending files max). The port inport carries the route name as advertised in spool/ctl (for example mail/imap). MsgPack records exist only inside graphs. The ROM only ever sees the plaintext format.
mailbox/Watch
 * (latch): port (Str), schema (Str)
 * (trigger): poll (Bang)
 * out: record (Bytes, a validated MsgPack map of .msg headers + body), empty (Bool true when the route has no pending files), error (Bytes)
mailbox/Publish
 * (latch): port (Str), schema (Str), retain (Bool, def false)
 * (trigger): record (Bytes, a MsgPack map matching ROM-facing flat subset)
 * out: sent (Str, the 8-digit sequence ID), error (Bytes)

Spool operational conventions for mailbox/*, normative for both variants:
 * **Delivery semantics:** the spool is store-and-forward and best-effort. Drains fire when link thresholds and schedules allow (immediately, or hours/days later at an internet hour or HF window), the remote party may be absent, and any job may fail into an error envelope or tombstone. `mailbox/Publish`'s `sent` means durably queued, not delivered. No graph may assume immediacy. Software using direct transports (`app.md` §7.3) handles its own timing and failures.
 * Routes are subdirectories: jobs drain from `spool/out/<route>/<seq>.msg`, responses land in `spool/in/<route>/<seq>.msg`, with `<route>` the name advertised in `spool/ctl`.
 * Sequence counters are per-route and per-direction, stored in a host-managed dotfile `spool/<out|in>/<route>/.seq` (not visible to the ROM's directory reads). Ids are eight-digit zero-padded and monotonic, starting at 00000001 and wrapping after 99999999.
 * mailbox/Watch drains exactly one file per `poll`: the lexicographically lowest `<seq>.msg` in the route directory. A file failing validation (over 2048 bytes, not UTF-8, missing `--end--`, or a body line that is not `key: value`, single-space continuation, or `key:<TAB>cell<TAB>...`) is deleted and reported on `error` with code 5 (ERR_PARSE), so it cannot loop the route. A drained job whose `schema` header differs from the latched `schema` is deleted and reported with code 2. A route with no pending files emits `empty` (Bool, true).
 * The emitted `record` is one MsgPack map `{seq: <8-digit id>, ...headers, ...body}` where body scalars are strings and tab-delimited rows are arrays of string arrays.
 * mailbox/Publish refuses a route already holding 32 or more pending `.msg` files (code 4, ERR_LIMIT) and never writes a partial file on error. Serialization: header lines for `id`, `schema`, `account`, `in-reply-to`, `ref` (plus `retain: 1` when the retain latch is true), one blank line, flat body (scalars as `key: value`, embedded newlines folded to single-space continuation lines, string arrays and arrays of string arrays as `key:<TAB>cell<TAB>...` rows), final `--end--` line, total under 2048 bytes. Values unrepresentable in the flat subset (nested maps, tabs in scalar values) are an error (code 2). The latched `schema` fills a record that lacks a `schema` header.
mailbox/ReadBlob & mailbox/WriteBlob
 * mailbox/ReadBlob: (trigger) ref (Str), emits chunk (Bytes, max 1024 B), done (Str), error (Bytes). Blobs live under `blobs/<ref>` in the working root. Refs are relative paths without `..` traversal. A missing blob is an error with code 3. A `ref` with `..` is an error with code 2.
 * mailbox/WriteBlob: (latch) ref (Str) with (trigger) chunk (Bytes, empty Bytes closes & commits), emits ref (Str), error (Bytes). The ref latch names the blob. Chunks accumulate, and the blob commits atomically on the empty-chunk close. Raw binary chunks only (a non-Bytes chunk is an error with code 2).

Blob conventions, normative for both variants: blobs are opaque binary payloads too large for the 512-byte wire packet. They travel by reference through graphs (for example over Reticulum Resources) and reach the ROM only as files under `blobs/`. ReadBlob streams one ≤1024-byte chunk at a time and closes with `done` carrying the ref. WriteBlob holds chunks in bounded memory until the empty close. One blob stream runs per component instance. A new `ref` implicitly resets the stream.
format/Record & format/Table
 * format/Record: (latch) schema (Str) with (trigger) raw (Bytes), emits formatted (Bytes), error (Bytes). Applies SI prefixes, 3-sig-digit precision, -- missing/stale substitution, age cues, and ASCII sanitization.
 * format/Table: (latch) schema (Str), offset (Int, def 0), count (Int, def 10) with (trigger) rows (Bytes MsgPack array), emits snapshot (Bytes MsgPack map with tab-separated row strings), error (Bytes).

Display formatting conventions, normative for both variants: the schema Str is a 64-byte field list `key|key:type|...` with types `s` (string, ASCII-sanitized: control characters dropped, tab folded to space, non-ASCII `?`), `i` (plain decimal), `si` (3 significant digits, `.` decimal, SI prefixes k/M/G), and `t` (unix seconds rendered as an age cue (`now`, `N min`, `N h`, `N d`) against the latched `now` (Int), where with `now` at 0, age cues render `--`). Fields missing from the record render `--`, record fields outside the schema are dropped, an unparseable schema or a non-map record or a non-map row is an error with code 2, and a formatted record over 512 bytes (Record) or snapshot over 2048 bytes (Table, the mailbox boundary) is an error with code 4. The Record output is a MsgPack map of schema keys to display strings. The Table snapshot is `{rows: [tab-separated strings], offset, total}`.
5. Reticulum Verb Components (rns/*)
Every component is a single-purpose action verb operating on bounded C++ slots (4 links, 2 resources) and cooperative poll triggers.
| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| rns/LoadIdentity | keyPath (Str) | load (Bang) | hash (Str), backedUp (Bool), error (Bytes) | Loads or generates X25519+Ed25519 host identity in protected keystore. |
| rns/BackupIdentity | keyPath (Str), mode (Int: 0=enc, 1=raw), passphrase (Str) | exportPath (Str) | done (Bool), error (Bytes) | Exports PBKDF2+AES-GCM or raw 64-byte key outside exchange root and marks backed up. |
| rns/Announce | aspect (Str, def "fbp.runtime"), nodeName (Str), interval (Int, sec) | trigger (Bang), tick (Int) | announced (Int unix sec), error (Bytes) | Emits Reticulum announce on trigger or jittered interval. On stamp-enforcing stacks the announce is deferred until the destination's proof-of-reach stamp is mined, and `announced` fires only when the stamped announce hits the wire (not when requested). |
| rns/ListenAnnounces | pinned (Bytes MsgPack array of [hash, alias]) | poll (Bang) | peers (Bytes MsgPack array), heard (Str hash), error (Bytes) | Drains inbound fbp.runtime announces, sorts pinned first, tags UNVERIFIED. |
| rns/RequestPath | cooldownSec (Int, def 30), destination (Str) | probe (Bang), poll (Bang) | hops (Int), resolved (Str hash), layer (Int: 2=HEARD, 3=PATH), error (Bytes) | Checks has_path. Broadcasts request_path if missing (rate-limited) and emits resolved once known. |
| rns/DialLink | destination (Str), close (Bang) | open (Bang), poll (Bang) | link (Int slot 1..4), peerHash (Str), caps (Bytes), layer (Int: 0..5), error (Bytes) | Opens outbound encrypted link, runs identify(), and exchanges 0x02 capabilities. |
| rns/AcceptLink | closeSlot (Int) | poll (Bang) | link (Int slot 1..4), peerHash (Str), caps (Bytes), error (Bytes) | Accepts inbound identified links into slot 1..4. |
| rns/SendPacket | link (Int) | data (Bytes, max 431 B) | delivered (Int slot), error (Bytes) | Sends bounded datagram over active link slot and emits delivered on proof. |
| rns/ReceivePacket | none | poll (Bang) | link (Int), peerHash (Str), data (Bytes), error (Bytes) | Drains inbound link packets from [MicroReticulum](https://github.com/attermann/microreticulum)/reticulum-js ring buffer. |
| rns/SendResource | link (Int) | ref (Str blob name) | sentBytes (Int), totalBytes (Int), done (Str ref), error (Bytes) | Streams blobs/<ref> over link as a Reticulum Resource. |
| rns/ReceiveResource | none | poll (Bang) | link (Int), peerHash (Str), ref (Str blob name), error (Bytes) | Writes completed inbound Reticulum Resource into blobs/<ref>. |
| rns/ScheduleRadio | listenLoRa (Bool, def true) | demand (Int: 0..3, the RRCP grade scale 0/A/G/W) | mode (Int: 0=off, 1=listen, 2=active), error (Bytes) | Maps RRCP bearer demand + LoRa listening policy (A34) to radio mode. |
| rns/SetRadioPower | none | mode (Int: 0=off, 1=listen, 2=active) | actual (Int), error (Bytes) | Applies hardware power state to radio transceiver. |
Connectivity layer enum (Int): 0=OFFLINE, 1=GATEWAY, 2=HEARD, 3=PATH, 4=LINK, 5=DENIED.

RNS verb conventions, normative for both variants:

- **Destination vs identity hashes**: `rns/ListenAnnounces` reports the peer's *destination* hash (the hash on the wire, what `rns/RequestPath` and `rns/DialLink` consume). `peerHash` outports carry the peer's *identity* hash (known after link identify, and on the dial side once the destination resolves). Both are 32-hex. Never mix them.
- **Shared host destination**: rns/Announce and rns/AcceptLink operate on one host IN destination per aspect (`volvelle.<aspect>`). The first component to need it creates and registers it, and the rest reuse the memo.
- **Proof-of-reach stamps (RNS 1.6.2)**: stamp-enforcing stacks (MicroReticulum, reticulum-js 0.11+) withhold every announce until the destination's proof-of-work stamp is mined (minutes, up to ~10 on a fresh T-Deck Max flash, then persisted and reused), stamp path requests, and defer link-request key generation until a stamped key is mined. So `announced`, `resolved`, and a fresh `rns/DialLink` `open` can all lag their trigger by minutes with no `error`. Graphs must treat these as pending, not failed. Retry loops on `resolved`/`open` timeouts are harmful (they re-broadcast and re-mine against a moving target), and RRCP drains waiting on a link simply stay queued until the stamp window closes (`launcher.md` §2.2).
- **Link slots**: the slot table (1..4) is host-wide state, shared by DialLink/AcceptLink/SendPacket/ReceivePacket regardless of which component established the link. A link's `close` frees its slot.
- **Caps handshake (§7.13)**: after establishment both sides send one link DATA packet (context NONE) whose payload starts with the `0x02` marker. The remainder is the capability body (v1: a `0x01` version byte). Caps packets never surface on `rns/ReceivePacket`, as they settle into the slot's `caps` outport. The accept side answers after the initiator's identify packet, so the responder's caps never outrun the initiator's link registration.
- **Delivery proof**: rns/SendPacket resolves `delivered` only on the link's proof of the exact packet it sent (bounded wait. Timeout is an error).
6. RRCP Spool, Sync, Host-Link, Dacar & Factotum (rrcp/*, fbp/*, dacar/*, factotum/*)
| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| rrcp/Enqueue | spoolDir (Str), grade (Int: 0..3, the RRCP standard grades 0/A/G/W: Flash, Priority, Normal, Bulk), ttl (Int sec) | item (Bytes MsgPack map) | id (Str), state (Bytes outbox-item), error (Bytes) | Persists outbound item/manifest/delta to durable spool and emits queued state. |
| rrcp/Drain | spoolDir (Str), minBytes (Int), maxAge (Int), availGrade (Int: 0..3, the link's RRCP max_grade on the 0/A/G/W scale), link (Int) | tick (Int), flush (Bang), custodyIn (Bytes) | demand (Int), dest (Str), packetOut (Bytes), resourceOut (Str), state (Bytes), error (Bytes) | Evaluates batch thresholds and signals demand. Transmits bundles (a failed transfer restarts at the envelope level, and RNS Resources retransmit internally, RRCP `SPEC.md` §4.1). Processes custody ACKs. |
| rrcp/Receive | spoolDir (Str) | packetIn (Bytes), resourceIn (Str) | reply (Bytes), delivered (Bytes), error (Bytes) | Verifies Dacar provenance caveats, records custody, emits compressed ACK/NACK reply and delivered payload. |
| rrcp/ScanTree | root (Str), nodeId (Str) | scan (Bang) | manifest (Bytes RRCP item), pending (Int), error (Bytes) | Streams sorted flat directory index + version vectors and emits a sync-manifest item for rrcp/Enqueue. |
| rrcp/ApplyDelta | root (Str), nodeId (Str) | delivery (Bytes from rrcp/Receive) | enqueue (Bytes), conflict (Bytes), synced (Int), error (Bytes) | Computes missing pulls/deltas or applies incoming file deltas atomically with `.conflict` preservation. |

Folder-sync conventions for rrcp/ScanTree and rrcp/ApplyDelta, normative for both variants (wire formats come from SPEC.md of the [RRCP](https://github.com/bergie/rrcp) repository, implemented by the shared `@reticulum/rrcp` engine):
 * The durable share index persists at `<root>/.rrcp-index` (ndb text). The share name is the root's last path segment. The index is excluded from scans by the default ignore set (`.*`).
 * ScanTree walks the share on `scan`, bumps version vectors for content changes, tombstones vanished files, persists the index, and emits the sync-manifest payload (sorted `path=` ndb lines) on `manifest` with the count of entries this scan changed on `pending`.
 * ApplyDelta dispatches three delivery shapes: `#! rncp-file` / `#! rncp-del` records are applied to the share (`synced` = applied files, `.sync-conflict-*` losers listed on `conflict` as a MsgPack array of paths). A newline-delimited path list is a sync-pull request, answered with the file delta on `enqueue`. `path=` manifest lines are compared against the local index, producing a sync-pull request and/or a push delta on `enqueue` (one job per packet), and incomparable version vectors go on `conflict`.
 * Both components keep the share index durable. It is written back after every scan and delivery.

Spool-verb conventions for rrcp/Enqueue, Drain, and Receive, normative for both variants (wire formats come from [RRCP](https://github.com/bergie/rrcp) `SPEC.md` §2-§5 via the shared engine):

- **Envelope item contract:** the `item` MsgPack map carries `cmd` (required), `dst` (32-hex identity hash), optional `args` and `share` (implied as `args=share=<name>`), and `payload` (raw Bytes). Enqueue stamps the wire headers (`v`, `id`, `grade`, `src`, `created`, `ttl`, `flags=custody,report-deliv`) and the Dacar `cap` (a signed grant for the command's required relation, minted by the host identity over the item's share object).
- **Provisioning pair (out-of-band):** trust never comes from the packet. The receiving spool's `<spoolDir>/state/anchors` file lists trusted owner identity hashes (one per line, and absent means the local identity anchors alone), and `state/cap-salt` carries the owner's namespace salt. Both are provisioned out-of-band (RRCP §9.4: a node with no anchors fails closed, and the initial anchor set never travels unsealed). A job whose cap hashes under a salt the receiver does not hold is `cap-denied`.
- **Drain:** one job per `tick`/`flush` evaluation: the highest-priority eligible job (grade ≤ `availGrade`) emits as `packetOut` when it fits the RNS link MDU (431 B), else as `resourceOut` (the envelope bytes written to `blobs/rrcp/<id>.rrcp` for rns/SendResource). The job moves to `custody/` until the peer's CCS releases it. `demand` is 1 when the queue meets the batch thresholds (`minBytes`, `maxAge`, where no thresholds means any pending job), 0 otherwise.
- **Receive:** ingests the envelope, runs the §5 dispatch pipeline (replay via `seen/`, expiry, Dacar authorization, allowlisted handlers), and emits the delivered record (a MsgPack map `{id, cmd, args, src, payload}`) plus the CCS reply when the job carries custody/report flags. The allowlist covers the §6.2 sync verbs (`sync-manifest`, `sync-delta`, `sync-pull`) as pass-through: the graph's sync logic (rrcp/ApplyDelta) owns the actual processing. `cmd=lxm` (RRCP §9) is unsealed by the handler and surfaces the plaintext on the delivered record. The `payload` carries the unsealed content plus its `title` and `source` hash (RRCP §9.1, the receipt fields) for dacar/SyncDelta to apply to the store via verify-on-ingest. Where the dispatcher runs an integrated Dacar policy (the embedded tier), it merges the same operations, idempotent by HLC. Spec amendment: `senderHash` (Str, 32-hex, latched from rns/ReceivePacket's peerHash) carries the link-attested sender. Per RRCP §4.1, an unattested `src` claim never authorizes a link-delivered job.
- **CCS vocabulary:** the compressed custody signal is a `cmd=rrcp-ccs` grade-`0` administrative record (RRCP `SPEC.md` §4.2) whose payload lines carry `accepted=<job-id>[,<job-id>...]` and `rejected=<job-id>:<reason>[,<job-id>:<reason>...]`, with one record per sender destination. The sender's Drain releases custody on accepted ids and on terminal rejections, and requeues anything else on the §4.2 retry clock.
- **Duplicates settle silently:** a replayed envelope is caught by `seen/`. No re-delivery, no error packet.
- **Retention classes ride in `args`:** periodic external content (RRCP Content Sync profile, [`profiles/content-sync.md`](https://github.com/bergie/rrcp), with classes in RRCP `SPEC.md` §2.3 and profile §2) carries the class keys (`class=`, `key=`, `rev=`, `expires=`, `cursor=`) as profile-defined `args`. `rrcp/Enqueue` stamps them, and `rrcp/Receive`'s handlers validate them. Graphs apply `replace` revisions latest-only, prune `ttl` events past `expires_at`, and track `append` cursors. They never re-sync history a class already bounds.
- **Fetch jobs are requests:** a `cmd=content-fetch` (or the ROM-facing `spool/out/fetch/<seq>.msg` job that wraps one) is an *enqueue* of intent. The fulfilling gateway performs the HTTP on its own schedule through its `/sys/spool/content/` store and syncs results back through ordinary `content-sync` delivery. No ROM-facing component ever performs, awaits, or reports a live internet fetch. The only immediacy in the component set is the §7.3 Console transport (`app.md` §7.3).
### 6.1 Host-link, Dacar & Factotum components (fbp/*, dacar/*, factotum/*)

| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| fbp/BridgeHost | sigHash (Str), link (Int) | packetIn (Bytes), resourceIn (Str), command (Bytes) | packetOut (Bytes), resourceOut (Str), event (Bytes), layer (Int), error (Bytes) | Bridges companion graph exported ports over rns/* (utility.md §7.13) with sig_hash check and retained state replay. |
| dacar/Authorize | utilityId (Str), storePath (Str) | request (Bytes), grant (Bytes) | allowed (Bytes), denied (Bytes error) | Evaluates ROM provenance intersection or peer [Dacar](https://github.com/bergie/dacar) grant + monotonic HLC clock (utility.md §10, Dacar access control). |
| dacar/SyncDelta | utilityId (Str), storePath (Str) | outbound (Bang), inbound (Bytes from factotum/Unseal) | job (Bytes for rrcp/Enqueue), merged (Int), error (Bytes) | Encodes the Dacar store's pending outbox deltas as `cmd=lxm` paper jobs (RRCP §9) and applies inbound unsealed `dacar/sync/delta` / `dacar/sync/batch` payloads to the store via verify-on-ingest. |
| factotum/Sign | user (Str), scope (Str) | digest (Bytes, 32 B SHA-256) | sig (Bytes, 64 B), error (Bytes) | Signs a SHA-256 digest with the user's Ed25519 key via the host Factotum engine in memory (D20, A41). Private keys never leave the keystore. |
| factotum/Verify | pub (Str, 64-hex) | signed (Bytes, the 64 B signature + 32 B digest) | valid (Bool), error (Bytes) | Verifies an Ed25519 signature against a public key. |
| factotum/Seal | dest (Str, 32-hex), user (Str) | payload (Bytes) | sealed (Bytes), error (Bytes) | Seals a canonical LXMF payload into a single-use paper message (ephemeral X25519 + HKDF, Ed25519-signed) addressed to dest. |
| factotum/Unseal | user (Str) | packet (Bytes) | payload (Bytes), src (Str, 32-hex), error (Bytes) | Unseals an lxm:// URI or raw paper packet, emitting the decrypted payload and verified source hash. |
| factotum/Attenuate | cap (Bytes), scope (Str), expires (Int), audience (Str) | attenuate (Bang) | token (Bytes), error (Bytes) | Derives a narrower Dacar capability token from the launcher-bound capability (proto=dacar role=attenuate). |

factotum/* components call the host Factotum engine in memory over typed ports (D20, A41). Dacar chain verification stays with dacar/Authorize. kosync is deferred pending a native kosync-over-Reticulum design ([proposals.md](proposals.md) P3). The byte lengths in these signatures (32 B digest, 64 B signature, 64-hex public keys) are pinned by the proto registry (`factotum-like.md` §4). Post-quantum or hybrid suites arrive as new registered protos with their own components. These audited contracts never silently change meaning.

dacar/Authorize conventions, normative for both variants:

- **Store artifact:** one Dacar node per `storePath` under the working root, a host-versioned JSON artifact (privacy salt, root trust anchors, the CRDT state snapshot, the persisted HLC clock). Never a ROM-visible format (utility.md §10: the backup/keystore blob is a host concern).
- **Root Trust Anchor:** a fresh store anchors on the host RNS identity (utility.md §10: the host identity is `admin` on `<utility-id>:*`). The store keeps its anchors across boots. The HLC clock persists so grants never move backwards.
- **Namespace:** requests and grants are evaluated in the `<utilityId>:<object>` namespace, so grants minted for one utility never authorize another.
- **Grants:** `grant` carries a Dacar §5.3 signed operation payload. It is verified against the issuer's public key (the host identity itself, or an RNS-learned identity) before ingest, and the store persists after every accepted grant. Verification failures are `denied` envelopes, never silent drops.
- **Grantee:** `request.grantee` is a 32-hex identity hash or the string `user` (the host identity). Anything else is an error with code 2.
- **Grant sync (dacar/SyncDelta, RRCP §9):** outbound, one `cmd=lxm` job per outbox delta, a sealed paper message per Dacar §5.3 Delta (one delta per message, Dacar §11.2), sealed by factotum/Seal wired between SyncDelta and rrcp/Enqueue. Grade follows RRCP §9.3 (revocation `0`, bootstrap `A`, grants `G`), and envelope `ttl` is at least the store's Dacar intake horizon `H`. Inbound, only the `dacar/sync/delta` and `dacar/sync/batch` titles are accepted. Every array element is verified and applied individually, with failures emitted on `error` and never silent drops. The store artifact never crosses the spool. Only self-describing, idempotent operations do.

factotum/* conventions, normative for both variants:

- **One host engine, two frontends** (D20, A41): the components call the host Factotum engine in memory over `env.factotum`. The ROM's synthetic `factotum/` VFS wraps the same engine's session API. Proto names are the algorithm IDs of the registry (`factotum-like.md` §4). Components request `ed25519` / `dacar` / `lxmf-paper` by name and never see key material or parameter details.
- **Canonical payload form:** the bytes crossing factotum/Seal and factotum/Unseal are exactly LXMF's canonical msgpack payload (the 4-element `[timestamp, title, content, fields]` array), with no side metadata.
- **Seal resolution:** `dest` is the 32-hex *destination* hash of the recipient's `lxmf.delivery`, resolved through the RNS known-destinations store, so the recipient must have announced. An unknown destination is an error, not a silent queue.
- **Unseal verification:** the `src` outport carries the verified source hash. `sig=valid` requires the sender's key to be known to the host, and `unknown` is reported honestly (the packet still decrypts. Authenticity is a separate fact, `factotum-like.md` §4.3).
- **Attenuation (v1 deviation):** the token is a signed Dacar GRANT operation for the audience over the narrowed scope, issued by the host identity. Dacar's LWW tuples carry no expiry, so `expires` is advisory until Dacar grows TTL semantics (recorded in the work doc).
7. Persistence & Clock (storage/*, clock/*)
| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| storage/ReadKV | ns (Str) | key (Str) | value (Bytes), missing (Bool true), error (Bytes) | Reads durable key-value entry from NVS/flash (T-Deck), file (Node), or IndexedDB (browser). |
| storage/WriteKV | ns (Str), key (Str) | value (Bytes) | written (Str key), error (Bytes) | Atomically writes durable key-value entry. |
| storage/DeleteKV | ns (Str) | key (Str) | deleted (Str key), error (Bytes) | Removes key from durable store. |
| clock/ReadTime | none | trigger (Bang) | unix (Int sec), isoUtc (Str), local (Str), error (Bytes) | Emits monotonic wall time (YYYY-MM-DD HH:MM / Z). Fails with CLOCK_UNSET if RTC/NTP is invalid. |
| clock/Tick | intervalMs (Int) | enable (Bool, def true) | tick (Int unix sec) | Cooperative timer firing tick every intervalMs when enable == true. Bang trigger inports consume it regardless of payload. |

Component semantics for storage/* and clock/*, normative for both variants:
 * storage/* entries live under `.kv/<ns>/<key>` in the working root (files on file-backed hosts, NVS keys on device). A value is stored MsgPack-encoded so any wire-safe type round-trips, and it is delivered as the decoded value per §1 on NoFlo. Namespace and key must be plain path segments (non-empty, no `/`, no leading dot). Violations are error envelopes with code 2 (ERR_BAD_INPUT), as is a stored value that no longer decodes. ReadKV emits `missing` (Bool, true) for absent keys. DeleteKV reports success for absent keys too, since the end state is what matters.
 * clock/ReadTime error code 7 is CLOCK_UNSET. `local` is local ship time with no zone specifier, and `isoUtc` is `YYYY-MM-DDTHH:MM:SSZ`.
 * clock/Tick only runs while an `enable` packet has arrived and is true (IIP at network start on MicroFlo, IIP or component wire on NoFlo). It is a generator component and releases its timer at network shutdown.

8. Concrete Graph Pattern: Conditional Low-Battery / High-Backlog Flush
Showing how math/Compare, flow/Gate, and rns/RequestPath compose without custom components:
[mailbox/Watch: "mail/imap"] ──▶ record ──▶ [rrcp/Drain] custodyIn
[rrcp/Drain] ──▶ demand ──▶ [math/Compare (threshold=1)] ──▶ below ──▶ [flow/Gate] open
     │                                                                          ▲
     └──▶ dest ─────────────────────────────────────────────────────────────────┘
           │
           ▼ (when Gate is open)
   [rns/RequestPath] ──▶ resolved ──▶ [rns/DialLink] ──▶ link ──▶ [rrcp/Drain]

If demand < 1 (that is, a grade 0 immediate bundle queued), flow/Gate opens, passes dest to rns/RequestPath, dials rns/DialLink once resolved fires, and feeds the active link slot back into rrcp/Drain. A ROM-queued send-now job drained from spool/out/ enters the rrcp pipeline as the drained record itself (Watch `record` ──▶ Drain `custodyIn`). The graph observes its effect through the demand comparison, not through a separate trigger edge. Under the port-type rules (§1), a payload-less pulse is not a routable fact.
9. Proposed components: streaming codec, document, text & image verbs, `proposals.md` P1

The `codec/*`, `xml/*`, `data/*`, `doc/*`, `text/*`, and `image/*` verbs (ZIP parsing and Inflate, streaming XML, HTML-to-text, ASCII folding, JPEG/PNG decode, dithered thumbnails) are **proposed, not part of the 100K audited set**, see [proposals.md](proposals.md) P1. A utility graph needing those verbs today records a Deviation (`utility.md` §7.3). The components in §2-§7 above are the whole contract.

10. Conformance: fbp-spec suites shared across variants
Every component in the audited set ships a declarative [fbp-spec](https://github.com/flowbased/fbp-spec) suite, and the suites are the shared conformance contract. The same suite files run against the NoFlo variant (a small vendored runner driving components directly) and against the MicroFlo variant (through microflo-runtime's fbp-spec runner, or a shim with the same input and expectation semantics). Suite files use the classic fbp-spec YAML schema. The committed form is JSON, which is a valid YAML subset, so no YAML parser is required on any side. One suite exists per component, named after the component id, with the suite-level `component` field set and per-case `name`, `inputs`, and `expect`.

Case conventions, normative for suite authors and both runners:
 * Baseline is the classic fbp-spec expression vocabulary as implemented by the released 0.8.0 runner and `@noflo/fbp-spec-runner` (noflo work document #56). `equals` asserts deep equality of the single packet received on the port, and an array-valued input or expectation is one packet whose payload is that array. The platform extensions below (`envelope`, silence, the pair-list input form) are declared additions that collide with nothing in the baseline.
 * Inputs are posted in key order for the object form (latch/config ports before trigger ports, since data on a firing port triggers the component immediately), or as an ordered pair list of two-element arrays when packets must interleave across ports (JSON cannot express duplicate keys, and a pair list is not valid classic fbp-spec input, so the forms cannot be confused). Between packets the runner waits for the component to settle, so every packet sees deterministic single-activation semantics. Bang is `null` on the input side (trigger packets), and Int is a JSON number. Expectations never see `null`: no outport emits a Bang (§1), so expected packets are always typed facts.
 * Expectation expressions per outport: `equals` means the single received packet deep-equals the given value. `[]` means the port receives no data packets during the step. `envelope` means the single received packet is the standard error envelope, asserting the code (and optionally the source) but deliberately not the message wording, which may differ between variants.
 * Deprecated dialect deviations, pending suite rewrite (noflo work document #56): array-valued object-form inputs currently post one packet per element, and array-valued `equals` currently asserts a packet sequence. Both collide with the classic baseline, where an array is one packet. Input sequences move to the pair-list form, and multi-packet expectations await a distinctly named operator in the shared runner vocabulary (noflo work document #20, gap 2). The committed vendored runner (`platform/web/noflo/test/fbp-spec.mjs`) still implements the deprecated forms until the suites are rewritten. `subset` is dropped from the vocabulary as unused.
 * Suites exercise only variant-independent behaviour: no bracket/group structure, no packet scopes, no backpressure timing, no runtime-only semantics. Each case instantiates a fresh component. Environment-bound components (mailbox/*, rns/*) are additionally covered by runner-specific tests with fixture filesystems, keeping the shared suites filesystem-free.

11. Catalog Summary
Every component in this catalog uses:
 * Action-verb naming (LoadIdentity, RequestPath, DialLink, SendPacket, ScanTree, ApplyDelta).
 * Exact MicroFlo C++ primitive types (Bang, Bool, Int, Str, Bytes) with explicit (latch) vs. (trigger) ports.
 * Complete flow-control, boolean, comparison, arithmetic, and MsgPack field primitives so any utility graph can be assembled strictly from this audited set (A19).
 * Conformance via shared fbp-spec suites (§10): the same suite files pin component behavior identically on the NoFlo and MicroFlo variants, so the same graph JSON with the same component signatures runs unchanged on browser hosts and on the T-Deck Max.
