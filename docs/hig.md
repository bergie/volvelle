# Volvelle Human Interface Guidelines

* **Version:** `100K` (Kelvin Versioning — counting down toward `0K`)
* **License:** CC0 1.0 Universal (Public Domain)
* **Applies To:** All interactive Volvelle Uxn/Varvara ROMs (`launcher.rom`, `status.rom`, `rest.rom`, `dial.rom`, `edit.rom`), `lib/ui.tal` widgets, and host Hardware Abstraction Layers (HALs) across the LilyGO T-Deck Max (ESP32-S3), desktop `uxnemu`, and Web PWAs.

---

## 1. Design Philosophy & Lineage

Volvelle interfaces are engineered for **permacomputing**, **Solarpunk repairability**, and **off-grid field reliability**. Every screen, glyph, and keybinding derives from four proven traditions:

1. **Zen of Palm (Short Bursts & Zero Ceremony):** Users interact in 15–30 second bursts. ROMs cold-boot into an active, focused view in under `50 ms`, accept input immediately, auto-persist state continuously to Maildir/RRCP spools or `kv` stores, and never block on network I/O or modal *"Save changes?"* prompts.
2. **Psion SIBO / EPOC (Keyboard-First Monochrome):** Every function is reachable from the keyboard without a pointing device, using flat single-level `Alt+<key>` mnemonics, instant three-step bitmap font zoom, and predictable hardware-normalized navigation.
3. **Plan 9 Acme (Plaintext Plumbing & Editable Command Bars):** Data is inspectable plaintext. Every view exposes an editable command bar (invoked on demand) and supports universal plaintext **snarf** (copy) and **plumb** (dispatch token/path to `/sys/plumb`).
4. **Volvelle / c-base Aesthetics:** High-contrast 1-bit monochrome legibility (`#000000` and `#ffffff` primary polarity) without decorative window frames, drop shadows, or unnecessary chrome.

---

## 2. Display Geometry & Progressive Scaling

### 2.1 Viewport Tiers

ROMs must never hardcode absolute pixel coordinates for layout. Instead, ROMs query `Screen/width` and `Screen/height` at startup and on resize events, adapting across three canonical viewport tiers:

| Tier | Reference Hardware | Resolution | Character Grid (`8×16` base) | Layout Strategy |
| --- | --- | --- | --- | --- |
| **Compact (Baseline)** | LilyGO T-Deck Max (`GDEQ031T10` e-ink) | `320 × 240` px | `40 × 15` cells | Single-pane full-screen view; chrome hidden until invoked. |
| **Handheld Portrait** | Mobile Web PWA | `360 × 640` – `430 × 932` px | `45 × 40`+ cells | Single-pane vertical list/reader with persistent touch softkey strip. |
| **Wide / Desktop** | Laptop / Desktop PWA or `uxnemu` | `≥ 800 × 600` px | `≥ 100 × 37` cells | Master-detail split pane (`List` left, `Detail/Editor` right). |

### 2.2 Chrome Discipline & E-Ink Refresh Hygiene

* **Full-Screen Ownership:** By default, the active ROM owns the entire `Screen/width × Screen/height` canvas. Window borders, title bars, and permanent toolbars are prohibited on Compact displays.
* **No Continuous Animations:** Blinking cursors, animated spinners, and ticking second hands are forbidden. Progress is shown via discrete step counters (`[2/5]`) or static status labels (`SYNC`).
* **Partial Refresh Alignment:** On e-ink hosts, UI region redraws align to `8 px` horizontal boundaries where possible to minimize partial-update ghosting.

---

## 3. Color System & Monochrome Polarity

Varvara provides a 4-color indexed palette (`System/r`, `System/g`, `System/b`). Volvelle enforces strict semantic roles across all 4 indices so ROMs share a unified visual identity and respond instantaneously to global Day/Night polarity inversion (`Alt+I`).

