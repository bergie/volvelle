# Volvelle Plain-Text File Formats & Native Implementation Specification (`100K`)

* **Version:** `100K` (Kelvin versioning, counting down toward `0K`)
* **License:** CC0-1.0 (Specification) / EUPL-1.2 (Reference Implementations)
* **Scope:** The canonical on-disk plain-text file formats for every user-authored artifact (notes, records, telemetry, graphs, ledgers, graphics, sprites, playlists), the transient binary counterparts, and the native implementation language rules for host runtimes across Web/PWA, Linux, macOS, and Android. File-format *choice* guidance lives in `utility.md` §7.15. Per-domain formats are specified where they are consumed (`pim.md` vCard/iCalendar, `comms.md` Maildir, `components.md` FBP graphs and MsgPack, `fonts.md` UFX atlases).

---

## 1. Purpose and Scope

This specification defines the canonical on-disk plain-text file formats and native platform implementation rules for the **Volvelle** personal computing environment. It is written for third-party implementers building Volvelle Uxn/Varvara ROMs, Plan 9 `/sys/` providers, Reticulum/RRCP spoolers, MicroFlo firmware targets, and native host shells across Web/PWA, Linux, macOS, and Android.

### 1.1 Design Philosophy (Permacomputing Invariants)

Every canonical storage format and host runtime in Volvelle must satisfy four invariants:

1. **Direct Human Legibility:** A human equipped with a basic monospace text editor (`edit.rom`, `vi`, `ed`, `cat`) must be able to read, author, diff, and repair any on-disk file without specialized viewers or visual editors.
2. **State-Free Line Parsing:** Formats must avoid multi-line quote-escaping state machines, indentation-sensitive hierarchy traps, and arbitrary nesting depth so parsers run in bounded stack/RAM inside a 64 KB Uxn virtual machine.
3. **Self-Describing Longevity:** Files must embed units, column headers, field names, and ISO-8601 timestamps directly in plain text rather than relying on external schema registries or opaque numeric epochs.
4. **Zero-Transpiler Platform Fidelity:** Host implementations must target each platform's foundational, directly executable or minimally compiled language. This eliminates intermediate transpilers and build-toolchain churn.

---

## 2. Global Text Encoding & File Invariants

All plain-text files conforming to this specification **MUST** adhere to the following baseline rules:

* **Character Encoding:** Strict UTF-8 **without** a Byte Order Mark (`0xEF 0xBB 0xBF` is forbidden).
* **Line Endings:** Unix Line Feed (`LF`, `0x0A`) only. Carriage Return (`CR`, `0x0D`) **MUST NOT** appear in native Volvelle files.
* **Trailing Newline:** Every non-empty file **MUST** end with a single `0x0A` byte so concatenation (`cat a b`) and line-oriented `diff` tools behave deterministically.
* **Filenames:** Lowercase ASCII alphanumeric characters, hyphens (`-`), underscores (`_`), and dots (`.`). Date-prefixed filenames **MUST** use `YYYY-MM-DD` (for example `2026-12-06-passage-log.md`). Opaque UUIDs or content hashes **MUST NOT** be used as primary user-facing filenames.
* **Separation of View State:** Visual layout metadata (window geometry, scroll offsets, graph node X/Y coordinates) **MUST NOT** be embedded inside canonical content files.

---

## 3. Canonical Plain-Text Format Stack

| Domain | Format | Extension(s) | MIME Type | Primary Role |
| --- | --- | --- | --- | --- |
| **Prose, Notes & Tasks** | Volvelle Markdown | `.md` | `text/markdown; charset=utf-8` | Notes, books, hypertext, `- [ ]` task checklists |
| **Records, Configs & Spools** | Volvelle Recfiles | `.rec` | `text/x-recfile; charset=utf-8` | Configuration, app manifests, contacts, calendar events, RRCP/logbook spools |
| **Identity & Infrastructure Records** | Volvelle ndb | `.ndb` | `text/x-ndb; charset=utf-8` | Network peers, Reticulum destinations, RRCP spool mappings, `sys/` service bindings |
| **Telemetry & Ledgers** | Headered TSV | `.tsv` | `text/tab-separated-values; charset=utf-8` | Dense sensor time-series, routing tables, tabular logs |
| **Executable Graphs** | FBP DSL | `.fbp` | `text/x-fbp; charset=utf-8` | NoFlo and MicroFlo directed flow topologies (compiler tooling landing, `proposals.md` P10) |
| **Double-Entry Accounting** | Volvelle Ledger | `.journal` | `text/x-ledger; charset=utf-8` | Financial budgets, fuel/water/battery resource accounting |
| **Vector Graphics** | Tiny SVG | `.svg` | `image/svg+xml` | Resolution-independent icons, schematics, charts |
| **2-Bit Pixel Sprites** | ASCII Netpbm (`P1`/`P2`) | `.pbm`, `.pgm` | `image/x-portable-anymap` | Human-editable 1-bit masks and 2-bit (4-color) Varvara tiles |
| **Media Queues** | Extended M3U | `.m3u` | `audio/x-mpegurl; charset=utf-8` | Offline podcast, audiobook, and audio playlists |

