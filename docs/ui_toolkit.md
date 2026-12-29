# Volvelle UI Toolkit (`lib/ui/`) Specification (`100K`)

* **Version:** `100K` (Kelvin versioning, counting down toward `0K`)
* **License:** CC0-1.0 (Specification) / EUPL-1.2 (Reference Implementation)
* **Scope:** The `lib/ui/` zero-allocation, declarative widget toolkit for Uxntal ROMs (module organization, the three-step HIG font zoom, grid-form layout, the event contract, and per-widget contracts). It **implements** the HIG, it never redefines it: viewport tiers follow `hig.md` §2, the palette follows HIG §3, font cuts follow HIG §4.2 (`fonts.md`), and the interaction grammar follows `app.md` §4. Apps vendor the toolkit pinned per `utility.md` §6.6.

---

## 1. Overview & Design Goals

The toolkit serves the platform's primary constraints (a 64 KB ROM address space with no dead-code elimination, a 240×320 portrait reflective e-ink primary display, and dual keyboard/touchscreen input) under four design rules:

1. **Strict 64 KB Address Space:** `drifblim` has no dead-code elimination, so every included module costs its full size forever. Each widget and concern lives in its own `.tal` file. A ROM includes only what it uses via `~lib/ui/all.tal` or per-widget includes.
2. **Responsive Sizing Without a Constraint Solver:** Layout is a deterministic single pass over a static descriptor table: grid rows and columns with viewport fitting, integer font-zoom steps (HIG §4.2), and a sibling-band clamp for lists. No dynamic allocation, no layout caching, no reflow loops.
3. **Dual-Input Parity:** Every function is reachable from the keyboard alone (Tab ring, arrows, `Enter`) and from the pointer (hit-testing, drag scroll, long-press context bar), per HIG §4/§5.
4. **LLM / Coding-Agent Ergonomics:** Applications define UIs as static ROM byte tables rather than imperative coordinate math. This eliminates overlapping controls and manual pixel arithmetic.

### 1.1 Relationship to `lib/ui.tal` and the HIG

The toolkit is the module organization the former single-file `lib/ui.tal` grew into. The monolith was split verbatim into `lib/ui/` and removed (no compatibility shim, per the repo rule against legacy paths). `apps/ui-gallery` is the showcase ROM, and `lib/ui-layout.test.tal`, `lib/ui-text.test.tal`, `lib/ui-bisect.test.tal`, `lib/ui-split.test.tal` are the invariant tests. Assembly uses the vendored Drifblim fork under plain `make` (`app.md` §8), never a build-time flattener or Node tooling.

---

## 2. Module Organization

```text
lib/ui/
├── core.tal          (Viewport state, three-step font zoom, focus ring, dirty-loop tick,
│                      event routing, hit-testing, clipboard/plumb commands, kv persistence,
│                      widget dispatch, shared scratch in @ui/state)
├── draw.tal          (Drawing primitives: cell fills, hairlines, dotted rules and frames,
│                      rounded fills, check mark, HIG §7.7 helpers)
├── font.tal          (Proportional and mono Atkinson glyph runs from the bundled atlases
│                      in fonts/volvelle-fonts.tal and fonts.md, Nordic slot addressing,
│                      alignment, truncation, str/ and num/ helpers)
├── label.tal         (Section header: ink text on paper, hairline rule below)
├── textfield.tal     (Editable string input: dotted baseline, mono content, caret)
├── toggle.tal        (Boolean checkbox: rounded square, shared check primitive)
├── picker.tal        (Enum selector: dotted frame, value cycled from an option list)
├── number.tal        (Clamped integer stepper with scratch entry)
├── button.tal        (Action trigger: rounded outline, solid ink when focused)
├── list.tal          (Item selector with sibling-band pagination clamp, page rail,
│                      warning badges)
├── split.tal         (Master-detail container: split record, pane regions, Esc/back,
│                      wide divider, pane-routed hit-testing, hig.md §2 tier table, §5 Esc semantics)
├── slip.tal          (Modal overlay card: slip record, centered card geometry, save/
│                      restore around dismiss, app.md §5.3 ui-modal, hig §2.5)
└── all.tal           (Module bundle: core, draw, font, and all widgets)
```