| Palette Index | Semantic Role | Day Polarity (E-Ink Default) | Night Polarity (OLED / Low-Light) | Usage Rules |
| --- | --- | --- | --- | --- |
| **`0`** | **Canvas Background** | `#ffffff` (Paper White) | `#000000` (Pitch Black) | Default screen background and unselected control fill. |
| **`1`** | **Primary Ink** | `#000000` (Deep Ink) | `#ffffff` (Crisp White) | Body text, active borders, icons, focused selection fill. |
| **`2`** | **Muted / Hairline** | `#aaaaaa` (Mid Grey) | `#555555` (Dim Grey) | Subtle grid dividers, disabled labels, inactive scroll tracks. |
| **`3`** | **Accent / Alert** | `#444444` (Charcoal) | `#ffcc00` / `#cccccc` | Active focus ring, unread badge, hardware warning indicator. |

* **1-Bit Contrast Guarantee:** All text and interactive hit targets must remain fully legible using **only Index `0` and Index `1**` (inverted video for selection/focus) so 1-bit displays without greyscale dithering suffer zero loss of information.

---

## 4. Typography & Three-Step Font Zoom

### 4.1 Canonical Font Families (`.uf2` Bitmap Atlases)

All text rendering uses pre-rendered `.uf2` bitmap font atlases loaded from `/sys/fonts/`:

1. **Atkinson Hyperlegible Next (`atkinson-next-*.uf2`):** Default proportional UI typeface for lists, labels, dialogs, and prose reading.
2. **Atkinson Hyperlegible Mono (`atkinson-mono-*.uf2`):** Fixed-width typeface for `status.rom`, Acme command bars, tabular logs, coordinates, and code/text editors (`edit.rom`).
3. **c-base Ceva (`ceva-*.uf2`):** Display typeface reserved strictly for signature system screens (`rest.rom` lockscreen, `status.rom` alerts, and splash headers). Never use Ceva for body text or dense lists.

### 4.2 Psion-Style Three-Step Zoom (`Alt+T`)

Every text-bearing ROM supports dynamic font scaling triggered by the host `Alt+T` chord (which updates `/sys/ui/font-scale` and sends a resize/redraw signal):

| Scale Step | Cell Dimensions (`Mono`) | Compact Grid (`320×240`) | Intended Use Case |
| --- | --- | --- | --- |
| **`0` (Compact)** | `6 × 8` px | `53 × 30` cells | Dense tables, logs, stationary desk use. |
| **`1` (Standard — Default)** | `8 × 16` px | `40 × 15` cells | General navigation, messaging, editing. |
| **`2` (Large)** | `10 × 16` px | `32 × 15` cells | High-motion environments (underway at sea, walking) or low light. |

---

## 5. Input Normalization & Reserved Keybindings

### 5.1 Hardware Abstraction Layer (HAL) Normalization

Host runtimes normalize hardware-specific keyboards (such as the T-Deck Max TCA8418 matrix keypad) into standard Varvara `Controller` events before delivering input to any ROM:

* **`Sym` Layer (T-Deck Max):** Handled strictly in firmware. `Sym + <key>` emits the printed secondary ASCII character (`0–9`, punctuation) directly to `Controller/key`. ROMs never inspect `Sym`.
* **Directional & Missing Key Synthesis (T-Deck Max HAL):**

| Physical Chord (T-Deck Max) | Normalized Varvara Event | Desktop / Web PWA Equivalent |
| --- | --- | --- |
| `Alt + K` | `Controller/button` `#10` (`Up`) | `ArrowUp` |
| `Alt + J` | `Controller/button` `#20` (`Down`) | `ArrowDown` |
| `Alt + H` | `Controller/button` `#40` (`Left`) | `ArrowLeft` |
| `Alt + L` | `Controller/button` `#80` (`Right`) | `ArrowRight` |
| `Alt + Space` | `Controller/key` `#09` (`Tab`) | `Tab` |
| `Alt + Backspace` | `Controller/key` `#7f` (`Delete`) | `Delete` |
| `Alt + Enter` | `Controller/button` `#02` (`B` / Plumb) | Secondary Click / `Alt+Enter` |
| `Alt + Q` | `Controller/key` `#1b` (`Esc`) | `Esc` |

