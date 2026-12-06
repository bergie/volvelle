# Volvelle UI Toolkit (`lib/ui/`) Specification (`100K`)

* **Version:** `100K` (Kelvin versioning, counting down toward `0K`)
* **License:** CC0-1.0 (Specification) / EUPL-1.2 (Reference Implementation)
* **Scope:** The `lib/ui/` zero-allocation, declarative widget toolkit for Uxntal ROMs — module organization, integer scaling, layout algorithms, the event contract, and per-widget contracts. It **implements** the HIG, it never redefines it: viewport tiers follow `hig.md` §2/§3.4, the palette follows HIG §3, font cuts follow HIG §4.2 (`fonts.md`), and the interaction grammar follows `app.md` §4. Apps vendor the toolkit pinned per `utility.md` §6.6.

---

## 1. Overview & Design Goals

`lib/ui/` is a zero-allocation, declarative UI toolkit for Uxntal applications in the Volvelle environment. It solves four constraints inherent to Uxn utility software:

1. **Strict 64 KB Address Space (`0x0100`–`0xFFFF`):** Because `drifblim` does not perform dead-code elimination, every box model and widget resides in its own `.tal` file and dispatches via ROM vtables (`JSR2`). Applications link only the primitives they include.
2. **Responsive Sizing Without a Constraint Solver:** Forms and split-pane views adapt from a 320×240 handheld screen to large desktop/PWA windows via a deterministic, single-pass Box + `FILL` layout pass and an integer font scale (`1x` or `2x`).
3. **Dual-Input Parity:** Every interactive control supports full keyboard navigation (`Tab`, `Shift-Tab`, directional keys, `Enter`/`Space`, `Esc`) alongside pointer/touchscreen hit-testing.
4. **LLM / Coding-Agent Ergonomics:** Applications define UIs as static ROM byte tables rather than imperative coordinate math, eliminating overlapping controls and manual pixel arithmetic.

### 1.1 Relationship to `lib/ui.tal` and the HIG

The toolkit is the module organization the shipped single-file `lib/ui.tal` grows into; until the split lands, `lib/ui.tal` (with its `ui-layout` / `ui-text` tests and `apps/ui-gallery`) is the reference implementation, and `lib/ui.tal` references in other specs denote this toolkit. Assembly uses the vendored Drifblim fork under plain `make` (`app.md` §8) — never a build-time flattener or Node tooling.

---

## 2. Module Organization

```text
lib/ui/
├── core.tal          (Viewport state, 1x/2x scale, focus ring, dirty loop, JSR2 dispatch)
├── font.tal          (8x8 / 16x16 glyph rendering from the bundled atlases — `fonts/volvelle-fonts.tal`, `fonts.md` — with alignment and ellipsis truncation)
├── box-grid.tal      (12-column responsive row packer with FILL_W and FILL_H)
├── box-split.tal     (Compact <70 col stacked vs. Wide >=70 col master-detail container)
├── topbar.tal        (Top title/status bar + automatic "< Back" in compact detail mode)
├── softkeys.tal      (Function/softkey strip: bottom on compact, right-edge on wide)
├── slip.tal          (Modal overlay card + background repaint on dismiss)
├── label.tal         (Static/dynamic text label + 1px horizontal divider)
├── button.tal        (Action button with inverted press state & hotkey underline)
├── toggle.tal        (Boolean checkbox / switch)
├── segmented.tal     (Mutually exclusive horizontal pushbutton strip)
├── textfield.tal     (Single-line editable text input with dotted baseline)
├── number.tal        (Numeric stepper with - / + triggers and min/max clamping)
├── picker.tal        (Selector trigger opening a modal Slip dropdown list)
├── list.tal          (Virtualized ScrollList with proportional thumb & type-to-jump)
└── gauge.tal         (Horizontal progress / signal / battery bar)

```

### Inclusion Rules

* Every application MUST include `~lib/ui/core.tal` and `~lib/ui/font.tal` first, followed by whichever box models and widgets it references.
* Referencing a widget vtable (e.g., `:W-TEXTFIELD`) without including its `.tal` file produces an immediate undefined-symbol error in `drifblim`.
* `lib/ui/` is a first-party Volvelle library: application repositories vendor it pinned and hash-verified per `utility.md` §6.6 (`release:` or `rngit:` source tier).

---

## 3. Coordinate System & Integer Scaling

