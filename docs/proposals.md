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