---

## 4. Detailed Format Specifications

### 4.1 Volvelle Markdown (`.md`)

A strict, line-oriented subset of CommonMark + GitHub Flavored Markdown (GFM) task lists designed to parse in a single linear pass on 64 KB VMs while remaining 100% valid CommonMark in external editors. Volvelle notes, books, and reader articles use it (`reader.md`). Tasks and drafts use frontmatter Markdown as specified by their bundles (`pim.md`).

* **Supported Block Constructs:**
  * **ATX Headings:** `#` through `######` followed by a single space (`0x20`). Setext underline headings are **NOT** supported.
  * **Paragraphs:** Contiguous non-blank lines separated by one or more blank lines (`\n\n`).
  * **Blockquotes:** Lines prefixed with `> `.
  * **Fenced Code Blocks:** Opening and closing lines of three backticks (`````) with an optional single-word info string.
  * **Unordered & Task Lists:** Lines prefixed with `- ` (or ` -` for single-level nesting), plus GFM checkboxes `- [ ] ` (open) and `- [x] ` (completed).
  * **Horizontal Rule:** A standalone line containing `---`.
* **Supported Inline Constructs:**
  * **Emphasis:** `*italic*` and `**bold**` (single-line only, and they cannot span paragraph breaks).
  * **Inline Code:** ``code`` (single backtick delimiters, single-line only).
  * **Links:** `[label](target)` using relative paths (`2026-10-engine.md`, `/sys/status.rec`) or standard URIs. Reference-style links (`[label][1]`) and raw inline HTML are **NOT** supported.
* **Rejected Alternatives:** Gemtext (`.gmi`) is **NOT** a native storage format. External Gemini capsules may be converted to `.md` at network ingress gateways.

### 4.2 Volvelle Recfiles (`.rec`)

A minimal subset of GNU Recutils representing sequences of self-describing key-value records (replacing JSON, NDJSON, and YAML).

* **Syntax Grammar:**
  * **Comments:** Any line beginning with `#` (`0x23`) in column 0 is ignored.
  * **Fields:** `Key: Value` where `Key` matches `[A-Za-z][A-Za-z0-9_-]*`, followed immediately by `:` (`0x3A`) and a single space (`0x20`). `Value` extends to the end of the line (`0x0A`).
  * **Record Separators:** One or more blank lines separate distinct records.
  * **Descriptor Header (Optional):** A leading record starting with `%rec: TypeName` documents the schema of the file.
* **Constraints (Uxn Simplifications):**
  * Multi-line `+ ` continuations and backslash (`\`) line wrapping from full GNU Recutils are **FORBIDDEN**. Each field **MUST** fit on a single physical line.
  * Field names **MUST** be descriptive words (`DeparturePort: Opua`, `ReticulumHash: 8f3a...`) rather than opaque abbreviations.
* **Boundary Interoperability:** Configuration, manifests, spools, and logbooks are `.rec` natively (`utility.md`). Contact and calendar records convert to vCard 4.0 (`.vcf`) or iCalendar (`.ics`) only at external sync boundaries (`pim.md`).
* **Sibling Format:** ndb (§4.9) shares the attribute-value shape for infrastructure records: network peers, routes, and service bindings. The choice rule between the two formats lives in `utility.md` §7.15.

### 4.3 Headered TSV (`.tsv`)

Used for dense, uniform time-series telemetry and tabular records where repeating field names per row is wasteful.

* **Structure:**
  * **Row 1 (Mandatory Header):** Tab-separated column names encoding physical units explicitly (for example `ts_utc\tlat_deg\tlon_deg\tsog_kn\tbatt_v`).
  * **Rows 2..N (Data):** Tab-separated values matching the header column count.
* **Invariants:**
  * **No Escaping:** Literal tab (`0x09`) and newline (`0x0A`) characters **MUST NOT** appear inside cell values. RFC 4180 quote-wrapping (`"..."`) is **FORBIDDEN**.
  * **Timestamps:** Time columns **MUST** use ISO-8601 UTC strings (`YYYY-MM-DDTHH:MM:SSZ`) rather than raw Unix epoch integers.
  * **Missing Values:** Represented by an empty cell (`\t\t`) or `-`.
* **Host-Materialized Indices:** Same shape as the flat `index.tsv` caches hosts maintain for ROM list views (`pim.md`, `comms.md`).

### 4.4 FBP DSL (`.fbp`)

Canonical human-readable representation for directed Flow-Based Programming graphs targeting NoFlo 2.x and MicroFlo, built from the audited platform component set (`components.md`). It is the **recommended** canonical graph source. The ahead-of-time compiler tooling (`fbpc.rom`, `proposals.md` P10) is still landing, so bundles execute from compiled artifacts once it ships.

* **Syntax Grammar:**
  * **Comments:** Lines beginning with `#` are ignored.
  * **Connections:** `UpstreamNode OUTPORT -> INPORT DownstreamNode`
  * **Component Instantiation:** Inline on first reference via `NodeName(ComponentName)` (for example `TempSensor(ReadTemp) OUT -> IN LowPass(MovingAvg)`).
  * **Initial Information Packets (IIPs):** Single-quoted string or numeric literals sent to an input port: `'5000' -> INTERVAL Timer(Ticker)`.
  * **Exported Ports:** `INPORT=NodeName.PORT:EXTERNAL_NAME` and `OUTPORT=NodeName.PORT:EXTERNAL_NAME`.
* **Invariants & Binary Compilation:**
  * Visual coordinates (`x`, `y` positions for `noflo-ui`) **MUST NOT** be stored inside `.fbp` files. UI shells store layout hints in a separate `.rec` or `.tsv` sidecar if needed.
  * Because 64 KB Uxn ROMs and MicroFlo microcontrollers avoid runtime string symbol tables, `.fbp` files are compiled ahead-of-time (or via an on-device transient compiler ROM `fbpc.rom`) into flat binary topologies (`.fbp.bin` / MicroFlo command streams) for execution.

### 4.5 Volvelle Ledger (`.journal`)

A minimal subset of the Ledger / `hledger` Plain Text Accounting format for double-entry tracking of currencies and conserved physical resources (`NZD`, `EUR`, `Ah`, `L`, `h`).

* **Syntax Grammar:**
  * **Comments:** Lines starting with `;` or `#` in column 0.
  * **Transaction Header:** Begins in column 0 with `YYYY-MM-DD`, optional status flag (`*` or `!`), and description.
  * **Postings:** Indented by 2 or 4 spaces, containing `account:path`, at least two spaces (`  `), signed decimal quantity, space, and commodity symbol.
  * **Balance Invariant:** All postings within a transaction **MUST** sum to `0` per commodity. At most one posting per transaction may omit its amount to auto-balance.

Example:

```ledger
2026-12-06 * Whangarei Marine Chandlery
    expenses:vessel:refit:seacocks      420.00 NZD
    assets:bank:wise                   -420.00 NZD
```

### 4.6 Tiny SVG (`.svg`)

Constrained vector graphics format for resolution-independent icons, schematics, and charts.

* **Allowed Elements:** `<svg>` (with explicit `viewBox`), `<g>`, `<rect>`, `<circle>`, `<ellipse>`, `<line>`, `<polyline>`, `<polygon>`, `<path>`, and `<text>`.
* **Constraints:**
  * Proprietary editor namespaces (`inkscape:`, `sodipodi:`), embedded `<image>` base64 raster blobs, `<script>` tags, and external CSS stylesheets are **FORBIDDEN**.
  * Styling **MUST** use inline presentation attributes (`fill="#003399"`, `stroke="#ffcc00"`, `stroke-width="2"`).

### 4.7 ASCII Netpbm (`.pbm`, `.pgm`)

Human-editable raster bitmap format aligned directly with Varvara's 1-bit (`.icn`) and 2-bit / 4-color (`.chr`) graphics architecture. Sprites, masks, and widget rasters compile from these sources into the runtime tiles the platform consumes (app icons per `hig.md` §8.1, launcher widget rows per `launcher.md`).

* **Supported Variants:**
  * **`P1` (`.pbm`):** 1-bit monochrome bitmaps (`0` = background/transparent, `1` = foreground).
  * **`P2` (`.pgm`) with `maxval = 3`:** 2-bit indexed pixel grids (`0`, `1`, `2`, `3`) mapping 1-to-1 to Varvara's 4-color system palette without hardcoded RGB values.
  * **`P3` (RGB) is EXCLUDED** from core Volvelle assets.
* **Syntax:**

```pgm
P2
# 8x8 2-bit Varvara sprite
8 8
3
0 0 0 1 1 0 0 0
0 0 1 2 2 1 0 0
0 1 2 3 3 2 1 0
1 2 3 0 0 3 2 1
1 2 3 0 0 3 2 1
0 1 2 3 3 2 1 0
0 0 1 2 2 1 0 0
0 0 0 1 1 0 0 0
```

* **Runtime Compilation:** `P1` compiles to 8-byte `.icn` tiles. `P2` (`maxval=3`) compiles to 16-byte `.chr` tiles (8 bytes low bitplane `px & 1`, followed by 8 bytes high bitplane `(px >> 1) & 1`).
* **Ecosystem formats, fonts vs images:** bitmap fonts stay **UFX** (`.uf1`/`.uf2`/`.uf3`, `fonts.md`), the Uxn ecosystem format, used directly rather than through a Netpbm source. For images the direction is deliberate: author in ASCII Netpbm, never in `.chr`/`.icn` directly. Those appear only as compiled runtime tiles and the tag-`83` metadata icon (`app.md` §7.1, `hig.md` §8, `reader.md` §8.2).

### 4.8 Extended M3U (`.m3u`)

Line-oriented playlist format for offline podcast episodes, audiobooks, and audio queues.

* **Syntax:**
  * Line 1: `#EXTM3U`
  * Entry metadata line: `#EXTINF:<duration_seconds>,<Title>`
  * Entry path line: Relative filesystem path (`podcasts/2026-12-05-episode.opus`) or local `/sys/` stream path.

### 4.9 Volvelle ndb (`.ndb`)

A minimal subset of the Plan 9 [ndb](https://9p.io/magic/man2html/6/ndb) attribute-value syntax for compact infrastructure records. It describes identity and routing: network peers, Reticulum destinations, RRCP spool mappings, `sys/` service bindings, and host and device topologies. Recfiles (§4.2) are the sibling format for application state and user content. The choice rule between the two formats lives in `utility.md` §7.15.

* **Syntax Grammar:**
  * **Comments:** Any line beginning with `#` (`0x23`) in column 0 is ignored.
  * **Entries:** One entry per physical line. Continuation lines and multi-line entries are **FORBIDDEN**, as in §4.2.
  * **Pairs:** An entry is a whitespace-separated sequence of `attribute=value` pairs. An attribute followed by bare values (`needs=ed25519:sign lxmf-paper:seal`) collects them until the next `attribute=` token or the end of the line.
  * **Attributes:** Match `[A-Za-z][A-Za-z0-9_-]*`, as in §4.2. A leading `!` marks a secret attribute. Hosts strip secret attributes before they serve a file to a ROM (`factotum-like.md` §3.1).
  * **Values:** Values contain no whitespace. Quoting is **FORBIDDEN**. Use the multi-value pair form for value lists.
* **Semantics:** This format defines syntax only. The owning spec of each file defines entry semantics: the signed bundle manifest (`factotum-like.md` §2.2), host policy first-match rules (`factotum-like.md` §5.1), the `factotum/ctl` key listing (`factotum-like.md` §3.1), RNS interface configuration (`system-apps.md` §3.1), RRCP share indexes (`components.md`), and content sync slot state (`reader.md`). Worked examples are there, not here.

---

## 5. Binary Wire & Runtime Counterparts

Plain-text formats defined in Section 4 are the **canonical source of truth on disk**. Transient binary representations are permitted strictly as compiled runtime artifacts or low-bandwidth wire payloads:

| Source Format | Binary Artifact / Wire Representation | Purpose |
| --- | --- | --- |
| `.fbp` | `.fbp.bin` / MicroFlo opcode stream | Eliminates string symbol tables in 64 KB Uxn ROMs and microcontrollers |
| `.pbm` / `.pgm` (`maxval=3`) | Varvara `.icn` (1-bit) / `.chr` (2-bit) | Direct hardware tile blitting into Varvara Screen device |
| `.rec` / `.tsv` | **MsgPack** (`application/msgpack`) | Compact binary framing over Reticulum (`LXMF` / `RRCP`) radio and satellite links |
| `.pbm` (ASCII `P1`) | `.pbm` (Netpbm `P4`, packed rows) | Compiled launcher widget rasters and reader image caches (`launcher.md` §4.4, `reader.md` §8.2) |

---

## 6. Native Platform Implementation Rules

To prevent build-toolchain decay and ensure Volvelle remains compilable and inspectable offline on modest hardware, all official and third-party host implementations **MUST** adhere to the platform's foundational language tier:

### 6.1 Shared Portable Core (Native Hosts)

* **Language:** Standard **ISO C99 / C11** with zero external third-party library dependencies beyond the host OS libc/POSIX layer.
* **Scope:** Uxn CPU/Varvara device emulation, Reticulum packet framing, RRCP spool management, and `.rec`/`.ndb`/`.tsv`/`.pgm` parsers.
* **Build Requirement:** Must compile cleanly via a standard `Makefile` using `gcc`, `clang`, or `tcc` without CMake, Meson, Cargo, or network package fetches.

### 6.2 Platform Shell Targets

1. **Web / Progressive Web App (PWA)** (`platform_web.md`):
   * **Language:** Zero-build **ES2022 JavaScript** (`.js` / `.mjs`) using native ES Modules, Vanilla Web Components (`HTMLElement`), SVG, Canvas 2D, and WebAudio.
   * **Type Safety:** Static type checking **MUST** use inline **JSDoc annotations** (`/** @type {...} */`) rather than TypeScript (`.ts`), ensuring source files execute directly in browsers without a compilation step.
2. **Linux** (`platform_flatpack.md`):
   * **Language:** **C99 / C11** targeting POSIX interfaces and minimal display/audio backends (Wayland, X11, or SDL2 + PipeWire/ALSA).
3. **macOS** (`platform_macos.md`):
   * **Language:** **C99 / C11** core wrapped in a minimal **Objective-C** (`AppKit` / `CoreAudio` / `Metal`) host shell. Swift is **FORBIDDEN** in core host shells to avoid Xcode toolchain and ABI churn.
4. **Android** (`platform_android.md`):
   * **Language:** Minimal **Java** (targeting Java 11/17 bytecode semantics) for Android lifecycle, `SurfaceView`, and `AudioTrack` bindings, bridging via **JNI** directly to the shared C99 core. Kotlin and Gradle compiler-plugin magic are **FORBIDDEN** in core host shells.

### 6.3 Build & Tooling Discipline

The zero-transpiler rule extends to how everything is built:

* **POSIX `make` is the single entry point.** Compiling the C core (§6.1), assembling ROMs, compiling graphs, running tests, and packaging bundles are all targets of a plain `Makefile`. It is one tool, present on every POSIX system, immune to build-system churn.
* **Glue is POSIX shell + coreutils** (`sh`, `sed`, `awk`, `tar`, `sha256sum`). Node.js/npm, task runners, and build-time package installs are **FORBIDDEN** in build paths, and nothing is fetched from the network during a build.
* **Custom transforms are Uxn ROM tools.** Where stock tools cannot do the job (metadata extraction, `.fbp` compilation (P10), icon rendering, format conversion), write a headless `uxncli`-class ROM that reads stdin and argv, writes stdout, reports errors on stderr, and exits via the `System/state` halt (`app.md` §7.8). The same tool binary then runs on every host and on-device with nothing but a VM (`proposals.md` P5). This is preferred over per-platform scripts in any language.
* **Language exceptions are minimal and system-installed.** Where a domain genuinely needs one (for example font rasterization via FreeType, `fonts.md`), a single system-installed interpreter with zero package installs, invoked from the same Makefile, is the ceiling.

---

## 7. Compliance & Conformance Checklist

An application or host shell is **Volvelle-Conformant** if:

1. All user-authored documents, configurations, logs, and graphs are persisted on disk in the Section 4 plain-text formats using UTF-8 (no BOM) and Unix `LF` (`0x0A`) endings.
2. Any binary cache (`.rom`, `.fbp.bin`, `.chr`) can be deterministically regenerated from its plain-text source without network access.
3. No proprietary SaaS cloud, external schema registry, or non-EUPL-1.2-compatible runtime dependency is required to read, edit, or execute local files.
4. All build, test, and packaging steps run offline from a clean checkout via POSIX `make` (§6.3), with no Node.js toolchain and no network fetches. Custom transforms come from Uxn ROM tools or, at most, a system-installed interpreter.
