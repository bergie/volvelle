Platform Component Set & RRCP Spool Specification (v0.1)
=============
SPDX-License-Identifier: CC0-1.0
1. Runtime Parity & Type Model (MicroFlo & NoFlo 2.x)
 * MicroFlo-Compatible Port Types: Every port uses one of six wire-safe types representable identically in MicroFlo's C++ Packet union and NoFlo 2.x MsgPack streams:
   * Bang: stateless pulse/trigger (void).
   * Bool: true or false.
   * Int: signed 32-bit integer (-2147483648 to 2147483647).
   * Byte: unsigned 8-bit integer / enum (0..255).
   * Str: bounded UTF-8 string (max 64 bytes in static C++ slot; used for keys, hashes, labels, paths).
   * Bytes: length-delimited binary slice (max 512 bytes on wire, 2048 bytes at mailbox boundary) carrying MsgPack-encoded maps/arrays or raw binary data.
 * Firing Semantics (latch vs. trigger):
   * (latch) inport: Stores the incoming value in component state without producing output. Initial Information Packets (IIPs) target (latch) ports at network start.
   * (trigger) inport: Executes the component's single action using its latched inputs and emits output.
 * Standard Error Envelope (platform/error): Every error outport emits a Bytes packet containing a 3-element MsgPack array [uint8 code, str source, str message] (max 96 bytes).
 * Network Limits on MicroFlo: Configure MICROFLO_MAX_NODES = 64, MICROFLO_MAX_EDGES = 128, MICROFLO_MAX_MESSAGES = 128. All I/O source components expose a poll (Bang) trigger driven by the main loop or clock/Tick so packet dispatch stays 100% cooperative inside Network::runTick().