### 5.2 Tier A: Host-Intercepted Global Chords (Never Reach ROMs)

| Chord | Action | Behavior |
| --- | --- | --- |
| **`Esc` (tap)** *(or `Alt+Q`)* | Toggle System & Command Bars | Reveals `status.rom` (`320×16` top) and the active view's Acme command bar (`320×16` bottom). Second tap dismisses both. *(In modal editors, `Esc` exits `INSERT` to `NORMAL` mode first; a second `Esc` invokes the bars.)* |
| **`Esc` (hold ≥ `500 ms`)** | Return to `launcher.rom` | Flushes pending `kv`/spool writes and switches immediately to the launcher. |
| **`Alt + S`** | Pull-to-Refresh Sync Pulse | Wakes Wi-Fi, Cellular (if enabled), and LoRa radios to flush `/sys/rrcp/spool`. |
| **`Alt + T`** | Cycle 3-Step Font Zoom | Cycles `Compact` → `Standard` → `Large` globally. |
| **`Alt + I`** | Invert Monochrome Polarity | Toggles Day / Night palette (`Index 0` ↔ `Index 1`). |

### 5.3 Tier B: Standard `lib/ui.tal` & ROM Chords

| Chord | Action | Behavior |
| --- | --- | --- |
| **`Up / Down / Left / Right`** | Move Selection / Cursor | Navigates list items, widget focus, or text cursor. |
| **`Tab` / `Shift+Tab**` | Focus Traversal | Moves focus sequentially across interactive `lib/ui.tal` controls. |
| **`Enter` (`#0d`)** | Primary Action | Activates focused button, toggles checkbox, or opens selected list/spool entry. |
| **`Button B` (`#02`) / `Alt+Enter**` | Plumb Selection | Writes the selected token, file path, or URI to `/sys/plumb`. |
| **`Ctrl+C` / `Ctrl+X` / `Ctrl+V**` | Snarf / Cut / Paste | Reads/writes the shared Varvara clipboard (`snarf` buffer). |
| **`Ctrl+Z` / `Ctrl+Y**` | Undo / Redo | Reverts or reapplies recent state mutations in memory. |
| **`Alt + [A–Z]`** *(unreserved)* | Flat ROM Mnemonics | Single-level Psion-style action shortcuts (e.g., `Alt+N` New, `Alt+D` Archive/Delete, `Alt+R` Reply). |
| **Printable Keys (`0x20–0x7e`)** | Type-to-Filter / Input | When a `LIST` or `launcher.rom` has focus, typing filters items live (`Niagara`-style). When a `TEXT` field has focus, inserts characters. |

### 5.4 Pointer & Touch Parity

* Every interactive `lib/ui.tal` widget supports both keyboard focus and pointer/touch activation (`Mouse/state`).
* **Minimum Touch Target:** `24 × 24` px on touch-capable displays (or full row height `≥ 16 px` across full screen width on Compact `320×240`).
* **Tap vs. Long-Press:** Movement `≤ 6 px` and duration `< 400 ms` (`24` frames) registers as primary tap (`Select/Activate`); duration `≥ 400 ms` registers as `Button B` (`Plumb` / context action).

---

## 6. System Bars & Canonical ROM Wireframes (`40 × 15` Grid)

All wireframes below illustrate the Compact `320 × 240` px viewport at Standard (`8 × 16` px) scale (`40` columns × `15` rows). Inverse-video selection bars are shown as `[ > ... < ]`.

### 6.1 `status.rom` (`320 × 16` Top Strip)

Invoked via `Esc` tap or peripheral alerts (`GPIO7` Ring Indicator, unread spool arrival). Occupies `y: 0..15` (`Row 0`):

```text
0123456789012345678901234567890123456789
09:42   L+W   ↑2↓1   DIAL       84%

```