### 3.1 Logical Grid Units

All widget measurements and margins are derived from a logical character cell so layouts remain legible across 1:1 handheld LCDs and high-DPI desktop windows:

* **Base Glyph Size:** `8 × 8` pixels (`1bpp` sprite — the hand-tuned Compact cut, `fonts.md`).
* **Scale Factor (`ui-scale`):** `1` (`8 × 8` px glyphs on `8 × 16` half-major cells) or `2` (`16 × 16` px glyphs on `32` px rows — the canonical `16 × 16` Display cut, HIG §4.2).
* **Automatic Scale Selection:** On initialization or `Screen/resize`, `ui-viewport-sync` sets `ui-scale = 2` when the viewport meets the **HIG Large tier** (HIG §2.1: `Screen/width >= 800` AND `Screen/height >= 600`), otherwise `ui-scale = 1`. The user's host-global font-scale step (`sys/ui/font-scale`, `app.md` §7.4 — `Ctrl-+` / `Ctrl--` on pointer hosts, manifest-menu equivalents on the Max) overrides the automatic choice.
* **Cell Dimensions:**
* `cell_w = 8 * ui-scale` (`8` px at 1x, `16` px at 2x)
* `cell_h = 16 * ui-scale` (`16` px at 1x, `32` px at 2x)
* `cols = Screen/width / cell_w`
* `rows = Screen/height / cell_h`



### 3.2 Layout Modes (HIG §3.4 tiers)

`core.tal` computes a 1-byte boolean `ui-is-wide` from the HIG tier test on the read-back viewport — never from raw column counts:

| Mode | Condition | Typical Viewport | Behavior |
| --- | --- | --- | --- |
| **Compact** | Below the HIG Large tier — HIG Compact and Regular tiers (`hig.md` §2.1) | T-Deck Max (`320×240` @ 1x = 40 cols), portrait phone, desktop window under Large | Single-pane navigation; `SplitPane` stacks Master and Detail; `SoftkeyBar` docks along bottom edge. |
| **Wide** | HIG Large tier (`width >= 800` and `height >= 600`) | Desktop / PWA at Large and up | Side-by-side Master/Detail split; single forms center-clamped to max `65 * cell_w`; `SoftkeyBar` docks along right edge. |

---

## 4. Memory Architecture & Binary Structures

### 4.1 Zero-Page Allocation (`|0000`–`|00FF`)

`core.tal` reserves a contiguous 16-byte block in zero-page (`@ui-zp`) for active rendering and hit-testing state so individual widgets do not collide on zero-page addresses:

| Offset | Size | Symbol | Description |
| --- | --- | --- | --- |
| `+00` | 2B | `ui-cur-rom` | Pointer to active widget's 12-byte ROM descriptor |
| `+02` | 2B | `ui-cur-ram` | Pointer to active widget's 10-byte RAM layout state |
| `+04` | 2B | `ui-focus-ram` | Pointer to currently focused widget's RAM block (`0000` = none) |
| `+06` | 2B | `ui-viewport-w` | Current `Screen/width` in pixels |
| `+08` | 2B | `ui-viewport-h` | Current `Screen/height` in pixels |
| `+0A` | 1B | `ui-scale` | `01` (1x) or `02` (2x) |
| `+0B` | 1B | `ui-is-wide` | `01` if `cols >= 70`, else `00` |
| `+0C` | 1B | `ui-dirty-all` | `01` forces full container repaint |
| `+0D` | 1B | `ui-mod-keys` | Cached `Controller/button` modifier mask (`Ctrl`, `Shift`, `Alt`) |
| `+0E` | 2B | `ui-scratch` | Temporary 16-bit scratch register for widget routines |

### 4.2 Widget Vtable Descriptor (4 Bytes in ROM)

Every widget file exports a 4-byte vtable label (`:W-<NAME>`):

| Offset | Size | Field | Signature / Contract |
| --- | --- | --- | --- |
| `+00` | 2B | `draw_fn` | `( -- )` Reads `ui-cur-rom` and `ui-cur-ram`; draws widget onto `Screen` layers (`bg` / `fg`). |
| `+02` | 2B | `event_fn` | `( event_type* -- handled? )` Processes key/pointer input; returns `01` if consumed, `00` otherwise. |

### 4.3 ROM Widget Entry (12 Bytes per Widget Instance)

Forms and containers are null-terminated arrays of 12-byte ROM entries (`0000` first word terminates the table):

