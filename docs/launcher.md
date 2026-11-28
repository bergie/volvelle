# Volvelle Launcher Specification (`dial.rom` — 100K)

**Document Version:** 100K (Kelvin versioning, counting down toward 0K)

**Target Artifact:** `/sys/roms/dial.rom`

**License:** CC0-1.0 (Specification) / EUPL-1.2 (Reference Implementation)

---

## 1. Overview & Design Principles

`dial.rom` is the default foreground application launcher for **Volvelle**, a permacomputing personal computing environment combining a 16-bit Uxn/Varvara virtual machine, a Plan 9-inspired `/sys/` virtual filesystem, and event-driven NoFlo/MicroFlo host graphs.

`dial.rom` renders a Niagara-style vertical favorites list, a thumb-driven right-edge alphabet wave rail, a prefix type-to-filter input prompt, and inline 1-bit Netpbm (`P4`) application status widgets. It executes strictly event-driven with zero idle CPU loops, operating identically across constrained monochrome e-ink hardware (LilyGO T-Deck Max at `320×240`, no trackball) and progressive web/desktop shells (phones, laptops, AR glasses).

---

## 2. Filesystem & Discovery Contract

`dial.rom` discovers installed applications and configuration strictly through standard Varvara `File` device (`0xa0`/`0xb0`) operations against `/sys/`:

| Path | Mode | Format & Purpose |
| --- | --- | --- |
| `/sys/app/<slug>/` | Read-only dir | Application root directory. `<slug>` matches `^[a-z0-9-]{1,12}$`. |
| `/sys/app/<slug>/<slug>.rom` | Read-only file | Executable Uxn/Varvara ROM binary for `<slug>`. Presence registers the app. |
| `/sys/app/<slug>/widget.pbm` | Read-only file | Optional `160×16` raw binary Netpbm (`P4`) status bitmap rendered beside the app label. |
| `/sys/config/dial.txt` | Read/Write text | Newline-delimited list of pinned favorite `<slug>` entries in display order. |
| `/sys/widget/epoch` | Read-only text | ASCII decimal counter incremented atomically by the host whenever any `widget.pbm` is replaced via `/sys/fs/mv`. |
| `/sys/font/atkinson-16.uf2` | Read-only binary | Primary 16px proportional bitmap font (`8,448` bytes) for app labels and filter prompt. |
| `/sys/font/atkinson-mono-16.uf2` | Read-only binary | 16px monospace bitmap font (`8,448` bytes) for alphabet rail and command bar. |
| `/sys/ctl` | Write-only control | Host control endpoint. Writing `exec /sys/app/<slug>/<slug>.rom` replaces foreground VM #2 in-place. |
| `/sys/plumb` | Write-only control | Plan 9-style message router. Receives raw text when `Enter` is pressed on an unmatched filter query. |

### 2.1 Discovery & Sorting Rules

1. On startup or focus regain, `dial.rom` enumerates `/sys/app/` and collects every `<slug>` containing `<slug>.rom` (ignoring hidden entries starting with `.`).
2. Entries are sorted lexicographically (`a`–`z`, `0`–`9`) into the **All Apps** table (max `128` entries in 64K Uxn RAM).
3. `dial.rom` reads `/sys/config/dial.txt` to populate the **Favorites** list (max `32` entries). Any slug in `dial.txt` missing from `/sys/app/` is silently skipped. If `dial.txt` is absent or empty, the first `8` entries of **All Apps** serve as default favorites.

---

## 3. Viewport & Layout Geometry

`dial.rom` occupies foreground VM #2's viewport directly beneath the pinned `status.rom` top strip (`W × 16`). On a `320×240` T-Deck Max display, `dial.rom` receives a `320×224` logical framebuffer (`40×14` character cells at `8×16` glyph metrics) and scales proportionally on larger displays.

```text
0                  144                             304   320
+-------------------+-------------------------------+-----+ 0
| > [filter_prompt]                                 |  A  | 16
+---------------------------------------------------+  C  |
| [>] peer          | [ 160x16 widget.pbm bitmap ]  |  F  | 36
|     mail          | [ 160x16 widget.pbm bitmap ]  |  G  | 56
|     spool         | [ 160x16 widget.pbm bitmap ]  |  K  | 76
|     logbook       | [ 160x16 widget.pbm bitmap ]  |  L  | 96
|     chart         | [ 160x16 widget.pbm bitmap ]  |  M  | 116
|     weather       | [ 160x16 widget.pbm bitmap ]  |  N  | 136
|     tide          | [ 160x16 widget.pbm bitmap ]  |  P  | 156
|     notes         | [ 160x16 widget.pbm bitmap ]  |  R  | 176
|     reader        | [ 160x16 widget.pbm bitmap ]  |  S  | 196
+---------------------------------------------------+-----+ 224

```