* **Cols `0..4` (`HH:MM`):** 24-hour local time from `/sys/clock` (never displays seconds).
* **Cols `7..11` (`NET`):** Active interfaces from `/sys/radio`: `L` (LoRa), `W` (Wi-Fi), `C` (Cellular), `A` (Airplane/LoRa-only), `-` (Off); `+` suffix denotes active RX/TX packet burst.
* **Cols `14..21` (`SPL`):** Outbound (`↑N`) and inbound unread (`↓N`) packet counts from `/sys/rrcp/spool`, or `SYNC` during active transfer.
* **Cols `24..33` (`CTX`):** Active ROM identifier (`DIAL`, `EDIT`) or transient alert (`CALL`, `SMS!`).
* **Cols `35..39` (`BAT`):** Battery percentage (`84%`) or `CHG` / `USB` from `/sys/power` (renders in inverted video when `≤ 15%`).

### 6.2 `launcher.rom` (`Niagara`-Style Homescreen)

Boot target and `Esc`-hold destination. Combines a live date/time/spool header, a vertical app list populated from `System/metadata` manifests, and instant type-to-filter input (`Row 14`).

```text
0123456789012345678901234567890123456789
SUN 29 NOV 2026             09:42  L ↑2
----------------------------------------
[ ▣  LXMF Mail                    ↓3  ]
  ☎  Dial & SMS                   ↓1
  ✎  Edit
  ▤  Logbook
  ◈  RRCP Spool                   ↑2
  ⚙  Radio & Power





----------------------------------------
> _

```

* **Interaction Rules:**
* Typing printable keys immediately filters the list (`> lx_` narrows to `LXMF Mail`); `Enter` launches the highlighted ROM in `< 50 ms`.
* `Up/Down` (`Alt+K/J`) moves the inverted selection row; `Alt+S` triggers a pull-to-refresh radio sync pulse directly from the homescreen.
* Right-aligned badges (`↓3`, `↑2`) reflect live Maildir/RRCP spool counts without opening the app.



### 6.3 `dial.rom` (Cellular Voice & SMS Spool Client)

Single-purpose interface over `/sys/radio/cell` and `/sys/spool/sms`. Opens directly into recent threads/calls with type-to-dial or type-to-filter ready on the first keystroke.

```text
0123456789012345678901234567890123456789
DIAL  CELL:4G-OK               [Alt+N]
----------------------------------------
[ ☎ +64 21 555 0192  "Berth 14 free" ↓1 ]
  ☎ Harbourmaster     12m ago
  ✉ +64 9 430 1200   "Parts ready"
  ☎ +49 170 555 8812  Yesterday

----------------------------------------
> +64215550192_
[1:Call] [2:SMS] [3:Read] [4:Plumb]

```

* **Interaction Rules:**
* Typing digits (`Sym + key`) populates the dial/filter line at `Row 13`; pressing `Enter` places a voice call via SIMCom A7682E (`ES8311` codec), while `Alt+M` / `2` opens an inline SMS compose buffer queued to `/sys/spool/sms/out`.
* Incoming calls (`GPIO7` wakeup) immediately surface a full-width inverted banner at `Row 2–4` with `[Enter: Answer]` and `[Esc: Reject]`.
* `Alt+B` toggles Cellular radio power (`ON` ↔ `OFF` / LoRa-only Airplane mode) without leaving `dial.rom`.



### 6.4 `rest.rom` (Idle Lockscreen & Passive Telemetry)

Activated on idle timeout or power-button tap before e-ink deep sleep. Uses **c-base Ceva** display glyphs for the clock (`Rows 2–5`) and requires a deterministic two-key unlock chord (`Alt+U` or double-`Enter`) to prevent pocket/bag wakeups.

```text
0123456789012345678901234567890123456789


        ╔═╗ ╔═╗   ╔═╗ ╔═╗
        ║ ║ ╚═╣ : ╚═╣ ╔═╝
        ╚═╝ ╚═╝   ╚═╝ ╚═╝
        SUN 29 NOV 2026
----------------------------------------
  RADIO   LoRa:ON  WiFi:OFF  Cell:STBY
  SPOOL   ↑2 queued   ↓4 unread
  POWER   84% (3.98V)
----------------------------------------

  [Alt+U or Enter×2 to unlock]

```