Remaining planned modules (not yet built, tracked as future scope, §10): `topbar.tal`/`softkeys.tal` (chrome beyond the built-in title/hint rows), `segmented.tal`, `gauge.tal`, and the picker's modal dropdown (which builds on the slip container).

### Inclusion Rules

* The consumer declares the toolkit's zero-page block (`@ui-zp`, §4.1) **before `|0100`**. Drifblim resolves `.rune` zero-page references against labels defined earlier, so the layout cannot live in a tail include.
* At the tail of the ROM, include `~lib/ui/all.tal` (or the individual modules a ROM needs). Referencing a widget draw routine without including its `.tal` file produces an undefined-symbol error in `drifblim`.
* Sublabels are flat: `&name` under any `@ui/...` label defines `ui/name`. Shared widget scratch is declared once in `core.tal`'s `@ui/state`, and per-widget scratch stays local to its module.
* `lib/ui/` is a first-party Volvelle library: application repositories vendor it pinned and hash-verified per `utility.md` §6.6 (`release:` or `rngit:` source tier).

---

## 3. Coordinate System & Font Zoom

### 3.1 Logical Grid Units

All widget measurements are derived from the active HIG font-zoom step so layouts stay legible across the three canonical cells (HIG §4.2):

* **Steps (`font-scale`):** `0` Compact (`8×8` glyphs on `8×8` cells, the dense keyboard-first grid), `1` Standard (`8×8` glyphs on `8×16` half-major cells, the default), `2` Large (`16×16` glyphs on `16×24` cells). Each step selects its pre-rendered atlas cut. Sprites and fonts are never scaled inside the ROM (`app.md` §2).
* **Selection:** `ui/init` sets Standard. Hosts and users change the step through the host-global font-scale signal (`sys/ui/font-scale`, `app.md` §7.4, with `Alt+T` / `Ctrl-+` / `Ctrl--` and manifest-menu equivalents on the Max). Tier-A hosts call `ui/set-scale` directly, and `ui/scale-cycle` is the in-ROM fallback. ROMs that need per-step layouts (like the gallery's Large form) watch `font-scale` and swap descriptor tables.
* **Derived metrics (`@ui-zp`):** `cell-w` (8/8/16), `cell-h` (8/16/24), `widget-h` (the interactive band height, = `cell-h`), `inter` (grid rows per interactive band, 1 at every step today). The cell grid is centered in the read-back viewport (`off-x`/`off-y`), and `ui/cols-of` / `ui/rows-of` convert pixels to cells.

### 3.2 Layout Model

The toolkit lays out **single-column grid forms**: one descriptor table, one widget per row band, full viewport width (fitted, never clipped past the right edge). ROMs that need master-detail navigation register a split record (§3.3). At the Wide tier both panes lay out side by side with a hairline divider. Below it, the panes stack as single-pane navigation with an automatic `< Back` title.

### 3.3 Split Container (`lib/ui/split.tal`)

A ROM registers a **split record** in its own RAM, an 8-byte table the application fills, never the toolkit:

```text
+00 master*  2B  master pane descriptor table
+02 detail*  2B  detail pane descriptor table
+04 S        1B  split column (master pane width in cells at the Wide tier)
+05 pane     1B  active pane in Compact mode: 00 master, 01 detail
+06 title*   2B  compact detail title (0000 renders "< Back")
```

Registration and navigation:

* `ui/split ( rec* -> )`: register the record and focus the master pane's first focusable widget. It re-derives `form*` for the current tier.
* `ui/split-open` / `ui/split-back`: in compact mode, swap `form*` to the other pane and focus its first widget. In wide mode, move focus only, and both panes stay visible.
* `ui/split-esc`: Esc routes here from `ui/on-key` (§6.2): back out of a compact detail pane, or from the wide detail pane's focus. Otherwise the key bubbles to the ROM.
* `ui/split-reflow ( -> )`: re-derives `form*` from the active tier. `ui/calc-viewport` calls it on every viewport or scale change, so a live tier switch re-flows the split (HIG §2 Large tier).
* `ui/split-backtitle ( -- flag )`: compact detail only. It composes the automatic `< <title>` string into an internal buffer and draws it above the pane (`< Back` when the record has no title).

**Pane regions** drive layout and input. `ui/split-reg-master` / `ui/split-reg-detail` ( `-- table*` ) set the active region (the region origin (`ui/reg-x*`) and column count (`ui/reg-cols`)) to columns `0..S-1` / `S..end` and return the pane's table. `ui/reg-full` restores the whole-viewport default that single-form ROMs get implicitly. At the Wide tier `ui/split-divider` draws the vertical hairline at the pane boundary, and `ui/split-hit-reg` routes a tap by pointer x against that boundary. `ui/in-detail` and `ui/reg-for-focus` keep the focus ring and single-widget redraws pane-correct.

The **unified focus ring**: at the Wide tier `ui/focus-next`/`ui/focus-prev` walk the master table then the detail table (via `ui/focus-tables`) as one ring, wrapping at the end. Below the Wide tier each pane walks itself. The sibling-band clamp (§7.10) always bounds the list inside its own region.

Single-form ROMs are unaffected: with no registered record every region helper defaults to the full viewport, hit-testing and redraws behave exactly as before.

Host wiring (`apps/ui-gallery/ui-gallery.tal`): fill the record, call `ui/split` when the ROM wants the split view, park `form*` back with the gallery form (clearing the record pointer) when it leaves, and keep `ui/calc-viewport` free to reflow on tier changes.

### 3.4 Modal Slip (`lib/ui/slip.tal`)

A **slip** is the modal overlay card (`app.md` §5.3 `ui-modal`): a centered dialog that owns the viewport while open and restores the covered view on dismiss. The ROM fills a slip record in its own RAM:

```text
+00 form*  2B  the slip's descriptor table (a plain widget form)
+02 title* 2B  card title string (0000 = no title row)
```

* `ui/slip ( rec* -> )`: open. It parks `form*`/`focus*`/scroll/offsets into toolkit state (regular RAM in `@ui/state`, zero-page untouched), measures the slip form (widest `col+w`, bottom-most row), centers the card (clamped so an oversized card pins to the top-left), repoints the viewport origin at the card's inner top-left, narrows the region to the card, and focuses the slip's first focusable widget.
* Drawing: on a full tick the card paints between the background and the widget walk. Paper inner, 1px ink border (square at the compact cell, 2px rounded per hig §2.5 from standard up), with the title on the card's first row. The widget walk then paints the slip form inside the card region unchanged.
* `ui/slip-close ( -> )`: dismiss. It restores the parked view, resets the region to the full viewport, and marks a full dirty so the background repaints (no ghosts).
* `ui/slip-esc ( -- flag )`: Esc closes an open slip and reports the key consumed. `ui/on-key` routes Esc here first, then to `ui/split-esc`, then bubbles to the ROM (hig §5).
* **Focus and input containment:** while a slip is open the Tab ring walks the slip form alone (`ui/focus-tables` collapses to a single table), taps route through the card region (`ui/split-hit-reg` keeps the card region), and split reflow/back-title stand down.
* **Geometry invalidation:** a viewport or scale change closes the slip. The card was laid out against the old geometry, so `ui/calc-viewport` restores the covered view before reflowing. One slip runs at a time. Reopening while open is ignored.

The gallery's `Alt+A` About verb is the reference ROM.

---

## 4. Memory Architecture & Binary Structures

### 4.1 Zero-Page Allocation (`@ui-zp`, consumer-declared at `|0050`)

The consumer lays down the shared 33-byte block before `|0100`. Every module addresses it through `.ui-zp/...` runes:

| Field | Size | Description |
| --- | --- | --- |
| `form*` | 2B | Active widget descriptor table pointer |
| `focus*` | 2B | Currently focused 12-byte widget descriptor (`0000` = none) |
| `title*` / `hints*` | 2B+2B | Top title string / bottom hint string (`0000` = row left to the host or blank) |
| `toast*` / `toast-ttl` | 2B+1B | Transient toast message and frame countdown |
| `dirty` | 1B | Repaint request bits (§6.3) |
| `scroll-y` | 2B | Vertical drag/wheel scroll offset in pixels |
| `off-x` / `off-y` | 2B+2B | Viewport centering offsets |
| `ptr-down` / `ptr-hold` / `ptr-drag` | 3×1B | Pointer gesture state |
| `down-x*` / `down-y*` / `last-y*` | 6B | Gesture anchors |
| `ctx-open` | 1B | `01` = contextual action bar owns the bottom row |
| `font-scale` / `cell-w` / `cell-h` / `widget-h` / `inter` | 5×1B | Active zoom step and derived metrics |

Code is never placed in the zero page.

### 4.2 ROM Widget Entry (12 Bytes per Widget Instance)

Forms are null-terminated arrays of 12-byte entries. The first `00` byte terminates the table:

| Offset | Size | Field | Description |
| --- | --- | --- | --- |
| `+00` | 1B | `type` | Widget type code (§4.3). `00` = end of table |
| `+01` | 1B | `row` | Grid row of the widget's band |
| `+02` | 1B | `col` | Grid column (headers use `00`, fields usually `01`) |
| `+03` | 1B | `w` | Width in cells. Fitted down to the visible viewport, never past it |
| `+04` | 2B | `val*` | Mutable application value: text buffer, state byte, number, or list record |
| `+06` | 2B | `sub*` | Type-dependent: label string, option list, or limits (`0000` = none) |
| `+08` | 2B | `key*` | Persistence key for `ui/kv-save` / `ui/kv-load` (`0000` = not persisted) |
| `+0a` | 2B | `pad` | Reserved. `0000` |

All pointer fields are little-endian shorts as assembled by the byte-table literals.

### 4.3 Type Codes and Dispatch

`core.tal`'s `ui/draw-one` dispatches on the `type` byte to the widget module's draw routine (`ui/t-<name> ( type -- )`, defined in its own file). The duplicated type byte is popped on entry. Focus cycling (`ui/focus-next` / `ui/focus-prev`) skips headers, and activation and stepping dispatch on the same codes.

| Code | Module | Value (`val*`) | `sub*` |
| --- | --- | --- | --- |
| `01` | `label.tal` | header string | none |
| `02` | `textfield.tal` | `[cap][buf...]` text buffer | none |
| `03` | `toggle.tal` | 1-byte boolean | label string |
| `04` | `picker.tal` | 1-byte selected index | option list (`count` + NUL-terminated strings) |
| `05` | `number.tal` | 2-byte value | `[min*][max*]` limits |
| `06` | `button.tal` | label string | none |
| `07` | `list.tal` | `[count][sel][items*][flags*]` record | none |

### 4.4 Shared Scratch (`@ui/state` in `core.tal`)

Cross-widget working state lives in flat sublabels of the `ui` scope, declared once: font pointers and stride (`prop-font`, `mono-font`, `stride`), viewport cache (`vp-w`, `vp-h`), division scratch, widget-draw context (`fg`, `vrow`, `w-fit`), the number-entry scratch (`num-ent-*`), and the list walk state (`tl-*`) shared between the list renderer and hit-testing. There are **no per-widget RAM blocks**: widget state is the application's own data behind `val*`, which is what makes persistence trivial (`ui/kv-save` walks the table and serializes each `key*`ed value).

---

## 5. Layout Algorithm

### 5.1 Single-Pass Grid Form Walker

`ui/draw-one` runs per widget during the full repaint. There is no separate layout pass:

1. **Band placement:** the widget's y is `row × cell-h × inter − scroll-y`. Widgets starting below the last content row are skipped.
2. **Width fitting:** the fitted width is `min(w, visible-cols − col − 1)`. A widget that would start past the viewport is clamped to zero width (draw skipped, hit range likewise).
3. **Focus fill:** non-field widgets draw an ink cell fill when focused. Editable fields (`textfield`, `number`) render ink-on-paper with a dotted frame instead. Solid fills are reserved for selection and focus (HIG §2.5).
4. **Sibling-band clamp (lists):** a list's visible row cap is the lesser of the pixel band below its origin and the grid rows up to the next descriptor's row, so a list never paints into a sibling. The cap and the next descriptor's row are exposed as `ui/tl-cap` / `ui/tl-nxt` for the layout invariant test (`lib/ui-layout.test.tal`).
5. **Page rail (lists):** when a list paginates (`count > cap`, `app.md` §4.4), its text width shrinks by one column and the reserved right-edge cell carries a grid-aligned thumb (height `cap²/count` cells (≥ 1) at offset `top·cap/count`, clamped inside the track) over a paper trough. Ink and paper only (two-tone, HIG §5.2). A single-page list keeps the full width and draws no rail. The `N/M` badge remains a view-header affordance.
6. **Chrome rows:** the top grid row is the title (when `title*` is set), the bottom grid row carries hints, toast, or the contextual action bar, with a fixed hairline separating content from the bar.

---

## 6. Event Loop & Dispatch Contract

### 6.1 Vectors

The host wires `Screen/vector` to its frame handler (which calls `ui/tick` when dirty), `Controller/vector` to a handler that gives the menu bar first claim (`lib/menubar.tal`) then calls `ui/on-key`, and `Mouse/vector` to one calling `ui/on-ptr`. The toolkit does not own the vectors. The ROM does (HIG §8).

### 6.2 Keyboard Routing (`ui/on-key`)

1. **Commit gate:** a pending number entry commits unless a digit continues it.
2. **Global keys:** `Tab` / `Shift-Tab` move the focus ring. `Enter` activates the focused widget (per HIG §4.1, `Space` never activates: it pages paginated views per `app.md` §4.1 and types into fields). Arrows step: `left`/`right` step the focused value or list selection, and `up`/`down` move focus. `Ctrl-S` saves, and `Ctrl-C`/`Ctrl-V`/`Ctrl-P` copy, paste, and plumb through the snarf and `sys/plumb`. `Alt+T` cycles the font zoom (host-intercepted per HIG §5.2 when the host handles it).
3. **Focused widget keys (`ui/widget-key`):** printable characters edit the focused textfield, digits accumulate in the number's scratch entry, and `Backspace` deletes.

### 6.3 Pointer Routing (`ui/on-ptr`)

* **Wheel:** scrolls the form by rows.
* **Drag:** vertical movement beyond slop locks the gesture to scrolling, and `scroll-y` follows the pointer.
* **Long-press** (24 frames without slop): opens the contextual action bar (`[Copy] [Paste] [Clear] [Plumb]`) on the bottom row. A tap on it dispatches the command for the focused widget.
* **Tap:** `ui/hit-test` maps the tap to a widget band (columns fitted exactly like drawing), focuses it, and activates it. For lists, the tap selects the item row (mapping through the list's window top), and tapping the already-selected row activates it.

### 6.4 Dirty-Rectangle Repaint Loop

`ui/tick` is the ROM's only render entry. The `dirty` byte encodes the request:

* `0x02`: widget repaint (value change, focus move).
* `0x03`: full repaint: paper, chrome, and every visible widget.
* `0x04`: rows-only. A list cursor move repaints just the list widget, never the screen (`app.md` §6 dirty-row discipline). A `0x02` alongside takes the full path so the previously focused widget repaints unfocused.

If nothing is dirty, and no toast is counting down, the tick exits without a single screen write (zero-idle, `app.md`). On reflective e-ink displays, repaints follow HIG §2.2 refresh hygiene: dirty-region partial refreshes, full waveform clears only on view transitions, and page flips as one bounded redraw (`app.md` §4.4, where the `pim.md` §8.4 discipline is the reference pattern).

---

## 7. Widget Contracts

All widgets use Varvara's 4-color palette with the HIG §3 semantic roles (`0` canvas background, `1` primary ink and crisp borders, `2` muted hairline chrome such as dotted baselines and stipples, `3` accent / active selection fill) and honor the HIG 1-bit contrast guarantee: every control stays fully legible in indices `0` and `1` alone, and `2` and `3` are progressive enhancement.

### 7.1 `label.tal` (`ui/t-header`, type `01`)

* **Focus:** skipped by the focus ring and hit-testing.
* **Visuals:** ink text on paper at column `col+1`, with a fixed `Color 2` hairline rule across the row bottom (element separators are solid, and dotted lines are only for inputs, HIG §2.5).

### 7.2 `textfield.tal` (`ui/t-text`, type `02`)

* **Data:** `val*` points to `[cap][buf...]`, a 1-byte capacity then a NUL-terminated buffer (cap `0x18` reserves header 3B + 24 chars + NUL = 28B).
* **Visuals:** PalmOS dotted baseline in `Color 2`, mono content, a caret bar when focused.
* **Events:** printable characters append (capacity-capped), and `Backspace` deletes. `Enter` is handled by the global activation path.

### 7.3 `toggle.tal` (`ui/t-toggle`, type `03`)

* **Data:** `val*` points to a 1-byte boolean, and `sub*` is the label string.
* **Visuals:** rounded square checkbox (side = `cell-h − 6`, floored at 8) drawn with `draw/frame`, checked with the shared `draw/check` primitive (HIG §7.7), with the label two cells in.
* **Events:** `Enter` or tap flips the byte and marks the widget dirty.

### 7.4 `picker.tal` (`ui/t-select`, type `04`)

* **Data:** `val*` points to a 1-byte selected index, and `sub*` points to `[count][opt0\0][opt1\0]...`.
* **Visuals:** dotted-border field showing the selected option string.
* **Events:** `Enter` / arrows / tap cycle the selection (clamped to `count−1`). A modal dropdown slip is planned (§10).

### 7.5 `number.tal` (`ui/t-number`, type `05`)

* **Data:** `val*` points to the 2-byte value, and `sub*` points to `[min*][max*]`.
* **Visuals:** dotted-border field with the mono-formatted value (or the in-progress scratch entry while this field is active) and a caret when focused.
* **Events:** digits accumulate in the scratch entry (cap 4) and commit on any other key, clamped to `[min, max]`. Arrows step by ±1 (sign-extended). `Backspace` edits the scratch or the committed value.

### 7.6 `button.tal` (`ui/t-button`, type `06`)

* **Data:** `val*` is the label string. `sub*`, when set, is a second label used by wide layouts (the gallery pairs it with menu-bar verbs).
* **Visuals:** rounded outline with ink label. Solid rounded ink with paper label when focused (HIG §2.5 soft geometry).
* **Events:** `Enter` or tap invokes the descriptor's `key*` field as the callback pointer when non-zero. Buttons repurpose `key*` as `cb*` (see the gallery form).

### 7.7 `list.tal` (`ui/t-list`, type `07`)

* **Data:** `val*` points to `[count][sel][items*][flags*]`. Items are NUL-terminated strings, and `flags*` is one byte per item (set = warning badge, for example apps not made for Volvelle).
* **Visuals:** item rows at one grid-row pitch up to the sibling-band cap (§5.1). The selected row renders as a rounded ink pill (square at the compact pitch) with paper text. Flagged items carry the `!` badge glyph at the right edge.
* **Events:** `left`/`right` (or tap on a row) move the selection through `ui/step-focused`, keeping the selection inside the visible window. `Enter` (or tapping the selected row) invokes the descriptor's `cb*` in `key*` when set, else cycles. A cursor move marks `0x04` so the next tick repaints only the list rows.
* **Scrolling:** lists paginate, they do not free-scroll on e-ink (`app.md` §4.4). The form-level drag/wheel scroll moves the whole page.

---

## 8. Complete Canonical Form Example

The gallery's descriptor table is the canonical form: static ROM bytes, no coordinate math:

```tal
( 12-byte entries: type row col w val* sub* key* pad )
@gallery-form
	01 01 00 28 =hdr-inputs 0000 0000 0000      ( header )
	@w-text 02 02 01 26 =buf-text 0000 =k-text 0000
	@w-toggle 03 03 01 26 =val-toggle =lbl-toggle =k-toggle 0000
	@w-select 04 04 01 26 =val-select =opt-theme =k-theme 0000
	@w-number 05 05 01 26 =val-number =lim-number =k-num 0000
	01 07 00 28 =hdr-list 0000 0000 0000
	@w-list 07 08 01 26 =val-list 0000 0000 0000
	01 0c 00 28 =hdr-actions 0000 0000 0000
	@w-btn1 06 0d 01 09 =btn-save =on-save 0000 0000   ( key* = cb* )
	@w-btn2 06 0d 0b 07 =btn-reset =on-reset 0000 0000
	00
```

Host wiring (see `apps/ui-gallery/ui-gallery.tal` for the complete ROM): declare `@ui-zp` before `|0100`, call `;form ;title ;hints ui/init` and `ui/focus`, wire the frame/key/pointer vectors, and include `~../../lib/ui/all.tal` plus `lib/menubar.tal` and `lib/theme.tal` at the tail.

---

## 9. Memory Footprint Budget

| Component | Approximate Size |
| --- | --- |
| `core.tal` (dispatch, events, kv, scale) | ~1,050 bytes of ROM |
| `draw.tal` + `font.tal` (incl. atlas selection) | ~900 bytes of ROM |
| All 7 widget modules combined | ~1,300 bytes of ROM |
| `fonts/volvelle-fonts.tal` (all cuts, shared) | ~7 KB of ROM |
| Zero page | 33 bytes (`@ui-zp`) |

A single-form utility linking the full bundle spends well under 4 KB of ROM on toolkit code, leaving the bulk of the 64 KB for application logic, the font bundle it shares, and static buffers, inside the static-allocation discipline of `app.md` §8. The gallery ROM (toolkit + fonts + menubar + theme + app) assembles to 33.4 KB.

---

## 10. Planned Work

Tracked future scope, in dependency order:

1. **`topbar.tal` / `softkeys.tal`**: chrome beyond the built-in title/hint rows. Function/softkey strip docking bottom (compact) or right edge (wide). The compact split's automatic `< Back` title ships with the split container today (§3.3).
2. **`topbar.tal` / `softkeys.tal`**: chrome beyond the built-in title/hint rows. Automatic `< Back` in compact detail mode, and function/softkey strip docking bottom (compact) or right edge (wide).
3. **`slip.tal`**: modal overlay card with background repaint on dismiss. The picker's dropdown and form-level dialogs build on it.
4. **`segmented.tal` / `gauge.tal`**: horizontal pushbutton strip and progress/signal/battery bar.
5. **List scroll indicator**: the 1-cell page rail with `N/M` badge (`app.md` §5.3) on compact hosts. The proportional thumb is a pointer-host enhancement only.