### 3.1 Pane Regions

* **Filter Header (`x: 0..W-17`, `y: 0..17`):**
* Displays `> ` followed by the active filter string and a solid 1-bit block cursor.
* When the filter buffer is empty, displays subtle muted/stippled prompt `> type to filter` (or empty bar) above a `1px` horizontal rule at `y = 17`.


* **Application List (`x: 0..W-17`, `y: 20..H-1`):**
* Row height: `20px` (`16px` glyph/widget height + `4px` vertical padding), yielding `10` visible rows on a `320×224` screen.
* **Selected Row (`index == cursor`):** Rendered with an inverted `1px`-padded pill (`#000000` fill, `#ffffff` foreground text) across `x: 2..138`, or a `>` marker at `x: 2`.
* **App Label (`x: 12..136`):** `<slug>` rendered in `atkinson-16.uf2`, truncated cleanly at `124px` width.
* **Inline Widget Slot (`x: 144..303`):** `160×16` region where `/sys/app/<slug>/widget.pbm` is blitted if present. If no widget exists, the area remains blank background.


* **Alphabet Wave Rail (`x: W-16..W-1`, `y: 0..H-1`):**
* Renders only the distinct uppercase initial letters (`A`–`Z`, `0`–`9`) present in **All Apps**, distributed evenly along the vertical height `H`.
* Active initial letter of the currently highlighted app (or active filter prefix) is rendered inverted (`14×14` black square with white glyph).



---

## 4. Inline Netpbm Widget Specification (`widget.pbm`)

Applications and background NoFlo/MicroFlo graphs publish live launcher summaries by atomically replacing `/sys/app/<slug>/widget.pbm`.

### 4.1 Binary Format Constraints

* **Magic Number:** Raw binary PBM (`P4`) only. Plain ASCII `P1` is rejected to avoid decimal parsing overhead in Uxntal.
* **Header Grammar:**
```text
P4\n
<width> <height>\n
<packed_1bit_raster_bytes>

```


* Optional `#` comment lines immediately after `P4\n` MUST be skipped by `dial.rom` up to `\n`.
* **Dimensions:** `1 <= width <= 160` (must be a multiple of `8`, default `160`) and `1 <= height <= 16` (default `16`).
* **Polarity:** Standard PBM polarity (`1` = foreground ink, `0` = background paper).
* **Total Payload Size:** For `160×16`, exactly `320` raster bytes (`20` bytes per row × `16` rows).



### 4.2 Atomic Update & Caching Protocol

1. Producers (either an exiting `.rom` or a host `.fbp` graph node) MUST write to `/sys/app/<slug>/widget.pbm.tmp` and invoke `/sys/fs/mv` to `/sys/app/<slug>/widget.pbm`.
2. The host increments `/sys/widget/epoch` upon any rename matching `*/widget.pbm`.
3. `dial.rom` caches parsed `320`-byte bitmaps in an in-memory slot table (`32` slots × `320` bytes = `10,240` bytes in Uxn RAM) keyed by `<slug>` and last-seen `/sys/widget/epoch`, avoiding SD/flash reads during keyboard filtering or scrolling.

---

## 5. Input & Navigation Model

The host Hardware Abstraction Layer (HAL) normalizes physical inputs from the T-Deck Max (`TCA8418` matrix keyboard + capacitive touch, no trackball) and Web/Desktop shells into standard Varvara `Controller` (`0x80`) and `Mouse` (`0x90`) vectors:

