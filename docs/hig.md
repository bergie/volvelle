# Volvelle Human Interface Guidelines

* **Version:** `100K` ([Kelvin Versioning](https://wiki.xxiivv.com/site/kelvin_versioning.html), counting down toward `0K`)
* **License:** CC0 1.0 Universal (Public Domain)
* **Applies To:** All interactive Volvelle Uxn/Varvara ROMs (the built-in system ROMs `launcher.rom`, `status.rom`, `lock.rom`, and first-party apps such as `phone.rom` and `edit.rom`), plus `lib/ui/` widgets, and host Hardware Abstraction Layers (HALs) across the LilyGO T-Deck Max (ESP32-S3), desktop `uxnemu`, and Web PWAs.

---

## 1. Design Philosophy & Lineage

Volvelle interfaces are engineered for **[permacomputing](https://permacomputing.net/)**, **Solarpunk repairability**, and **off-grid field reliability**. Every screen, glyph, and keybinding derives from five proven traditions:

1. **Zen of Palm (Minimal Taps & Zero Ceremony):** Users interact in 15-30 second bursts. ROMs cold-boot into an active, focused view in under `50 ms`, accept input immediately, auto-persist state continuously to Maildir/RRCP spools or `kv` stores, and never block on network I/O or modal *"Save changes?"* prompts. Following the PalmOS UI guideline, most information about a piece of data must be reachable in **one or two taps** from wherever it is displayed, and frequently used commands must be faster to reach than rare ones (§1.4).
2. **Psion SIBO / EPOC (Keyboard-First Monochrome):** Every function is reachable from the keyboard without a pointing device, using flat single-level `Alt+<key>` mnemonics, the three-step bitmap font zoom (§4), and predictable hardware-normalized navigation.
3. **[Plan 9 Acme](https://9p.io/magic/man2html/1/acme) (Plaintext Plumbing & Editable Command Bars):** Data is inspectable plaintext. Every view exposes an editable command bar (invoked on demand) and supports universal plaintext **[snarf](https://wiki.xxiivv.com/site/snarf.html)** (copy) and **plumb** (dispatch token/path to `sys/plumb`).
4. **c-base Aesthetics:** High-contrast 1-bit monochrome legibility (`#000000` and `#ffffff` primary polarity) without decorative window frames, drop shadows, or unnecessary chrome.
5. **[Potato](https://wiki.xxiivv.com/site/potato.html) (Hundred Rabbits):** the Uxntal desktop environment for d-pad-centric handhelds. It is the source of the manifest-driven menu system (`lib/manifest.tal`, §7.8, §8.1) and of the discipline that everything a ROM can do must be declarable without window management or a pointer.

**Deliberate friction between contexts.** A reflective display is slow, and the platform treats that slowness as two different things. *Within* a ROM it is an engineering budget, minimized with dirty-region redraws and refresh hygiene (§2.2). *Between* ROMs it is a feature: switching contexts means leaving one full-screen ROM for the launcher and back. There is no multitasking, no tabs, and no split focus to hide behind, so the seconds of friction are deliberate. They make sustained attention inside one ROM the path of least resistance and casual context-hopping the expensive move ([Kincaid MacDonald, *The E-ink Computing Challenge*](https://riddle.press/the-e-ink-computing-challenge/), 2026). The corollary is HIG §1.2 applied to interaction design: a ROM whose workflow demands frequent jumps to another ROM is a design smell to be fixed with plumb, spool, and better default views, never an excuse to weaken the single-context boundary.

These traditions serve a **personal system**, and the platform stance follows from that: **there is no concept of sideloading**. A ROM is an ordinary file the user runs however it reached the device (copied over USB, received via an RRCP spool, opened from a file manager, pinned from a portal). An app browsing and installing interface may exist to make discovery easier, but it is a convenience layer, never a gate: Volvelle has no app store and aims for no monopoly over how software arrives. The security system (Factotum/Dacar policy, `factotum-like.md` §1) exists to protect the user from potentially malicious third-party software and external parties, never to limit what the owner does on their own computer.

### 1.1 Simple, Descriptive Naming

Volvelle is a **personal computing system**: one user with a small, hand-curated installed set, not an app store of competing products. Names therefore describe the **function**, plainly and generically: `calculator`, `edit`, `read`, `phone`, `mail`, `logbook`, `weather`, plus the system ROMs `launcher`, `status`, `lock`. Branding, invented product names, metaphor stacks, and cutesy in-jokes are rejected (a cellular client is `phone`, not `dial`. The lock screen is `lock`, not `rest`. A text editor is `edit`, not a brand). Uniqueness across an ecosystem is explicitly not a goal. If two installed tools ever do the same job, the user removes one. The set stays small enough that names never need to discriminate.

* Slugs match `^[a-z0-9-]{1,10}$`. Human-facing titles come from the ROM's metadata block (§8) and may use proper casing and spaces (`Calculator`, `Mail`).
* Distinct first letters are a nice-to-have for type-to-filter speed, never a goal. With a dozen installed apps the first keystroke rarely needs to discriminate.
* Third-party ROMs may name themselves however they like. `launcher.rom` renders their metadata titles verbatim and flags ROMs lacking the Volvelle platform degree.

### 1.2 One ROM, One Job

Every ROM has exactly **one clear use case**. Mega-ROMs bundling several workflows (mail + contacts + calendar, dialer + settings) are prohibited.

* ROMs cooperate through the **filesystem** (plain-text files and Maildirs under each ROM's working directory) and through **RRCP spools**, never through shared in-process state or private APIs.
* Cross-workflow jumps dispatch through `sys/plumb` (a reader plumbs a phone number to `phone.rom`, and an editor plumbs a path to `edit.rom`), and long-running work is delegated to host FBP graphs via spool jobs.
* Rationale: the `64 KB` Uxn address space and static-allocation discipline (§7) favor small ROMs. Permacomputing repairability favors independently replaceable parts. A single-purpose view stays legible on a `40 × 15` grid.
* A proposed feature that introduces a second mental model gets a **second ROM**, wired by spool and plumb, never a tab, mode flag, or mega-menu inside an existing ROM.

### 1.3 Category First: Information, Manipulation, or Communication

Following Bret Victor's [Magic Ink](https://worrydream.com/MagicInk/) (2006), people turn to software **to learn, to create, and to communicate**. The designer of a ROM answers one question before a single view is drawn: which of the three it is.

| Category | The user is | Design driver | Examples |
| --- | --- | --- | --- |
| **Information** | Reading to construct a mental model | Graphic design: the screen answers the viewer's likely questions without asking her anything | `read`, inbox browsing, `logbook`, `weather`, `status`, `lock` |
| **Manipulation** | Creating an external artifact | Tool feel: tight feedback loops, keyboard-complete operation, mechanical predictability | `edit`, `calculator`, settings forms |
| **Communication** | Sharing a model with another party | Delivery semantics: queue state, staleness, and failure rendered honestly, and latency is a first-class fact (`utility.md` §7.6) | `phone`, mail compose, LXMF chat |

* **Information software is a graphic design project.** Design starts from what the viewer will ask: What is relevant information here? What questions will she bring to this screen? What situations will she want to compare? What decision is she trying to make? The default view must answer the most likely questions with **zero interaction**. The screen is read, not operated. Context comes first from the **environment** (time, radio and power state, foreground account), then from **history** (last view, last selection, unread counts). Interaction, which for information software is nothing but navigation around the data space, is the **last resort**, used only to reach the subsets context cannot infer.
* **The paper baseline.** If an information view cannot present its data at least as well as a sheet of paper under the same conditions, it is not done. On reflective e-ink this is a literal test: the static frame, drawn once at zero power, must already be a useful picture.
* **Category is per-view, and ROMs straddle.** The mail ROM's inbox is information software, and its compose buffer is communication. The category guides the design of each view, especially the default one, and the ROM's dominant category is stated in its bundle README (`utility.md` §6.8).
* Several platform features are instances of this rule: launcher badge counts and `widget.pbm` telemetry answer questions without opening the ROM. The context engine surfaces environment, declared intent, and learned history that ROMs never had to ask for (`context.md`). `lock.rom` is pure passive information. §1.4's command frequency discipline is how the interaction that remains is made cheap.
* Once the category is chosen, the craft constraints for composing screens (grouping, alignment, data-ink, measure, the layout audit) are collected in [design-rules.md](design-rules.md).

### 1.4 Command Frequency Discipline

From the PalmOS UI guidelines, which Volvelle adopts verbatim: desktop interfaces display commands as if all were used equally. In reality, a few commands dominate while most are used rarely.

* Most information about a piece of data is accessible in a **minimal number of taps: one or two**.
* **Frequently executed commands** are accessible by **one tap** (or one unmodified key or softkey) from the main view.
* **Infrequently used or dangerous commands** may require more user action: nesting behind the long-press context menu (§5.4), a command-bar verb, or an explicit confirmation (the only permitted modal, §7).
* Chrome reflects actual frequency: primary actions render as persistent hints (for example `enter open`). Rare actions live in the command bar or context menu.

---

## 2. Display Geometry & Progressive Scaling

### 2.1 Viewport Tiers

ROMs must never hardcode absolute pixel coordinates for layout. Instead, ROMs query `Screen/width` and `Screen/height` at startup and on resize events, adapting across three canonical viewport tiers:

| Tier | Reference Hardware | Condition & Resolution | Character Grid (Standard `8×16`) | Layout Strategy |
| --- | --- | --- | --- | --- |
| **Compact (Baseline)** | LilyGO T-Deck Max (`GDEQ031T10` e-ink) | `width ≤ 400 and height ≤ 320` (for example `320 × 240` px) | `40 × 15` cells | Single-pane full-screen view. No persistent app chrome, and the Acme command bar is `:`-summoned (`app.md` §4.2). |
| **Regular (portrait hardware)** | Mobile Web PWA | portrait (`height > width`), `width` `360-430` px | `45 × 40`+ cells | Single-pane vertical list/reader with persistent touch softkey strip. |
| **Regular** | everything between Compact and Large | falls out of the two conditions above | scales with the viewport | Single-pane stack navigation. Optional bottom softkey bar once touch is detected. |
| **Large (Laptop / Desktop)** | Laptop / Desktop PWA or `uxnemu` | `width ≥ 800 and height ≥ 600` px | `≥ 100 × 37` cells | Master-detail split pane (`List` left, `Detail/Editor` right). Foreground ROM gets `H − 16` pixels when the `status.rom` strip is shown. |

These conditions are the **normative tier definitions** for the whole doc set (`app.md` §3.4 links here rather than restating them): t-shirt sizes, Compact / Regular / Large, with the portrait row being Regular-tier reference hardware rather than a fourth tier. Tier evaluation is a total partition evaluated in this precedence: **Large** when `width >= 800 && height >= 600`, else **Compact** when `width <= 400 && height <= 320`, else **Regular**. So `800×480` is Regular, and `900×1000` is Large. A `uxncli` terminal session is **not** a viewport tier. It is a separate Console front-end (`app.md` §7.8), whose monochrome rendering inherits the two-tone discipline (§3) directly.

### 2.2 Chrome Discipline & E-Ink Refresh Hygiene

* **Full-Screen Ownership:** The foreground ROM owns the entire `Screen/width × Screen/height` canvas except the `status.rom` strip while that strip is shown. Window borders, title bars, and persistent toolbars (including persistent headers and tag lines) are prohibited on Compact and Regular displays. The single exception is a **text editor's Acme tag bar**: it is an executable command surface (verbs + `:ex` line, `app.md` §4.2), not a title, and it may render persistently on all tiers.
* **Status strip visibility:** On Volvelle hosts the `status.rom` strip is **resident and shown by default**. `Alt+Space` or `Softkey 2` (hold) toggles its visibility and focus (§5.2), and the host may implement it as a resident VM whose viewport is simply not composited while hidden. On non-Volvelle platforms (bare Varvara emulators and per-app PWAs) there is **no status strip at all**: the ROM owns the whole canvas and surfaces status from its own working files (toasts, badges). Per-view Acme command bars are always `:`-summoned (`app.md` §4.2), never persistent on Compact and Regular, and never bound to `Alt+Space`.
* **No Continuous Animations:** Blinking cursors, animated spinners, and ticking second hands are forbidden. Progress is shown via discrete step counters (`[2/5]`) or static status labels (`SYNC`).
* **Frame rate vs. refresh:** the Varvara screen vector fires at the host frame rate (`60 Hz` on stock emulators). E-ink platforms gate actual panel updates to dirty regions and bounded refresh cadences. ROMs rely on neither for correctness: a vector that fires 60 times a second must find nothing to redraw (§7, `app.md` §6).
* **Partial Refresh Alignment:** On e-ink hosts, UI region redraws align to `8 px` horizontal boundaries where possible to minimize partial-update ghosting.
* **Paginate, Don't Scroll:** Line-oriented views paginate instead of free-scrolling (`app.md` §4.4). One page flip equals one bounded content-region redraw. Text editors and caret-stream surfaces are the exception.
* **No System Sounds:** Keypresses, toasts, and focus changes are silent. Feedback is visual (`ui/toast`, badges, inversion, §7). Non-visual attention output belongs to the host-owned alert actuator (`notifications.md` §6, with piezo, speaker, LED, or screen flash per platform) and to apps that legitimately produce audio as part of their experience (media players, voice apps, games with sound effects, `app.md` §7.7). Every such app ships a sound on/off option, and all of it goes quiet in the global `silent` mode.

### 2.3 Graphical Surface, Not a TUI

Volvelle is **not a character terminal**: the Varvara Screen is a pixel-addressed 1-bit canvas, and the character grid (§4.2) is a layout convention, not a rendering constraint.

* Where a 1-bit graphic communicates faster than text, draw it: battery/signal pills, unread dots, progress bars, sparklines, `24×24` app icons (metadata field `0x83`, §8), and [Netpbm](https://en.wikipedia.org/wiki/Netpbm) (`P4`) `widget.pbm` telemetry strips in launcher rows.
* Every status-bar zone defines a minimum text footprint (§6.1). A zone SHOULD swap its text token for a graphic of the same or smaller footprint. An **icon beats a word, and both beat a single-letter identifier** (`L+W` is the defined minimum, not the target rendering). The zone returns to text only when the graphic would be ambiguous at Standard scale.
* Graphics obey the same rules as text: 1bpp only, legible in pure two-tone (§3), `8 px`-aligned bounding boxes for e-ink partial refresh (§2.2), and never the sole carrier of information. Pair a graphic with a text fallback in the hint or command bar when space allows.
* Shared pictographs belong in a common sprite atlas `~include`d per ROM, keeping ROMs small. Do not embed one-off icon rasters per ROM.

### 2.4 App Icon Design Language (`0x83`)

Every ROM's `24×24` launcher icon (metadata tag `0x83`, §8.1: nine `8×8` `2bpp` tiles, 144 bytes, inside the 256-byte metadata budget) follows the shared Hundred-Rabbits-corpus design language:

* **Theme agility, not fixed color.** Icons render through the live 4-color palette (§3), which users change via `.theme` and the `Alt+I` polarity flip. Index `0` is the transparent canvas, `1` the structural ink, `2` a sparing accent fill, `3` minimal secondary detail or dither.
* **Two-tone first.** The icon must read cleanly using indexes `0` and `1` alone (§3 1-bit contrast guarantee). Strip the accent fill, and the `1 px` contour silhouette still communicates the object. Never let colors `2`/`3` carry the shape.
* **Safe zone.** Leave a `2-4 px` breathing margin on all sides so the glyph floats cleanly in its container: launcher rows, PWA maskable safe zone (`platform_web.md`), Android adaptive icon (`platform_android.md`), macOS trampoline `.icns` (`platform_macos.md`).
* **Flat 1 px linework.** Outlines are at 1-pixel weight (solid-block silhouettes are the block archetype's exception). No drop shadows, bevels, gradients, or faux-3D. Depth comes only from overlapping contours or one accent fill. Curves are deliberate step-wise pixel symmetry, never anti-aliased. Charm comes from single-pixel eyes and `2-3 px` mouths. Zero text labels: a typographic element may appear only as an iconic specimen, never as a label.
* **Archetypes.** Pick one of the four established corpus archetypes:

  | Archetype | Best for |
  |---|---|
  | Mascot / companion | Flagship creative tools and viewers with personality |
  | Hardware / tangible object | Media, radio, hardware-tied utilities |
  | UI / symbolic glyph | System utilities, configuration, diagnostics |
  | Typographic / generative block | Font editors, pixel/drawing canvases, raw-data processors |

* **Pre-flight checklist:** readable at 1× among launcher neighbours. It survives light, dark, high-contrast, and inverted themes without ink bleeding into the canvas. It carries one tiny asymmetric detail. Pixel density stays under 40% (except the solid-block archetype). Size is exactly 144 bytes.

### 2.5 Calm Craft & Daylight-First

Solarpunk as a visual philosophy is not art-nouveau decoration. It is how a 1-bit e-ink interface behaves. The rules below are the aesthetic expression of the chrome discipline (§2.2) and honest-materials principles. They cost no cells and no bytes.

* **Daylight-first polarity:** the Day polarity (paper background, deep ink) is the platform's default identity. Reflective e-ink exists to be read in sunlight, on a boat, in a garden. Night (`Alt+I`) is the low-light accommodation, never the brand. A backlight, where fitted, is the last resort.
* **Rules over chrome:** prefer clean `1 px` hairline rules and generous paper space around type. Avoid heavy inverted title bars and thick black borders that eat contrast. Secondary dividers may use a `1 px` stipple/dither line. **Solid black fills are reserved for active selection and primary focus**, never decoration.
* **Soft geometry:** modal dialogs, selection pills, and icon tiles carry `2-3 px` rounded corners, the standard 1-bit corner pattern, softening the pixel grid without spending a cell.
* **Field-stationery typography:** the screen is typeset like a nautical almanac or a field notebook, with bold headers, tabular figures for numbers, and quiet metadata, not a terminal of ASCII box-drawing. Compose frames and rules with the `lib/ui/` graphical primitives (§7.7), never `+---+` literals.
* **Calm instrumentation:** telemetry shows direction, level, and rhythm (`↑2 queued`, `84%`, `LoRa · quiet`), styled after barographs and tide tables. Urgency glyphs and inverted alerts are reserved for genuine alert levels (`notifications.md` §4). Chrome never inflates urgency to hijack attention.
* **The volvelle motif:** concentric rings, tick marks, and compass-rose geometry (the rotating paper dial the platform is named after) are the signature zero-power identity. Use them in lock/boot/sleep screens and empty states. `launcher.md` §5.1's center dial is the canonical instance.
* **Convivial density:** a `40 × 15` grid should feel like a calm pocket notebook. Density is earned by the content (a real index may be dense), never by chrome. Let paper space do the work.
* **Decisive feedback:** on e-ink, beauty is clean state transitions: crisp partial refreshes, exact inverse-video selection, zero-latency key response. §2.2's refresh discipline is the aesthetic as much as the power hygiene.

---

## 3. Color System & Monochrome Polarity

Varvara provides a 4-color indexed palette (`System/r`, `System/g`, `System/b`, with the [.theme format](https://wiki.xxiivv.com/site/theme.html)). Volvelle enforces strict semantic roles across all 4 indices so ROMs share a unified visual identity and respond instantaneously to global Day/Night polarity inversion (`Alt+I`). Day polarity is the default identity (§2.5): the platform is designed to be read outdoors on reflective e-ink. Night polarity is the low-light accommodation.

| Palette Index | Semantic Role | Day Polarity (E-Ink Default) | Night Polarity (OLED / Low-Light) | Usage Rules |
| --- | --- | --- | --- | --- |
| **`0`** | **Canvas Background** | `#ffffff` (Paper White) | `#000000` (Pitch Black) | Default screen background and unselected control fill. |
| **`1`** | **Primary Ink** | `#000000` (Deep Ink) | `#ffffff` (Crisp White) | Body text, active borders, icons, focused selection fill. |
| **`2`** | **Muted / Hairline** | `#aaaaaa` (Mid Grey) | `#555555` (Dim Grey) | Subtle grid dividers, disabled labels, inactive scroll tracks. |
| **`3`** | **Accent / Alert** | `#444444` (Charcoal) | `#cccccc` (Pale Grey) | Active focus ring, unread badge, hardware warning indicator. |

* **1-Bit Contrast Guarantee:** All text and interactive hit targets must remain fully legible using **only Index `0` and Index `1`** (inverted video for selection/focus). Indices `2` and `3` are progressive enhancement (hairlines, disabled labels, accent rings), and on pure 1-bit hosts render as ink (or are dropped) with zero loss of information.
* **Never Hue Alone:** Selection, focus, unread state, and staleness are conveyed by video inversion and glyphs (`>`, `*`, `[ UNREAD ]`), never by palette index alone.
* **Platform theming is host-side adaptation:** hosts map the 4-color palette onto their platform's conventions where they exist ([Material You](https://m3.material.io/styles/color/dynamic-color/overview) dynamic color and system day/night on Android, [`prefers-color-scheme`](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-color-scheme) and `theme-color` in PWAs, desktop dark modes). They always derive from, and never contradict, the ROM-facing palette above and the user's `Alt+I` polarity choice. The ROM only ever sees the 4 Varvara indices, and host-side adaptation never widens that contract.
* **One user theme, one polarity side:** the user's `~/.theme`, loaded by the literal name `.theme` in the ROM's File device root, serves whichever Day/Night side its canvas color classifies to (`lib/theme.tal` at reset, `app.md` §5.2). `Alt+I` (`theme/flip`) reveals the built-in table above on the other side and back. ROMs never hard-code palette defaults.

---

## 4. Typography & Canonical Font Metrics

### 4.1 Canonical Font Families (Bitmap Atlases)

All text rendering uses pre-rendered bitmap font atlases (the generation pipeline is documented in `fonts.md`): Uxntal tile tables under `fonts/` (`atkinson-8x8.tal`, `atkinson-8x16.tal`, `atkinson-16x24.tal` and their `-mono` variants, bundled into `fonts/volvelle-fonts.tal`), plus a canonical UFX companion family under `fonts/` for hosts that composite text themselves. The companions are `atkinson.uf1` / `atkinson-mono.uf1` (`8×8`, hand-tuned cut, cap 7 / x-height 5), `atkinson.uf2` / `atkinson-mono.uf2` (`16×16`, hand-tuned cut resolving the same Compact letterforms onto the doubled grid, cap 14 / x-height 10), and `atkinson.uf3` / `atkinson-mono.uf3` (`24×24`, hand-tuned cut at triple the Compact scale, cap 21 / x-height 15, accented capitals carried fully inside the cell). They are drawn at the pen origin with proportional width tables, in geometries where wide glyphs never clip. UFX sizes are closed (the extension implies the geometry: `uf1` = `8×8`, `uf2` = `16×16`, `uf3` = `24×24`), so the `8×16` and `16×24` HIG cells have no UFX shape. The `16×16`/`24×24` companion cuts are host-compositing rasters, not ROM layout cells. The `8×8`, `16×16`, and `24×24` companion steps are hand-tuned first-party designs (`scripts/atkinson-8x8.py`, `scripts/atkinson-16x16.py`, `scripts/atkinson-24x24.py`). The uf1/uf2/uf3 pairs share the Compact letterforms, and the vendored TTFs cannot produce a crisp cut at those sizes). Every larger atlas is reproducible from the source TTFs vendored under `vendor/fonts/` (SIL OFL 1.1) with `scripts/ttf-to-atlas.py`:

The shipped fonts cover ASCII `0x20-0x7e` plus the **Volvelle Nordic set**: `Ä Å Æ É Ö Ø Ü ß ä å æ é ö ø ü` at their Latin-1 codes, covering Danish, Norwegian, Swedish, Finnish, and German. UFX companions store the set directly in their 256 raw-code slots. ROM atlases keep the dense `0x20-0x7e` range and solid tile untouched and carry the set as a trailing section: a 96-byte slot table for codes `0xa0-0xff` (1-based index into the glyph block, `0` = unsupported, and the host draws `?`) followed by the glyph block, which `lib/ui/`'s text run addresses.

1. **Atkinson Hyperlegible Next (`atkinson-8x16`):** Default UI typeface for lists, labels, dialogs, and prose reading. The shipped atlas is a fixed-pitch `8px` cell cut with per-glyph hand corrections for the wide glyphs (`m`, `w`, `M`, `W`, `%` and friends carry complete letterforms, per `scripts/atkinson-8x16-overrides.py` and docs/fonts.md). The UFX companions carry proportional advance widths.
2. **Atkinson Hyperlegible Mono (`atkinson-mono-8x16`):** Fixed-width typeface for `status.rom`, Acme command bars, tabular logs, coordinates, and code/text editors (`edit.rom`).
3. **c-base Ceva (`ceva-16x16`):** Display typeface reserved strictly for signature system screens (`lock.rom` clock, splash headers, section banners). Never use Ceva for body text or dense lists. Shipped as a `16 × 16` atlas cut at em 14 in `ss` mode, threshold 128 (`fonts/ceva-16x16.tal`, centered for ROM display, while the companions are pen-origin), with canonical companions `ceva.uf2` (`16×16`) and `ceva.uf3` (`24×24`, em 23, host large-display rasters). There is no `.uf1`: the face is decorative, not a text step. Ceva deliberately carries **no** Volvelle Nordic set (generate with `--no-nordic`): it writes c_lang, which romanizes Scandinavian letters as ASCII digraphs (`oe`, `ae`, `aa`, `ue`, `ss`). Its zero is a dotted ring on a plinth bar by design. Note: Ceva c2 is a **unicase** font (`H` and `h` share a letterform), and its FreeType mono-hinting is broken. Cuts must use the `aa`/`ss` rasterizer modes, never `mono`.

### 4.2 Canonical Font Metrics (Normative)

These are the **only** sanctioned text cell sizes on the platform. Nail them down now. Retrofitting font metrics across a growing ROM fleet is prohibitively expensive.

| Scale Step | Cell (`W × H` px) | Glyph Source | Grid at `320×240` | Status |
| --- | --- | --- | --- | --- |
| **`0` Compact** | `8 × 8` | Hand-tuned Atkinson cut (cap 7, x-height 5, `scripts/atkinson-8x8.py`) | `40 × 30` | shipped |
| **`1` Standard (Default)** | `8 × 16` | Atkinson cut at em 12, threshold 128 | `40 × 15` | shipped |
| **`2` Large** | `16 × 24` | Atkinson cut at em 18 (16 px glyphs need 2 bytes per row) | `20 × 10` | shipped |
| **Display (fixed, not a zoom step)** | `16 × 16` | `fonts/ceva-16x16.tal` | `20 × 15` | shipped |

* **Cell-derived layout:** ROMs plan layouts in these cell coordinates and derive row/column counts from `Screen/width` and `Screen/height` read-backs, never from hardcoded pixel arithmetic.
* **Grid alignment:** Line heights and row pitches stay multiples of `8 px` so headers, tag lines, and list rows align cleanly across all steps.
* **Consistent letterforms:** Standard and Large are cut from the same typefaces with em steps 12 to 18, so cap height grows 8 to 12 px and glyph proportions stay constant. The Compact step is a hand-tuned `8×8` cut of the same letterform language (cap 7, x-height 5, the corpus consensus for legible 8×8 text, and the ratio Atkinson Hyperlegible itself is drawn with). A `16 × 16` cell cannot hold text larger than Standard (ascenders plus descenders need 24 rows at em 18), which is why the Large step uses a `16 × 24` cell.

### 4.3 Psion-Style Three-Step Zoom (`Alt+T`)

Every text-bearing ROM supports dynamic font scaling triggered by the host `Alt+T` chord (which updates `sys/ui/font-scale` and sends a resize/redraw signal):

| Scale Step | Compact Grid (`320×240`) | Intended Use Case |
| --- | --- | --- |
| **`0` (Compact)** | `40 × 30` cells | Dense tables, logs, stationary desk use. |
| **`1` (Standard, Default)** | `40 × 15` cells | General navigation, messaging, editing. |
| **`2` (Large)** | `20 × 10` cells | High-motion environments (underway at sea, walking) or low light. |

ROMs that ship multiple atlases switch and re-layout on the signal. ROMs that ship only the Standard atlas keep working unchanged (the other steps are simply unavailable). Zoom must never be a breaking dependency.

---

## 5. Input Normalization & Reserved Keybindings

### 5.1 Hardware Abstraction Layer (HAL) Normalization

Host runtimes normalize hardware-specific keyboards (such as the T-Deck Max TCA8418 matrix keypad) into standard Varvara `Controller` events before delivering input to any ROM:

* **`Sym` Layer (T-Deck Max):** Handled strictly in firmware. `Sym + <key>` emits the printed secondary ASCII character (`0-9`, punctuation) directly to `Controller/key`. ROMs never inspect `Sym`.
* **Directional & Missing Key Synthesis (T-Deck Max HAL):**

| Physical Chord (T-Deck Max) | Normalized Varvara Event | Desktop / Web PWA Equivalent |
| --- | --- | --- |
| `Alt + K` | `Controller/button` `#10` (`Up`) | `ArrowUp` |
| `Alt + J` | `Controller/button` `#20` (`Down`) | `ArrowDown` |
| `Alt + H` | `Controller/button` `#40` (`Left`) | `ArrowLeft` |
| `Alt + L` | `Controller/button` `#80` (`Right`) | `ArrowRight` |
| `Alt + Backspace` | `Controller/key` `#7f` (`Delete`) | `Delete` |
| `Alt + Enter` | `Controller/button` `#02` (`B` / Plumb) | Secondary Click / `Alt+Enter` |
| `Alt + Q` | `Controller/key` `#1b` (`Esc`) | `Esc` |
| `Volume Up / Down` (rocker, where fitted) | `Controller/key` `#0e` / `#0f` (PageUp / PageDown, Volvelle-assigned like the softkeys) | `PageUp` / `PageDown` |
| `Tab`, `Enter`, `Backspace`, printable `0x20-0x7e` | Delivered verbatim | Same key |
| `Ctrl` (T-Deck Max) | **Not present.** The Max keyboard has only `Alt` and `Sym`. `Ctrl` chords are desktop/PWA Tier B conveniences. On the Max every `Ctrl`-chord action MUST also be reachable through the ROM's menu (`Alt+<letter>`) or a tag verb (§5.3). | `Ctrl` |

**Platform-conventional additions (MAY).** Hosts may additionally map platform-conventional chords onto the same normalized events their Volvelle bindings deliver (for instance, macOS `Cmd+C`/`Cmd+V`/`Cmd+X`/`Cmd+A` delivering what `Ctrl+C`/`V`/`X` deliver). The added mapping is a second way to invoke the same action, never a new one. It MUST deliver exactly the event the Volvelle binding delivers, and MUST NOT shadow or redefine a Volvelle-specified binding. OS-level actions with no ROM equivalent (quit, window close) stay host-side and never reach the ROM (SPEC.md §1.3).

### 5.2 Tier A: Host-Intercepted Global Chords (Never Reach ROMs)

The chord modifier is each platform's idiomatic shortcut modifier (SPEC.md §1.3, SD41): `Cmd` on macOS, `Ctrl` on Windows and Linux desktops, `Alt` on T-Deck Max. The table below spells the modifier-flexible form. The concrete per-platform forms are pinned in `platform_*.md` (macOS: `Cmd+Esc`, `Cmd+Space`, `Cmd+T`, `Cmd+I`, per `platform_macos.md`), and a host MAY honor the table's spelling as an additional synonym.

Bare `Esc` is **never intercepted**: it is always delivered to the focused VM as `Controller/key` `#1b`, meaning *back / cancel* in every ROM (close modal overlay, exit edit mode, and pop view stack. In modal editors, `Esc` exits `INSERT` to `NORMAL` mode first). This is a deliberate Palm deviation, stated as such: PalmOS ended each form with an explicit `Done` button. Volvelle instead keeps back/cancel on one always-available key.

| Chord | Action | Behavior |
| --- | --- | --- |
| **`Alt+Space`** *(or `Softkey 2` hold)* | Toggle Status Strip | Shows/hides the `status.rom` strip (resident and shown by default on Volvelle hosts, §2.2) and moves keyboard focus to it while shown. A second toggle dismisses the strip and returns focus to the foreground VM. While the strip has focus, `Esc` is delivered to `status.rom`, which exits focus mode. The per-view Acme command bar is summoned with `:` (`app.md` §4.2), never from this chord. |
| **`Softkey 1` (hold)** *(or `Alt+Esc` on PWA/desktop, Browser Back gesture)* | Return to `launcher.rom` | Flushes pending `kv`/spool writes and switches immediately to the launcher. |
| **`Softkey 1-3` (tap)** | Run Menu Item 1-3 | Delivered to the foreground VM as `Controller/key` `#f1`-`#f3`. Menu-bar ROMs dispatch positionally (§5.3, §7). |
| **`Softkey 3` (hold)** | Warm Lock | Zeroes Factotum session keys and loads `lock.rom`. |
| **`Alt + T`** | Cycle 3-Step Font Zoom | Cycles `Compact`, then `Standard`, then `Large` globally (§4.3). |
| **`Alt + I`** | Invert Monochrome Polarity | Toggles Day / Night palette (`Index 0` ↔ `Index 1`). |

* **No sync chord:** Radio sync lives in the `status.rom` SPL quick-action strip (`launcher.md` §3.2), not on a global chord. This frees `Alt+S` for ROM menus (Save). |

### 5.3 Tier B: Standard `lib/ui/` & ROM Chords

| Chord | Action | Behavior |
| --- | --- | --- |
| **`Up / Down / Left / Right`** | Move Selection / Cursor | Navigates list items, widget focus, or text cursor. |
| **`PageUp` / `PageDown` / `Space` / `b`** | Page Navigation | Paginated views flip one page (`app.md` §4.4). `Space`/`b` page only in read-only paginated views. `TEXT` fields and filterable lists keep typing and type-to-filter. The volume rocker synthesizes PageUp/PageDown (§5.1). |
| **`Tab` / `Shift+Tab`** | Focus Traversal | Moves focus sequentially across interactive `lib/ui/` controls. |
| **`Enter` (`#0d`)** | Primary Action | Activates focused button, toggles checkbox, or opens selected list/spool entry. |
| **`Button B` (`#02`) / `Alt+Enter` / `Ctrl+P`** | Plumb Selection | Writes the selected token, file path, or URI to `sys/plumb` (message format: `launcher.md` §2.8). In `lib/ui/` it is also available from the long-press context menu. `Ctrl+P` is desktop/PWA only. This is a deliberate EPOC deviation, stamped: EPOC reserves `Ctrl+P` for Print, but Volvelle has no print stack, so `P` carries the platform's dispatch verb. |
| **`Ctrl+C` / `Ctrl+X` / `Ctrl+V`** | Snarf / Cut / Paste | Reads and writes the shared Varvara clipboard (`snarf` buffer, bridged to the OS clipboard, `app.md` §4.3). `Ctrl+X` clears the focused field. On the Max, the same actions are menu bindings (`Copy` / `Cut` / `Paste`) and tag verbs. |
| **`Ctrl+S`** | Save | Flushes form state to the ROM's working directory (`kv-save` hook). On the Max this is the `Save` menu binding (`Alt+S`). |
| **`Ctrl+Z` / `Ctrl+Y`** | Undo / Redo | Reserved (planned): reverts or reapplies recent state mutations in memory. Desktop/PWA only. |
| **`Ctrl+F`** | Find | Opens or focuses the active view's search affordance: the reader's `/` search line, or a list's type-to-filter input (EPOC's standard Find shortcut. Desktop/PWA only, since `Ctrl` is absent on the Max). |
| **`?`** | Command Help Overlay | In views with no text entry (the reader's page view, editors in command mode), opens an overlay listing the active view's manifest categories, verbs, and binding letters, that is, the §8.1 manifest table rendered. It is the EPOC Help key's analog. Where typing filters (`LIST`, `launcher.rom`), `?` filters like any character, and the overlay is reached through the manifest menu instead. |
| **`Alt + <letter>`** | Run Menu Action | Executes the entry bound to that letter in the active view's manifest menu (§7): Psion-style flat single-level shortcuts (`Alt+E` Edit, `Alt+S` Save, `Alt+N` New). Shared verbs carry Palm's fixed command letters across all ROMs. Same verb, same letter everywhere: `C` Copy · `X` Cut · `P` Paste · `A` Select All · `S` Save · `D` Delete · `N` New · `E` Edit. Beyond the fixed letters, letters follow the first-letter convention and are unique within a menu. `H`, `J`, `K`, `L`, `Q`, `T`, `I` are reserved by HAL synthesis and Tier A chords. Bindings live in the ROM's manifest table (§8.1) and are never remapped by users. |
| **`Softkey 1-3` (tap, T-Deck)** | Run Menu Item 1-3 | Positional dispatch of the first three visible menu-bar entries. Touch hosts instead tap the word directly (§5.4). |
| **Printable Keys (`0x20-0x7e`)** | Type-to-Filter / Input | When a `LIST` or `launcher.rom` has focus, typing filters items live (Niagara-style). When a `TEXT` field has focus, it inserts characters. |

### 5.4 Pointer & Touch Parity

* Every interactive `lib/ui/` widget supports both keyboard focus and pointer/touch activation (`Mouse/state`).
* **Minimum Touch Target:** `24 × 24` px on touch-capable displays (or full row height `≥ 16 px` across full screen width on Compact `320×240`).
* **Tap vs. Long-Press:** Movement `≤ 6 px` and duration `< 400 ms` (`24` frames) registers as primary tap (`Select/Activate`). Duration `≥ 400 ms` with no drag opens the context menu (`Copy Paste Clear Plumb`), giving touch parity with the `Ctrl` chords. A long-press menu is never the sole carrier of a command: every context-menu item must also appear in the ROM's manifest menu (§7.8), Palm's rule that no command lives only in a hidden gesture. Any vertical drag beyond `6 px` locks to scrolling. In paginated views (`app.md` §4.4), a completed vertical drag flips one page instead.

---

## 6. System Bars & Canonical ROM Wireframes (`40 × 15` Grid)

All wireframes below illustrate the Compact `320 × 240` px viewport at Standard (`8 × 16` px) scale (`40` columns × `15` rows). Inverse-video selection bars are shown as `[ > ... < ]`. In menu-bar wireframes, the capital letter inside a word marks its `Alt+<letter>` binding (in `cAll`, the capital marks `Alt+A`). Wireframes are schematic **text sketches for specification purposes only**. The display is a pixel-addressed 1-bit surface (§2.3), and implementations may render any zone graphically (icons, pills, bars) provided the same information survives two-tone legibility (§3). List rows and titles truncate with an ellipsis (`…`) when they outgrow their column. Never wrap them, and never crowd the right-aligned columns (Palm's truncation rule).

### 6.1 `status.rom` (`W × 16` Top Strip)

The resident system telemetry strip: a `W × 16` viewport at the top of the screen in the dual-VM host. `Alt+Space` or `Softkey 2` (hold) toggles its visibility (§5.2), and peripheral alerts (`GPIO7` ring indicator, unread spool arrival) raise it automatically. Occupies `y: 0..15` (`Row 0`):

```text
0123456789012345678901234567890123456789
09:42   L+W   u2 d1   mail        84%

```

* **Cols `0..4` (`HH:MM`):** 24-hour local time from `sys/clock` (never displays seconds). It renders `--:--` while no clock source is established (`sys/clock/now` `source:none`, SPEC §2.3 clock honesty).
* **Cols `7..11` (`NET`):** Active interfaces from `sys/radio`: `L` (LoRa), `W` (Wi-Fi), `C` (Cellular), `A` (Airplane/LoRa-only), `-` (Off). The `+` suffix denotes an active RX/TX packet burst.
* **Cols `14..21` (`SPL`):** Outbound (`uN`, drawn as `↑N`) and inbound unread (`dN`, drawn as `↓N`) packet counts from `sys/rrcp/spool`, or `SYNC` during active transfer. Hosts or fonts without arrow glyphs fall back to `u`/`d`.
* **Cols `24..33` (`CTX`):** Active ROM slug (`mail`, `phone`) or transient alert (`CALL`, `SMS!`).
* **Cols `35..39` (`BAT`):** Battery percentage (`84%`) or `CHG` / `USB` from `sys/power` (renders in inverted video when `≤ 15%`).
* **Graphical rendering:** Any zone may render as a 1-bit graphic of the same footprint. The wireframe's text tokens define the minimum information, not the pixels (§2.3). Preferred renderings: `NET` draws one glyph per radio (Wi-Fi arcs, Bluetooth rune, LoRa wave, cellular signal bars, and the airplane glyph whenever `airplane:on`) plus a filled mesh dot with peer count for RNS. `SPL` draws the up/down arrows or an inverted unread pill. `BAT` draws a segmented battery pill (inverted under `15%`). Single-letter identifiers (`L`, `W`, `u`, `d`) are the floor, never the goal. Glyphs come from the shared pictograph atlas (§2.3) and obey two-tone legibility (§3). The strip reads as calm instrumentation (§2.5): direction, level, rhythm, with inverted alerts only where the alert level warrants them (`notifications.md` §4).
* **Announce stamping:** the mesh dot is filled **only when the node is actually discoverable**. While the RNS node is mining its announce proof-of-reach stamp (`announce:stamping` in `sys/rns/state`, `launcher.md` §2.2), it renders hollow with a sweeping arc: the radios are up, but announces are withheld and peers cannot see the node. Text fallback appends `S` to the NET token (`L+WS`). The state is informational, never an alert color or inversion (§2.5).

### 6.2 `launcher.rom` (Niagara-Style Homescreen)

Boot target and `Softkey 1`-hold / `Alt+Esc` destination. A vertical app list populated from the host's installed-app registry with instant type-to-filter input. The launcher renders **no title bar of its own**. The top strip belongs to `status.rom`. The launcher carries a static hint bar on the last grid row:

```text
0123456789012345678901234567890123456789
[ LXMF Mail                        3 ]
  Phone                            1
  Edit
  Logbook
  Spool                            2
  Settings





----------------------------------------
 type  enter open  esc exit

```

* **Interaction Rules:**
* Typing `[a-z0-9-]` immediately filters the list (`> lx` narrows to `LXMF Mail`). `Backspace` pops a character. `Esc` clears the filter and returns to the default view. On an empty filter it stays put: EPOC's cardinal rule is that `Esc` cancels and never quits the application, so leaving the launcher is an explicit act (launching a ROM, warm lock, or on bare-Varvara hosts the host's own controls). The interim M1 web contract's Esc-exit is a labeled fallback, `launcher.md` §4.2.1.
* `Up` and `Down` (`Alt+K/J`) move the inverted selection row. `Enter` launches the highlighted ROM in `< 50 ms`. With zero matches, `Enter` plumbs the filter text to `sys/plumb` instead.
* `Button B` plumbs the selected app id. Right-aligned badge counts reflect live Maildir/RRCP spool activity without opening the app (M1 web host: badge column reserved, unpopulated).
* Rows render the app's `24×24` metadata icon (field `0x83`, §8) beside the title where provided. On system-tree hosts each row may additionally render a `160×16` Netpbm `widget.pbm` telemetry slot and the right-edge alphabet wave rail (see `launcher.md` §4).

### 6.3 `phone.rom` (Cellular Voice & SMS Client)

Single-purpose interface over the `sys/radio/cell` state files and the `sms` RRCP spool route. Opens directly into recent threads/calls with type-to-dial or type-to-filter ready on the first keystroke.

```text
0123456789012345678901234567890123456789
[ +64 21 555 0192  "Berth 14 free" 1 ]
  Harbourmaster     12m ago
  +64 9 430 1200    "Parts ready"
  +49 170 555 8812  Yesterday

----------------------------------------
> +64215550192_
 Call Sms Read Plumb

```

* **Interaction Rules:**
* Typing digits (`Sym + key`) populates the dial/filter line at the prompt row. Pressing `Enter` places a voice call via SIMCom A7682E (`ES8311` codec), while `Alt+M` opens an inline SMS compose buffer queued to the spool.
* Incoming calls (`GPIO7` wakeup) immediately surface a full-width inverted banner with `[enter: answer]` and `[esc: reject]`.
* `Alt+B` toggles Cellular radio power (`ON` ↔ `OFF` / LoRa-only Airplane mode) without leaving `phone.rom`.
* The bottom menu bar renders the phone menu category (`Call Sms Read Plumb`, where the capital letter marks the `Alt` binding). Softkey taps dispatch positionally (§7).

### 6.4 `lock.rom` (Idle Lock Screen & Passive Telemetry)

Activated on idle timeout, `Softkey 3` (hold), or `sys/ctl` `sleep`, before e-ink deep sleep. Uses **c-base Ceva** display glyphs for the clock and serves as the Factotum authentication gate (`launcher.md` §5). Unlock with a keyboard passphrase (echoed as `*`) or, on touch hosts, by aligning the concentric volvelle rings. Ring alignment is a **screen relock only**: it writes to `sys/factotum/ctl` and succeeds only while the session key is still resident in PSRAM. Once keys are zeroed (warm lock, deep sleep), only the passphrase unlock is accepted (`launcher.md` §5.2). A failed unlock flashes an inverted `[invalid key]` bar.

```text
0123456789012345678901234567890123456789


            09:42
        SUN 29 NOV 2026
----------------------------------------
  RADIO   LoRa:ON  WiFi:OFF  Cell:STBY
  ANN     stamping ~6m
  SPOOL   2 queued   4 unread
  POWER   84% (3.98V)
----------------------------------------
  [ passphrase or align rings ]

```

* **Refresh & Power Discipline:**
* `lock.rom` updates **only** on minute boundaries (while awake) or when a hardware interrupt (`GPIO7` call/SMS, LoRa packet RX, USB power attach) updates spool/radio counters.
* **Announce stamping (`ANN` row):** while the RNS node is mining its announce proof-of-reach stamp (`announce:stamping` in `sys/rns/state`, `launcher.md` §2.2), the telemetry block gains an `ANN` row (`stamping ~Nm`, minutes to a mined stamp, from `announce_eta`) between RADIO and SPOOL. The row is omitted entirely when `announce:ready`. This is the first surface a returning user sees after a fresh flash. The block must say why the device is invisible to peers (`comms.md` §2.3) even though every radio reads `ON`. The token reverts on the next minute-boundary repaint when stamping ends. It is informational, never inverted or alarmed (§2.5).
* On T-Deck Max, once `lock.rom` paints the static frame to the `GDEQ031T10` e-ink panel, the ESP32-S3 enters light/deep sleep with `0 mA` display draw.

---

## 7. `lib/ui/` Widget & State Rules

1. **Standard Primitives:** Interactive ROMs compose views from `lib/ui/` primitives (`HEADER`, `TEXT`, `TOGGLE`, `SELECT`, `NUMBER`, `BUTTON`, `LIST`), declared as static 12-byte widget descriptors assembled at compile time (`type`, column, row, width, data pointer, callback), never ad-hoc hit-testing.
2. **Focus Indication:** Focused controls render with **1-bit inverted video** (`Index 1` fill, `Index 0` text). Two PalmOS-style exceptions render ink-on-paper instead, keeping user-entry surfaces visually distinct from chrome. Editable fields (`TEXT`, `NUMBER`) draw a **dotted underline** with caret (`draw/dotline`, §7.7). The focused field always shows its insertion point, rendered as a static non-blinking solid bar since §2.2 forbids animation (Palm requires the insertion point to be never hidden, and e-ink simply does not blink it). Selector widgets (`SELECT`, date, time, category triggers) draw a **dotted border** (`draw/dotframe`) around the current value, with activation opening the picker dialog.
3. **Zero-Modal Auto-Save:** Widgets write mutations immediately to memory and persist to `kv` (`kv-save`/`kv-load` in the ROM's working directory) **on every mutation**. This is kill-safe: a suspend or termination at any point loses nothing (`app.md` §7.4). Idle/blur/exit are additional flush points, never the primary ones. Confirmation dialogs (`"Are you sure?"`) are restricted to **irreversible destructive actions** (for example wiping cryptographic keys or purging unsent spools) and **bulk operations** that act on many records at once (for example marking an entire feed read). This is the "dangerous commands may require more user action" clause of §1.4, with Palm's companion rule that a recoverable single-record mutation never asks. When a confirmation prompt appears, its **single-key default is always the safe action** (`Enter` = cancel / keep / dismiss). The destructive, costly, or bulk action requires an explicit, non-default key. State beyond the form table (view, selection, scroll, zoom, window geometry) follows the same persist-on-mutation discipline, with a state escape hatch per ROM (`app.md` §7.4).
4. **Toasts over Dialogs:** Transient status feedback (`ui/toast`, for example `[ SNARFED ]` or `Sent to sys/plumb`) renders in the chrome for a bounded frame count instead of acknowledgement dialogs.
5. **Static Memory Footprint:** All widget tables, `LIST` row pointers, and `TEXT` buffers are statically allocated within the ROM's `64 KB` address space at assembly time.
6. **Hint Bar / Menu Bar:** ROMs declare a static hint string rendered on the last grid row (for example `type  enter open  esc exit`), surfacing the one-tap primary commands per §1.4. No persistent title bars exist anywhere. Chrome is summoned (§2.2), and Large-tier panes may carry persistent Acme tag lines (`app.md` §4.2). Those are command bars, not titles. A full-screen text editor may likewise carry its tag bar persistently (§2.2's exception), since it is the editor's command surface.
7. **Graphical Primitives:** `lib/ui/` exposes 1-bit drawing helpers (`fill`, `frame`, `dotframe`, dotted rules, `check`) alongside the widgets. ROMs compose pictographs from these shared routines instead of ASCII art, and hosts blit Netpbm `P4` bitmaps directly (for example `widget.pbm` and the reader's cached content images, `reader.md` §8.2, compiled runtime artifacts of the ASCII sources, `file_formats.md` §5) (§2.3).
8. **Menu Bar (`lib/menubar.tal`, its own module):** A standalone library with no `lib/ui/` dependency, so ROMs without the forms toolkit still carry a menu bar. The format descends from [Potato](https://wiki.xxiivv.com/site/potato.html)'s manifest-driven menus: a static table of categorized verb entries, dispatched by matching the normalized input against the entry's `(modifier, key)` pair rather than by ad-hoc `if` chains. The same table serves keyboard, softkey, touch dispatch, and ROM introspection (§8.1). It renders the active view's manifest category (§8.1) on the bottom bar as visible entries (verb words with their binding letter, Psion-style, with wireframes marking the binding with a capital: `cAll` = `Alt+A`) and owns that row. It is user-editable Acme-style: editing the line changes which entries are visible and in what order (persisted per view in `prefs.tsv`, per `app.md` §4.2), never the bindings themselves. The visible category follows the active view or mode (list, edit, preview). Entries render in §1.4 frequency order, the most frequent command leftmost. This is the Series 3 visible command-line convention: everything the ROM can do right now is on screen, nothing hidden in menu trees. Dispatch paths are `Alt+<letter>`, softkey tap 1-3 positionally, and direct word tap on touch hosts (§5.4). Rare or argument-taking actions stay in the per-view command bar (§1.4). Deriving binding glyphs from the table bytes instead of carrying them as text is proposed ([proposals.md](proposals.md) P8). ROMs using both libraries give the bottom row to `menubar.tal` and keep form widgets off it.
9. **Capability States:** Unavailable host services render as disabled verbs with transient toasts and the `[ STANDALONE ]` / `[ OFFLINE ]` badges, never as blank screens, raw errors, or silent no-ops (`app.md` §7.5).

---

## 8. Varvara ROM Manifests (`System/metadata`)

Interactive Volvelle ROMs **must** embed a standard Varvara metadata block (upstream: [metadata](https://wiki.xxiivv.com/site/metadata.html), [manifest](https://wiki.xxiivv.com/site/manifest.html)) pointed to by the `System/metadata` vector (`#06-07`) so `launcher.rom`, `status.rom`, and the `Esc` softkey bar can introspect the ROM without external sidecar files.

### 8.1 Standard & Volvelle Manifest Structure

The manifest begins with a `0x00` version byte followed by four
null-terminated strings (this is the shape `platform/web/js/rom-meta.js`
parses and `launcher.rom` consumes):

1. **Identity Strings:**
* Line 1: Display Title (for example `Calculator`)
* Line 2: Author (for example `bergie`)
* Line 3: Date, ISO `YYYY-MM-DD` (for example `2026-11-29`)
* Line 4: One-line Summary (for example `Thermal tape calculator`)

2. **Tagged Short Fields** (a count byte, then `tag` + 2-byte address pairs):
* `0x56`: Varvara degree (`0x4f` = 79K)
* `0x57`: Volvelle platform degree (`0x64` = 100K)
* `0x83`: `24×24` app icon address in the Varvara [chr format](https://wiki.xxiivv.com/site/chr_format.html) (144 bytes: nine `8×8` `2bpp` tiles in row-major order, channel 1 then channel 2 per tile, zero = transparent), per `tools/gen-icon.mjs`, rendered beside the ROM title in `launcher.rom`. Design language is in §2.4. If omitted, `launcher.rom` renders a default ROM glyph.
* `0xa0`: Manifest table address (upstream `manifest.tal` standard). It points at the ROM's `@manifest/dat` table of `(modifier, key, routine, label)` entries grouped into named categories, the ROM's complete action vocabulary. `rom-meta.js` walks the table statically so `launcher.rom` and the app PWAs can list a ROM's verbs without running it.

3. **Volvelle Routing Hints:** optional `Key: Value` lines (`Layout:`, `Plumb:`, `Capabilities:`, and a machine-readable `License:`) are a **proposal, not part of the `100K` manifest contract**, see [proposals.md](proposals.md) P2. Until adopted, a ROM's manifest carries the identity strings, tagged fields, and manifest table above. `sys/plumb` scheme dispatch resolves through the host's routing table (`launcher.md` §2.8, `comms.md` §6.1).

Keybindings and softkey labels are **not** metadata lines: they are declared in the manifest table (`0xa0`) and rendered by the ROM's own menu bar (§7), so they stay user-editable and context-aware. The previously planned `1:Call`-style metadata lines are dropped.

* **Field encoding variance:** Upstream ROMs may encode tagged field values as ROM addresses (for example `56 =Varvara/version`, where the byte at that address holds the degree) rather than literal shorts (`56 0050`). The parser must accept both. `0x83` and `0xa0` are always addresses.

### 8.2 Compatibility Fallback

* Upstream Varvara ROMs (for example `Left`, `Nasu`, `Orca`) that implement standard `System/metadata` without Volvelle-specific `Key: Value` lines are indexed using their native title, icon, and control descriptions.
* Upstream ROMs that ship a manifest table (tag `0xa0`, for example `Nebu`) additionally have their menu categories and verbs listed by the launcher.
* Third-party ROMs without `System/metadata` fall back cleanly to their filename (`foo.rom` renders as `Foo`) and generic ROM glyph.