* **Refresh & Power Discipline:**
* `rest.rom` updates **only** on minute boundaries (while awake) or when a hardware interrupt (`GPIO7` call/SMS, LoRa packet RX, USB power attach) updates spool/radio counters.
* On T-Deck Max, once `rest.rom` paints the static frame to the `GDEQ031T10` e-ink panel, the ESP32-S3 enters light/deep sleep with `0 mA` display draw.



---

## 7. `lib/ui.tal` Widget & State Rules

1. **Standard Primitives:** Interactive ROMs compose views from `lib/ui.tal` primitives (`LABEL`, `BUTTON`, `CHECK`, `NUMBER`, `TEXT`, `LIST`, `PROGRESS`) rather than ad-hoc hit-testing.
2. **Focus Indication:** Focused controls render with **1-bit inverted video** (`Index 1` fill, `Index 0` text) plus a `1 px` outer focus border when nested inside inverted containers.
3. **Zero-Modal Auto-Save:** Widgets write mutations immediately to memory and flush to `kv` (`kv-save`) or `/sys/fs/` on idle/blur/exit. Confirmation dialogs (`"Are you sure?"`) are restricted exclusively to **irreversible destructive actions** (e.g., wiping cryptographic keys or purging unsent spools).
4. **Static Memory Footprint:** All widget tables, `LIST` row pointers, and `TEXT` buffers are statically allocated within the ROM's `64 KB` address space at assembly time.

---

## 8. Varvara ROM Manifests (`System/metadata`)

Interactive Volvelle ROMs **must** embed a standard Varvara metadata block pointed to by the `System/metadata` vector (`#06–07`) so `launcher.rom`, `status.rom`, and the `Esc` softkey bar can introspect the ROM without external sidecar files.

### 8.1 Standard & Volvelle Manifest Structure

The manifest begins with a `0x00` version byte followed by four
null-terminated strings (this is the shape `platform/web/js/rom-meta.js`
parses and `launcher.rom` consumes):

1. **Identity Strings:**
* Line 1: Display Title (e.g., `Calculator`)
* Line 2: Author (e.g., `bergie`)
* Line 3: Date, ISO `YYYY-MM-DD` (e.g., `2026-11-29`)
* Line 4: One-line Summary (e.g., `Thermal tape calculator`)

2. **Tagged Short Fields** (a count byte, then `tag` + 2-byte address pairs):
* `0x56` — Varvara degree (`0x50` = 80K)
* `0x57` — Volvelle platform degree (`0x64` = 100K)
* `0x83` — `24×24` `1bpp` app icon address, tile layout per `tools/gen-icon.mjs`, rendered beside the ROM title in `launcher.rom`. If omitted, `launcher.rom` renders a default ROM glyph.

3. **Control & Softkey Bindings (planned extension):**
* Lines declaring flat `Alt+<key>` mnemonics and numbered `[1..4]` softkey labels (e.g., `1:Call`, `2:SMS`, `Alt+B:Toggle Cell`), so the host `Esc` command bar can render contextual softkey hints automatically.
* **Not yet parsed** by `rom-meta.js`; ROMs declaring them must not rely on host rendering until this lands.

4. **Volvelle Routing Hints (planned extension, optional `Key: Value` lines):**
* `Layout: responsive | compact-only` — indicates whether the ROM adapts to split-pane desktop viewports.
* `Plumb: <scheme-or-mime>` — registers automatic `/sys/plumb` dispatch rules (e.g., `Plumb: tel:,sms:`).
* `Capabilities: <dacar-scopes>` — declares required `/sys/` and spool permissions (e.g., `Capabilities: radio:cell,spool:sms`).
* Same caveat: not yet parsed; a future revision may also add a machine-readable `License:` field.



### 8.2 Compatibility Fallback

* Upstream Varvara ROMs (e.g., `Left`, `Nasu`, `Orca`) that implement standard `System/metadata` without Volvelle-specific `Key: Value` lines are indexed using their native title, icon, and control descriptions.
* Third-party ROMs without `System/metadata` fall back cleanly to their filename (`foo.rom` $\to$ `Foo`) and generic ROM glyph.
