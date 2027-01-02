# Uxn/Varvara App Guidelines: Small Screens, Keyboard-First (`100K`)

*Status: Volvelle UI & ROM convention (`100K`). License: CC0 1.0 Universal (Public Domain). Written for ROM authors and for LLM coding agents writing Uxntal. Device-level details (port layouts, File device semantics, controller bits, the metadata port) are condensed in the `varvara.md` context doc in the Volvelle agent context library (canonical spec: [wiki.xxiivv.com/site/varvara](https://wiki.xxiivv.com/site/varvara.html)). Host graphs, RRCP spools, and Factotum contracts are defined in `utility.md` (`100K`).*

## 1. Purpose and design targets

These guidelines describe how to write Varvara ROMs that:

1. **Operate standalone-first** over plain-text files and Maildirs in any stock Varvara emulator (`uxnemu`, `uxn11`). **Progressively enhance** when a Volvelle host (`spool/`, `factotum/`) is present.
2. Fit and remain fully usable on a **240x320 portrait** screen with a **pure hardware keyboard** and **no trackball or pointer** (the LilyGO T-Deck Max).
3. **Progressively enhance** across smartphones (touch and optional keyboard) and laptops and desktops (tiled multi-column layouts and pointer) with the exact same ROM binary.
4. Behave like a cohesive system inspired by **PalmOS**, **Psion EPOC**, and [Plan 9 Acme](https://9p.io/magic/man2html/1/acme) (per-view editable tag lines, universal `.snarf` clipboard, themes, metadata, and Atkinson/Ceva typography).

### Kelvin versioning (`100K`)

- Everything Volvelle follows **[Kelvin versioning](https://wiki.xxiivv.com/site/kelvin_versioning.html)**: integer degrees count down toward **`0K`** (frozen forever, zero breaking changes). A supporting component is always strictly cooler than anything it supports. The ladder is Uxn `0K`, then Varvara `78K`, then the Volvelle specifications and platform, then utility bundles (`128K`). The Volvelle specifications and platform ship together as one `100K` (`0064`) layer and cool together. Nothing is released or tested in use yet. The degrees are therefore deliberately hot and provisional: specifications change in place until first release, and cooling applies only from there (`utility.md`).
- Declare Varvara `78K` in metadata field `56` (`004e`) and the target Volvelle platform degree in metadata field `57` (`0064`). (The upstream wiki changelog records 78K as the current Varvara degree; 78K removed the `System/wst`/`rst` ports' ability to read and write the stack pointers, and 79K changed the File-device directory spacer to a tab. Some upstream tool ROMs still carry the older `0050`. The field is advisory, and hosts MUST NOT reject a ROM on the version byte alone.)

## 2. Core principles

- **240x320 is the floor, not the default.** Design the compact pure-keyboard layout first, then scale up.
- **Content grows, pixels do not.** On bigger screens show more rows, columns, or tiled panes. Never scale sprites or fonts inside the ROM. Integer pixel zoom is the host emulator's job.
- **Keyboard complete, pointer optional.** Every action MUST be reachable from the keyboard without a mouse or touchscreen. Touch and mouse affordances appear progressively only after real pointer input is observed.
- **Never hardcode dimensions.** Derive layout dynamically from `Screen/width` and `Screen/height`.
- **Simple, descriptive naming.** This is a personal system with a small installed set: slugs name the function plainly and generically (`calculator`, `edit`, `read`, `phone`). No branding, uniqueness games, or cutesy metaphor-stacked names (HIG §1.1).
- **One ROM, one job.** Each ROM has a single clear use case. Workflows cooperate through plain-text files, Maildirs, RRCP spools, and the `sys/plumb` service, never mega-ROMs (HIG §1.2).
- **Category first.** Before designing anything, the ROM's designer answers one question: is this information, manipulation, or communication software (HIG §1.3)? The answer changes what "good" means. Information views are graphic design first: the default screen answers the viewer's likely questions with zero interaction, and interaction is navigation only. Manipulation views are tools with tight feedback and keyboard completeness. Communication views render delivery semantics honestly. Most Volvelle ROMs are mostly information software, and people spend more time learning than creating. The static frame is therefore the product. Craft constraints for composing screens are in [design-rules.md](design-rules.md).
- **Degrade, do not break.** A bare `uxnemu` (no `spool/ctl`, no `factotum/`), a missing pointer, a monochrome display, a small screen, or a missing `.theme` file: all MUST still work cleanly. Host services are a feature ladder to discover (§7.5), never a requirement to assume.
- **Model and view are separate.** Application state and plain-text file storage are independent of how many panes or rows are currently visible.
- **Suspended, not exited.** The host may suspend, terminate, or restart the ROM at any moment (§7.4). Persist state on every mutation, so the next launch restores the exact prior view. Give the user one obvious escape hatch back to a clean first-launch state.
- **Paginate, do not scroll.** The primary target is e-ink. Line-oriented views page instead of free-scrolling, so a flip is one bounded redraw (§4.4). Editors and caret-stream surfaces are the exception.
- **No system audio.** No beeps on input. Feedback is visual (HIG §2.2). Alerts use the host attention actuator (`notifications.md` §6, platform-defined: piezo, speaker, LED, screen flash). Audio-producing apps drive host-side playback rather than the Varvara Audio device (§7.7).

## 3. Screen size and progressive enhancement

### 3.1 Grid

At 240x320 you have **30 x 20** cells with the standard 8x16 font, or **30 x 40** with the 8x8 compact zoom step (HIG §4.2 is the canonical metrics table). Plan compact layouts in exact cell coordinates so chrome, tag lines, and lists align cleanly across tiers.

### 3.2 Requesting and reading the size

1. At reset, optionally request a preferred size by writing `Screen/width` and `Screen/height`.
2. **Read both ports back.** The host may honor, clamp, or ignore the request.
3. Lay out from the values read back, never from the values requested. If smaller than a hard minimum, render a clear `"Screen too small"` notice.

### 3.3 Detecting resize

Cache the last-seen `Screen/width` and `Screen/height`. In the screen vector, compare the current ports to the cache. If either changed, recompute pane geometry and set a full-screen dirty flag.

### 3.4 Layout tiers: T-Deck Max, Smartphone, Laptop

Adapt at runtime from `Screen/width`, `Screen/height`, and observed `Mouse` events. Tier evaluation is a total partition evaluated in this precedence: **Large** when `width >= 800 && height >= 600`, else **Compact** when `width <= 400 && height <= 320`, else **Regular**. So `800×480` is Regular, and `900×1000` is Large (HIG §2.1 owns the normative definitions):

| Tier | Target & Condition | Inspiration & Behaviour |
| --- | --- | --- |
| **Compact** | **T-Deck Max** (`width <= 400` and `height <= 320`, for example `240x320`) | **PalmOS style:** One full-screen pane at a time. Content owns the whole canvas, with no persistent header, tag line, or footer (chrome discipline, HIG §2.2). `:` summons the per-view command bar, and `?` the shortcut overlay. 100% keyboard-driven (no trackball, no pointer affordances). |
| **Regular** | **Smartphone** (everything between Compact and Large, for example portrait `360-430` wide or `800×480`) | **Psion EPOC style:** Single-pane stack navigation with more visible rows and an optional bottom softkey bar (`New  Reply  Sync  Menu`) once touch input is detected. Landscape viewports below the Large threshold stay single-pane. |
| **Large** | **Laptop or Desktop** (`width >= 800` and `height >= 600`, per HIG §2.1) | **Plan 9 Acme style:** Multi-column tiled layout (account and folder tree, list, and reader or editor open simultaneously). Each pane carries its own persistent editable and executable 1-row Acme tag line and 1-cell scrollbar track. Full pointer and keyboard support. |

### 3.5 Scaling up

When extra space appears, apply it in this order:
1. Show more content (more list rows, wider line measure, side-by-side tiled panes).
2. Add secondary context (previews, timestamps, connection/spool details).
3. Reveal pointer/touch softkeys or clickable tag targets (only after real `Mouse/state` input is observed).
4. Add padding and margins last.

## 4. Interaction grammar & universal clipboard

### 4.1 Universal keyboard bindings

Varvara reports modifiers in `Controller/button` (`0x01` Ctrl, `0x02` Alt, `0x04` Shift, `0x08` Home) and characters in `Controller/key`. Hardware keyboards vary. The T-Deck Max has no Ctrl key, only `Alt` and `Sym` (HIG §5.1). Every action must therefore be reachable from plain keys and the ROM's manifest menu (`Alt+<letter>`, HIG §5.3). `Ctrl` chords are desktop and PWA conveniences that always have a menu or tag-verb equivalent. Hosts may additionally map platform conventions (for example macOS `Cmd`) onto the same Varvara events their `Ctrl` bindings deliver (SPEC.md §1.3):

| Action | Binding | Behaviour |
| --- | --- | --- |
| Move selection / cursor | `Up` / `Down` / `Left` / `Right` | Moves list cursor or text caret. Pages or steps the viewport (§4.4, never smooth per-line scrolling on e-ink). On the Max the host synthesizes arrows from `Alt+H/J/K/L` (HIG §5.1). Printable keys are never movement. They type-to-filter (HIG §5.3). |
| Page up / page down | `PageUp` / `PageDown`, and `Space` / `b` in paginated read-only views (§4.4) | Flips one page in paginated views. The volume rocker synthesizes PageUp/PageDown on the Max and Android (HIG §5.1). `TEXT` fields and filterable lists keep typing (HIG §5.3). |
| Activate / open | `Enter` | Opens selected item, toggles checkbox, or executes active Acme tag command. |
| Back / dismiss | `Esc` | Closes modal overlay, exits tag-line edit mode, or pops view stack. |
| Cycle focus / switch account | `Tab` / `Shift+Tab` | Cycles focus between panes and fields. `Alt+1..9` or the account picker (menu or command bar) switches accounts (`internet` / `winlink`). |
| Jump to Acme tag line | `:` (outside text inputs) or `Ctrl+T` | Summons the active view's Acme command bar and focuses its editable side so verbs can be selected or arguments typed (§4.2). |
| Shortcut overlay | `?` (outside text inputs) or `Ctrl+/` | Draws a centered 1px-bordered Psion and Palm shortcut reference modal. `Esc` or `?` dismisses and restores the screen. |
| Copy / Cut / Paste | `Ctrl+C` / `Ctrl+X` / `Ctrl+V` on desktop and PWA. On the Max the same actions are menu bindings (`Copy` / `Cut` / `Paste`, HIG §5.3) | Reads and writes `.snarf` across text fields, readers, list rows, and command bars (§4.3). |

### 4.2 Per-view user-editable Acme tag lines

Inspired by **Plan 9 Acme**, every view owns a 1-row editable command bar. On Compact and Regular it is **hidden until summoned** with `:` (chrome discipline, HIG §2.2) and renders as a transient bottom row. Large-tier panes carry it persistently at the top of each pane. Structure:

- **Structure:** `<read-only-context> | <editable-verbs-and-args>`
  - Example (Mail Inbox): `internet/inbox | Sync  Compose  Filter  Snarf  Del`
  - Example (LXMF Thread): `4d12a8.. | Send  PaperSeal  SyncProp  Snarf`
  - Example (Weather): `Kawau 48h | ReqGrib 72h  Baro  Snarf`
  - Fetch verbs enqueue requests, never fetch: `ReqGrib 72h` writes a `spool/out/` job (`utility.md` §7.6) that the content gateway fulfills asynchronously through its replace-class weather slot (RRCP Content Sync profile §7). The ROM renders queue state, never a spinner.
- **Keyboard execution:** Pressing `:` (or `Ctrl+T` on desktop or PWA) summons the command bar with focus on the editable right side. The user moves the cursor onto a verb (or selects a multi-word phrase like `ReqGrib 96h`) and presses `Enter`. The ROM then executes that verb against the current view or selection, dismisses the bar, and returns focus to the content pane. Typed characters append arguments directly (for example `Filter from:mark` and then `Enter`). `Esc` dismisses the bar without executing.
- **Pointer execution (Regular/Large):** A tap or middle-click on any word in the tag line executes that verb immediately.
- **Persistence:** Each view initializes its tag line from ROM defaults. Users may edit and customize each view's tag line, and changes persist per view in `prefs.tsv` when saved.
- **Overflow:** On 30-column screens, long tag lines scroll horizontally with a `>` overflow glyph at column 29.
- **Editors.** In a modal text editor the command bar doubles as the `:` ex line. It exposes the view's Acme verbs (`Put` `Undo` `Search` `Plumb`) and ex commands in one surface, and `Esc` returns to the buffer (exit INSERT mode to NORMAL first, HIG §5.2). A full-screen editor may render the bar persistently. That is HIG §2.2's single exception, since the bar is a command surface, not a title. The editor's own spec defines its grammar. The platform contract here covers the bar's summons, execution, and `.snarf` integration.

### 4.3 Host-level plaintext clipboard (`.snarf`)

Every utility MUST support universal plain-text copy and paste through `.snarf`, the host-level clipboard (upstream convention: [snarf](https://wiki.xxiivv.com/site/snarf.html)):

This is the platform-as-intermediary pattern, given its cleanest account in Magic Ink. Programs must exchange information *"without knowing anything about each other, without even knowing the other exists"*. They know only of the platform and standard data exchange formats ([Magic Ink](https://worrydream.com/MagicInk/), *Engineering inference from the environment*). Volvelle runs that one pattern as three rungs of autonomy. `.snarf` is the explicit, user-driven rung (this section). `sys/plumb` is the dispatch rung: a token handed to the platform and routed to whichever ROM handles its type (`launcher.md` §2.8, §7.6). The context engine's choke-point capture is the implicit rung, and it shares topics with no user action at all (`context.md` §3):

- **Scope:** On Volvelle hosts, the `.snarf` file in the ROM's working directory is a host-managed bridge to the **single system clipboard**, shared across all running ROMs and synced with the OS clipboard (PWA: `navigator.clipboard`, desktop: system selection). `.snarf` is the clipboard's **only name**. There is no separate host clip path, and hosts manage and bridge that same file. Cross-ROM clipboard transfer is a deliberate user-level action, not a capability channel. No secrets ever enter `.snarf` (`utility.md` §5.13), and Factotum capabilities never flow through it. On bare `uxnemu`, `.snarf` is an ordinary file in the working directory, and copy and paste still work within the ROM.

- **Format:** The upstream convention is deliberately minimal: a plain-text file in the working directory, read and written through the File device, with no size or framing rules. Volvelle stays byte-compatible with it and with the stock clipboard ROMs (*Left*, *Nebu*, *Nasu*, *Turye*, coverage list on the upstream [ROMs](https://wiki.xxiivv.com/site/roms.html) page). The format is raw UTF-8 or printable ASCII plain text with no headers, no `--end--` terminator, and no trailing NUL bytes.
- **Bounds:** Cap clipboard buffers at **4096 bytes**. If `.snarf` exceeds 4096 bytes on paste, read the first 4096 bytes and show a transient `[ SNARF TRUNCATED 4K ]` status badge.
- **Context-aware copy (`Ctrl+C` or `Snarf` tag verb):**
  - In a **text input or editor**: copies the active selection, or the current line if no selection is active.
  - In a **read-only reader**: copies the active selection, or the entire visible message or record body if nothing is selected.
  - In a **list or table view**: copies the primary value of the highlighted row (for example destination hash, message ID, URL, or line text).
- **Feedback:** On a successful write to `.snarf`, briefly show `[ SNARFED ]` as a transient inverted badge at the top-right of the content area until the next key or timer tick.

### 4.4 Pagination, not scroll

The primary target has an e-ink panel: free-form scrolling means continuous partial refreshes, ghosting, and power for no benefit. Line-oriented views therefore **paginate**. A page flip is one bounded redraw of the content region (§6 dirty discipline), aligned to the 8 px grid (HIG §2.2).

- **Scope:** readers, message bodies, lists, tables, settings forms, and any other line-oriented content page instead of scrolling. Exceptions: caret-stream surfaces (text editors (`ui-buffer`, `edit.rom`) and live logs) scroll freely with dirty-row redraws.
- **Geometry:** rows per page derive from the viewport read-back (`Screen/height` minus chrome) at the active font step (HIG §4.2). Recompute on resize and zoom changes.
- **Keys:** `PageUp` / `PageDown` always page. In paginated **read-only** views, `Space` pages down and `b` pages up (less-style). Precedence: `TEXT` fields and filterable lists keep typing and type-to-filter (HIG §5.3). Use PageUp/PageDown there. On the Max and Android the volume rocker synthesizes PageUp/PageDown (`Controller/key` `#0e`/`#0f`, Volvelle-assigned like the softkeys, HIG §5.1).
- **Orientation:** since there is no scrollbar, show position: a `page N/M` badge in the transient header or a 1-cell right-edge page rail. Jumping is available via the command bar (for example `Goto 12`).
- **Helpers:** paging helpers (page computation, flip-and-redraw, `N/M` badge, key dispatch) will land in `lib/ui/`. Until then, ROMs implement the §4.4 grammar directly.

## 5. Typography, themes, and visual style

### 5.1 Typography ([Atkinson Hyperlegible](https://en.wikipedia.org/wiki/Atkinson_Hyperlegible) + `Ceva`)

Volvelle utilities share a pre-rasterized font family. Uxntal tile atlases live under `fonts/`, and ROMs include them selectively (`~include`) to stay well within Varvara's 64 KB address space. A canonical UFX companion family (`.uf1`/`.uf2`/`.uf3`, both Atkinson faces) also lives under `fonts/` for hosts that composite text themselves:

| Font | Role | Compact (`240x320`) | Regular (`Smartphone`) | Large (`Laptop`) |
| --- | --- | --- | --- | --- |
| **Atkinson Hyperlegible Mono** | Status bars, Acme tag lines, `.tsv` tabular columns, Reticulum hashes, hex IDs, logs | `8x16` (30x20). Zoom steps `8x8` (30x40) and `16x24` (15x13) per HIG §4.2 | `8x16` | `8x16` |
| **Atkinson Hyperlegible Next** | Reading prose, email and LXMF message bodies, notes, modal copy | `8x16` proportional (width-table wrap) | `8x16` | `8x16` or `16x24` |
| **Ceva** (c-base display) | Splash/boot screens, empty-state titles, section banners, launcher headers | `16x16` (1-line display banners only) | `16x16` | `16x16` |

- **Proportional wrapping:** Where a UFX companion provides the 256-byte width table, calculate line wraps by summing each glyph's width byte against the pane's pixel width. The Standard and Large cell atlases are fixed-pitch. Never assume proportional advances from them.
- **Letter coverage:** All Atkinson atlases and companions render ASCII `0x20-0x7e` plus the Volvelle Nordic set (`Ä Å Æ É Ö Ø Ü ß ä å æ é ö ø ü`, HIG §4.1). User text, names, and message bodies may contain them freely. The ROM atlases carry the set after the solid tile (a slot table `lib/ui/` draws through). Any other Latin-1 code renders `?`, so never hard-code another expectation. Ceva is ASCII-only: it writes c_lang, where Scandinavian letters are romanized as digraphs (`oe`, `ae`, `aa`, `ue`, `ss`).
- **Grid alignment:** Keep line heights in multiples of 8px or 12px so headers, tag lines, and list rows align cleanly across fonts.

### 5.2 Color, themes, and two-tone legibility

- **User theme first.** At reset, load the user's theme through `lib/theme.tal` (`theme/load`): the literal name `.theme` in the ROM's File device root. On bare desktop emulators that root is the process working directory, that is, the upstream `~/.theme` ([format](https://wiki.xxiivv.com/site/theme.html): 6 raw bytes, three big-endian `r`/`g`/`b` shorts whose bytes each hold two 4-bit channels, colors `0`/`1` high, `2`/`3` low). Volvelle hosts surface the user's single home theme file into every ROM's working directory (`utility.md` §4), so one `~/.theme` dresses the whole system. If the file is absent or not exactly 6 bytes, the HIG §3 built-ins apply. Degrade, do not break (§2).
- **The user theme owns one polarity side.** `theme/load` classifies the user theme's canvas color (index `0`, weighted `5r+9g+2b`, where below half scale is Night). That side of the Day/Night polarity then serves the user's palette. `theme/flip` swaps to the HIG §3 built-in on the other side and back. Wire it to `Alt+I` before printable-key handling. A theme that fails validation owns neither side.
- **Theme precedence (MUST).** What the host materializes as the user `.theme` follows this ladder. First, a user-installed `.theme` (theme picker or hand-authored: they did the work to make one, so it wins). Second, absent one, a palette seeded from the platform's dynamic user-generated color scheme ([Material You](https://m3.material.io/styles/color/dynamic/user-generated-source) on Android, macOS accent colors), filling both polarity sides from the scheme's light and dark variants. Third, the HIG §3 built-ins following system appearance (`prefers-color-scheme`, desktop light and dark modes). Fourth, the HIG §3 Day default. A hand-installed `.theme` keeps the one-side rule above. `Alt+I` flips polarity over whichever source is active.
- **Platform theming is host-side.** Where a platform has its own theming conventions, the host maps the active Varvara palette onto them (`theme-color` in PWAs, window chrome on desktop). The ROM only ever sees the 4-color Varvara palette (HIG §3).
- **Daylight-first (HIG §2.5):** Day polarity is the default identity. The platform is read outdoors on reflective e-ink. Night (`Alt+I`) is the low-light accommodation.
- **Two-tone legibility (MUST):** Text and interactive targets must remain fully legible using only colors `0` (canvas) and `1` (ink). Monochrome and e-paper hosts map `2` (hairline) and `3` (accent) to foreground ink or drop them entirely. Never rely on color alone to convey unread state, staleness, or focus. Always use **inversion**, glyphs (`*`, `>`, `[ UNREAD ]`), or 1px underlines.
- **Selection:** Show active row/token selection by **video inversion**, never by color `2` or `3`.

### 5.3 Shared UI primitives (`src/lib/ui/` & `src/lib/snarf.tal`)

Utilities assemble their UI from small, zero-allocation Uxntal primitives with static structs:
- `ui-header ( title* status* -- )`: Renders the transient inverted title and status bar (in the toast position or while chrome is invoked) with a Palm-style view and account trigger on the left and a status badge (`[ LINK ]`, `[ STANDALONE ]`, `[ SNARFED ]`) on the right. Never render it as a persistent row.
- `ui-tagline ( tag-struct* -- )`: Renders and edits the per-view Acme command line (summoned with `:` in Compact and Regular, persistent per pane in Large, `prefix | editable`). It handles cursor movement, horizontal scroll, `.snarf` paste, and `Enter` token dispatch.
- `ui-list ( list-struct* -- )`: Line-oriented list over `.tsv` or directory buffers with inverted selection bar and page-oriented navigation (§4.4): paging with a `N/M` indicator and a 1-cell right-edge page rail replacing the scrollbar track. Paging helpers in `lib/ui/` are planned. ROMs implement the §4.4 grammar directly until they land.
- `ui-buffer ( buf-struct* -- )`: Bounded single-line or multi-line text viewer/editor with width-table wrapping (where the UFX companion provides it) and `.snarf` clipboard hooks.
- `ui-modal ( modal-struct* -- )`: Centered 1px-bordered dialog with 2-3px rounded corners (HIG §2.5) for confirmations, Palm-style account pickers, `?` shortcut overlays, and Factotum `needconfirm` wait states.
- `snarf-write ( addr* len* -- ok )` / `snarf-read ( buf* max* -- actual* )`: Bounded `.snarf` I/O helpers.

## 6. Battery & e-paper display discipline

- **Dirty-region redraws:** Keep granular dirty flags (`DIRTY_HEADER`, `DIRTY_TAG`, `DIRTY_ROW`, `DIRTY_BODY`, `DIRTY_MODAL`) and return immediately from the screen vector when `00`. A list-cursor move MUST redraw only the previously selected row and the newly selected row to avoid full-screen e-paper flashes.
- **Zero idle polling:** Poll `spool/in/` at most once per second while active, immediately after sending a `spool/out/` job, and on keypresses.

## 7. Ecosystem conventions

### 7.1 Metadata

The metadata structure is canonical in **HIG §8.1** (upstream: [metadata](https://wiki.xxiivv.com/site/metadata.html), [manifest table](https://wiki.xxiivv.com/site/manifest.html)). Register it as the **very first instruction** at `|0100` (`;meta #06 DEO2`, assembling to `a0 hb lb 80 06 37`), and keep the block under 256 bytes. The four strings are Title, Author, Date (`YYYY-MM-DD`), and Summary. This is the exact shape `../calculator` and `platform/web/js/rom-meta.js` consume. The ROM metadata carries three Kelvin degrees: the platform-compatibility degrees in fields `56`/`57`, and the utility's own bundle degree in field `58` (a `u16` Kelvin value, for example `0080` = `128K`, and stock hosts ignore unknown tags). The signed manifest's `version=<degree>K` line (`utility.md` §7.14) is derived from field `58` of the assembled ROM, never maintained separately. The release tool decrements field `58` in `src/main.tal`, reassembles, and reads the degree back out of the ROM. That is one source of truth, inside the signed artifact (§7.9):

```uxntal
|0100

@on-reset ( -> )
	;meta #06 DEO2
	( ...screen, font, theme, and vector setup... )
	BRK

@meta 00
	"Mail 00
	"bergie 00
	"2026-11-29 00
	"Multi-account 20 "Maildir 20 "& 20 "Winlink 00
	04
	56 004e  ( Varvara 78K )
	57 0064  ( Volvelle platform 100K )
	58 0080  ( utility bundle degree, 128K )
	83 =appicon ( 24x24 2-tone icon )
```

### 7.2 Plain-text storage & single-writer Maildir rules

- Store user data as plain-text files or Maildir collections inside the ROM's working directory (`<root>/<account-id>/` for multi-account utilities). Use the canonical format stack (`file_formats.md`: Markdown, recfiles, TSV, per `utility.md` §7.15). Reserve ICS/vCard for external sync boundaries (`pim.md` §3.4, §4.6). Binary stays at the edges.
- Terminate variable-length records with `--end--`. Skip incomplete files on read.
- Never rewrite a shared mutable index concurrently with the host: use append/create-only message files (`spool/out/`, `spool/in/`, `new/`, `cur/`), copy-then-delete moves, and host-owned atomic `.tsv` tables.

### 7.3 Direct networking: the Console transport request

**Spool first.** Networking is delay-tolerant by default. Jobs go out through `spool/out/`, and notices arrive through `spool/in/` (§7.2 and `utility.md` §7.6). The delivery semantics in `utility.md` §7.6 carry **no immediacy assumption**. Drain may happen now, at tonight's internet hour, or in the next HF window. The peer may be absent. Any job may fail. Delivery is **graded, not atomic**: bulk payloads may legitimately lag behind text until an unmetered window, so render deferrals honestly. Only latency-sensitive app classes (real-time chat, voice, live telemetry) justify a direct stream. Even those degrade to the spool path, or to standalone, whenever no stream is available.

**The pattern.** Varvara has no network device. The ecosystem convention (electrum and the nanochat family) treats the Console device as a transport boundary. The ROM never networks. It talks to whatever answers on the other side of the console. See `uxn-networking.md` in the `uxn/reticulum` repository for a detailed survey, port map, and reference implementation, and [electrum](https://git.phial.org/d6/electrum). The contract:

- Write a NUL-terminated transport request into RAM. The de-facto grammar is `nc <host> <port>`. Point `Console/addr` (`0x1c/0x1d`) at it. Latch `Console/mode` (`0x1e`) to `#03` (write + read). Write any byte to `Console/exec` (`0x1f`) to connect. `mode #08` plus `exec` closes.
- Send bytes to `Console/out` (`0x18`). Receive through the Console vector from `Console/in` (`0x12`). **Ignore the `type` byte** (`0x17`), so one binary works on every backend.
- Poll console bytes `0x15`/`0x16` (live or dead, exit code) for link state. Dead renders `[ OFFLINE ]`. A host without the extension at all runs standalone: no stream, spool path only.

**A request, not a process.** On Unix emulators the request may spawn a real child (`/bin/sh -c nc ...`) or run behind an external shim. Elsewhere there is no shell at all. A Volvelle host fulfills the same contract itself (a WebSocket in the PWA runtime, native sockets, serial, or radio drivers on device), with no process involved. ROMs therefore treat the command string purely as a transport request. They make no assumptions about processes, paths, or anything beyond the byte stream, the mode semantics, and the two status bytes. Per-platform fulfillment: the normative host contract is `launcher.md` §1.4, with notes in `platform_web.md`, `platform_android.md`, `platform_flatpack.md`, and `platform_macos.md`.

**Security.** Build the request only from user-entered configuration, never from network-received data. Do not auto-dial learned addresses. Hosts reject unparseable or non-allowlisted requests. Secrets never cross the console: keys and cryptographic operations stay in Factotum and the host (`factotum-like.md` and `utility.md` §5, constraint 14). A direct stream carries application protocol bytes only.

### 7.4 Suspension, state persistence, and the escape hatch

**Suspended, not exited.** Like PalmOS and Psion EPOC, a Volvelle host may suspend, terminate, or restart a ROM at any moment: warm lock, launcher switch, halt-restart hosts, a crash. The whole host can also vanish at any instant: power loss, a watchdog, or a hardware reset button no software can intercept (the T-Deck Max's side RESET button, SPEC §1.7). There is no reliable exit-time save, and no suspend notification precedes a reset. State is persisted **on every mutation**, never on quit (the calculator reference saves in its key handler, and `lib/ui/` widgets persist on every mutation, with idle, blur, and exit as additional flush points, HIG §7.3). The next launch must return the user to the same point: same view, selection and cursor, scroll position, zoom step (for ROMs shipping multiple atlases, the host-global `sys/ui/font-scale` step is host state), per-view command-bar edits (`prefs.tsv`, §4.2), and entered field values. State restoration is the last-value rung of the context ladder (`context.md` §2). The state contract itself stays deterministic. Presentation defaults (which in-progress book the reader surfaces) MAY be refined when context is granted (`reader.md` §6).

**Storage and validation.** UI state lives in the ROM's working directory, conventionally `<utility-id>.state`, a small snapshot marshalled through `System/expansion` (the calculator reference: 0x212 bytes), or as `key: value` lines written via `ui/kv-save ( path* form* -> )`. Keep state files within the bounded-buffer budget (§8). On load, apply only **full-length current-format state**. Absent, corrupt, short, or stale-format files fall back silently to first-launch defaults. A bad save must never wedge the boot path or render garbage. Unsaved *content* is data, not state. Editors and composers preserve unsaved buffers through a recovery journal written on the same mutation cadence, so a suspend never loses keystrokes. The explicit `Put` (save) remains a separate user action.

**Window geometry (where the platform owns windows).** ROMs that request a preferred size (§3.2) persist the last user-chosen size in state and re-request it at reset. Hosts may still clamp or ignore (§3.2). The platform hosts restore window placement and size themselves: the PWA shell per app in OPFS, `volvelle-host` from the data root, Android across Recents tasks.

**The escape hatch.** Every ROM exposes one discoverable action that returns UI state to first-launch defaults without touching user data: the editor opens a new empty file, the file manager returns to its home directory, and a form utility clears all entered fields. Reach the hatch via a menu binding, command-bar verb, or context-menu entry in one action (HIG §1.4). The hatch resets **state, never data**. It runs unconfirmed, while irreversible *data* destruction still requires confirmation (HIG §7.3).

### 7.5 Capability discovery and graceful degradation

Every Volvelle app is a Varvara app: the same ROM must boot and be genuinely usable in a bare `uxnemu` or `uxn11` where nobody processes spools, `factotum/` does not exist, the `sys/` tree is absent, and the Console transport extension (§7.3) is missing. Host services are a **feature ladder** the ROM discovers at runtime, never a requirement it assumes. Design for descent: as energy, links, and host services fall away, the app scales down cleanly toward the standalone core instead of failing. It uses only the resources available to it (§6):

| Capability present | Unlocks |
|---|---|
| Working-directory files only (bare Varvara) | The core loop: read, browse, draft, compose, and edit, plus locally queued jobs |
| `spool/ctl` | Async host adapters and mesh delivery, routes and link status (`utility.md` §7.6) |
| `factotum/` | Signatures, seals, capability attenuation (`factotum-like.md`), with protos requested by registry name and crypto bytes opaque to the ROM |
| `sys/` tree | Plumb dispatch, font-scale signal, system telemetry (`launcher.md` §2) |
| `sys/context/` | Pre-digested ambient context: posture, space, focus, related, mounted per Dacar capability and absent on bare hosts (`context.md`) |
| Console exec extension | Direct byte-stream transports (§7.3) |

- **Discover once, cache, re-check on failure.** At reset, probe each capability (read `spool/ctl`, read `factotum/ctl`, attempt a `sys/` read) and cache the verdict in zero-page. While active, re-check at the §6 polling budget or immediately when an operation fails. A dropped link or vanished service then transitions the UI to `[ OFFLINE ]` or `[ STANDALONE ]` instead of erroring.
- **Absent capability means the feature is unavailable, visibly.** Hide or disable the verbs that need it, with a one-tap explanation (`[ QUEUED: NO SPOOLER ]`, `[ LOCKED: NO FACTOTUM ]`). Never crash, hang, render a blank view, or fake success. Features queue where semantics allow: spool jobs written to `spool/out/` wait for a spooler (`utility.md` §7.6). Sealed content stays listed but unopenable.
- **Standalone is the product, not a fallback.** The core loop must be worth using with zero host services. Anything that cannot degrade (a feature with no standalone story) needs explicit justification in the bundle README (`utility.md` §8 capability profiles), and usually belongs in the host graph rather than the ROM.

### 7.6 Deep links: argv and the open request

Hosts, other ROMs, and plain command lines can open a ROM straight to a piece of content: a file at a byte offset, or a reader at page N. The semantic contract is one **open request** (`launcher.md` §2.8: keys `path`, `cursor`/`line`/`col`, `page`, plus ROM-declared keys) delivered by two transports:

- **argv (bare Varvara, always available).** Stock emulators deliver command-line arguments through the Console vector in canonical Varvara console form: each argument byte arrives with type `0x2`, arguments are separated by a line-feed spacer byte with type `0x3`, and the argument stream ends with a final line-feed byte with type `0x4` (`CONSOLE_ARG`/`CONSOLE_EOA`/`CONSOLE_END`). Examples: `uxnemu edit.rom notes/todo.md +1037` and `uxnemu read.rom books/odyssey.txt p3`, vi-style. Grammar: the first argument is the `path`. `+<N>` is a `cursor` byte offset, `+<L>:<C>` a line and column pair, and `p<N>` a page. `key=value` tokens carry ROM-declared keys. Paths are relative to the ROM's working root. The exception is a host-OS front-end (for example a console `$VISUAL`-style session launched by an external tool), where the host may hand over an absolute host path as host data. Only such front-ends consume it, and bundles never construct absolute paths themselves. This is the one place a ROM reads the Console `type` byte (`0x2` argument bytes against `0x1` stdin, and `0x3`/`0x4` are framing, not payload).
- **`open` file (Volvelle hosts).** Hosts write the same request into the working root, translated from `sys/plumb` messages or `volvelle://<slug>/open?...` URIs, atomically. They deliver it at boot or on a file-change wake (`launcher.md` §2.8, §3.3).

Handling is identical for both transports: consume at reset (and on wake for the file form), apply the keys the ROM understands, and **delete the `open` file**. Ignore unknown keys. The request wins for the opened content over §7.4 state restoration (the reader opens at page N, not last page). Afterwards state persists normally. A missing or malformed request is silently skipped: normal launch. Writing deep links happens via `sys/plumb` (HIG §5.3, format in `launcher.md` §2.8). When `sys/plumb` is absent (bare Varvara, §7.5), the verb toasts `[ NO PLUMB ]` and the ROM continues standalone. Nothing queues, since delivery needs a live host.

### 7.7 Audio policy

* **No UI sounds.** ROMs emit nothing on keypress, toast, or focus change. Feedback is visual only (HIG §2.2, §7). The platform's one built-in non-visual output is the host-owned attention actuator (`notifications.md` §6, with piezo, speaker, LED, or screen flash depending on platform), deliberately outside the Varvara Audio device so alerts work even when no app is driving audio.
* **Audio is an app capability, not a system service.** Only apps that legitimately produce audio as part of their experience produce audible output: a media player, voice memo, voice call, or a game with sound effects.
* **Every audio-capable app ships a silent option.** A visible sound on/off control (menu binding or settings field, persisted like any state, §7.4) is part of the app's declared surface. Audio-capable apps also go quiet while the global `sys/alert` mode is `silent` (`notifications.md` §5), and degrade silently when the host offers no audio at all (§7.5).
* **Playback is host-side.** Even then the ROM does not synthesize: decoding and output live in the host graph or platform player. The ROM drives playback through its working-directory contracts, like every other heavy capability: a playlist or state file it writes, and a host-materialized status table it reads (§7.2 single-writer rules). On the §7.5 ladder, standalone means browse, list, and metadata. Audible playback needs the host, and its absence renders as the standard unavailable states (`utility.md` §7.12).
* **Varvara Audio device:** defined by Varvara (`78K`) but not part of the Volvelle app surface today. An app with a genuine in-ROM use must declare it as a deviation and still degrade silently when the device is absent.

### 7.8 Terminal front-end (`uxncli`)

Some applications have a natural terminal form, especially the text-centric managers: the editor and the spool manager are the prime examples. Developers **think about a Console front-end at design time** and add one where the workflow is line-native. Apps that are inherently graphical (games, viewers, the lock screen) need not.

* **One binary, two front-ends, selected at reset**, never a separate TUI build. Detection: read `Screen/width` before registering vectors. `0x0000` means headless. Register **only** the Console vector and never write to `Screen`, `Controller`, or `Mouse` again (the `edit` repository specification §9 is the reference pattern).
* **Render as ANSI and VT100:** enter the alternate screen, probe size with a cursor-position report (default 80×24), and mirror the graphical layout at cell granularity with the same layout functions. The design spirit carries over: terminals are monochrome, so the two-tone discipline (HIG §3) applies literally, system sounds stay silent (§7.7), and pagination follows §4.4 where the view is line-oriented.
* **Input:** bytes arrive via the Console vector with type `0x1` (raw mode is a host-wrapper concern, non-normative), and argv via §7.6. Escape sequences require a small decoder state machine. Terminal resize is a re-probe chord, never assumed.
* **Shared contracts:** both front-ends read and write the same state files, `.snarf`, spool jobs, plumb targets, and deep-link keys. Exit carries the `System/state` byte as the process exit code (`launcher.md` §2.7), the `$VISUAL` blocking-session path. Host-service absence degrades per §7.5 exactly as in the graphical front-end.

### 7.9 Bundles, signing, and distribution

* **The ROM file is pure bytecode, always.** Nothing is ever appended to a `.rom`: no host graph, no metadata block, no signature. A ROM ends at its last assembled byte. Loaders load the whole file into RAM at `0x0100` (boot loaders, the JS runtime, and `File`-device loaders inside ROMs such as desktop-environment launchers all read to end-of-file). Appended bytes would occupy RAM that the Varvara spec guarantees zero-initialized, and any in-file trailer would put untrusted-input parsing on every host's firmware. A stock emulator and a Volvelle host see exactly the same program bytes. The bundle's other files (graph, schemas, manifest) live beside the ROM, never inside it.
* **Stock VMs and tooling, always (SD40).** Every ROM MUST assemble with stock Uxn tooling and run identically (same devices, same semantics, same observable behavior) on a stock Uxn/Varvara VM. The Uxn specification is `0K` (frozen forever) and the Varvara device specification sits at `78K`. Both are strictly cooler than this layer and not Volvelle's to change (`SPEC.md` §0.2). Neither is ever extended, reinterpreted, or forked: no new opcodes, no changed instruction or device semantics, no behavior a stock VM would not reproduce. Capabilities beyond the stock devices are host-side contracts through the stock devices (File-device control files, synthetic `sys/` trees, the extension registry in `SPEC.md` §1.5), and every one of them degrades to plain stock behavior (§7.5). Vendored forks of upstream tools stay byte-compatible with stock (the Drifblim include-tree fork assembles stock source to stock bytes, and the uxn5 console extension preserves canonical device semantics). They are never the vehicle for new VM semantics. If upstream cools further, the platform adapts to upstream, never the reverse. That cooling is a Varvara device revision, never an Uxn change. A feature that only works with a modified VM is broken by definition.
* **Authenticity is external and algorithm-agnostic.** Releases carry a signed rngit release manifest (`author=`, `sig=`, `sig-algo=`, per [factotum-like.md](factotum-like.md) §2.2) covering `rom_sha256`, `graphs_sha256`, and `schemas_sha256` (`utility.md` §7.14). Verification is two plain-text checks: the manifest's signature (algorithm read from `sig-algo=`), then the payload hashes. Crypto never freezes into the ROM. Post-quantum migration touches only hosts ([factotum-like.md](factotum-like.md) §1).
* **Single-file transport envelope.** When a bundle must travel as one file (web download, USB sneakernet, mail attachment, rngit release artifact), it is a **deterministic ustar tar** of the bundle directory: sorted entries, zeroed mtime/uid/gid, no compression, no pax extensions. The archive holds exactly one wrapper directory, `<utility-id>-<degree>K`, with the degree read from field `58` of the assembled ROM at packaging time, so extraction never spills into the working directory. The member list is pinned in `utility.md` §6.9. Identical bundles produce byte-identical archives. Any tar extracts them. Constrained hosts read them with a small ustar-subset reader. Over RRCP the payloads may equally travel individually, hash-addressed and bound by the same manifest. Extraction yields one directory whose contents are the plain bundle layout, and the installed ROM is byte-identical to the released one.
* **Display data is in-ROM.** Name, author, date, and description (metadata strings), the 24×24 icon (tag `83`), the platform degrees (`56`/`57`), and the menu manifest are ROM-owned (§7.1). Platform shells derive their non-Varvara assets (PWA icons, macOS iconsets) from the ROM's icon and the user theme at packaging time. Icon files are never bundle inputs, so no derived copy can drift from the signed ROM.

## 8. Authoring and tooling discipline

- **Plain tooling only.** Every build, test, and packaging step is a POSIX `make` target in a plain `Makefile`. Glue is POSIX shell and coreutils (`sh`, `sed`, `awk`, `tar`, `sha256sum`), never a Node.js or npm toolchain, task runner, or build-time package install. Where stock tools cannot do the job (metadata extraction, graph compilation, icon rendering, format conversion), write a **headless Uxn ROM tool** instead of a script: a `uxncli`-class ROM that reads stdin and argv, writes stdout, reports errors on stderr, and exits via the `System/state` halt (§7.8). The same tools are Varvara ROMs, so they run identically on every host and on-device with nothing but a VM (`proposals.md` P5). A non-Uxn interpreter (for example Python for font rasterization, `fonts.md`) is the sanctioned exception, only as a single system-installed dependency with zero package installs, invoked from the same Makefile.
- **Keep `.tal` modules under ~200 lines.** Separate `screens/`, `lib/`, and model logic via `~include`.
- **Budget the `64 KB` address space.** Plan static allocations before adding atlases and buffers. A full 256-glyph `8x16` atlas costs ~`4 KB` (the shipped ones stay far below it: dense ASCII plus the Nordic section is `~1.9 KB` at `8x16`, `~1 KB` at `8x8`, and `~5.4 KB` at `16x24`). The `.snarf` buffer is `4096` bytes. Every bounded text or list buffer stays ≤ `2 KB`. Keep total static buffers under ~`12 KB` beyond code so ROMs remain small and auditably static (HIG §7.5).
- **Declare Forth-style stack signatures** `( before -- after )` on every routine.
- **Assemble with [Drifblim](https://wiki.xxiivv.com/site/drifblim.html)**, the 100r assembler ROM, vendored as data in the repository's `vendor/`, pinned and hash-verified per `utility.md` §6.6, never built from source (the 100r archive is the provenance source, see `proposals.md` P5). The assembler is itself a Varvara ROM, so it runs identically on every host: desktop, CI, and on the device. A ROM's build needs nothing but a VM, anywhere. Stock Drifblim processes only the first `~include` of an assembly and never resumes the parent stream. Prefer an assembler ROM that resolves the whole include tree in-stream (the `edit` repository's vendored fork is the reference pattern: it stacks each parent stream's name and consumed-byte count and resumes by re-opening and skipping, with project-root-relative include paths) over any build-time flatten filter. A flattener exists only for label-pool-limited JS engines and is otherwise a workaround, not a pattern. The reusable CI and release toolbox (`uxn-ci`) is the reference CI pattern: it builds a stock Varvara VM from vendored source, verifies the vendored Drifblim hash, runs the app's make targets, validates the metadata block, and verifies a Kelvin release tag against the ROM's field `58`. CI may cross-check assembled bytes against the reference `uxnasm.c` to catch assembler drift.
- **Generate `.uf1` fonts and `.icn` sprites externally** via deterministic, Makefile-invoked steps in `scripts/` (plain tooling per above. Netpbm-sprite-to-`.icn` conversion is a fit for a ROM tool, `file_formats.md` §4.7).
- **Verify non-UI logic headless via TAP** (`ok` / `not ok` to Console `0x18`, exit via `0x0f`) under `uxncli`.
- **Follow the canonical source tree** (`utility.md` §6.5): Uxntal sources under `src/` (`main.tal`, `screens/`, `lib/`), assembled output under `rom/` (`<utility-id>.rom` + `.sym`, committed), with `graphs/`, `schemas/`, `test/`, and `vendor/` at the repository root. Keep the entry point and its whole `~include` tree under one `src/` root so include resolution is identical across assemblers (stock Drifblim resolves only its first `~include`, which has forced include-tree flattening in practice. The in-stream fork removes the pressure). A utility's own repository commits the assembled `<utility-id>.rom` + `.sym` under `rom/` (`utility.md` §6.5, verified by a build-reproducibility test). Apps developed inside the Volvelle platform repository (`apps/<slug>/`) use the same `src/` source shape, but their assembled ROMs are untracked build artifacts. The platform repository tracks no ROM copies. It assembles from source or fetches signed releases through the central app registry, whose `source` field names the entry `.tal` path.

## 9. Testing checklist

- [ ] `240x320` Compact tier: 100% keyboard-driven, no mouse, no trackball assumed, no persistent header/tag line (chrome hidden until invoked), dirty-row redraws verified
- [ ] Regular tier (smartphone portrait & landscape, touch softkeys) and Large tier (laptop tiled Acme columns + pointer)
- [ ] Resizing while running recomputes layout cleanly
- [ ] Monochrome / two-tone legibility with and without `.theme`
- [ ] Per-view Acme command bar: `:` summon/dismiss, argument entry, and token execution via keyboard and pointer
- [ ] Universal `.snarf` copy/cut/paste (`Ctrl+C`/`X`/`V` and the `Snarf` tag verb, with menu bindings on the Max) works in inputs, readers, and lists up to 4096 bytes
- [ ] `Atkinson Hyperlegible Mono`, `Atkinson Hyperlegible Next` (proportional width-table wrap), and `Ceva` banners render without clipping
- [ ] Nordic letters render from the shared atlases (for example a list row showing `Lille ø`), and unsupported Latin-1 falls back to `?`
- [ ] Standalone boot in bare `uxnemu` / `uxncli` with no `spool/ctl` or `factotum/` present, every capability-gated feature visibly unavailable (badges, disabled verbs) rather than breaking, and capability loss while running transitioning cleanly per §7.5
- [ ] Metadata block at `|0100` includes Varvara `78K` (`56`), Volvelle `100K` (`57`), the utility bundle degree (`58`), the four identity strings, and 24x24 icon (`83`). The signed manifest's `version=` line matches field `58` of the assembled ROM (§7.1)
- [ ] The `.rom` contains only assembled bytecode, with no appended graph, metadata, or signature bytes (§7.9). Metadata and icon are discoverable by a stock host per §7.1
- [ ] (direct-networking apps only) Console transport request: connect/close via `addr`/`mode`/`exec`, `type` byte ignored, `[ OFFLINE ]` on dead status bytes, standalone fallback when the extension is absent, request string built from user configuration only
- [ ] Suspend, kill-and-relaunch, and cold host reboot restore view, selection, scroll, zoom, and entered fields. Absent, corrupt, or stale-format state files fall back to defaults without wedging the boot
- [ ] Escape hatch (`New` / `Home` / `Clear`-style) returns UI state to first-launch defaults in one action, resets state only, and never deletes user data
- [ ] Paginated views: page size derives from viewport and font step, `PageUp`/`PageDown`/`Space`/`b` and the volume rocker (where fitted) all page, `N/M` indicator shown. Editors and logs scroll freely with clean dirty-row redraws
- [ ] Deep links: argv (`+offset`, `+L:C`, `p<N>`, `key=value`) and the host-written `open` file take effect through one handler. The consumed request is deleted, and the state restore is overridden once. Unknown keys are ignored. `[ NO PLUMB ]` shows when `sys/plumb` is absent
- [ ] (audio-capable apps only) sound on/off option present and persisted, and all app audio silenced while the global `sys/alert` mode is `silent`
- [ ] (console-front-end apps) `Screen/width == 0` at reset switches to the Console TUI: Console-vector only, no Screen/Controller/Mouse writes, alternate screen entered and restored on every exit, shared state/contracts with the graphical front-end, exit code surfaced per `launcher.md` §2.7
- [ ] Every routine has a `( before -- after )` stack signature and model routines pass headless TAP tests