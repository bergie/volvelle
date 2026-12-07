# Volvelle Proposals

* **Status:** Working document, deliberately **not at a Kelvin degree**. Nothing here is normative — no specification depends on it, and nothing here may be built against as a contract. Proposals are numbered (`P#`) so specifications can point at them with a stable id.
* **License:** CC0-1.0
* **Adoption:** a decided proposal moves into its owning specification, and its entry here is deleted. Nothing has been released or battle-tested yet, so adoption edits the specification **in place** while the platform layer keeps its current temperature — Kelvin degrees are provisional until first release (`utility.md`). Once degrees are released and immutable, adoption becomes an ordinary degree drop.

---

## P1 — Streaming codec, document, text & image components (`codec/*`, `xml/*`, `data/*`, `doc/*`, `text/*`, `image/*`)

*Owning specification: `components.md` (platform component set). Status: proposed, unimplemented — not part of the `100K` audited set; a utility graph needing these verbs today records a Deviation (`utility.md` §7.3).*

Motivation: parsing and transcoding container/document/raster formats is the canonical "heavy work" a graph should do, but today the set has no way to express it, pushing bundles into custom components. This proposal generalizes the needs of real bundles (e.g. device-local ePub distillation) into generic, format-level components: nothing here knows about ePub; a zip reader knows zip, an HTML-to-text component knows HTML, and the document-specific orchestration stays in graph JSON (data, not components).

Streaming conventions for this proposal (apply to every `data`/`end` input below):

 * A stream consumer has two trigger inports: `data` (Bytes, up to 512 B per packet) and `end` (Bang) to finalize the stream.
 * Result payloads are emitted as Bytes packets of at most 512 B followed by `done` (Bang) when the stream is fully consumed and checked; `error` on any fault terminates the stream.
 * One component instance processes one stream at a time; sending `data` of a new stream implicitly resets state.

| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| codec/ZipRead | maxEntry (Int, def 1048576) | data (Bytes), end (Bang) | entry (Bytes MsgPack {name, method Int, size Int}), stored (Bytes), deflate (Bytes), entryEnd (Str), done (Bang), error (Bytes) | Parses a ZIP byte stream sequentially via local file headers (incl. data descriptors); emits an `entry` record per member then its raw payload on `stored` (method 0) or `deflate` (method 8), `entryEnd` after each member; rejects encryption markers, method other than 0/8, and members above `maxEntry`. |
| codec/Inflate | — | data (Bytes), end (Bang) | out (Bytes), done (Bang), error (Bytes) | DEFLATE (raw, [RFC 1951](https://www.rfc-editor.org/rfc/rfc1951)) decoder in puff style: no decode tables, no heap, fixed 32 KB sliding window in component state; emits decompressed chunks. |
| xml/Scan | — | data (Bytes), end (Bang) | event (Bytes), done (Bang), error (Bytes) | Streaming XML tokenizer: emits MsgPack event records {type Int: 0 open, 1 close, 2 text, 3 pi, 4 comment; name Str; attrs Bytes MsgPack map; text Str} with the five built-in XML entities and numeric references resolved in `text`; no DOM, no namespace resolution, no validation beyond well-formedness. |
| data/Dict | maxEntries (Int, def 32) | put (Bytes MsgPack [key, value]), get (Str key), clear (Bang) | value (Str), missing (Bang), stored (Bang), count (Int) | Bounded in-memory string dictionary: `put` stores/replaces one entry, `get` emits the value or `missing`; used for manifest id-to-href joins, config keys, contact lookup. |
| data/ListLen | — | list (Bytes MsgPack array) | len (Int), error (Bytes) | Emits the number of entries in a MsgPack array (drives iteration loops together with math/Count and math/Compare). |
| data/ListGet | index (Int, def 0) | list (Bytes MsgPack array) | item (Bytes), missing (Bang), error (Bytes) | Emits the entry at the latched index as a Bytes record; an out-of-range index emits `missing`. Iteration increments the index via math/Add and re-triggers. |
| doc/HtmlText | — | data (Bytes), end (Bang) | text (Bytes), done (Bang), error (Bytes) | Converts semantic HTML/XHTML to plain text with a fixed mapping (not configurable): h1..h6 → `#`..`######` heading lines, p → paragraph blank line, br → newline, blockquote → `> ` prefix, hr → `* * *`, em/i → `<i>..</i>`, strong/b → `<b>..</b>`, tables flattened to rows with `|` separators; drops style/script/head/nav content and all attributes; output UTF-8, one paragraph per line group. |
| text/FoldAscii | — | data (Bytes), end (Bang) | text (Bytes), done (Bang), error (Bytes) | Folds UTF-8 to ASCII for 256-glyph bitmap renderers: Latin letters via built-in transliteration table (e→e, ö→o, ...), typographic punctuation (quotes→straight, dashes, ellipsis), control characters other than newline dropped, anything else → `?`. |
| text/Concat | prefix (Str, def ""), suffix (Str, def "") | in (Str) | out (Str), error (Bytes) | Emits `prefix + in + suffix` (Str, bounded to 255 B; overflow is an error with code 4). Path and label assembly without custom components. |
| image/JpegDecode | maxWidth (Int, def 1024), maxHeight (Int, def 1024) | data (Bytes), end (Bang) | raster (Bytes), pixels (Bytes), done (Bang), error (Bytes) | Baseline sequential JPEG decode (no FPU required); inputs above either latch bound are rejected before decode; emits one `raster` record {width Int, height Int, stride Int, format Int 0=8-bit greyscale} then row-order greyscale `pixels` chunks. |
| image/PngDecode | maxWidth (Int, def 1024), maxHeight (Int, def 1024) | data (Bytes), end (Bang) | raster (Bytes), pixels (Bytes), done (Bang), error (Bytes) | PNG decode (greyscale/RGB inputs greyscaled; reuses codec/Inflate internally for image data; interlaced rejected); emits the same `raster` + `pixels` stream shape as image/JpegDecode. |
| image/Thumbnail | width (Int, def 96), height (Int, def 128) | data (Bytes — first packet a `raster` record, then `pixels` chunks), end (Bang) | meta (Bytes), pbm (Bytes), done (Bang), error (Bytes) | Box-filter downscale of a greyscale raster to the latch target (aspect-preserving, letterboxed on greyscale-0 paper), Floyd–Steinberg dithering to 1 bit with a 2-row error buffer, and Netpbm P4 encoding (`meta` record with final dims, then `pbm` chunks of the P4 byte stream). |

Graph pattern: ePub distillation without an ePub component —

```text
mailbox/ReadBlob ──▶ codec/ZipRead ──┬─ stored ──────────────────────┐
                    │                └─ deflate ─▶ codec/Inflate ──┤─▶ (container.xml path: xml/Scan → entry into META-INF; OPF path: xml/Scan → data/Dict for id→href, spine order assembled with msg/* + flow/Switch)
                    └─ error ─▶ ...
OPF spine (MsgPack array) ─▷ data/ListLen (loop bound) + data/ListGet (entry, index incremented per round via math/Add)
per-chapter: content ─▶ doc/HtmlText ─▶ text/FoldAscii ─▶ text/Concat (prefix "books/<id>/", chapter filename from the zip entry name) ─▶ mailbox/WriteBlob (books/<id>/<entry>.txt)
cover ─▷ image/JpegDecode or image/PngDecode ─▶ image/Thumbnail ─▶ mailbox/WriteBlob (cover.pbm)
```

The EPUB-specific logic (container.xml lookup, OPF spine/manifest correlation, cover-property selection, archive ordering) is pure graph wiring over these verbs; no component in this proposal mentions any document format above the container/codec level.

C++ feasibility note: codec/Inflate is the classical `puff` reference decoder (~700 lines, zero heap, one 32 KB window — sized for ESP32-S3 PSRAM), doc/HtmlText and text/FoldAscii are small table-driven state machines, and image/JpegDecode can build on a TJpgDec-class baseline decoder; all stream chunk-by-chunk inside the cooperative MicroFlo runTick budget.

## P2 — Volvelle routing hint metadata lines

*Owning specification: `hig.md` §8.1 (manifest vocabulary). Status: proposed; no tooling parses these lines yet.*

Optional `Key: Value` metadata lines a ROM may embed in its metadata block:

* `Layout: responsive | compact-only` — indicates whether the ROM adapts to split-pane desktop viewports.
* `Plumb: <scheme-or-mime>` — registers automatic `sys/plumb` dispatch rules (e.g., `Plumb: tel:,sms:`); dispatch semantics in `launcher.md` §2.8.
* `Capabilities: <dacar-scopes>` — declares required `sys/` services and spool permissions (e.g., `Capabilities: radio:cell,spool:sms`).
* A future revision may also add a machine-readable `License:` field.

Extended by P26: verb-scoped `View:`/`Edit:` declaration lines and OS ingress normalization.

## P3 — `proto=kosync` (KOReader Sync authentication)

*Owning specification: `factotum-like.md` §4 (protocol modules & algorithm registry). Status: draft, unimplemented — **DO NOT BUILD AGAINST IT.***

**THIS PROPOSAL IS AN UNIMPLEMENTED DRAFT.** As specified below, the auth token is returned to the ROM via ctl status, which contradicts the Zero Secret Exposure principle (`factotum-like.md` §1). The intended direction is a native kosync-over-Reticulum design — reading progress synchronized between the user's own devices over LXMF/RRCP, with all credentials staying in the host keystore — but until that design lands, proto=kosync is not part of the required protocol set (`factotum-like.md` §4).

Provides credential-free authentication headers for [KOReader](https://koreader.rocks/) / Calibre-Web reading progress synchronization without exposing user passwords or MD5 auth tokens to reader ROMs.

Role: auth
 * start attributes: proto=kosync role=auth dom=<hostname> user=<id_or_alias>
 * data input: 0 bytes.
 * data output: 0 bytes.
 * ctl status after read: ok user=<kosync_username> key=<32-hex-md5-auth-token>\n (or err cap-denied\n).

## P4 — Post-quantum & hybrid Factotum protos

*Owning specification: `factotum-like.md` §4 (protocol modules & algorithm registry). Status: proposed, unimplemented — the registry, the manifest `sig-algo=` field, and the algorithm-ID rules are normative from `100K` (`factotum-like.md` §2.2, §7); the post-quantum and hybrid suites themselves are not.*

Motivation: the [NSA advisory urging an immediate transition to post-quantum cryptography](https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/4662430/nsa-advises-immediate-transition-to-post-quantum-cryptography-to-protect-nation/) (and the broader CNSA 2.0 timeline) makes harvest-now-decrypt-later a planning reality for a platform whose devices sail for years between reflash windows. Volvelle's answer is structural rather than algorithmic: ROMs and the VM are frozen, the crypto suite lives in the host Factotum (`factotum-like.md` §1 Host-Side Crypto Agility), and every Volvelle-defined format that stores key material, signatures, or ciphertexts already carries an algorithm ID (`sig-algo=` manifests, §2.2) — so adopting this proposal registers suites, it does not retrofit formats.

Scope, when adopted:

* **Signing:** an `ml-dsa` proto ([FIPS 204](https://csrc.nist.gov/pubs/fips/204/final), e.g. ML-DSA-65) for ROM release manifests and Dacar chains, landing first as a hybrid `ed25519+ml-dsa` composite — hybrid manifests carry parallel signatures and hosts verify both; classic-only manifests remain acceptable during a transition window each host policy defines, then hybrid-only.
* **Sealing:** an ML-KEM ([FIPS 203](https://csrc.nist.gov/pubs/fips/203/final)) based paper-message proto once LXMF/Reticulum define a post-quantum paper format; until then sealing stays `lxmf-paper`, whose packets are self-describing.
* **Migration rules:** a frozen ROM keeps requesting `ed25519` forever — the classic trio remains Required for the life of the platform; Dacar tokens gain hybrid key-algorithm IDs in-token (no format fork); hosts upgrade Factotum, never ROMs.
* **Reticulum dependency:** RNS link cryptography is upstream's to evolve; Volvelle binds to whatever suites Reticulum ships via new registry protos, never by redefining `lxmf-paper` or `dacar`.

Nothing here is buildable yet: concrete parameter sets, proto names, and hybrid verification ordering land when Reticulum's post-quantum direction and the CNSA 2.0 selections stabilize. The day-one guarantee — algorithm IDs in every crypto-bearing format, agility host-side — is already in the specifications.

## P5 — Host tools as ROMs: `drifblim.rom`, `meta.rom`, device conformance corpus

*Owning specifications: `platform_web.md` (assembly, PWA generation), `platform_macos.md` (metadata & trampolines), `launcher.md` §4.2.1 (M1 web-host contract), `app.md` §7.6 (argv). Status: proposed, unimplemented — nothing depends on this text yet.*

Motivation: the platform's cross-platform guarantees are currently paid for in per-platform code duplication:

* **Metadata parsing exists in three copies** — `platform/web/js/rom-meta.js` (header check, four-string block, `56`/`57`/`83` fields, manifest-table decode, consumed by the shell, the PWA generator, and tests), the planned `rom_meta.c` on macOS (`platform_macos.md`: tag `83` → `.icns`, trampoline generation), and the launcher's M1 delegation (`launcher.md` §4.2.1: the host extracts `apps.meta` because the ROM cannot yet parse sibling ROMs). Every future platform — the T-Deck launcher, the eventual app-installer ROM, Android — adds another.
* **uxnasm is vendored twice** — `platform/web/vendor/uxnasm/uxnasm.c` (compiled to WASM through an emscripten step for `tools/assemble.mjs`) and `platform/macos/vendor/uxnasm/uxnasm.c` (needs `-fno-strict-aliasing`, per the macOS Makefile comment). Two build paths, one known UB, zero shared tests.
* **Device semantics are tested per platform** — `file-device.js`'s semantics (directory listing format, right-aligned hex stat, append, sandbox escape rules) live in JS tests today; macOS must re-test the same behavior in C once its File device exists.

The principle behind this proposal is the one Volvelle already stands on: a Volvelle host is a Varvara VM plus storage plus transports (`utility.md` §7.1) — so anything expressible as a ROM runs identically on every host. That principle now doubles as the platform's tooling rule (`file_formats.md` §6.3, `app.md` §8): headless stdin/stdout ROM tools are the preferred replacement for per-platform Node build scripts (`generate-pwa.mjs`, `generate-android.mjs`, `assemble.mjs`, `gen-icon.mjs`), which exist today only where no ROM tool has been built yet. The pi-uxn precedent proves the pattern in practice: its assembler frontend is a wrapper around a vendored `drifblim.rom`, not a ported `uxnasm`. Three host tools follow from it:

### 5.1 In-ROM metadata library (`lib/meta.tal`)

A shared uxntal library that parses ROM metadata *bytes* (the header signature `a0 hb lb 80 06 37` is the first instruction at `|0100`; the block is version byte, four NUL-terminated strings, tagged short fields), exposing:

* metadata lookup: name/author/date/summary strings (including the Hundred-Rabbits single-string packing the JS copy already handles), degree fields `56`/`57`, icon field `83`;
* a 24×24 `.chr` icon render routine into a screen or off-screen buffer (the same pixels `generate-pwa.mjs` and `rom_meta.c` decode today);
* optionally, manifest-table iteration (the `[mod][key][routine][label]` layout pinned in `hig.md` §8.1) for binding listings.

Consumers: the launcher ROM (which then reads `sys/app/<slug>/<slug>.rom` directly instead of the M1 host-fed `apps.meta`, retiring `launcher.md` §4.2.1 when the system-tree host lands — `apps/launcher/lib/meta.tal` currently parses only the host-written TSV), the future app-installer ROM (shows name/summary/icon for an arriving ROM before install), and any ROM that lists or inspects other ROMs. The library is exactly the duplication-proof core: the host tool in 5.2 and every ROM consumer share one parsing implementation.

### 5.2 `meta.rom` — metadata → ndb on Console, icon → PBM

A headless tool ROM (pi-uxn-style: Console-driven, no Screen) that wraps 5.1 for hosts and build scripts. Proposed argv grammar (`app.md` §7.6):

```
meta.rom info <rom>...      ( print ndb metadata lines to Console )
meta.rom icon <rom> <out>   ( render the tag-83 icon to <out> as Netpbm P4 PBM )
```

Output shape for `info` (ndb, mirroring the signed-manifest vocabulary):

```
name=Calculator
author=bergie
date=2025-11-28
summary=Thermal tape calculator
varvara=80K volvelle=100K
binding=main alt+e app/edit Edit
```

Contracts and consumers:

* `platform/web/tools/generate-pwa.mjs` runs `meta.rom info`/`icon` on the vendored headless uxn5 VM in Node (the same way `tools/assemble.mjs` already runs vendored uxnasm) and renders the returned PBM into its two SVGs. The SVG/Maskable *container wrapping* stays native — only the pixel-level decode/render becomes shared.
* `platform/macos`'s `rom_meta.c` replacement runs `meta.rom` on `volvelle-cli`-class headless VMs and wraps the PBM into multi-resolution `.icns`; the macOS tag-83 pixel-parity test becomes PBM parity against one ROM.
* The launcher and any future installer/spool-browser ROMs use the library directly (5.1) — no subprocess, no Console round-tray.

### 5.3 `drifblim.rom` — the assembler, vendored as data

Replace both vendored `uxnasm` copies with the upstream 100r [Drifblim](https://wiki.xxiivv.com/site/drifblim.html) ROM, vendored exactly as pi-uxn does it: checked into the repository as plain data, refreshed by a script that downloads from the 100r prebuilt archive and validates the Varvara metadata header before atomically replacing the vendored copy. Consequences:

* `tools/assemble.mjs` loses its emscripten/WASM build step (it runs the ROM on the vendored VM); the macOS Makefile drops its uxnasm target and its `-fno-strict-aliasing` workaround.
* One assembler binary (a ROM) serves every present and future platform; assembling is by definition available wherever a Volvelle host runs.
* Known tradeoffs, accepted: error reporting is weaker than `uxnasm.c`'s (Console text vs. structured exits — build scripts keep assembling until first error), and the ROM itself is bootstrap data that must be vendored, never built (the 100r archive is the provenance source; a CI cross-check of assembled bytes against the reference `uxnasm.c` catches drift).

### 5.4 `devices.test.rom` — device conformance corpus

A shared test ROM corpus (assembled from `lib/` sources with `tap.tal` assertions over the AgentTest device `0xd0`) exercising the semantics every host must match: the File device behaviors pinned in `file-device.js` (directory listing format, right-aligned hex stat, append-on-write, path sandboxing, `mkdir -p`, remove), Controller key/button/modifier bits, Console transport status bytes (`0x15`/`0x16`), and the `app.md` §7.5 degradation ladder (missing `spool/ctl`, `factotum/`, `sys/` — features visibly unavailable, never broken). Each platform's own test suite shrinks to *running the corpus* (`volvelle-run` headlessly on macOS, `browser.test.mjs` on the web, the firmware VM on T-Deck) instead of re-implementing the assertions per language.

### Caveats

* **Bootstrap and trust:** tool ROMs are vendored as data, never built from source; their provenance is the 100r archive (drifblim) and this repository (meta.rom, the corpus). They are ordinary files under the same no-gatekeeper rules as apps.
* **Corpus portability:** every corpus ROM must run on bare `uxnemu` (tap.tal already falls back to plain TAP on Console when the AgentTest device is absent), so the corpus doubles as an upstream-compatibility check.
* **ROM-level icon rendering** costs a few hundred bytes in the library; acceptable under the `app.md` §7.6 static-buffer discipline (the 144-byte `.chr` input and a 72-byte 1-bit PBM row buffer are trivial against the ~12 KB budget).

## P6 — Graph-maintained `spool/ctl` (`mailbox/Advertise`)

*Owning specifications: `components.md` §4 (mailbox/* components), `utility.md` §7.5 (adapters), §7.6 (spool conventions). Status: proposed, unimplemented — `platform/web/js/host-graph.js` currently hardcodes the behavior in JS.*

Motivation: `utility.md` §7.5 defines `rrcp-spool` as a named adapter — watch `spool/out/`, deliver to `spool/in/`, maintain `spool/ctl` — with three per-platform implementations (Node `fs`, firmware FS/RAM overlay, browser VFS). The web shell already implements the ctl-maintenance half in JS (`host-graph.js`: `collectRoutes`, `writeSpoolCtl`, `removeSpoolCtl`), and macOS would re-implement it in C. But the logic needs only the `FsPort` a host graph already has: it is graph-shaped, and belongs in the graph layer so that booting `graphs/host.json` (or `device.json` on MicroFlo) serves `spool/ctl` on every platform by construction.

Proposed component (additions to the `components.md` §4 audited set):

| Component | (latch) Inports | (trigger) Inports | Outports | Action |
|---|---|---|---|---|
| mailbox/Advertise | status (Str, def "local"), states (Bytes MsgPack map route→state, def {}) | scan (Bang) | ctl (Bytes — the rendered file content), error (Bytes) | Walks the `spool/out/**` route tree via the component environment's `FsPort`, collects routes holding at least one `.msg`, renders `status=<status>` plus one `route=<route> state=<state-or-local>` line per route, writes `spool/ctl` atomically (`.tmp` staging, `sys/fs/mv` rename where the host provides it, direct rewrite otherwise), and emits the content. |

Normative conventions:

* **Composition:** the default `state=local` reflects immediate local fulfillment; richer states (`state=mesh-queued`, `link=`, `peers=` per the `utility.md` §7.6 example) arrive as graph wiring — e.g. `rrcp/Drain`'s `demand` output and `rns/ListenAnnounces`' peer count feed `msg/SetField`-style latches into `states`/`status`, and `clock/Tick` re-triggers `scan` on an interval. The component stays filesystem-only and dumb; connectivity stays with `rns/*`.
* **Host-maintained, ROM-readable:** unchanged from the single-writer rules — `spool/ctl` remains host-written and read-only to the ROM; a graph *is* host-side, so no ROM-visible contract changes.
* **Removal on shutdown:** when the host graph stops serving an app, `spool/ctl` is removed so the ROM reverts to `[ STANDALONE ]`. This is a runner duty (the one line of host code that remains per platform — the web `stopAppHostGraph` already does exactly this), spec'd here so every host implements the same teardown.
* **MicroFlo notes:** route-tree walking needs directory listing in the firmware FS overlay — the same primitive `mailbox/Watch` already implies; the component's bounded walk (≤ 32 pending files per route is already the platform cap) keeps it inside the cooperative runTick budget.

Migrating the web shell folds `host-graph.js`'s three functions into the booted graph (a `mailbox/Advertise` node with a `clock/Tick` edge); macOS and T-Deck gain ctl maintenance for free by booting the same graph instead of writing native code. The only native remainder is the environment adapter (`FsPort` implementations), which every platform already ships for `mailbox/*`.

## P7 — `Open As …`: content-kind fallback for unresolvable plumbs

*Owning specification: `launcher.md` §2.8 (`sys/plumb` & the `open` request), with `comms.md` §6.1 (routing table) and `hig.md` §8.1 (metadata) as dependencies. Status: proposed, unimplemented — nothing depends on this text yet.*

Motivation: `launcher.md` §2.8 currently specifies that a plumb message whose destination cannot be resolved (no slug match, no scheme in the host's routing table) "is dropped with a host-side log line, never surfaced as an error to the plumbing ROM." That is the right behavior for machine-generated dispatch, but it leaves no path for the case that matters once the platform gains content-bearing apps: **a ROM receives content it cannot itself render** — an attachment in a mail message, an image in an LXMF chat, a `.rom` arriving over an RRCP spool — and needs to hand it to *some* other ROM, when it does not know (or care) which one. Potato's `Open As …` menu (`open-as-text`/`pict`/`font`/`sound`) solves this by routing a file through an explicit handler category; Volvelle's equivalent is the plumb mechanism, which needs a fallback lane instead of a dead end.

The design keeps one mechanism: every dispatch is still a plumb, and the fallback is a resolution step the host already owns.

* **`to:` becomes optional when `path:` is present.** A plumb message with a `path:` and no resolvable destination (`to:` absent, or unresolvable after §2.8's slug/scheme passes) is not dropped: the host queues it as a **pending dispatch** (a flat `key: value` file under `sys/plumb/pending/`, same shape as the message itself, host-write-only) and notifies through the existing notification surface (`notifications.md`) rather than with an error to the plumbing ROM.
* **Resolution by content kind.** Candidate handlers come from installed ROMs' metadata, read statically the way `launcher.rom` already walks manifest tables (§8.1): a ROM's `open` contract keys (`app.md` §7.6) and a proposed `Handles: <ext|mime>` routing-hint line (an extension of proposals.md P2's `Plumb:` hint) declare what file types it opens. Extension match is the floor — every installed ROM is itself a candidate handler for `*.rom` — and `Handles:` refines it. Matching is by kind, never by content inspection: a `path:` pointing at unreadable bytes lists only ROMs whose declared kind covers the extension.
* **The chooser is an ordinary view, not a modal.** Resolving a pending dispatch from the launcher renders a plain list view — content kind as the header, candidate ROMs as rows (icon, title, §8 identity strings), the pending message's `path:` editable Acme-style so the user can redirect to a different file. Tapping (or `enter` on) a row rewrites the plumb with `to: <chosen-slug>` and the normal §2.8 contract takes over: host writes the target's `open` file and execs/wakes. `Esc` dismisses without dispatch; the pending entry survives until consumed or explicitly cleared.
* **No gatekeeping, no auto-exec.** This is a user-visible convenience over the same no-sideloading stance as the rest of the platform: the chooser never runs anything automatically, upstream ROMs with no `Handles:` hint still appear as *Open raw* (`exec` with the path as argv, `app.md` §7.6), and the feature is pure host-side routing — no ROM-visible contract changes beyond messages that previously died in the log line now surviving to a decision the user makes.

What this deliberately does *not* do: no MIME-sniffing, no default-application registry (a `Handles:` overlap is simply shown in list order), no background resumption of pending dispatches beyond the existing notification — the user's chooser click is the only executor.

Extended by P26: verb scoping (`View:`/`Edit:` replacing the flat `Handles:` relation), the pinned kind grammar this entry leaves open, and OS share/drag ingress routed through the same pending-dispatch lane.

## P8 — Derived binding labels in the menu bar & hint bar

*Owning specification: `hig.md` §7.6 (hint bar) and §7.8 (menu bar), `lib/menubar.tal`. Status: proposed, unimplemented.*

Motivation: the menu bar and hint bar currently hand-carry binding text (§7.8's Psion-style `cAll` capitals; §7.6's static hint string), duplicating information the manifest table (§8.1) already stores as `(modifier, key)` pairs. Potato derives the rendered binding from the table bytes at draw time (`get-modkey-str`: button bitmask → `A+`/`B+` prefix, named specials `ent`/`esc`/`tab`), so a label can never drift from its binding, and the same table renders correctly across input contexts (hint bar, menu bar, and the launcher's manifest listing, which needs *plain-key* names, not pixel-rendered ones).

Proposed normative change: binding glyphs are **rendered from the manifest entry's `(mod, key)` bytes by a shared `lib/manifest.tal` routine**, not stored as text. The routine maps the modifier nibble (Volvelle's normalized `Alt`/softkey modifiers per §5) to a `+`-joined prefix and keys `0x08 0x09 0x0d 0x20 0x1b 0x7f` to `bsp`/`tab`/`ent`/`spc`/`esc`/`del`; printable keys render as themselves. Consumers: `lib/menubar.tal`'s Psion-style capital rendering, §7.6 hint strings (which become *declared verb lists* with bindings derived, keeping the hint bar's frequency discipline from §1.4), and P5's `meta.rom` `binding=` output lines, which today reconstruct bindings by hand.

Note on scope: this proposal only covers the *label-derivation* half of Potato's menu. Its d-pad-flavored half — declaring raw Controller button bits as manifest entries — is intentionally not adopted: no planned Volvelle hardware carries a D-pad, and §5's HAL already normalizes directional navigation to arrow-key events that `Alt`-style mnemonics cover.

## P9 — Clock-zone tap on `status.rom` opens today's calendar

*Owning specification: `hig.md` §6.1 (status strip zones), `pim.md` §4 (calendars). Status: proposed, unimplemented — depends on a calendar viewer ROM existing under the `pim.md` file contract (a `cal` ROM is not yet specced or built).*

Motivation: Potato's menu-bar clock is itself an affordance — tapping it opens the calendar, the cheapest possible path (§1.4's one-tap discipline) to the most common question a status strip exists to serve: *what is on today?* The Volvelle status strip already draws the clock in a fixed zone (`HH:MM`, cols `0..4`, §6.1) but treats it as pure instrumentation.

Proposed behavior: a pointer tap (or focused-pager activation) inside the `HH:MM` zone plumbs **today's date to the calendar viewer ROM**, expressed as an ordinary plumb message with a `date:` key (`to: cal`, `date: YYYY-MM-DD` in RFC 5545 terms, per the `pim.md` §4 file contract). No new device, no new routing table entry — the tap is just the launcher's §5.3 `#f1`-class dispatch, and the ROM-side contract is exactly `launcher.md` §2.8's `open` file with one more declared key. Until a calendar viewer exists the zone stays inert; adoption of this proposal is coupled to speccing `cal` there.

Scope guard: the *contents* of the status strip stay non-interactive (§6.1's calm-instrumentation rule) — this proposal activates exactly one zone and says nothing about the `NET`/`SPL`/`BAT` zones becoming tap targets.

## P10 — FBP DSL compiler tooling (`fbpc.rom`)

*Owning specifications: `file_formats.md` §4.4/§5 (the `.fbp` DSL and binary counterparts), `utility.md` §7.15 (format choice). Status: proposed, unimplemented — the `.fbp` DSL itself is already the recommended canonical graph representation in `file_formats.md`; what is missing is the tooling that makes bundles executable from it.*

Motivation: `file_formats.md` §4.4 pins the `.fbp` text DSL as the canonical, human-editable graph representation — the same plain-text source-of-truth discipline every other canonical format follows — but no compiler exists yet, so bundles today ship graph JSON (`components.md`) and the DSL has no runtime path. Without the tool, the canonical format is aspirational; with it, graphs gain the same property as every other Volvelle source: a diffable, `edit.rom`-editable text file from which the binary artifact deterministically regenerates (§7 conformance rule 2).

Proposed tooling:

* **`fbpc.rom`** — headless Console-driven compiler ROM (pi-uxn / P5 `meta.rom` pattern): reads a `.fbp` file via the File device, validates it against the §4.4 grammar and the audited component set (`components.md` port types), and emits the flat binary topology (`.fbp.bin`, or the MicroFlo command stream for firmware targets) on stdout or via File write. Errors reference line numbers in the source.
* **Host build integration** — each platform's bundle build/assemblage step (`platform_*.md`) compiles `graph.fbp` → `graph.fbp.bin` ahead-of-time, exactly as `uxnasm` compiles `.tal` → `.rom`; the on-device transient compile path (§4.4) stays a fallback for RRCP-delivered source bundles.
* **Round-trip test** — the device conformance corpus (P5 §5.3) pins a `.fbp` → `.fbp.bin` golden set so every host's compiled output is byte-identical.

Scope guard: this proposal does not extend the §4.4 grammar (no subgraphs, no visual-coordinate sidecars — those stay out per the §4.4 invariants); it only builds the compiler that makes the existing grammar executable.

## P11 — `proto=totp` (Factotum one-time codes)

*Owning specifications: `factotum-like.md` §4 (protocol modules & algorithm registry) and §4.5 (the host keyring), with §5.1 (policy.ndb) as dependency. Status: proposed, unimplemented — **do not build against it**; the registry table and this contract land together on adoption.*

Motivation: the most-cited practical blocker for keeping the smartphone out of arm's reach is not social media — it is the one-time passcode. Bank logins, VPN MFA, and every major web service deliver second factors to the phone, so the phone cannot be left behind no matter how well the rest of the platform resists distraction. Volvelle's Factotum already guarantees that secrets live host-side and never cross into ROM-visible memory; time-based one-time passwords ([RFC 6238](https://www.rfc-editor.org/rfc/rfc6238)) are a natural registry extension that turns the e-ink device into the code source, breaking the phone-as-2FA-hostage pattern without weakening anything — the shared secrets are sealed in the same keystore as the RNS identity and AEAD master.

**Pinned suite.** `proto=totp` pins the interoperable default profile: TOTP over [RFC 4226](https://www.rfc-editor.org/rfc/rfc4226) HOTP with HMAC-SHA-1, standard dynamic truncation to **6 decimal digits**, **30-second** timestep (`T0=0`, Unix time) — the profile effectively every service enrolls via `otpauth://`. Per the registry rule (§4), a service demanding non-default parameters is not this proto reinterpreted: an enrollment carrying a non-default algorithm/digits/period is rejected with `err bad-param` in v1, and if real demand appears it registers as a new proto name with its own pinned lengths.

**Enrollment (host-side, privileged, ROM-invisible).** Secrets never enter through ROM sessions. The user pastes the `otpauth://` URI (typed on the hardware keyboard, or arriving via ordinary spool delivery — enrollment codes routinely arrive by mail or chat, so the plumb path `to:`-ing a system-enroll destination is the expected flow) on any host; the host validates and decodes the Base32 secret (minimum 16 bytes of entropy), resolves the default-profile parameters, and stores one per-issuer record sealed via `proto=aead role=encrypt store=totp` (§4.4 — issuer name as associated data). Like every keyring file, records are mode `0600` and never mounted into any ROM's view. A ROM can request codes for enrolled issuers; it can never enroll, read, or export a secret.

**Discovery.** Enrolled issuers appear as `proto=totp role=code issuer=<label>` lines in `factotum/ctl` (§3.1 pattern) — a chooser ROM lists what is available and gates nothing.

Role: code
 * start attributes: `proto=totp role=code user=<id_or_alias> issuer=<label>` — `issuer` is REQUIRED: every code request names exactly one issuer, so a compromised ROM cannot sweep all accounts with a wildcard start.
 * data input: 0 bytes.
 * data output: 0 bytes.
 * ctl status after read: `ok code=<6 digits> ttl=<seconds-remaining>\n` (e.g. `ok code=304156 ttl=17\n`), or `err unknown-issuer\n`, `err cap-denied\n`, `err no-clock\n`.
 * The returned code is not a host secret — it is a short-lived bearer credential for a remote service — so returning it via ctl follows the P3 `kosync` precedent; the *secret* never crosses a session boundary. The derivation is stateless (one HMAC per read), so no caching, no replay window, no counter state exists to attack.

**Clock dependence.** TOTP requires trustworthy UTC. A host whose clock is untrusted (fresh RTC-less boot, GPS fix pending, no sync yet) fails with `err no-clock` rather than deriving a silently wrong code from a guessed time — an absent code is recoverable, a wrong one is a lockout. `sys/clock/now` is the sole time source.

**Capability & policy.** Manifests declare `needs=totp:code?scope=totp:<issuer>` (§2.2 needs grammar). Anonymous ROMs default to `confirm=yes` (§5.2 physical confirmation before any code is revealed); the user's own signed ROMs pass under the §5.1 self-authored rule. Codes are log-discipline material: host log lines, notification files, and spool payloads MUST never contain them.

**Consumers.** An `auth.rom`-class utility (enrolled-issuer list, full-glyph code display, a `ttl` bar that redraws only at the 30-second boundary per e-ink refresh hygiene, `c` copies to the universal clipboard, `app.md` §4.1) is the primary surface; mail and chat ROMs composing replies to enrollment flows embed codes the same way. The threat-model payoff is the thread's original insight: leave the phone in the drawer, carry the calm device.

Scope guard: no HOTP (counter-based) proto in v1; no on-device QR capture (the Max has no camera — enrollment is URI paste by design); no multi-secret-per-issuer merge (two enrollments with the same label is an enrollment error, `err duplicate`).

## P12 — OS capture targets: send-to-Volvelle

*Owning specifications: `launcher.md` §2.8 (`sys/plumb` & the `open` request), `reader.md` §2/§3.1/§9 (read-later, provenance, fetch jobs), `comms.md` §6 (resolver), and the per-platform capture sections of `platform_macos.md`, `platform_flatpack.md`, `platform_android.md`, `platform_web.md`. Status: proposed, unimplemented — nothing depends on this text yet.*

Motivation: the proven daily-driver pattern from the e-ink computing thread is *send it to the e-ink device* — one commenter routes everything through their tablet's print dialog so capturing is one OS gesture, not a workflow. Volvelle has the entire receiving pipeline already specified (deferred fetch, provenance ledger, custody-tracked spool), but its capture entry points are all *inside* the platform: `reader.rom`'s Queue Fetch, the editor's Softkey 3, the WebExtension toolbar. What is missing is the OS boundary: the share sheet, URL handler, and command line of the machine you are reading on. The design keeps one mechanism — every capture target is just another **plumb producer** (`launcher.md` §2.8): no new device, no new spool schema, no new file format.

**The shared contract.** A capture event carries a payload of exactly one of three kinds, and the host performs one of two writes into the reader bundle's working root:

* **URL capture** → the host enqueues the §9.1 fetch job directly (`schema: reader/fetch`, `kind: article`), inserting the `PENDING:<url_hash>` `url.tsv` row exactly as `reader.rom`'s own queue-fetch path does. On hosts that *are* their own gateway, the local pipeline runs immediately; otherwise RRCP custody takes over. The plumb form is `to: reader` + `url: <https://…|gemini://…>` — a resolver rule addition to `comms.md` §6.1 (`https://` / `http://` / `gemini://` tokens → `to: reader` with `url:`) makes remote URLs resolvable alongside today's local `.md`/`.epub` rows, so the same open contract serves ROM-side links and OS-side shares.
* **Bytes capture** (PDF, image, or a text selection) → the host writes the payload as a §3.1-provenance item: PDFs/images into `read-later/new/` (or `spool/out/doc-convert/` when the transcode is heavy, per the existing split), text selections into `notes/clippings/<slug>.md` with the front-matter mapping of §3.1. `Fetched-By:` records the OS source (`lille-oe-server (os-share)`, `pixel-9 (intent)`), `Source-URL:` carries the shared URL when the share sheet includes one. Share kind is inferred from payload — `text/uri-list` or a bare URL string → fetch; `text/plain` → clipping; `application/pdf` → article bytes — never from content sniffing beyond what the OS itself declares.

**Platform surfaces** (each `platform_*.md` gains a capture-targets section; the platform owns the OS plumbing, the contract above stays identical):

* **macOS:** a Share Extension on the `Volvelle.app` shell (plus a Services item for selections); the `volvelle://` handler already exists for scripted sends.
* **Linux/Flatpak:** `.desktop` actions on the shell entry plus a `volvelle-send <url-or-file>` CLI shim installed next to `volvelle-cli` — the universal fallback for scripts, keybinds, and `xdg-open` wiring.
* **Android:** the shell app registers as an `ACTION_SEND`/`ACTION_VIEW` target; pinned shortcuts gain a share-flavored variant.
* **Web/PWA:** the Web Share Target API declared in the PWA manifest (accepted caveat: the service worker must hold the payload until the graph drains it; degraded versus native, still one gesture).

**Deferred custody stays visible.** Capturing while the gateway is remote or the link is down follows `comms.md` §6.3: the notification surface acknowledges the hand-off (`[ QUEUED: FETCH PENDING SPOOLER ]`), never silently drops, and the item syncs back through ordinary content-sync with progress in `pos/` like every other read-later piece — capture on the laptop, read on the Max, nothing to remember.

Scope guard: no browser-extension changes (the in-browser capture path exists, `reader.md` §9.3 Stage 2 — this proposal is strictly the OS surfaces *outside* the browser); no print-driver/CUPS backend (a "print to Volvelle" PDF destination is a possible later per-platform addition that would feed the same bytes path); no new spool schema — `reader/fetch` and the provenance ledger already carry everything.

## P13 — The Volvelle host specification & preservation guarantees

*Owning specifications: a future `host.md` (normative), compiled from `utility.md` §7 (architecture, host services, adapters), `launcher.md` §1–§3 (VM lifecycle, `sys/` tree, wake & refresh), `app.md` §7 (device contracts, degradation ladder, clipboard, argv), and proposals.md P5.4 (device conformance corpus). Status: proposed, unwritten — nothing depends on this text yet.*

Motivation: the bedrock-computing test of a platform is whether a stranger can answer four questions without asking anyone — **Keep** (is there a complete archive of source, tests, and documentation?), **Build** (can it be rebuilt from that archive, offline, on a range of hosts?), **Behavior** (does a precise specification plus a test suite let *independent implementations* reproduce the same observable behavior?), **Governance** (can it be carried forward without the original author or organization?). Volvelle scores well on the first two by construction — the repository is the archive, the language tiers (`file_formats.md` §6) keep it compilable for decades, the vendored toolchains assemble offline, and committed ROMs are reproducibility-tested (utility.md A21). The third question has no single answer today: host behavior is real and largely specified, but scattered across at least four documents plus one JS test file, and the conformance corpus (P5.4) pins device semantics for *our* hosts rather than serving as the behavioral contract for *anyone's* host. The fourth question is answered in practice (CC0 throughout, ROMs are plain data, `utility.md` D26, the frozen Varvara core upstream is itself small and reimplementable) but never written down as an audit. This proposal compiles both gaps into one artifact.

**The artifact: `host.md`, a formal Volvelle host specification.** One normative document that, together with the Varvara specification, is sufficient for an independent implementer to build a conforming Volvelle host and pass the conformance corpus. It normativizes existing contracts in one place rather than inventing anything:

* **The VM contract** — stock Varvara `80K`, plus each named Volvelle host extension as an explicit, numbered clause with its degradation rule: the file-change wake (`launcher.md` §3.3), Console transport fulfillment (`launcher.md` §1.4), display-scaling and monochrome-palette contract, resize policy — the rule every extension already follows (ROMs MUST NOT depend on extensions for correctness) becomes the spec's own test.
* **The storage contract** — File device semantics (directory listing format, right-aligned hex stat, append-on-write, path sandboxing, `mkdir -p`, remove), the synthetic `sys/` tree, the `factotum/` mount, and the atomic-rename primitive — currently normative-by-tests in `file-device.js` and prose in `launcher.md` §2.
* **The transport & lifecycle contract** — the normalized HAL input mapping, the dual-VM topology, wake/refresh/deep-sleep duties, and the `app.md` §7.5 degradation ladder (features visibly unavailable, never broken) as the host's own conformance obligation.
* **The conformance corpus as the executable half** — P5.4's `devices.test.rom` suite grows into host.md's test suite: every normative clause maps to at least one corpus ROM, and *passing the corpus* is the definition of a conforming host. Independent implementations are expected to be developed against host.md, not forked from this repository — the bedrock page's point that two implementations passing an incomplete suite can still share one bug is answered by making the corpus cover the clause list, not the codebase.

**The preservation-guarantee audit.** host.md (or its preamble) carries the four questions as a release audit the project runs on itself: **Keep** — the repository contains source, tests, docs, vendored dependencies, licenses, and the toolchains to read them all offline; **Build** — the bootstrap path works with no network and no vendor-account dependencies (vendored uxnasm/drifblim, committed ROM artifacts, the C99/ES2022 tiers); **Behavior** — host.md + corpus exist, are complete against each other, and at least one implementation beyond the reference passes; **Governance** — every spec is CC0, bundles are data with no gatekeeping runtime, the frozen Varvara core upstream is small enough to reimplement, and no single organization controls anything an independent maintainer could not fork. The audit's honest open item is recorded, not hidden: 100r stewards upstream uxn/Varvara, and Volvelle's mitigation is the shallow fork point, not ownership.

Adoption path: host.md lands as a Kelvin-degree specification like its siblings, initially at a hot degree with the corpus marking the clauses it exercises; P5.4 folds its device-semantics text into host.md §storage. Scope guard: this proposal adds no devices, no syscalls, and no VM behavior — it consolidates and makes testable what the platform already promises.

## P14 — Verify-at-rest: decay hardening of the content store

*Owning specifications: `reader.md` §2 (retention & GC rules), §3.1 (provenance ledger), `comms.md` (spool GC & tombstones), with `app.md` §7.9 (hash-addressed RRCP payloads) as dependency. Status: proposed, unimplemented — nothing depends on this text yet.*

Motivation: the platform's primary target stores years of Maildirs, books, and caches on removable SD media on a microcontroller — media classically subject to slow bit rot — and the delay-tolerant sync design means many items exist *only* on the device for days or weeks between gateway syncs. The provenance ledger already records `Content-SHA256` at landing time (§3.1) and RRCP payloads travel hash-addressed (§7.9), but nothing ever verifies stored bytes afterwards: corruption is discovered only when a page renders wrong, which for quiet text decay means it may never be discovered at all. This proposal adapts the decay-hardening principle from the wire (where Reticulum already provides cryptographic integrity) to the store: digests exist, so checking them is the missing duty.

**The rule: stored derived or fetched content is verified against its recorded digest, on a schedule, host-side.** Verification is never ROM work — it is a host-graph/native duty riding the existing GC pass (`reader.md` §2), budgeted like the rest of the bulk-work discipline: at most a bounded quantity (e.g. 4 MB) of content verified per GC cycle, oldest-mtime first, scheduled in the same power-surplus windows as sync. A mismatch triggers a visible quarantine, never a silent repair:

* **Quarantine:** the corrupted item moves from `cur/` to a sibling `decay/` directory in its store (e.g. `read-later/decay/`) — the bytes are preserved for recovery or diffing, never overwritten, per the same evidence-preservation instinct as the §9.4 paywall-stub rule.
* **Tombstone:** for URL-indexed items, `url.tsv` gains the standard dead state with the machine-readable reason `TOMBSTONE:decay+sha-mismatch` (§9.4's existing reason vocabulary); the reader already renders strikethrough tombstones and offers `Retry anyway` (§5), which re-enters the fetch pipeline as any other dead link would.
* **Notification:** the quarantine writes one notification into `notify/new/` per the observable-states principle — decay is a state the user can see and act on, not silence. A count on the spool status (`[ DECAYED: N ITEMS ]`) follows the same grammar as `[ QUEUED: NO SPOOLER ]`.

**In scope:** every store item that landed with a recorded digest — ledger-bearing Maildir items (read-later, feed, clippings), RRCP-delivered manifest-bound payloads, and cached conversions (`doc/`, `img/`, `opds/`), where the digest is derivable from the source item's ledger. **Out of scope, deliberately:** user-authored plain-text files (notes, journals, contact recfiles) are *never* hash-verified — the user edits them legitimately, so any stored digest would decay-trip on ordinary use; their integrity remains the user's git/backup discipline. Items that arrived without any digest (a pre-existing store, an unlabeled sneakernet drop) are recorded with a digest at the next GC write, not quarantined.

Scope guard: no new file formats (the ledger and RRCP manifest already carry digests), no per-file checksum sidecar tables (the digest lives where the item's provenance lives), no automatic deletion or repair — quarantine, tombstone, refetch, exactly like every other failure mode the platform renders honestly.

## P15 — Carried renderers: app-sharing & self-contained exchange bundles

*Owning specifications: `app.md` §7.9 (single-file transport envelope), `utility.md` §4 (the bundle), `launcher.md` §4.4 (app arrival is out of band), `comms.md` (attachment & spool payload conventions), with proposals.md P7 (`Open As …` dispatch) as dependency. Status: proposed, unexplored — nothing depends on this text yet.*

Motivation: in the Reticulum ecosystem, applications habitually travel as ordinary files between peers — a bulletin carries the page code, an LXMF attachment carries the tool — and receiving a capability together with the content that needs it is simply how the mesh works. Volvelle's transport envelope already makes bundles shareable artifacts (deterministic ustar, byte-identical on extraction, hash-addressable over RRCP), and ROMs are ordinary files any spool can carry; what is missing is a *convention* that closes the loop the encapsulation principle asks for: content that arrives on a device (or a bare disk, or a sneakernet stick) whose capabilities are unknown should travel with the minimal renderers needed to read it.

The exploration, when it happens, covers three mechanisms that are mostly assembly rather than invention:

* **Carried renderers.** A bundle whose content needs a specific ROM to render — a ledger export, a reader clippings archive, a logbook handoff — MAY embed the ROM(s) it needs (a few KB each) under a conventional path in its payload (e.g. `sys/roms/<slug>/<slug>.rom`, mirroring the installed layout). A Volvelle host mounting such a payload may index the carried ROMs as ordinary app arrivals (`utility.md` D26 — arrival is a convenience, never a gate; nothing auto-installs or auto-runs), and a bare machine with only `uxnemu` can still run them, because a ROM is portable data by definition.
* **The share affordance.** The inverse direction, and the "share the app" pattern from Reticulum culture: any installed bundle can be handed to another user as what it already is — `sys/app/<slug>/` tarred per `app.md` §7.9 and dispatched as an attachment (mail, LXMF, RRCP, sneakernet). A `Share` action in the files/launcher context is pure plumbing: envelope the directory, write it to `spool/out/`, done. Reception is the existing path — an arriving `.rom` or bundle tar is content like any other, dispatched through P7's `Open As …` (extension match already lists every installed ROM as a `*.rom` handler), with the install step being the host moving it into `sys/app/<slug>/` at the user's command.
* **Provenance rides along.** Carried renderers and shared bundles are exactly the payloads the Factotum model was built for: release manifests (author, `rom_sha256`) travel inside the same envelope, and an anonymous arrival behaves as anonymous ROMs already do — runnable, visibly unprovenanced, capability-gated by policy (`factotum-like.md` §2.2, §5.1). Sharing needs no trust infrastructure; it inherits the platform's.

Scope guard: this proposal introduces no store, no registry requirement (the central app registry remains one arrival channel among several), no new spool schema, and no auto-execution — the received bundle is inert data until the user installs or opens it, which is both the security posture and the point.

## P16 — The self-modification ladder: sources in bundles, toolchain on devices

*Owning specifications: `utility.md` §4 (the bundle), §6 (build & tooling discipline), `app.md` §7.9 (signing & distribution), §8 (plain tooling only), with proposals.md P5.3 (drifblim) and P10 (fbpc) as the tooling dependencies. Status: proposed, unimplemented — nothing depends on this text yet.*

Motivation: the malleable-software essay's central design pattern is the **gentle slope from user to creator** — each incremental increase in tailoring power should cost only a small incremental investment of learning, and the whole slope should be climbable in place, with the tooling the user already runs (the spreadsheet example: everyone who can open a spreadsheet is running the full editor). Volvelle's layers already form such a slope, but the two commitments that make it load-bearing are scattered across documents and phrased as developer conveniences rather than user-agency requirements: that bundles carry their sources (§4 lists `.tal` and graph sources among bundle files, never saying why), and that the tooling to *use* those sources exists where the user is. This proposal pins both, names the ladder, and states the conformance consequence.

**The ladder** (each rung in place — same device, same files, no separate development environment, no network):

1. **Use** — run the ROM as shipped.
2. **Edit the data** — the ROM's working files are plain text; `edit.rom` opens them in place (the spreadsheet's editable-input-cell rung).
3. **Edit the configuration** — themes, key: value config files, front matter; same tool, shallower files.
4. **Compose tools** — plumb verbs between ROMs, then `.fbp` graph sources edited in `edit.rom` and compiled by P10's `fbpc`; the graph is data, so this rung needs only a compiler ROM.
5. **Derive the software** — edit a bundle's `.tal` source in `edit.rom` and reassemble with P5.3's drifblim; reinstall into `sys/app/<slug>/` by moving files. ROM sources are small by platform discipline (`utility.md` §8: modules under ~200 lines, static buffers budgeted), which is what keeps this rung human-scale rather than a codebase-tour.

**Sources are part of the product (sharpening §4, not changing it).** The bundle's `.tal` sources, graph sources, and schemas ship in every bundle — repository, tar envelope, and RRCP payload alike — because the platform's promise is that *any installed app is inspectable and derivable on the device that runs it*, not that developers get convenient repo layouts. The consequence is a **self-consistency check**: a bundle whose `src/` does not reassemble (P5.3 drifblim, deterministic) to its committed `<slug>.rom` — and whose graph sources do not compile to its shipped graph artifacts (P10) — is corrupt in exactly the P14 sense, detectable by the same GC-time verification pass and reported the same way (`[ MISMATCH: SOURCE ≠ ROM ]`). Reproducible assembly makes this check pure byte comparison: the signed manifest pins `rom_sha256`, and the source is the derivation input that must reproduce it. A21 already commits both sides; this proposal makes their agreement a verified property of the *installed bundle*, not only of the build farm.

**The toolchain ships with the platform.** `utility.md` §8 already prefers headless ROM tools because "the same tools run identically on every host and on-device with nothing but a VM" — this proposal makes the platform actually ship them: a Volvelle platform install includes, alongside `edit`, the derivation toolchain as ROMs — at minimum the assembler (P5.3) and the graph compiler (P10) — obtainable offline through the ordinary channels (platform bundle, spool, sneakernet) wherever they are not preinstalled. The requirement binds the *platform bundle set*, not every host kernel: a bare `uxnemu` on a desktop need not bundle drifblim, but a Volvelle device (the T-Deck Max profile) must carry the rungs, because the device is the environment the slope exists for. Each tool is an ordinary one-job ROM (HIG §1.2) invoked per derivation — nothing runs resident.

**The honest cliff.** Rung 5 is a real cliff: uxntal is a programming language, and no slope rhetoric flattens that. The malleable-software answer is communal, not technical — not everyone climbs; the signed-release model (rngit manifests, `factotum-like.md` §2.2) plus P15's carried renderers make "ask your community for a derived ROM" the sanctioned relief path, and in-place AI assistance (the essay's kitchen argument: a malleable environment is what makes generated code useful) lowers the climb for those who use it. The ladder's job is that rungs 2–4 carry most real needs without ever reaching the cliff.

Scope guard: no new file formats, no new devices, no changes to §4's bundle layout (the sources already ship — this proposal states why that is normative, adds the installed-bundle consistency check, and binds the platform to shipping the toolchain). Adoption would edit `utility.md` §4/§6 and fold the toolchain-shipping clause into P5.3/P10 at their adoption.

## P17 — Casual snapshots: reversible user data, tiered by host

*Owning specifications: `context.md` §3.2 (file device choke point — the interception hook), `utility.md` §7.6 (spool conventions — the delegation path), `reader.md` §2 (GC integration), `hig.md` §7.3 (destruction confirmation), with proposals.md P14 (same GC-pass machinery, different threat) as sibling. Status: proposed, unimplemented — nothing depends on this text yet.*

Motivation: day-scale accidents — a bad edit saved over a journal, a file deleted from the files ROM, a bulk import gone wrong — currently have no recovery path: HIG §7.3 confirms *before* the fact, app.md §7.4's recovery journal covers only the in-session buffer, `Ctrl+Z` is desktop-only and in-memory, and rngit versions only repos the user has put under version control. The platform's reversibility story (a permacomputing principle: favor transformations that can be undone) stops at the file boundary. Plain text makes this cheap to fix: a snapshot is a file copy, diffable with the tools already on the device, and a day of edits to prose-sized files is a few kilobytes. The design constraint that shapes everything else: **local snapshot generations are exactly expensive on the hosts where they are least needed** — a constrained device's SD space is scarce, but its synced content already exists on the gateway, so the marginal protection of a local mirror is lowest where the storage cost is highest. Tiering is therefore not a compromise but the design.

**The convention (one root, daily generations, bounded retention).** The host maintains a snapshot root — `snapshots/<YYYY-MM-DD>/<path>`, mirroring the user-data namespace it protects — written at the same file device choke point the context engine hooks (§3.2): when a protected file is replaced or deleted, its current bytes are copied into today's generation before the change lands; a nightly sweep (clock-chime wake, `launcher.md` §3.3) snapshots files changed since the last generation. Retention is bounded and plain: N daily generations (default 14) under a size budget, pruned by the same GC pass as P14's verification. What is protected: **user-authored data** — notes, journals, contacts, calendars, configs, themes, ledger files. What is deliberately not: caches, spool queues, derived projections, and content-store items — those are refetchable or reproducible, so mirroring them only spends scarce bytes twice; their loss/decay stories are P14's and the spool's, not this one's.

**The host tiers** (same observable-states rule throughout: the user can always see which protection is active and why):

* **Capable hosts (desktop, mobile, PWA/web) — full local generations.** Real filesystems, cheap storage: the full convention above. Restore is not a feature, it is the absence of one — `snapshots/<day>/<path>` is an ordinary plain-text file any ROM can open, diff, or copy back over the live path; no restore UI is specced because `edit.rom` and the files ROM already are one.
* **Constrained hosts (firmware/MCU, e.g. T-Deck Max) — snapshot by delegation.** No local generations. When a protected file changes and the spool is present, the host ships the changed bytes (or the diff-sized file) to the user's own gateway as a `W`-grade spool job — backup-by-sync, riding RRCP custody and Reticulum's end-to-end encryption to a store the user already owns. Marginal cost: one bulk-grade bundle per change session, within the existing grade discipline. When the spool is absent, the device says so — the files ROM shows `[ SNAPSHOTS: DELEGATED ]` or `[ SNAPSHOTS: OFF ]`, never silent protection or silent absence (the §7.5 grammar).
* **Standalone bare hosts (no spooler, constrained) — off, visibly.** No snapshot duty at all; the state token says `[ SNAPSHOTS: OFF ]`. The user's protection is the same as today's, but named.

**Trust posture.** Snapshots stay wherever user data already lives: plain text on capable hosts, the user's own gateway via RRCP custody on constrained ones — never a third-party service, never a new trust relationship (the same "delivery is custody hand-off" model as every other spool payload, `comms.md`). Encrypted-at-rest user areas snapshot as their ciphertext, not their plaintext. Delegation inherits Factotum/Dacar policy like every other host-side job; a ROM never learns snapshots exist.

Scope guard: no new file formats (a snapshot is a plain copy at a conventional path), no delta compression or content-addressed stores (plain copies; the platform's text discipline keeps them small, and cleverness here would cost more than the bytes save), no ROM-visible contract change (the duty is host-side behind the existing choke point), and no restore UI (opening yesterday's file is not a feature). Adoption would add the choke-point duty to `context.md` §3.2 or its owning spec, the delegation job shape to `utility.md` §7.6, and the state tokens to the §7.5 degradation vocabulary.

## P18 — Schema evolution: ROM-facing shapes are pinned, adapters absorb drift

*Owning specifications: `file_formats.md` §1.1 (permacomputing invariants — this extends invariant 3), `utility.md` §7.14 (types & schemas), with `app.md` §7.1 (the ROM's platform-compatibility degrees, fields `56`/`57`) and `components.md` P1 (the adapter component set) as dependencies. Status: proposed, unimplemented — nothing depends on this text yet.*

Motivation: the platform freezes ROM binaries for the life of the hardware — "hosts upgrade, never ROMs" is stated for crypto (`factotum-like.md` §1) but has no counterpart for *data*. Yet canonical formats evolve: a recfile gains a field, `contacts/index.tsv` (a compiled Uxn lookup table with a pinned column layout, `comms.md` §2.2) gains or reorders columns, a TSV projection changes units. An old ROM reading new data is the permacomputing failure mode the whole platform exists to prevent, and today only two scattered rules cover it: unknown keys are ignored in `open` requests (`app.md` §7.6) and the reader converts every foreign *format* to Markdown before Uxn sees it (`reader.md` §1). The Cambria lesson (Ink & Switch): separate the write shape from the read shape, and translate live rather than migrating. Translated to Volvelle's idiom: the canonical file is free to evolve; what ROMs read is a degree-pinned projection served by host-side graphs — the same principle the reader already applies to formats, applied one level down to schemas.

**Rule 1 — additive evolution is the default, and tolerance is the ROM's duty.** Fields and columns append; they never rename or reorder. Every ROM-side parser skips unknown fields, unknown columns, and unknown keys — the existing `open`-request rule generalized to all canonical formats as a normative parser requirement (`file_formats.md` §2 gets the clause). A format change that only appends requires no adapter and breaks nothing.

**Rule 2 — ROM-facing shapes are pinned by the ROM's declared degree.** The platform-compatibility degrees in metadata fields `56`/`57` already declare what platform generation a ROM targets; this proposal gives them a second reader: they pin the *data shapes* the ROM was compiled against — column order, field names, units, date formats. The host serves every installed ROM its declared shape, the way a C library keeps its ABI. Where a shape must break (a genuine syntax correction, a semantic fix that appending cannot express), the canonical file moves forward and the host's ingest graph materializes the old-shape projection alongside — exactly how `pim.md` §3.3's derived indexes and the reader's materialized views already work. Projections are caches: GC retires a legacy projection when the last installed ROM declaring its degree is gone.

**Rule 3 — incompatible changes are absorbed by adapters, and never by rewriting user files.** The translation lives in the bundle's `graphs/` — inspectable, diffable, ordinary data — using the P1-shaped streaming component set; nothing is hidden in host code or a schema registry (invariant 3's no-external-registries rule). And the permacomputing line Cambria earns: **bulk migrations of user data are not a compatibility tool.** Upgrades never rewrite a user's notes, contacts, or journals into new shapes; the canonical format's new shape applies to newly written data, adapters bridge reads of old data, and both coexist as plain text until old data is naturally rewritten by its owner. Migration-as-rewrite is how platforms eat user trust; live translation is how this one refuses to.

Scope guard: no version lines in user-facing files (formats stay header-free and human-authored; the degree in the ROM metadata is the version carrier), no new device, no registry — the projection table is host state like any other materialized view. Adoption adds the parser-tolerance clause to `file_formats.md` §2, the shape-pinning sentence to §1.1 invariant 3, and the projection-GC rule to the retention/GC section of the owning spec.

## P19 — `context.rom`: the context explorer, usage stats, and the gamification refusal

*Owning specifications: `context.md` §4 (`sys/context/` contract), §8 (ROM surfaces), `hig.md` §2.5 (calm craft), with `utility.md` (bundle tier) and `design-rules.md` §6 (layout audit) as dependencies. Status: proposed, unimplemented — nothing depends on this text yet.*

Motivation: two debts the context engine carries. First, its learnings surface only in fragments — the launcher suggestion row, reader sidenotes, lock-screen spokes — with no place a user can see the whole of what the engine believes and answer the obvious question, *why is it showing me this?* The `sys/context/why` file already exposes inspectable scoring breakdowns (§4), but no ROM renders it. Second, the self-telemetry pattern proven by mainstream calm launchers — screen time, unlocks, and breaks charted against your own usual, with no goals, streaks, or grades — is exactly what the §3.4 lifecycle events could power, and the *refusal* of gamification deserves normative status before any stats view exists, so it cannot slide into badges later.

**The refusal clause (normative).** Usage context may count, and may compare only against the user's own decayed history (the §6 counters already compute "usual"). It MUST NOT carry goals, streaks, badges, celebrations, leaderboards, population comparisons, or proactive notifications about usage; rendering is neutral notation, on demand, in a view the user opens — never pushed, never an ambient token beyond the ones already specified. The rationale is the platform's attention stance: the context engine exists to anticipate the user, never to optimize her. Lands as a clause in `context.md` §8 and a sentence in HIG §2.5.

**Usage projection.** `sys/context/usage` joins the §4 contract — a day-row TSV (unlocks, foreground sessions, foreground minutes, longest break; today plus a 14-day window; each count beside its decayed baseline), written by the synthesizer on the slow tick, gated by the existing `context.activity` capability — no new capability name, same never-syncs and encryption rules as every other context store.

**`context.rom`** — a first-party utility (utility.md tier) with one job: *show what the engine believes, and let the user correct it*. One static frame per `design-rules.md` §6 (macro/micro in one view — no dashboard, no drill-down): posture and space headline; the `focus` ranking with the `why` breakdown rendered inline per row ("ranked #2 — underway × logbook, 3 mornings"); `related` subjects; the 14-day usage table with baseline deltas. Corrections are the declared-intent rung of the §2 precedence ladder, not a ranking editor: each row offers `nudge` (exists, §7) and one new admin-gated plumb verb, `context forget subject=<id>` — zeroing the decayed counters for one association so wrong learnings fade immediately instead of after their half-life — beside the existing `context posture override=` and the settings app's reset. A correction is a write to the engine's inputs, which is why "correcting bad learnings" needs no new mechanism, only a surface.

**Gating unchanged in shape.** The ROM gets `env`+`space`+`activity` under §5's first-party defaults; correction verbs are `context.admin`-gated at the plumb resolver, so it is read-only until the user grants it — a deliberate act, per §5. The settings app keeps its exclusive `ignore`-file mount; what this proposal adds is policy-gated verbs, not a second admin mount.

Scope guard: no new capability names, no algorithms touched (§6 stays DEFAULT, not contract), no ambient usage tokens, and no second stats surface — usage renders in `context.rom`'s single frame and nowhere else.

## P20 — Pager profile for the sleeping frame

*Owning specifications: `notifications.md` §3 (surfaces) and §5 (global alert modes), `launcher.md` §5 (`lock.rom` broadsheet & radio piggyback). Status: proposed, unimplemented — nothing depends on this text yet.*

Motivation: under `watch` and `silent`, an arrival the mode allows through — a `vip` sender, a Winlink Flash (`Z`), a `level: error` vessel alert, the exact §5 allow list — currently surfaces only as an updated badge and a refreshed broadsheet header at the next wake window. The device is calm but deaf: on a night watch or a sleeping bench, the user learns of the message when she next looks, which for the watch use case is the difference between calm and missed. The pattern to adopt is the pager mode from mainstream calm launchers: allowed arrivals page the sleeping screen, one page at a time, with no lockout mechanics — translated here to the sleeping frame Volvelle already has, the zero-milliwatt `lock.rom` broadsheet.

**The behavior.** When an allowed arrival lands while locked (in the same radio-piggyback wake window §5 already batches), the sleeping frame pages once: a single full-frame **inverted** page card over the broadsheet — sender, channel, subject line, ship time — held for a bounded dwell (default 60 s), then reverted by one full refresh back to the broadsheet. No animation, no partial-refresh series (§1.2 cadence); one page costs one extra full refresh inside a wake window the piggyback already opened. Multiple arrivals while asleep queue: the card shows the newest, the broadsheet's unread counters carry the rest — one page at a time, never a slideshow. Under `watch`, the buzzer fires per its own §5 table (vip and Flash signal); under `silent`, the page is visual only. Holding Softkey 1 during the dwell dismisses the card and returns to the broadsheet; the card never unlocks anything — it is content, not a session — and waking properly still goes through the ring or passphrase.

**Degradation.** Hosts without the lock projection or the file-change wake degrade to exactly today's behavior — badge updates, broadsheet on next wake; the pager is a rendering rule for arrivals that already wake the frame, never a reason to wake it. Hosts without a buzzer are unaffected (`notifications.md` §6: visual first).

Scope guard: no new alert mode (the pager rides `watch`/`silent` semantics as written), no actuator or mode-table change, no auto-unlock, no per-message refresh storm (queuing rule above); adoption lands as one subsection in `notifications.md` §3 and a rendering rule in `launcher.md` §5.

## P21 — The review stroll: "on this day" across daily notes, ledger, and reader history

*Owning specifications: `pim.md` (daily-note convention), `reader.md` (review view over feed/archive history), `file_formats.md` §4.5 (ledger dates), `app.md` §4.4 (byte-offset pagination), `app.md` §7.6 (deep links). Status: proposed, unimplemented — nothing depends on this text yet.*

Motivation: the platform stores everything dated in plain text, but nothing walks it. The Techo/linear-review habit — walking leisurely backwards through your own timeline to see what you forgot, when a topic began, what you were reading five years ago — has no Volvelle surface, despite the machinery being exactly right: byte-offset pagination (`app.md` §4.4) makes every past document openable at an exact position, Maildir filenames carry timestamps, ledger entries carry dates, and daily notes are date-named files. This proposal adds the strolling view, not a database — the query is grep-shaped over date-named plain text.

**The daily-note convention, pinned.** `notes/journal/YYYY-MM-DD.md` — one Markdown file per day under the user tree (`pim.md` notes conventions), created on first note of the day, optional frontmatter, ordinary CommonMark renderable by `reader.rom` and external editors (Obsidian vault-compatible, per the §7.14 format rationale). The convention exists in practice; this proposal gives it a normative home so the review view and external tools can rely on it.

**The review view.** A `review` mode answers one question per frame — *what happened on this calendar day, across years?* One static frame (design-rules macro/micro): the date as headline, then grouped rows — daily notes that exist for that day across all years (`2021-12-07.md`, `2023-12-07.md`, …), feed items whose Maildir timestamp or ledger `Published-At`/`Fetched-At` lands on that calendar day (the feed Maildirs already keep history per §9.4's dedup design), and ledger transactions dated that day (§4.5). Each row is an ordinary plumb-open (`to: reader path: notes/journal/2021-12-07.md`, byte offset included per §7.6), so deep links, `.snarf`, and sharing work unchanged. Absence renders as `[ NO NOTE THIS DAY ]`, never silence — and honestly: retention classes (§2) mean pruned feed history cannot resurface, so the view shows what survived, tombstones included.

**The stroll grammar.** Reuse the reader's existing keys, no new chrome: in review mode, `[` / `]` step the same calendar day backwards/forwards one year (the document-level prev/next keys gaining a date-space meaning); the day-step keys walk day by day backwards through time — the leisurely walk is literally pressing the same key. Today is one `Esc` away; the mode is entered from any dated document (`5 years ago today` is a one-tap affordance on a note or feed item carrying a date) and from the reader's command bar (`review 12-07`).

**Capture shortcut.** The stroll is only half the habit; the other half is starting today's note in one action. The notes ROM (the owner of the `notes/` tree) exposes a `daily` affordance — one command-bar verb, bound in its manifest table — that writes the ordinary plumb: `to: edit`, `path: notes/journal/<today>.md`, `cursor: end` (§2.8's append position — a daily note opens where you left off, ready to continue). A not-yet-existing day file opens as an empty buffer and is created on first save; no separate new-file step. The verb and the platform pinned-shortcut mechanism (`volvelle://edit/open?path=…`) produce the identical plumb, so the same affordance is pinnable on the launcher grid or an OS home screen; the notes-app verb is simply the canonical path. No capture mode, no template system — the shortcut is routing, and the note is plain Markdown the moment it exists.

**No new index required.** The bounded scan is over date-named filenames, Maildir timestamps, and ledger date fields — all plain text; a small `var/cache/review.tsv` projection MAY cache per-calendar-day hits under the existing cache discipline (§2), rebuilt like every other projection. Scope guard: no new formats, no database, no template or capture modes, no dates inferred from content — a document participates in the stroll only via its filename, Maildir timestamp, or ledger date.

## P22 — Docs surfaced to the user filesystem

*Owning specifications: `utility.md` §4 (the bundle: README, CHANGELOG), `pim.md`/`reader.md` (user-tree conventions), `reader.md` §4 (Markdown subset rendering) and `fonts.md` (mono atlases) for the rendering clause. Status: proposed, unimplemented — nothing depends on this text yet.*

Motivation: the UNIX/Emacs convivial norm is that the system documents itself — comprehensive documentation lives on the machine (man, info), not out on the web. Volvelle's documentation is already plain Markdown, already renderable by `reader.rom` — and then left in the repository. The rule this proposal pins: **docs are files in the user's filesystem, never a hidden help system.** Documentation the user cannot open in `edit.rom`, grep, diff, sync, or read offline is documentation the platform is keeping from her.

**Rule A — bundle docs stay in the installed tree.** A bundle's `README.md`, `CHANGELOG.md`, and any `docs/` it ships are part of the installed bundle directory (`apps/<id>/`) — already the working root, already the user filesystem by construction. The normative addition: install flows MUST NOT strip or relocate them into opaque stores, and the launcher's About surface (P23) opens them as ordinary files. An app that documents itself is one `reader.rom` away; nothing new is built.

**Rule B — the platform ships its manual as files.** The platform's specification collection (this `docs/` tree) installs into the user data space under `docs/volvelle/` — the same plain Markdown, updated at platform update, synced at the user's discretion like any other plain-text directory. The on-device manual is `reader.rom` pointed at `docs/volvelle/`; search is the reader's existing search; repair is `edit.rom`. No help overlay, no contextual tips, no built-in viewer — the convivial seed is the directory, and tending it is ordinary file work.

**Rule C — fenced blocks render in the mono atlas.** The prerequisite: `reader.md` §4 gains one rendering rule — fenced code blocks render in the canonical mono cut (`fonts.md` `atkinson-mono-*`), so ASCII and box-drawing diagrams survive on the 1-bit panel with alignment intact. This matters beyond code: bundle READMEs and the platform specs are full of ASCII figures, and graph documentation is about to make it load-bearing — MicroFlo and uxnflo graph docs embed ASCII diagrams of their topologies (and P10's `fbpc` MAY emit one as a render target later). A proportional-font rendering of a graph diagram is a broken manual; the mono clause is what keeps Rule A and Rule B honest.

Scope guard: no new formats (docs are provenance-free Markdown), no contextual-help UI, no per-ROM help overlay, no forced sync of the docs directory (it is ordinary user data with ordinary retention).

## P23 — Provenance made visible: maker, release, and vendored manifests

*Owning specifications: `hig.md` §8 (ROM manifests & identity strings), `utility.md` §6 (vendoring; `vendor/vendor.rec`), `launcher.md` §4 (launcher rows & long-press context menu). Status: proposed, unimplemented — nothing depends on this text yet.*

Motivation: every Volvelle bundle already carries the ghost of its maker — the metadata strings name an author and date, the rngit release manifest attests them cryptographically, and `vendor/vendor.rec` records every vendored dependency with its license, source, hash, and one-line justification — and none of it is user-visible. Provenance that never renders cannot build the reputation relationship the platform's own trust model assumes: `policy.ndb` rules are keyed by `author=`, but a user granted no way to *see* authors is writing policy blind. The convivial-objects point, made concrete: an app should feel inhabited by its maker, and its dependencies should feel inhabited by theirs.

**The surface: an `About` card.** The launcher's long-press context menu (which already carries the plumb actions) gains an `About` row rendering one static card per bundle: name, author and date (metadata strings), release attestation — `signed by <author>` with the manifest's key prefix, or the honest `unsigned / anonymous` per `factotum-like.md` §2.2 — the summary, the platform-compatibility and bundle degrees (fields `56`/`57`/`58`), the ROM size, and the vendored list: one line per `vendor.rec` record (`Name`, `Version`, `License`; source scheme on demand). The EUPL license-compatibility question — which licenses did this bundle bring into my house? — becomes answerable on-device, from a file that already ships.

**No new machinery.** The card is a renderer, not a verifier: Factotum verifies release manifests at load (`factotum-like.md` §2.2) and the card reads the attested record; `vendor.rec` is already specced field-complete and hash-verified at build time (`utility.md` §6). First-party ROMs without bundles (system ROMs) render their metadata card only. Nothing here changes what is signed, stored, or checked — only what is shown.

Scope guard: one card, no per-dependency drill-down beyond the source field, no signature-verification UI (install already verified), no badge or trust-score rendering — the card states provenance the way the platform states everything else: plainly, and without judgment.

## P24 — Distill jobs: companion heavy compute as RRCP spool jobs

*Owning specifications: `utility.md` §7.6 (the ROM boundary & spool) and §7.13 (capability-based spool routing & `host-link`), `components.md` §6 (`rrcp/*` envelope & retention classes), with `reader.md` §9 (custody lifecycle — the reference instance) and `context.md` CE6 (the privacy boundary, reaffirmed) as dependencies. Status: proposed, unimplemented — nothing depends on this text yet.*

Motivation: the platform's proven heavy-compute offload pattern exists in exactly one place, as reader-local machinery — `doc-convert` and fetch jobs with their custody lifecycle (§9.2) and quality gates (§9.4). Every future heavy capability would have to re-invent the same mechanics per bundle: transcription of logbook dictation, tag/entity sidecars for the context engine's subject inputs, place→grid gazetteers, and enrichment on companions whose platforms ship ML runtimes (macOS NaturalLanguage/Core ML/Foundation Models, Android AICore/Gemini Nano, vendorable TFLite). Meanwhile `context.md` CE6 — context never syncs, no exceptions — correctly blocks syncing learning state, and must keep blocking it: behavioral counters are device-scoped by semantics as much as by policy, and the spool is exactly the path that crosses bearers, sneakernet sticks, and other people's machines. But CE6 forbids syncing *behavior*, not computing over *content*, and the reader pattern already shows what may cross a bearer: user content out, distilled plain text back. This proposal names that pattern once, platform-wide, so reader becomes its first instance instead of its only special case, and platform AI gets a sanctioned entry point that never opens into a ROM surface or a context store.

**The envelope is the existing spool job.** A distill job is an ordinary `spool/out/` job (`key: value` plain text with the `--end--` terminator, `utility.md` §7.6) whose `schema:` names the bundle-carried JSON Schema and whose family follows the convention `distill/<kind>` — `distill/doc`, `distill/transcribe`, `distill/tags`, `distill/gazetteer`. The RRCP envelope carries it unchanged: grade, ttl, custody flags, and the Dacar `cap` are `components.md` §6 concerns, and replace-class results ride the existing retention classes in `args` (a device rejoining after days downloads one snapshot, never a backlog). The ROM-facing grammar stays trivial per constraint 16 — the family schemas are host-side contracts. Reader's `doc-convert` renames to `distill/doc` at adoption: behavior unchanged, one family prefix instead of a private name.

**Custody routing by advertised capability.** A host that can compute a family advertises it — a `Distill: doc` routing-hint metadata line (the P2 hint pattern, beside P7's `Handles:`) surfaced through P6's graph-maintained `spool/ctl`. A constrained origin queues the job at grade `G`/`W` with a days-scale TTL; any paired host that advertised the family may accept custody over host-link (`utility.md` §7.13), on any bearer including sneakernet. The custody lifecycle is RRCP's own, already normative: PENDING → custody → `DONE`/`TOMBSTONE`, CCS release, `seen/` replay absorption — nothing new. Per-family escalation states follow reader's `state: NEEDS_BROWSER` precedent: an accepting host that lacks the engine for a job holds custody under `state: NEEDS_MODEL` so a more capable peer can pick it up.

**Results are plain files in the synced tree, never envelopes.** The accepting host writes distilled artifacts — Markdown, headered TSV, Netpbm, per `utility.md` §7.15 — into the already-synced working tree at content-addressed paths (`var/cache/<family>/<input-hash>.*`, or beside the subject), replace-class with a monotonic `rev`. The origin's placeholder is replaced when the file arrives (reader §5.2 is the reference pattern); spool carries only the job out and custody signals back. ROMs read files, never result envelopes.

**Provenance and the gate (normative).** Every distilled artifact carries provenance lines (`computed-by: <tool>/<version>` and the computation date) in its header or sidecar — P23's ethos extended to machine-derived content — and advisory consumers render staleness per `utility.md` §7.9. Before an artifact may enter the synced tree it passes the family's validation gate (reader §9.4's precedent: never store a broken result — a challenge page in, junk tags out, both poison what the origin's passes will learn from); a failed gate holds custody, escalates, or tombstones, never writes. Artifact identity is by input, not bytes: cache keys are (input content hash, family), so re-runs converge even when the engine is nondeterministic — an LLM-tagged subject is advisory, provenance-stamped, and regenerable.

**Inputs are user content only; CE6 holds unchanged.** A distill job's input must be user-authored content the ordinary `rrcp-sync` already carries, or bounded bytes inside the envelope graded per the bulk threshold. `sys/context/*` files, event rings, and learning counters are never inputs, never outputs, never subjects. The boundary rule, written as a principle so it generalizes: **sync eligibility follows the provenance ladder** (`context.md` §2) — declared intent and derivations of *content* may cross a bearer; derivations of *behavior* never do. Distillation computes features of things; each device computes features of its own behavior over things, locally.

**Engines are implementation freedom.** Which engine accepts custody and how it computes — PyMuPDF + OCR, transcription models, `NLTagger`/`NLEmbedding`, Core ML, Foundation Models, Gemini Nano via AICore, a vendorable TFLite model, or plain `awk` — is companion-internal, invisible to the job author and the origin device. Platform OS libraries ride the existing adapter exception (SDL2, NDK, CoreBluetooth); GMS-bound ML Kit stays excluded on F-Droid-path Android builds (`platform_android.md` posture). The same companion host may use its platform ML stack both for its own local context passes (context.md §6 agility — hosts MAY differ in scoring internals, contract frozen) and for distill custody; both are host-side, both behind the frozen plain-text contract. Origins must degrade standalone forever: zero distill results is a supported steady state — placeholders and staleness notation, never breakage, and nothing in a bundle manifest's `needs=` line may require a distill family.

Scope guard: no new RRCP verbs, wire formats, or envelope changes; no result envelopes consumed by ROMs (results are files); no scheduling, streaming, callbacks, or retry framework — the custody lifecycle already bounds retries and the no-immediacy delivery rules (`utility.md` §7.6) stay; no device-side learning code is required to consume sidecars (the existing tag-hash and grid-match passes suffice); no context-store inputs, ever (CE6, "no exceptions" — revisiting that would be a new numbered decision, not an extension of this proposal); no requirement that any host implement any family — advertising is optional, and absence degrades to the placeholder floor.

## P25 — Experiment: reading EPUB as EPUB, in-ROM

*Owning specifications: `reader.md` §1 (Markdown interchange principle) and §8 (streaming format adapters), `utility.md` §6.6 (vendoring) and §7.15 (ecosystem-native formats). Status: proposed, unimplemented — nothing depends on this text yet.*

Motivation: the storage half of the book question is already settled and worth stating as settled: the reader keeps `books/<slug>.epub` as a Class A permanent library and ZIM archives as `.zim` (`reader.md` §2), framing converted Markdown as an LRU cache. That is `utility.md` §7.15's ecosystem-native rule applied where it fits best — non-editable, read-only media does not need plain-text repairability, because nobody edits it; what it needs is portability and independence from our software staying alive. An `.epub` or `.zim` on a sneakernet stick opens in Calibre, KOReader, or Kiwix on any OS, for people who have never heard of Volvelle — the file is the artifact, shareable as-is, and it stays readable long after the platform is gone. The consumption half contradicts this posture: §1 requires all external formats be converted "before reaching Uxn", so §8's EPUB adapter (ZIP central directory, OPF spine, miniz inflate, SAX HTML→Markdown) must be implemented natively by every host — five independent implementations of the same parser (constraint 16's exact failure mode: "a complex contract is incorrect in different ways on different hosts"), and the standalone ladder tops out unable to open a book in bare `uxnemu`. Upstream feasibility for the alternative now exists: [nxu's `epub.tal`](https://git.phial.org/d6/nxu/src/branch/main/epub.tal) demonstrates pure-Uxntal XML/XHTML parsing with callback vectors, from one of the Uxn implementation's own maintainers, alongside `tar.tal` proving container parsing at this scale; MIT licensing confirmed by the author — Eiríkr Åsheim's written statement ("Feel free to copy this code under the MIT license", copyright 2020–2026) covers the whole [nxu library set](https://git.phial.org/d6/nxu), so it is acceptable to vendor now; the formal upstream license file is not yet published, so this written confirmation is the license record carried into the `vendor/vendor.rec` License-field discipline until it lands. The genuinely missing piece is the container layer: per-entry DEFLATE inflate in Uxntal (upstream `lz.tal` targets ULZ, not DEFLATE). This proposal marks the in-ROM path as an experiment, keeping §8 normative until it graduates.

**One rendering format stays.** The Tal path parses XHTML and feeds the reader's existing Markdown emitter — the ROM still renders strictly CommonMark (§1), and positions stay keyed to the emitted Markdown stream, so byte-offset pagination (`app.md` §4.4) and cross-host progress sync are unaffected. EPUB is a source container, never a rendering format; XHTML is parsed, never rendered.

**The piece to build is the container layer.** ZIP central-directory seeks ride the Varvara File device offset fields; per-chapter DEFLATE inflate runs in Uxntal with bounded buffers (the 32 KB sliding-window budget the §8 adapter already uses is the target); OPF spine order maps to the same virtual `index.md`/`chNN.md` layout, so shelf, TOC, and `[Prev]`/`[Next]` footers are unchanged.

**Vendoring and graduation.** Vendor the upstream files under `vendor/` with a `vendor/vendor.rec` record (`License: MIT`, source pinned to the phial repository — the author's written MIT confirmation is the license record; if the eventual upstream license file contradicts it, re-vendor or remove before shipping); assemble with the vendored assembler. Graduation criteria, before §8 may change: headless TAP tests over fixture EPUBs asserting the emitted Markdown, and the on-device budget assertion — a chapter inflates inside the cooperative tick budget on the T-Deck Max. On graduation, §8's EPUB row flips its DEFAULT to the Tal path with the native adapter demoted to the fallback for hosts that cannot meet the budget; the acceptance test is the standalone ladder — bare `uxnemu` opens a book.

**ZIM stays host-side, explicitly.** Zstd/XZ cluster decompression and native-index queries are far beyond a bounded Tal budget; ZIM remains a host adapter and stays `.zim` on disk. The storage rationale — share as-is, outlive the platform — applies to it unchanged; only its consumption stays host-side.

Scope guard: no format changes on disk (`books/` stays `.epub` as the canonical copy, Markdown remains cache); no new device contract — the experiment is pure ROM + File device, portable across every host by construction; no ZIM in-ROM ambitions; no second rendering format; no specification change until the graduation criteria pass — until then this entry is an experiment and §8 remains normative.

## P26 — Verb-scoped dispatch: every entry point is a plumb (`View` / `Edit` / `Attach`)

*Owning specifications: `launcher.md` §2.8 (`sys/plumb` & the `open` request), `app.md` §7.6 (deep links & argv), `comms.md` §6.1 (routing table), `hig.md` §8.1 (manifest vocabulary), `file_formats.md` §2 (filenames), with proposals.md P2 (`Plumb:` hints), P7 (`Open As …`), and P12 (OS capture targets) as dependencies. Status: proposed, unimplemented — nothing depends on this text yet.*

Motivation: the dispatch machinery has all the pieces but no unifying rule. P7 gives a content-kind fallback lane for unresolvable plumbs; P12 wires OS capture targets but hard-codes the destination (`to: reader`); the routing table (`comms.md` §6.1) smuggles intent into prose ("Markdown *with edit intent*"). Three shapes of app capability don't fit one flat `Handles:` relation: **view** is kind-specialized (many narrow ROMs — reader for `.md`/`.epub`/`.zim`, an image viewer for `.pbm`/`.svg`, an audio player for `.mp3`); **edit** is class-broad (`edit.rom` claims *any* plain text, so its claim is a class, not a list); **attach** is destination-free (mail and chat accept pretty much any file, because the destination is whichever ROM is composing). The rule this proposal pins: **the verb is part of dispatch**, and every entry point — ROM plumb, `volvelle://` URI, drag-and-drop, system share, argv — normalizes to the same plumb-shaped message, resolved by the same host-side machinery, exiting as the target's `open` file.

**One normalization rule.** Every entry point produces one message shape; resolution (slug pass, then P7's pending-dispatch lane) is identical regardless of origin:

* **ROM `sys/plumb` write** — already the form.
* **`volvelle://` URI** — percent-decoded into the same keys. Today only `volvelle://<slug>/open?…` is defined (target pre-resolved); the target-less form `volvelle://open?path=…&verb=edit` becomes legal and flows through the same resolution ladder as a dropped file.
* **argv (bare Varvara)** — Console type `0x2` delivers the same key grammar (`app.md` §7.6); a ROM that handles the `open` contract handles argv for free. The degrade ladder for any ROM is argv → `open` file → plumb.
* **Drag-and-drop / system share / open-with** — the only entry points that carry *bytes* rather than a path: the host materializes the file into the landing directory first, then emits a `path:`-only message (below). No ROM ever sees a host URI or a temp path.
* **Message keys:** `verb: view|edit|attach` (absent = `view`), `path:` (relative), `to:` (optional — absent means unresolved), `origin: host|volvelle|external`. The verb is a dispatch-side key, distinct from `mode:` (the target-defined context hint, unchanged).

**Verb-scoped declaration lines** (P2's hint pattern, adopted into the metadata-block budget of `hig.md` §8.1; P7's `Handles:` line becomes the `view` verb):

* `View: md,epub,zim,audio/mpeg` — kinds the ROM renders read-only; this is P7's chooser vocabulary.
* `Edit: text` — kinds the ROM opens writable. Class claims are the point: `edit.rom` declares `text` once instead of enumerating extensions forever, and binary-kind ROMs declare nothing.
* No `Attach:` line exists — the attach verb's handler is always the requesting ROM's own compose surface, so there is nothing to declare and nothing to choose.
* **Kind grammar (pinning the question P7 leaves open):** comma-separated list; each item is an extension (`md`), a MIME type with wildcards (`text/*`), a bare top-level class (`text` ≡ `text/*`), or `*`. Chooser rows sort by first match in declaration order; kinds come from the filename extension plus whatever MIME the delivering OS declared — never from content sniffing.

**Resolution ladder per verb** (all host-side; `to:`-absent messages queue as P7 pending dispatches and the chooser resolves them):

* **view** — `View:` matches → the P7 chooser → *Open raw* as the floor. The default verb of a file tap.
* **edit** — a class claimant (`text`) → direct dispatch, no chooser; no claimant (binary kind) → degrade to `view` rather than dead-end.
* **attach** — never dispatches: the requesting ROM's compose flow opens the file picker, and the chosen file follows `comms.md`'s attachment conventions (`X-Volvelle-Attachments`, `media/` staging, >16 KB into `W`-grade custody bundles) — bulk policy, not handler capability, governs it.

**Verb defaults per surface.** A file tap in any list view is `view`; the long-press context menu (the launcher's existing menu, `launcher.md` §4) gains `Edit` / `Open As…` / `Attach…` rows emitting the corresponding verb; compose views emit `verb: attach` straight into their own attachment staging and never see the chooser; the P7 chooser header renders the pending message's verb alongside the content kind.

**Ingress landing: `files/inbox/`.** Foreign bytes need a path before any verb can apply. The host writes them to a new top-level `files/` domain — `files/inbox/`, the "belongs to no domain yet" triage dir, following the existing per-domain inbox pattern (`cal/inbox/`, `read-later/new/`): basenames sanitized per `file_formats.md` §2 (lowercase ASCII; collisions resolved with `-2` suffixes), extension preserved for kind matching, `origin: external` recorded on the landing message. The arrival is acknowledged through the existing notification surface (P12's acknowledgment pattern — never silent). Triage is then ordinary file work: the chooser's Acme-editable `path:` renames the file out of `files/inbox/` into a domain (`notes/`, `books/`) by ordinary move; P12's reader captures become one resolver outcome (`to: reader`) of the same ladder instead of a hard-coded destination, keeping its heavy-transcode split (`spool/out/doc-convert/`) unchanged.

**Per-platform wiring** (each `platform_*.md` gains an ingress section; the platform owns the OS plumbing, the contract stays identical):

* **macOS:** extend `CFBundleDocumentTypes` beyond the `org.volvelle.uxn-rom` UTI with the content kinds the installed set claims, plus drag destinations on the host window; both land through `application:openFiles:` → normalized message.
* **Linux/Flatpak:** extend the shell `.desktop` `MimeType=` line the same way; Document Portal paths from file-manager opens normalize before dispatch.
* **Android:** `ACTION_SEND`/`ACTION_VIEW` intent filters with MIME groups on the shell app (P12's surface, now shared with generic dispatch).
* **Web/PWA:** drop zone on the shell page plus the P12 Web Share Target declaration.
* The externally advertised kind set is the union of installed ROMs' `View:`/`Edit:` claims, reconciled idempotently exactly like the DynamicLauncher set (`platform_flatpack.md` §4): install a player ROM and the host starts advertising `audio/mpeg`; remove it and the advertisement retracts on next reconciliation.

**Policy & provenance.** `origin: external` lets `policy.ndb` rules and the Factotum provenance layer treat OS arrivals differently from in-system handoffs without changing dispatch. The install/open split is preserved: a dropped `.rom` hits the P7 `*.rom` floor (install remains the host moving it into `sys/app/<slug>/`), and bundle tars follow the P15 envelope path.

Scope guard: no MIME sniffing (kind is extension plus what the OS declared, P12's rule); no default-application registry (overlaps list in declaration order, the chooser click is the only executor — P7's stance unchanged); no new plumb transport or wire format (same `sys/plumb` file, two new optional keys); no background execution (pending dispatches are consumed only by user action); no chooser in the attach path; argv grammar unchanged; no new notification class (ingress acknowledges through the existing surface).

---

## P27 — Status surface classes: the strip is a choice, not the contract

*Owning specifications: `SPEC.md` §1.2 (display & dual-viewport geometry), `hig.md` §2.2 (full-screen ownership, strip visibility), §6.1 (zone vocabulary), `launcher.md` §3 (`status.rom`), `notifications.md` §3–§4 (alert surfaces), and the per-platform shell sections of `platform_macos.md`, `platform_flatpack.md`, `platform_android.md`, `platform_web.md`. Status: proposed, unimplemented — nothing depends on this text yet.*

Motivation: today the dual-VM geometry is normative for every full-shell host — `status.rom` owns `W × 16`, the foreground VM gets `W × (H − 16)`. That bakes one rendering decision into the host contract. On the T-Deck Max the 16-pixel strip is right: e-ink, no OS chrome to lean on, always-visible instrumentation is the point. On macOS the platform already has a status-surface idiom (the menu bar extra); on Android a shell running the radio service maintains a persistent notification regardless; on either, carving 16 pixels off the ROM viewport to duplicate what the OS chrome renders natively is spent screen. The rule this proposal pins: **the status surface is a host class, not a geometry requirement** — the strip is one sanctioned class, a platform-native surface is the other, and a native-class host runs its foreground ROM fullscreen/full-window.

**What stays fixed: the telemetry contract, not its rendering.** `status.rom` is a *renderer* of state the host already publishes. The zone vocabulary (HIG §6.1 — clock, NET, SPL, CTX, BAT, and the announce-stamping semantics) becomes normative as **information content**, decoupled from the `W × 16` rendering. Every full-shell host exposes the same state — the `sys/` files are already the interface (`sys/clock`, `sys/radio/state`, `sys/rrcp/spool`, `sys/power`, `sys/rns/state`); each class renders the same zones per its idiom:

* **Strip class** — exactly today's dual-VM topology: `status.rom` at `W × 16`, foreground at `W × (H − 16)`, pointer routing `y < 16`, `Alt+Space` toggle and focus rules unchanged. The reference hosts (T-Deck Max, PWA shell) use this class.
* **Native class** — no VM #1: the foreground ROM gets the full `W × H` canvas; the host renders the zones through platform chrome. macOS: a menu bar extra whose menu mirrors the zone states and whose items perform the zone-tap dispatch (quick toggles, `exec sys/app/net/net.rom` writes to `sys/ctl` — launcher.md §3.2). Android: the persistent foreground-service notification, whose actions mirror the same quick-toggles. Linux/Flatpak: a StatusNotifier/tray menu on the same mapping. Alert inversions (CTX `CALL`, the unread pill) route to the OS notification surface under the existing alert-level gating (`notifications.md` §4) instead of strip inversion. The native class is per-platform opt-in: each `platform_*.md` either commits to the strip class or specifies its native mapping — a host MUST implement one class fully; there is no strip-less, notification-less state.

**Why ROMs are untouched.** ROMs already lay out from `Screen/width`/`Screen/height` read-back (`app.md` §3.2), so a native-class host changes no ROM contract: an app rendering `320 × 224` under the strip class renders `320 × 240` under the native class and lays out identically. `status.rom` ships in `sys/roms/` on every host regardless of class — it remains the canonical strip renderer, and the headless/single-ROM modes already exist beside it — but a native-class host simply does not boot VM #1. The lock screen (`W × H`, replacing everything when locked) is unchanged, as is the class-independence of HIG §2.2's non-Volvelle clause (bare Varvara and per-app PWAs still run with no status surface at all).

**Chord mapping on the native class.** `Alt+Space` / Softkey 2 (hold) toggles the strip and moves focus — on a native-class host there is nothing to toggle; the chord is absorbed by the host (it MAY open the native surface — bring up the menu bar menu, expand the notification — and MUST NOT deliver a dead toggle to the ROM). Zone-tap dispatch semantics transfer verbatim: the native surface's affordances perform the same `sys/ctl` and `sys/radio/ctl` writes, so `net.rom`, `power.rom`, and the spool queue open identically from either class.

**Consistency rule.** The two classes render the same information: a native surface that drops a zone (e.g. no announce-stamping distinction on Android) is a conformance bug, not platform flavor. Peripheral alerts raise the strip automatically on the strip class; on the native class they surface through the OS notification surface with the same alert-level gating — never silently (P12's acknowledgment pattern applies here too).

Scope guard: no new `sys/` files or devices (the state files are already the interface; native-class hosts read them directly — the M1 consolidated `status.txt` pattern remains a host detail); no change to `status.rom` itself; no new VM topology — the dual-VM arrangement becomes the strip class rather than the contract; ROMs never learn which class is in effect except through viewport read-back; no new notification class (native alerts ride the existing surface). Adoption: `SPEC.md` §1.2 rewords the geometry table to class-conditional form; `hig.md` §2.2/§6.1 gain the class split; each `platform_*.md` states its class.