| Offset | Size | Field | Description |
| --- | --- | --- | --- |
| `+00` | 2B | `vtable_ptr` | Pointer to widget vtable (`:W-BUTTON`, `:W-TEXTFIELD`, etc.). `0000` = end of table. |
| `+02` | 1B | `layout_flags` | Bitmask controlling box placement and visibility (see §4.4). |
| `+03` | 1B | `span` | `01`–`0c` (1–12 grid columns), `00` = intrinsic width, or height hint for `LIST`. |
| `+04` | 2B | `label_ptr` | Pointer to null-terminated string (label, caption, or option list). |
| `+06` | 2B | `data_ptr` | Pointer to mutable application value or widget config struct. |
| `+08` | 2B | `cb_ptr` | Pointer to callback `( widget_rom* -- )` invoked on activation/change (`0000` = none). |
| `+0A` | 2B | `ram_ptr` | Pointer to 10-byte mutable RAM state block for this widget instance. |

### 4.4 Layout & State Bitflags

**`layout_flags` (ROM `+02`):**

* `0x01` (`ROW_START`): Break to a new horizontal row before placing this widget.
* `0x02` (`FILL_W`): Expand width to consume remaining horizontal space in the current row.
* `0x04` (`FILL_H`): Expand height to consume remaining vertical space in the container.
* `0x08` (`ALIGN_RIGHT`): Right-align text or content inside the widget's allocated box.
* `0x10` (`HIDE_COMPACT`): Omit widget from layout and hit-testing when `ui-is-wide == 0`.
* `0x20` (`HIDE_WIDE`): Omit widget from layout and hit-testing when `ui-is-wide == 1`.
* `0x40` (`DISABLED`): Render dimmed/stippled and skip in focus ring and hit-testing.
* `0x80` (`NO_FOCUS`): Non-interactive widget (e.g., `Label`, `Divider`, `Gauge`); skipped by `Tab`.

**Mutable RAM State Block (10 Bytes per Widget Instance at `ram_ptr`):**

| Offset | Size | Field | Description |
| --- | --- | --- | --- |
| `+00` | 2B | `x` | Computed left X coordinate in pixels |
| `+02` | 2B | `y` | Computed top Y coordinate in pixels |
| `+04` | 2B | `w` | Computed width in pixels |
| `+06` | 2B | `h` | Computed height in pixels |
| `+08` | 1B | `state_flags` | `0x01` = `DIRTY`, `0x02` = `FOCUSED`, `0x04` = `PRESSED`, `0x08` = `HIDDEN` |
| `+09` | 1B | `aux` | Widget-private byte (cursor offset, scroll index, blink phase) |

---

## 5. Box Models & Layout Algorithms

### 5.1 `box-grid.tal` — Single-Pass 12-Column & Flex Packer

`ui-grid-layout` `( rect* form_table* -- )` lays out a widget table inside a bounding rectangle `{ x, y, w, h }`:

1. **Measure Clamping:** If `ui-is-wide == 1` and the grid is standalone (not inside a `SplitPane`), clamp effective width `eff_w = min(rect.w, 65 * cell_w)` and center `start_x = rect.x + (rect.w - eff_w) / 2`.
2. **Row Grouping:** Scan forward from the current entry until the next entry with `ROW_START` (`0x01`) or table end (`0000`). Entries with `HIDE_COMPACT` / `HIDE_WIDE` matching the current mode receive `HIDDEN` in `state_flags` and zero dimensions.
3. **Horizontal Pass (per row):**
* Each grid column unit equals `col_w = (eff_w - (n_gaps * gap_x)) / 12`, where `gap_x = 4 * ui-scale`.
* Entries without `FILL_W` receive `w = span * col_w` (or intrinsic text width + padding if `span == 0`).
* Remaining horizontal pixels `rem_w` are divided equally among entries in the row bearing `FILL_W`.


4. **Vertical Pass:**
* Standard single-line controls receive `h = cell_h` (plus `4 * ui-scale` vertical padding).
* At most one row in a container may carry `FILL_H` (typically a `ScrollList`); after measuring all fixed-height rows, `rem_h` is assigned to the `FILL_H` row.


5. **Dirty Marking:** Every visible widget has `DIRTY` (`0x01`) set in `state_flags`.

### 5.2 `box-split.tal` — Adaptive Master/Detail Container