| Physical Input (T-Deck Max) | Physical Input (PWA / Desktop) | Varvara Event | `dial.rom` Behavior |
| --- | --- | --- | --- |
| Printable `a`–`z`, `0`–`9`, `-` | Printable `a`–`z`, `0`–`9`, `-` | `Controller/key` | Append to filter buffer (max `16` chars); filter **All Apps** by case-insensitive prefix; reset `cursor = 0`. |
| `Backspace` | `Backspace` | `Controller/key` `0x08` | Pop last char from filter buffer; if empty, set `cursor = 0`. |
| `Esc` or `Alt+H` | `Esc` or `ArrowLeft` / `Alt+H` | `Controller/key` `0x1b` / `Left` | Clear entire filter buffer and return to **Favorites** list (`cursor = 0`). |
| `Alt+J` | `ArrowDown` / `Alt+J` / Wheel Down | `Controller/button` `Down` (`0x20`) | Increment `cursor` (wraps at list end; scrolls viewport if `cursor >= visible_rows`). |
| `Alt+K` | `ArrowUp` / `Alt+K` / Wheel Up | `Controller/button` `Up` (`0x10`) | Decrement `cursor` (wraps at `0`). |
| `Alt+L` | `ArrowRight` / `Alt+L` | `Controller/button` `Right` (`0x80`) | Toggle pin/unpin of selected `<slug>` in `/sys/config/dial.txt`. |
| `Enter` | `Enter` | `Controller/key` `0x0d` | If filtered list non-empty: write `exec /sys/app/<slug>/<slug>.rom` to `/sys/ctl`. If empty: write filter string to `/sys/plumb`. |
| Touch tap on row `i` | Pointer click on row `i` | `Mouse` (`x < W-16`) | If `i == cursor`: launch `<slug>.rom`. Otherwise: set `cursor = i`. |
| Touch press/drag on rail | Pointer drag on rail | `Mouse` (`x >= W-16`) | Map `y` coordinate to initial letter `L`, set filter buffer to `L`, and draw floating `24×24` letter callout box at `(W-48, clamp(y-12, 0, H-24))`. |

### 5.1 HAL Modifier Rule (`Alt+HJKL`)

When `Alt` is held on the T-Deck Max or desktop browser, pressing `H`, `J`, `K`, or `L` MUST set the corresponding Varvara `Controller/button` directional bit (`Left`, `Down`, `Up`, `Right`) and MUST NOT populate `Controller/key` with an ASCII character.

---

## 6. Lifecycle & Power Discipline

* **Zero-Idle Execution:** After completing a screen draw, `dial.rom` returns from its Varvara vector immediately (`BRK`). The host VM performs zero background polling.
* **E-Ink Refresh Hints:**
* Moving `cursor` or typing into the filter bar triggers a **fast partial refresh** (`~150 ms` on `GDEQ031T10`) bounded to the dirty rows.
* Returning from an exited application or crossing `32` consecutive partial updates triggers a **full clean refresh** to clear e-ink ghosting.


* **In-Place App Replacement:** Launching an app writes `exec /sys/app/<slug>/<slug>.rom` to `/sys/ctl`. The host unloads `dial.rom` from VM #2, zeroes VM #2's 64K work RAM, loads `<slug>.rom` at `0x0100`, and invokes its reset vector (`<50 ms` cold start). Exiting an app (or tapping the Volvelle disc in `status.rom`) executes `/sys/roms/dial.rom` back into VM #2.

---

## 7. Minimal Uxntal `P4` Blitter Reference

The following routine parses a `P4` widget buffer loaded at `.widget-buf` and blits `160×16` pixels at screen coordinates `(x, y)` using Varvara's `Screen` device (`0x20`):

```tal
( widget-buf -> x y -- )
@blit-p4 ( x* y* -- )
	.Screen/y DEO2
	DUP2 ,&orig-x STR2
	.Screen/x DEO2
	;widget-buf
	( verify "P4" magic )
	LDA2 #5034 NEQ2 ?&done
	INC2 INC2
	( skip whitespace, comments, width & height lines )
	,&skip-ws JSR
	,&skip-line JSR
	,&skip-ws JSR
	,&skip-line JSR
	( blit 16 rows x 20 bytes = 320 bytes )
	#1000
	&row-loop
		[ LIT2 &orig-x $2 ] .Screen/x DEO2
		#1400
		&col-loop
			LDAk ,&emit-byte JSR
			INC2
			INC GTHk ?&col-loop
		POP2
		.Screen/y DEI2 #0001 ADD2 .Screen/y DEO2
		INC GTHk ?&row-loop
	POP2
	&done POP2 JMP2

@&emit-byte ( byte -- )
	#0800
	&bit-loop
		DUP2 NIP #80 SWP SFT AND #00 NEQ .Screen/pixel DEO
		.Screen/x DEI2 #0001 ADD2 .Screen/x DEO2
		INC GTHk ?&bit-loop
	POP2 POP JMP2

@&skip-ws ( addr* -- addr* )
	LDAk #21 LTH ?&ws-next
	LDAk #23 EQU ?&ws-comment
	JMP2r
	&ws-next INC2 !&skip-ws
	&ws-comment ,&skip-line JSR !&skip-ws

@&skip-line ( addr* -- addr* )
	LDAk #0a EQU ?&line-end
	INC2 !&skip-line
	&line-end INC2 JMP2r

```