2. Flow Control, Logic & Comparison (flow/*, logic/*, math/*)
Gives graphs full branching, gating, debouncing, and threshold logic without custom code or mode flags.
Routing & Gating (flow/*)
| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| flow/Gate | open (Bool, def false) | in (any) | out (any) | Forwards in to out only when open == true; drops otherwise. |
| flow/Switch | select (Bool, def false) | in (any) | trueOut (any), falseOut (any) | If/else router: sends in to trueOut when select == true, else falseOut. |
| flow/Demux | index (Byte, def 0) | in (any) | out0..out3 (any) | Routes in to out<index> (0..3); drops if index > 3. |
| flow/Merge | — | in0..in3 (any) | out (any) | Deterministic fan-in of up to 4 wires onto out. |
| flow/Split | — | in (any) | out0..out3 (any) | Clones in sequentially to all connected out0..3 ports. |
| flow/Latch | value (any) | release (Bang) | out (any) | Holds the latest value and emits it whenever release fires. |
| flow/Once | reset (Bang) | in (any) | out (any) | Emits the first in packet after start or reset, then blocks subsequent packets. |
| flow/DropRepeat | reset (Bang) | in (Bool|Int|Byte|Str) | out (same) | Emits in only when its value differs from the last emitted value. |
| flow/ToBang | — | in (any) | out (Bang) | Converts any arriving packet into a Bang pulse. |
| flow/Const | value (Bool|Int|Byte|Str) | trigger (Bang) | out (same) | Emits latched value whenever trigger fires. |
Boolean Logic (logic/*)
| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| logic/Not | — | in (Bool) | out (Bool) | Boolean inversion (!in). |
| logic/And | b (Bool, def false) | a (Bool) | out (Bool) | Emits a && b when a triggers (also re-evaluates if b changes after a has fired once). |
| logic/Or | b (Bool, def false) | a (Bool) | out (Bool) | Emits `a |
| logic/Xor | b (Bool, def false) | a (Bool) | out (Bool) | Emits a != b when a triggers. |
Comparison & Thresholds (math/*)
All comparisons operate on signed Int (32-bit).
| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| math/Compare | threshold (Int, def 0) | value (Int) | below (Bool), equal (Bool), above (Bool) | Emits value < threshold on below, value == threshold on equal, value > threshold on above. |
| math/InRange | min (Int), max (Int) | value (Int) | inside (Bool), outside (Bool) | Inclusive bounds check (min <= value && value <= max). |
| math/StrEqual | expected (Str) | value (Str) | match (Bool), yes (Bang), no (Bang) | Exact string equality check (useful for routing command names or status labels). |
| math/Add | b (Int, def 0) | a (Int) | out (Int) | Saturating 32-bit a + b (for offsets, counters, pagination). |
| math/Sub | b (Int, def 0) | a (Int) | out (Int) | Saturating 32-bit a - b. |
| math/Clamp | min (Int), max (Int) | value (Int) | out (Int) | Clamps value into [min, max]. |
| math/Count | reset (Bang), step (Int, def 1) | inc (Bang) | count (Int) | Increments counter by step on inc, resets to 0 on reset. |
3. MsgPack Record Codecs (msg/*)
Because structured records travel across MicroFlo wires as framed Bytes (MsgPack maps), graphs need pure, bounded-memory codecs to inspect fields or assemble records without custom JS/C++ components.
| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| msg/GetInt | key (Str) | record (Bytes) | value (Int), missing (Bang), error (Bytes) | Extracts signed integer field key from MsgPack map. |
| msg/GetStr | key (Str) | record (Bytes) | value (Str), missing (Bang), error (Bytes) | Extracts UTF-8 string field key (truncated safely to 64 B if longer). |
| msg/GetBool | key (Str) | record (Bytes) | value (Bool), missing (Bang), error (Bytes) | Extracts boolean field key. |
| msg/GetBytes | key (Str) | record (Bytes) | value (Bytes), missing (Bang), error (Bytes) | Extracts binary field key. |
| msg/SetField | record (Bytes, def {}), key (Str) | value (Bool|Int|Byte|Str|Bytes) | record (Bytes), error (Bytes) | Sets or replaces key in record and emits updated MsgPack map (max 512 B). |
| msg/PackList | maxItems (Byte, def 16), flush (Bang) | item (Bytes) | list (Bytes), error (Bytes) | Accumulates up to maxItems MsgPack records into a MsgPack array and emits on flush or full. |
4. ROM Boundary & Formatting (mailbox/*, format/*)
mailbox/Watch
 * (latch): port (Str), schema (Str)
 * (trigger): poll (Bang)
 * out: record (Bytes — validated MsgPack map of .msg headers + body), empty (Bang), error (Bytes)
mailbox/Publish
 * (latch): port (Str), schema (Str), retain (Bool, def false)
 * (trigger): record (Bytes — MsgPack map matching ROM-facing flat subset)
 * out: sent (Str — 8-digit sequence ID), error (Bytes)
mailbox/ReadBlob & mailbox/WriteBlob
 * mailbox/ReadBlob: (trigger) ref (Str) → chunk (Bytes, max 1024 B), done (Str), error (Bytes).
 * mailbox/WriteBlob: (trigger) chunk (Bytes, empty Bytes closes & commits) → ref (Str), error (Bytes).
format/Record & format/Table
 * format/Record: (latch) schema (Str) | (trigger) raw (Bytes) → formatted (Bytes), error (Bytes). Applies SI prefixes, 3-sig-digit precision, -- missing/stale substitution, age cues, and ASCII sanitization.
 * format/Table: (latch) schema (Str), offset (Int, def 0), count (Byte, def 10) | (trigger) rows (Bytes MsgPack array) → snapshot (Bytes MsgPack map with tab-separated row strings), error (Bytes).
5. Reticulum Verb Components (rns/*)
Every component is a single-purpose action verb operating on bounded C++ slots (4 links, 2 resources) and cooperative poll triggers.
| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| rns/LoadIdentity | keyPath (Str) | load (Bang) | hash (Str), backedUp (Bool), error (Bytes) | Loads or generates X25519+Ed25519 host identity in protected keystore. |
| rns/BackupIdentity | keyPath (Str), mode (Byte: 0=enc, 1=raw), passphrase (Str) | exportPath (Str) | done (Bool), error (Bytes) | Exports PBKDF2+AES-GCM or raw 64-byte key outside exchange root and marks backed up. |
| rns/Announce | aspect (Str, def "fbp.runtime"), nodeName (Str), interval (Int, sec) | trigger (Bang), tick (Int) | announced (Int unix sec), error (Bytes) | Emits Reticulum announce on trigger or jittered interval. |
| rns/ListenAnnounces | pinned (Bytes MsgPack array of [hash, alias]) | poll (Bang) | peers (Bytes MsgPack array), heard (Str hash), error (Bytes) | Drains inbound fbp.runtime announces, sorts pinned first, tags UNVERIFIED. |
| rns/RequestPath | cooldownSec (Int, def 30), destination (Str) | probe (Bang), poll (Bang) | hops (Byte), resolved (Str hash), layer (Byte: 2=HEARD, 3=PATH), error (Bytes) | Checks has_path; broadcasts request_path if missing (rate-limited) and emits resolved once known. |
| rns/DialLink | destination (Str), close (Bang) | open (Bang), poll (Bang) | link (Byte slot 1..4), peerHash (Str), caps (Bytes), layer (Byte: 0..5), error (Bytes) | Opens outbound encrypted link, runs identify(), exchanges 0x02 capabilities. |
| rns/AcceptLink | closeSlot (Byte) | poll (Bang) | link (Byte slot 1..4), peerHash (Str), caps (Bytes), error (Bytes) | Accepts inbound identified links into slot 1..4. |
| rns/SendPacket | link (Byte) | data (Bytes, max 465 B) | delivered (Byte slot), error (Bytes) | Sends bounded datagram over active link slot and emits delivered on proof. |
| rns/ReceivePacket | — | poll (Bang) | link (Byte), peerHash (Str), data (Bytes), error (Bytes) | Drains inbound link packets from MicroReticulum/reticulum-js ring buffer. |
| rns/SendResource | link (Byte) | ref (Str blob name) | sentBytes (Int), totalBytes (Int), done (Str ref), error (Bytes) | Streams blobs/<ref> over link as a Reticulum Resource. |
| rns/ReceiveResource | — | poll (Bang) | link (Byte), peerHash (Str), ref (Str blob name), error (Bytes) | Writes completed inbound Reticulum Resource into blobs/<ref>. |
| rns/ScheduleRadio | listenLoRa (Bool, def true) | demand (Byte: 0=0, 1=A, 2=G, 3=W) | mode (Byte: 0=off, 1=listen, 2=active), error (Bytes) | Maps RRCP bearer demand + LoRa listening policy (A34) to radio mode. |
| rns/SetRadioPower | — | mode (Byte: 0=off, 1=listen, 2=active) | actual (Byte), error (Bytes) | Applies hardware power state to radio transceiver. |
Connectivity layer enum (Byte): 0=OFFLINE, 1=GATEWAY, 2=HEARD, 3=PATH, 4=LINK, 5=DENIED.
6. RRCP Spool, Sync, Host-Link & Dacar (rrcp/*, fbp/*, dacar/*)
| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| rrcp/Enqueue | spoolDir (Str), grade (Byte: 0..3), ttl (Int sec) | item (Bytes MsgPack map) | id (Str), state (Bytes outbox-item), error (Bytes) | Persists outbound item/manifest/delta to durable spool and emits queued state. |
| rrcp/Drain | spoolDir (Str), minBytes (Int), maxAge (Int), availGrade (Byte), link (Byte) | tick (Int), flush (Bang), custodyIn (Bytes) | demand (Byte), dest (Str), packetOut (Bytes), resourceOut (Str), state (Bytes), error (Bytes) | Evaluates batch thresholds, signals demand, transmits bundles with byte-offset resume, processes custody ACKs. |
| rrcp/Receive | spoolDir (Str) | packetIn (Bytes), resourceIn (Str) | reply (Bytes), delivered (Bytes), error (Bytes) | Verifies Dacar provenance caveats, records custody, emits compressed ACK/NACK reply and delivered payload. |
| rrcp/ScanTree | root (Str), nodeId (Str) | scan (Bang) | manifest (Bytes RRCP item), pending (Int), error (Bytes) | Streams sorted flat directory index + version vectors and emits sync-manifest item for rrcp/Enqueue. |
| rrcp/ApplyDelta | root (Str), nodeId (Str) | delivery (Bytes from rrcp/Receive) | enqueue (Bytes), conflict (Bytes), synced (Int), error (Bytes) | Computes missing pulls/deltas or applies incoming file deltas atomically with .conflict preservation. |
| fbp/BridgeHost | sigHash (Str), link (Byte) | packetIn (Bytes), resourceIn (Str), command (Bytes) | packetOut (Bytes), resourceOut (Str), event (Bytes), layer (Byte), error (Bytes) | Bridges companion graph exported ports over rns/* (§7.13) with sig_hash check and retained state replay. |
| dacar/Authorize | utilityId (Str), storePath (Str) | request (Bytes) | allowed (Bytes), denied (Bytes error) | Evaluates ROM provenance intersection or peer Dacar grant + monotonic HLC clock (§10.4). |
7. Persistence & Clock (storage/*, clock/*)
| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| storage/ReadKV | ns (Str) | key (Str) | value (Bytes), missing (Bang), error (Bytes) | Reads durable key-value entry from NVS/flash (T-Deck), file (Node), or IndexedDB (browser). |
| storage/WriteKV | ns (Str), key (Str) | value (Bytes) | written (Str key), error (Bytes) | Atomically writes durable key-value entry. |
| storage/DeleteKV | ns (Str) | key (Str) | deleted (Str key), error (Bytes) | Removes key from durable store. |
| clock/ReadTime | — | trigger (Bang) | unix (Int sec), isoUtc (Str), local (Str), error (Bytes) | Emits monotonic wall time (YYYY-MM-DD HH:MM / Z); fails with CLOCK_UNSET if RTC/NTP invalid. |
| clock/Tick | intervalMs (Int) | enable (Bool, def true) | tick (Int unix sec), pulse (Bang) | Cooperative timer firing tick and pulse every intervalMs when enable == true. |
8. Concrete Graph Pattern: Conditional Low-Battery / High-Backlog Flush
Showing how math/Compare, logic/Or, flow/Switch, and rns/RequestPath compose without custom components:
[mailbox/Watch: "send-now"] ──▶ record ──▶ [flow/ToBang] ───────────────────┐
                                                                            ▼
[rrcp/Drain] ──▶ demand ──▶ [math/Compare (threshold=1)] ──▶ below ──▶ [logic/Or] ──▶ open ──▶ [flow/Gate]
     │                                                                                          ▲
     └──▶ dest ─────────────────────────────────────────────────────────────────────────────────┘
           │
           ▼ (when Gate is open)
   [rns/RequestPath] ──▶ resolved ──▶ [rns/DialLink] ──▶ link ──▶ [rrcp/Drain]

If demand < 1 (i.e., grade 0 immediate bundle queued) OR the user pressed send-now in the ROM, flow/Gate opens, passes dest to rns/RequestPath, dials rns/DialLink once resolved fires, and feeds the active link slot back into rrcp/Drain.
Ready for Integration
Every component in this catalog uses:
 * Action-verb naming (LoadIdentity, RequestPath, DialLink, SendPacket, ScanTree, ApplyDelta).
 * Exact MicroFlo C++ primitive types (Bang, Bool, Int, Byte, Str, Bytes) with explicit (latch) vs. (trigger) ports.
 * Complete flow-control, boolean, comparison, arithmetic, and MsgPack field primitives so any utility graph can be assembled strictly from this audited set (A19).