A `SplitPane` descriptor (8 bytes in ROM) links two widget tables:

```tal
@main-split
    :master-form    ( 2B: pointer to master widget table, e.g., Search + ScrollList )
    :detail-form    ( 2B: pointer to detail/editor widget table )
    01              ( 1B: active_pane in Compact mode: 00 = Master, 01 = Detail )
    04              ( 1B: master_cols in 12-column units when Wide, e.g., 4/12 = 33% )
    :detail-title   ( 2B: optional string shown in TopBar when Compact Detail is active )

```

* **Wide Mode (`ui-is-wide == 1`):**
* `master-form` lays out in `[x, y, w * master_cols / 12, h]`.
* A `1 * ui-scale` vertical divider is drawn at the split boundary.
* `detail-form` lays out in `[x + master_w + gap, y, w - master_w - gap, h]`.
* Both forms participate in the unified focus ring.


* **Compact Mode (`ui-is-wide == 0`):**
* Only the form selected by `active_pane` is laid out and drawn at `[x, y, w, h]`.
* Calling `ui-split-open-detail` sets `active_pane = 1`, notifies `topbar.tal` to display `< Back`, moves focus to the first focusable widget in `detail-form`, and triggers `ui-dirty-all = 1`.
* Pressing `Esc` or triggering `< Back` calls `ui-split-close-detail`, returning `active_pane = 0` and restoring focus to the `master-form` list.



---

## 6. Event Loop & Dispatch Contract

### 6.1 Event Encoding (`event_type*` passed to `event_fn`)

`core.tal` normalizes Varvara `Controller` and `Mouse` vectors into a 4-byte RAM event struct (`@ui-event`):

| Offset | Size | Field | Values |
| --- | --- | --- | --- |
| `+00` | 1B | `kind` | `01` = `KEY`, `02` = `CHAR` (printable ASCII), `03` = `PTR_DOWN`, `04` = `PTR_DRAG`, `05` = `PTR_UP`, `06` = `WHEEL` |
| `+01` | 1B | `code` | Key/char byte, mouse button mask, or signed wheel delta (`+1`/`-1`) |
| `+02` | 2B | `ptr_x` / `ptr_y` | Packed or pointer to 16-bit `Mouse/x`, `Mouse/y` |

### 6.2 Event Routing Precedence

1. **Active Modal Slip (`slip.tal`):** If a `Slip` or `Picker` dropdown is open, it captures 100% of events. Clicking outside the slip bounds or pressing `Esc` dismisses the slip.
2. **Global Navigation Keys:**
* `Tab` (`0x09`): Advances `ui-focus-ram` to the next visible widget without `NO_FOCUS` or `DISABLED`, marking both old and new widgets `DIRTY`.
* `Shift-Tab`: Moves focus backward through the ring.
* `Ctrl-+` / `Ctrl--`: Toggles `ui-scale` (`1` ↔ `2`) and invokes `ui-relayout` — the local face of the host-global font-scale step (`sys/ui/font-scale`, `app.md` §7.4).
* **`Space` never activates controls.** Activation is `Enter` (HIG §4.1); `Space` pages paginated views (`app.md` §4.1) and types into text fields and filterable lists (HIG §5.3).


3. **Focused Widget (`KEY` / `CHAR`):** Invokes `event_fn` on `ui-focus-ram`. If `event_fn` returns `00` (unhandled), `Esc` bubbles up to `SplitPane` (`ui-split-close-detail`), and `Enter` triggers the form's default primary action if defined.
4. **Pointer Hit-Testing (`PTR_DOWN` / `PTR_UP` / `WHEEL`):** Finds the visible widget whose `[x, y, w, h]` contains `(Mouse/x, Mouse/y)`, moves focus to it if focusable, and invokes its `event_fn`.

### 6.3 Dirty-Rectangle Repaint Loop

On each `Screen` frame vector (`60 Hz`), `ui-render` walks the active container's widget tables:

* If `ui-dirty-all == 1`, clears the viewport background (`color 0`) and draws all visible widgets.
* Otherwise, skips every widget whose `state_flags & 0x01 == 0`, redraws only `DIRTY` widgets, and clears their `DIRTY` bit.

The frame vector is the ROM's only tick: with nothing dirty it exits without a single screen write (zero-idle, `app.md`). On reflective e-ink displays, repaints follow HIG §2.2 refresh hygiene — dirty-region partial refreshes, full waveform clears only on view transitions, and page flips as one bounded redraw (`app.md` §4.4; the `pim.md` §8.4 discipline is the reference pattern).

---

## 7. Widget Contracts

All widgets use Varvara's 4-color palette with the HIG §3 semantic roles — `0` canvas background, `1` primary ink and crisp borders, `2` muted hairline chrome (dotted baselines, stipples), `3` accent / active selection fill — and honor the HIG 1-bit contrast guarantee: every control stays fully legible in indices `0` and `1` alone; `2` and `3` are progressive enhancement.

### 7.1 `label.tal` (`:W-LABEL`, `:W-DIVIDER`)

* **Focus:** `NO_FOCUS` (`0x80`).
* **`:W-LABEL`:** Draws null-terminated string at `label_ptr` (or dereferenced string pointer at `data_ptr` if `label_ptr == 0000`) with `...` ellipsis truncation if text exceeds `w` (ASCII only — the atlases render `?` for unsupported codes, `app.md` §5.2). Respects `ALIGN_RIGHT`.
* **`:W-DIVIDER`:** Draws a `1 * ui-scale` px horizontal rule in `Color 2` vertically centered in `[x, y, w, h]`; if `label_ptr != 0000`, renders an inline section title at the left edge.

### 7.2 `button.tal` (`:W-BUTTON`)

* **Data:** `label_ptr` = button text; `cb_ptr` = click/activate callback.
* **Visuals:** `1 * ui-scale` px rounded/chamfered box in `Color 1`; `2 * ui-scale` px focus ring when `FOCUSED`; inverted fill (`Color 1` background, `Color 0` text) while `PRESSED`.
* **Events:** `Enter` or `PTR_UP` inside bounds invokes `cb_ptr`.

### 7.3 `toggle.tal` (`:W-TOGGLE`)

* **Data:** `data_ptr` points to a 1-byte boolean (`00` = off, `01` = on).
* **Visuals:** `12 * ui-scale` px square checkbox on the left — unfilled or drawn with the shared `check` primitive (HIG §7.7) — followed by `label_ptr` text.
* **Events:** `Enter` or `PTR_UP` flips `@data_ptr ^= 0x01`, sets `DIRTY`, and invokes `cb_ptr`.

### 7.4 `segmented.tal` (`:W-SEGMENTED`)

* **Data:** `label_ptr` points to packed null-terminated option strings terminated by double-null (`"AM\0FM\0CW\0\0"`); `data_ptr` points to a 1-byte selected index (`0..N-1`).
* **Visuals:** PalmOS-style joined horizontal pushbutton strip divided equally across `w`. Selected segment renders inverted (`Color 1` fill, `Color 0` text).
* **Events:** `Left`/`Right` arrow keys or tapping segment `i` updates `@data_ptr = i`, sets `DIRTY`, and invokes `cb_ptr`.

### 7.5 `textfield.tal` (`:W-TEXTFIELD`)

* **Data:** `label_ptr` = placeholder text shown when empty; `data_ptr` points to a text buffer descriptor:
```tal
@buf-desc
    0040        ( 2B: max buffer capacity excluding null terminator )
    :raw-buf    ( 2B: pointer to mutable null-terminated ASCII buffer )

```


* **Visuals:** PalmOS dotted horizontal baseline (`Color 2`, solid `Color 1` when `FOCUSED`) along the bottom of the cell, vertical bar cursor at `aux` offset, horizontal scrolling when string length exceeds visible columns.
* **Events:** `CHAR` inserts at cursor; `Backspace`/`Delete` removes character; `Left`/`Right`/`Home`/`End` moves cursor; `Enter` invokes `cb_ptr`.

### 7.6 `number.tal` (`:W-NUMBER`)

* **Data:** `data_ptr` points to a 6-byte numeric descriptor:
```tal
@num-desc
    0000        ( 2B: current signed/unsigned 16-bit value )
    0000        ( 2B: minimum allowed value )
    03e8        ( 2B: maximum allowed value )

```


* **Visuals:** Value rendered right-aligned beside compact `[-]` and `[+]` step buttons (`2 * cell_w` each).
* **Events:** `Left`/`-` or tapping `[-]` decrements (`Shift` steps by 10); `Right`/`+` or tapping `[+]` increments; clamps to `[min, max]` and invokes `cb_ptr`.

### 7.7 `picker.tal` (`:W-PICKER`)

* **Requires:** `~lib/ui/slip.tal` and `~lib/ui/list.tal`.
* **Data:** `label_ptr` = packed double-null-terminated option strings; `data_ptr` points to 1-byte selected index.
* **Visuals:** Dotted-border trigger displaying the active option string followed by a downward triangle (`▾`).
* **Events:** `Enter` or `PTR_UP` opens a modal `Slip` containing a `ScrollList` anchored at `(x, y + h)` (clamped to viewport). Selecting an option updates `@data_ptr`, closes the slip, and invokes `cb_ptr`.

### 7.8 `list.tal` (`:W-LIST`)

* **Data:** `data_ptr` points to a 10-byte virtualized list descriptor:
```tal
@list-desc
    0000        ( 2B: total item count )
    0000        ( 2B: currently selected index )
    0000        ( 2B: top visible scroll index )
    :render-row ( 2B: callback ( index* rect* -- ) drawing row `index` inside `rect` )
    :filter-buf ( 2B: optional pointer to incremental type-to-jump query buffer )

```


* **Visuals:** Renders `visible_rows = h / cell_h` items via `:render-row` (selected row inverted in `Color 3`), plus a right-edge scroll indicator when `count > visible_rows`: on compact/e-ink hosts the 1-cell page rail with `N/M` badge (`app.md` §5.3); the proportional thumb is a pointer-host enhancement.
* **Events:** `Up`/`Down` moves selection; `PageUp`/`PageDown`/`WHEEL` flips scroll by whole pages (`app.md` §4.4 — lists page, they do not free-scroll on e-ink); printable `CHAR` appends to `:filter-buf` for incremental jump; `Enter` or double-tap/tap on selected item invokes `cb_ptr`.

### 7.9 `gauge.tal` (`:W-GAUGE`)

* **Focus:** `NO_FOCUS` (`0x80`).
* **Data:** `data_ptr` points to a 2-byte pair `[ current_byte, max_byte ]`.
* **Visuals:** `1 * ui-scale` px bordered horizontal track filled proportionally (`w * current / max`) in `Color 3`.

---

## 8. Complete Canonical Form Example

```tal
~lib/ui/core.tal
~lib/ui/font.tal
~lib/ui/box-grid.tal
~lib/ui/topbar.tal
~lib/ui/label.tal
~lib/ui/textfield.tal
~lib/ui/segmented.tal
~lib/ui/number.tal
~lib/ui/button.tal

@radio-form
    ( vtable       flags            span label        data          cb          ram )
    :W-LABEL       $01 $80 |        $04  :lbl-call    $0000         $0000       :r-01
    :W-TEXTFIELD   $02              $08  :lbl-ph-call :desc-call    :on-change  :r-02
    :W-LABEL       $01 $80 |        $04  :lbl-band    $0000         $0000       :r-03
    :W-SEGMENTED   $02              $08  :opts-band   :val-band     :on-change  :r-04
    :W-LABEL       $01 $80 |        $04  :lbl-pwr     $0000         $0000       :r-05
    :W-NUMBER      $02              $08  $0000        :desc-pwr     :on-change  :r-06
    :W-DIVIDER     $01 $02 | $80 |  $0c  $0000        $0000         $0000       :r-07
    :W-BUTTON      $01              $06  :lbl-cancel  $0000         :on-cancel  :r-08
    :W-BUTTON      $02              $06  :lbl-save    $0000         :on-save    :r-09
    $0000 ( end of table )

```

---

## 9. Memory Footprint Budget

| Component | Approximate ROM Size | Zero-Page Usage |
| --- | --- | --- |
| `core.tal` + `font.tal` | ~1,450 bytes | 16 bytes (`@ui-zp`) |
| `box-grid.tal` + `box-split.tal` | ~650 bytes | 0 bytes (uses stack/`@ui-zp`) |
| `topbar.tal` + `softkeys.tal` + `slip.tal` | ~750 bytes | 0 bytes |
| All 9 widget modules combined | ~1,850 bytes | 0 bytes |
| **Full Toolkit Total** | **~4.7 KB** | **16 bytes** |

A typical single-form utility linking `core`, `font`, `box-grid`, `topbar`, `label`, `textfield`, and `button` incurs **~2.4 KB** of ROM overhead, leaving >61 KB for application logic and data buffers — well inside the static-allocation discipline of `app.md` §8.
