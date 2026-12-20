# Volvelle Built-In System ROMs Specification (`100K`)

* **Version:** `100K` (Kelvin versioning, initial baseline specification, counting down toward `0K`)
* **License:** CC0 1.0 Universal (Public Domain)
* **Target Runtime:** Volvelle Dual-VM Uxn/Varvara Host (ESP32-S3 / LilyGO T-Deck Max `320×240` 1-bit e-ink, and Web and Desktop PWA shells)
* **System Typography:** canonical UFX companions under `sys/fonts/` in the system tree: `atkinson.uf1` / `atkinson-mono.uf1` (`8×8`, hand-tuned cut: cap 7, x-height 5), `atkinson.uf2` / `atkinson-mono.uf2` (`16×16`, em 15), `atkinson.uf3` / `atkinson-mono.uf3` (`24×24`, em 24), proportional width tables, drawn at pen origin. Display companions are `ceva.uf2` (`16×16`, em 14) and `ceva.uf3` (`24×24`, em 23), plus the HIG-cell atlases from `fonts/` (`atkinson-8x16.tal`, `atkinson-mono-8x16.tal`, `atkinson-16x24.tal`, `ceva-16x16.tal`, half-major tile layout).

---

## 1. Architectural Overview & VM Lifecycle

Volvelle separates system chrome from host firmware by running three replaceable Uxn/Varvara ROMs stored under `sys/roms/` in the system tree. The host-side dual-VM topology, display geometry, input HAL, Console transport fulfillment, and VM lifecycle are normative in [`SPEC.md`](../SPEC.md) (§1). This section retains only the ROM-relevant summary: VM #1 runs `status.rom` in a `W × 16` strip, VM #2 runs the foreground ROM in `W × (H - 16)`, and `lock.rom` takes the full screen when locked or asleep. All Volvelle paths are relative. The host synthesizes the system tree into a ROM's working directory under `sys/`, so ROMs never reference absolute paths. System ROMs mount the full tree. Foreground app ROMs receive only the policy-gated subtrees their provenance grants (for example `sys/plumb`, `sys/ui/font-scale`, and `sys/factotum` when Factotum is granted, `utility.md` §5.10, §7.6). Where the tree lives on the host disk (Flatpak data root, Android `filesDir`, OPFS) is a host detail, never visible to ROM code.

### 1.2 Display Scaling & Monochrome Palette Contract

The 4-color monochrome palette, viewport scaling (integer zoom only, applied host-side), and the e-ink refresh discipline are normative in `SPEC.md` §1.2. ROM-relevant summary: built-in ROMs MUST remain legible in pure 1-bit monochrome without anti-aliasing. ROMs never scale sprites or fonts. Integer pixel zoom is the host's job. The e-ink partial-refresh cadence and full-refresh threshold (default: `32`) are platform detail, governed by the panel driver (for example the T-Deck Max `GDEQ031T10` controller) and adjustable from `power.rom` (`system-apps.md` §4). Specs never hardcode it.



### 1.3 Normalized Hardware Input Contract (HAL)

The normalization table (how the T-Deck Max's QWERTY, softkeys, and touch and the web and desktop keyboards map onto Varvara `Controller` and `Mouse` events, which chords are host-intercepted (Tier A), and how the volume rocker delivers PageUp/PageDown) is normative in `SPEC.md` §1.3 and HIG §5.1-§5.2. ROM-relevant summary: navigation is identical across platforms (`Alt+HJKL` ≡ arrows). Bare `Esc` always reaches the ROM. Softkeys deliver `Controller/key` `#f1`-`#f3` (positional menu-bar actions, HIG §5.3, §7). The host-intercepted chords are `Alt+Esc` (return to launcher or restart), `Alt+Space` (toggle system chrome), and `Ctrl+Alt+L` (warm lock).

### 1.4 Console Transport Fulfillment (Volvelle Host Extension, `100K`)

The ROM-side contract is the Console transport request (`app.md` §7.3): spool-first networking, with a direct Console byte stream reserved for latency-sensitive app classes. The host-side fulfillment contract (the request grammar, the transport-verb allowlist, the mode and status-byte semantics, per-platform transport resolution, and the extension's degradation rule) is normative in `SPEC.md` §1.4. ROM-relevant summary: no shell is ever in the path. The same request grammar and status bytes (`0x15` live or dead, `0x16` code) hold on every host. Hosts without the extension deliver a plain stdio console, and ROMs degrade to spool or standalone (`app.md` §7.3).

---

## 2. Shared `sys/` Virtual Filesystem Contract

The three built-in ROMs perform no direct hardware I/O. All telemetry, network state, spool counts, widgets, and authentication flow through flat UTF-8 `key:value` virtual files under `sys/`, the system tree each ROM reads relative to its own working directory (§1). The system tree (every file, its access mode, and its exact format) is normative in [`SPEC.md`](../SPEC.md) §2.3. This chapter describes only how the system ROMs consume it. The context engine's synthesized files (`sys/context/`, `context.md`) follow the same contract: host-materialized and Dacar-gated per ROM.

### 2.1 `sys/net/state` (Read-Only)

Reports the active upstream IP/cellular/Wi-Fi bearer for the `status.rom` NET zone. Fields (`bearer`, `label`, `tech`, `signal`, `online`) and their vocabularies are normative in `SPEC.md` §2.3.

### 2.2 `sys/radio/state`, `sys/radio/ctl` & `sys/rns/state`

The airplane master switch semantics, per-radio mode vocabularies, and the RNS node state fields (`identity`, `pubkey`, `lxmf_addr`, `announce`, `announce_eta`, interface lines with `state: up | down | radio-down | absent`) are normative in `SPEC.md` §2.3. ROM-relevant summary on announce stamping: `announce:stamping` is a cryptographic ledger, not a connectivity fault. Interfaces may all read `up` while the node is still undiscoverable, and it must never be rendered as an error (HIG §7.9). Mining is bounded work on the host stack and typically completes in minutes on the Max (worst case ~10 on a fresh flash). Mined stamps persist across restarts and are revalidated on load, so the post-flash stamping window stays the exception, not the routine.

### 2.3 `sys/rrcp/spool/stat` & `sys/rrcp/spool/ctl`

The stat fields (`queued`, `urgent`, `active`, `summary`, with grade letters as the RRCP standard priority grades `0`/`A`/`G`/`W`, [RRCP](https://github.com/bergie/rrcp) `SPEC.md` §2.2) and the write-only `flush` verb are normative in `SPEC.md` §2.3. ROM-relevant summary: `urgent > 0` is the inverted-pill trigger (§3.1).

### 2.4 `sys/power/stat` (Read-Only)

The battery fields (`pct`, `mv`, `state: discharging | charging | full | ac`) are normative in `SPEC.md` §2.3.

### 2.5 `sys/clock/now` & `sys/clock/ctl`

The clock fields (`source`, `iso`, `utc`, `epoch`, `date`, `time`, `watch`), the `source:device|gps|mesh|manual|none` honesty rule (with `source:none`, the time-derived fields are omitted, per SPEC §2.3 clock honesty), and the wakeup and quiet-hour verbs (`+<sec>`, `quiet:HHMM-HHMM`) are normative in `SPEC.md` §2.3. ROM-relevant summary: the clock zone renders `--:--` while no source is established. `+60` arms the next minute-boundary wakeup while unlocked. `+3600` arms the next top-of-hour wakeup while in deep sleep (`lock.rom`). Quiet hours suppress non-urgent sleep-screen refreshes.


### 2.6 `sys/widget/epoch` & `sys/app/<slug>/`

The widget epoch, the app-tree layout (`<slug>.rom`, `favorite`, `widget.pbm`, `group.txt`), the slug grammar, and the Netpbm `P4` widget format are normative in `SPEC.md` §2.3 (`sys/app/<slug>/` and `sys/widget/epoch` rows). The `launcher.rom` discovery, ordering, and rendering behavior over that tree is §4 of this document.

### 2.7 `sys/factotum/ctl` & `sys/ctl`

The `sys/factotum/ctl` verbs (`unlock`, the `ring` screen-relock-only path, `lock`) and the `sys/ctl` verbs (`exec <path>`, `home`, `sleep`) are normative in `SPEC.md` §2.3. The lock lifecycle behavior is §5 of this document. ROM-relevant summary: `ring` never derives keys. It unlocks from the session key already resident, and is refused after a warm lock or deep sleep. A halt carries the `System/state` byte as the ROM's exit code (SPEC §1.1): GUI hosts restart a halted ROM (single-ROM modes), and console-driven sessions surface the byte as the process exit code.

### 2.8 `sys/plumb` & the `open` Request (Deep Links)

The plumb message shape, the `open`-request keys (`path`, `cursor`/`line`/`col`, `page`, `mode`, ROM-declared keys), the `volvelle://` URI form, and the argv grammar are normative in `SPEC.md` §2.3 and §6.3 (`app.md` §7.6 owns the ROM-side handling: consume at reset and on wake, apply known keys, delete the file). Host-relevant summary: hosts translate `sys/plumb` messages and `volvelle://` URIs into the target's `open` file atomically (staging + `sys/fs/mv`), exec or wake the target, and resolve scheme destinations through the host's routing table (`comms.md` §6.1, where ROM-declared `Plumb:` hints are a proposal, [proposals.md](proposals.md) P2). An unresolvable destination is dropped with a host-side log line, never surfaced as an error to the plumbing ROM (a content-kind `Open As` fallback is proposed, [proposals.md](proposals.md) P7). The M1 web host's `launch` file remains the interim app-switch contract until the system-tree host lands (§4.2.1).

### 2.9 `sys/fs/mv`, atomic rename control file

The `sys/fs/mv` semantics (`src<TAB>dst` scoped to the writer's mounted root(s), containment validation, atomic rename, the `widget.pbm` epoch bump, and the `.tmp` staging convention) are normative in `SPEC.md` §2.3. Hosts use the same primitive internally for every synthetic-file update (`sys/` state files, `open` requests, `notify/new/` delivery), so readers never observe a partial file.

---

## 3. `status.rom`, Pinned System Telemetry & Quick-Management Bar

### 3.1 Geometry & Visual Layout (`W × 16`)

`status.rom` occupies `y: 0..15` using the `atkinson-mono-8x16` atlas (`fonts/atkinson-mono-8x16.tal`, 8×16 glyph cells, 40 columns at `W = 320`). The strip is resident and shown by default. `Alt+Space` or `Softkey 2` (hold) toggles it (HIG §5.2). No home button is rendered. `Softkey 1` (hold), or `Alt+Esc` on web hosts, returns to `launcher.rom`. Zones are fixed columns per HIG §6.1.

```text
0123456789012345678901234567890123456789
09:42   L+W   u2 d1   mail        84%

```

* Zone semantics (column ranges, tokens, and graphic equivalents) are canonical in **HIG §6.1**. This section records only the launcher-specific deltas:
* **NET extension:** on Large-tier viewports (`W >= 480`) the zone may extend with the bearer label: `L+W Spark NZ` (source files: `sys/radio/state` and `sys/net/state`).
* **SPL extension:** an `urgent > 0` backlog renders as an inverted white-on-black pill (`48×16` px).
* **BAT extension:** `<pct>+` when charging.
* **Clock extension:** while `sys/clock/now` reads `source:none`, the clock zone renders `--:--` (SPEC §2.3 clock honesty), never a guessed time.
* **Graphic-first rendering (HIG §2.3, §6.1):** zones render as glyphs wherever a graphic carries the state faster than words: the radio set (Wi-Fi arcs, Bluetooth rune, LoRa wave, cellular bars, airplane), a mesh dot with peer count for RNS, spool arrows, and the segmented battery pill. The mesh dot renders hollow with a sweeping arc while `announce:stamping` (`sys/rns/state`). The radios are up but the node cannot yet announce, so a filled dot would promise reachability the stack cannot honor. The text tokens are the defined minimum footprint, and glyphs come from the shared pictograph atlas.
* **M1 web host:** the strip reads a consolidated host-written `status.txt` (one `key:value` line per zone) instead of the individual `sys/` files. The zone layout is identical (see `apps/status/status.tal`).



### 3.2 User Management Dispatch & Quick-Toggle Overlay

`status.rom` keeps resident memory minimal by dispatching management tasks to the platform system apps (`system-apps.md`: `net`, `power`, `spool`) or a transient 1-row action strip:

1. **Direct Zone Tap / Keyboard Activation:**
* **NET (`L+W`):** Opens the transient `W × 24` quick strip at `y: 16..39` (the SPL strip pattern, temporarily clipping the top 24px of VM #2). It holds one glyph toggle per radio (Wi-Fi, Bluetooth, LoRa, Cellular), reading live state from `sys/radio/state` and writing `sys/radio/ctl` directly, plus a `[NET]` entry that writes `exec sys/app/net/net.rom` for full management (bearer priority, credentials, RNS interface configuration, `system-apps.md` §3).
* **SPL (`↑2↓1`):** Toggles a transient `W × 24` quick-action strip at `y: 16..39` (temporarily clipping the top 24px of VM #2):
```text
+----------------------------------------+
| [FLUSH SPOOL]  [LORA: ON]  [OPEN QUEUE]|
+----------------------------------------+

```


* `[FLUSH SPOOL]` writes `flush` to `sys/rrcp/spool/ctl` and closes the strip.
* `[LORA: ON/RX]` toggles `sys/radio/ctl` between `active` and `rxonly`.
* `[OPEN QUEUE]` writes `exec sys/app/spool/spool.rom` to `sys/ctl`.


* **CTX (`mail`):** Writes `home` to `sys/ctl` (returns to `launcher.rom`).
* **BAT / Clock (`84% 09:40`):** Writes `exec sys/app/power/power.rom` to `sys/ctl` (duty-cycle profile, e-ink refresh cadence, timezone/UTC toggle).


2. **Keyboard Focus Mode (`Alt+Space` or Softkey 2 held):**
* Pressing `Alt+Space` highlights the NET zone with an inverted cursor box.
* `Left` and `Right` (`Alt+H` or `Alt+L`) cycle focus across NET, SPL, CTX, and BAT.
* `Enter` activates the focused zone. `Esc` or `Alt+Space` dismisses focus back to VM #2.



### 3.3 Wake & Refresh Policy

* On boot/unlock, reads all four `sys/*/state` files, renders the full `W × 16` strip, and writes `+60` to `sys/clock/ctl`.
* Wakes exclusively when `sys/clock/ctl` timer fires or a state file's mtime updates, redrawing only the modified zone's bounding rectangle.
* **File-change wake (Volvelle host extension, `100K`):** Stock Varvara has no file-change event, so mtime wake is a named Volvelle host extension: the host watches the `sys/` state files consumed by its resident ROMs (a filesystem watcher or bounded mtime poll) and wakes the owning VM when a watched file changes, delivering no ROM-visible device state. The ROM simply re-reads the file on its next poll. Hosts that do not implement the extension fall back to timer wake only, and ROMs MUST NOT depend on the extension for correctness (they re-check state files on every wake regardless of cause).

---

## 4. `launcher.rom`, Niagara-Style Launcher & Netpbm Widget Host

### 4.1 Geometry & Screen Layout (`W × (H - 16)`)

On `320×240` hardware, `launcher.rom` renders in the `320×224` pane below `status.rom`:

```text
+--------------------------------------+
| > re_                              A | <- Row 0 (y: 0..19): Filter bar
| ---------------------------------- C |    (visible when filter non-empty)
| [>] read        [ widget.pbm 160x16 ] F | <- App Row 1 (selected)
|     relay      [ widget.pbm 160x16 ] G | <- App Row 2
|                                    K |
|                                    L | <- Right rail (x: W-16..W-1):
|                                    M |    Dynamic initial letters of
|                                    N |    installed apps
|                                    P |
|                                    R | <- Active initial letter inverted
|                                    S |
|                                    T |
|                                    W |
+--------------------------------------+

```

### 4.2 App Discovery, Naming & Ordering

* Scans `sys/app/` on startup and whenever `sys/app/` directory mtime changes.
* Each valid app directory `sys/app/<slug>/` MUST contain `<slug>.rom`, where `<slug>` is a single lowercase English domain noun matching `^[a-z0-9-]{1,10}$` (HIG §1.1. Names describe the function: `calculator`, `edit`, `files`, `keys`, `logbook`, `mail`, `notes`, `read`, `spool`, `weather`. Distinct initial letters are a nice-to-have, never a goal).
* App arrival is out of band by design. ROMs are ordinary files (RRCP spools, `sys/roms/`, portal "Install to Volvelle" actions), and the launcher merely indexes what is present. Any future app-browsing or installing ROM is a convenience layer, never a gate (HIG §1, `factotum-like.md` §1).
* **Default View (Empty Filter Buffer):** Displays apps containing `sys/app/<slug>/favorite`, sorted alphabetically (or by `sys/config/launcher.txt` order if present). Selection index defaults to `0`.

#### 4.2.1 M1 Web-Host Contract (Interim)

Until the system-tree host ships, the web platform implements a reduced launcher contract (see `apps/launcher/launcher.tal`). The shell writes `apps.txt` (one app id per line) and `apps.meta` (`id TAB display name TAB flags`, extracted from each ROM's metadata, where ROMs carrying the Volvelle platform degree `0x57` are marked first-class) into the launcher ROM's working directory. `Enter` writes the selected id to `launch`. `Esc` exits via `System/state`. This is an interim bare-Varvara fallback that deliberately deviates from the normative rule that `Esc` never quits the ROM (HIG §6.2, EPOC discipline). It expires with the M1 contract. The `sys/app/` discovery, `widget.pbm` rows, and alphabet wave rail activate when the system-tree host lands.
* **Filtered View (Non-Empty Filter Buffer):** Searches **all** installed `sys/app/<slug>/` entries (favorites and non-favorites) matching `strncasecmp(slug, filter_buf, filter_len) == 0`, sorted alphabetically, with selection index reset to `0`.
* **Context Suggestion Row (`sys/context/focus` present):** The default view additionally renders one suggestion row above the alphabetical list: the app ranked top in `sys/context/focus` for the current time bucket and posture (`context.md` §8), marked with a hint glyph and launched by `Enter` like any row. A suggestion is a hint, never a reorder. It occupies its own row, the alphabetical list and its cursor stay untouched, `Down` moves into the list proper, and `Esc` on the suggestion row dismisses it for the session. Absent, empty, or ungranted context leaves the default view unchanged. The M1 web-host contract (§4.2.1) omits the row.

### 4.3 Type-to-Filter & Navigation Behavior

* **Prefix Type-to-Filter:**
* Typing `[a-z0-9-]` appends to `filter_buf` (max 16 bytes), immediately narrows the visible list, highlights match `#0`, and renders the filter prompt `> <filter_buf>_` at the top of the pane.
* `Backspace` pops the last character from `filter_buf` (or resets selection to `0` if `filter_buf` is already empty).
* `Esc` clears `filter_buf` completely, returning to the pinned favorites list.
* `Enter` launches the highlighted app by writing `exec sys/app/<slug>/<slug>.rom` to `sys/ctl`.
* **Zero-Match Plumb Fallback:** If `filter_buf` matches zero apps, `launcher.rom` displays `[no match: Enter to plumb]` and pressing `Enter` writes `filter_buf` directly to `sys/plumb`.


* **Directional Navigation:**
* `Up` and `Down` (`Alt+K` or `Alt+J` on T-Deck Max) move the row cursor up and down, scrolling the viewport window (`8` visible rows of `24px` height on `320×224`).
* `Right` (`Alt+L`) focuses the selected row's widget (if interactive) or expands a role folder (`sys/app/<slug>/group.txt`).


* **Touch & Alphabet Wave Rail (`x >= W - 16`):**
* Tapping a row selects it. Tapping an already-selected row launches `<slug>.rom`.
* Touching or dragging vertically along the rightmost `16px` column activates the **Niagara Alphabet Wave**: `launcher.rom` maps `y` to the sorted set of unique first letters among installed apps, draws a floating `24×24` 1-bit letter badge (`[ M ]`) beside the thumb, and jumps the list to the first app starting with that letter. Releasing touch keeps that section visible for one-tap launch.



### 4.4 Netpbm (`P4`) Inline Widget Protocol

Each app row allocates a `160×16` pixel slot on its right half (`x: 136..295` on `320px` width, and `x: W - 184 .. W - 25` on wider screens) for live telemetry rendered by either the app's `.rom` or its background `.fbp` graph.

1. **File Format:** Raw binary [Netpbm](https://en.wikipedia.org/wiki/Netpbm) PBM (`P4`) at `sys/app/<slug>/widget.pbm`. The header, constraints (`width <= 160` multiple of 8, `height <= 16`), MSB-first packed rows, and the compiled-artifact rule are normative in `SPEC.md` §2.3 (`sys/app/<slug>/` row, where the canonical source is ASCII Netpbm, `file_formats.md` §4.7 and §5).


2. **Typography & Producers:**
* Producers (Uxn ROMs or FBP graph nodes) composite text using the shared 1-bit glyph atlases (`fonts/atkinson-*.tal`, half-major tile layout) or canonical `sys/fonts/*.uf1` companions alongside 1-bit primitives (sparklines, progress bars, inverted pills).
* Producers MUST write to `widget.pbm.tmp` and atomically rename via `sys/fs/mv` so `launcher.rom` never reads a half-written frame.


3. **Zero-Polling Invalidation:**
* `launcher.rom` caches the last seen integer from `sys/widget/epoch`. It re-reads `widget.pbm` files only when gaining focus or when `sys/widget/epoch` increments.



---

## 5. `lock.rom`, Persistent Lock Card, Wallpaper & Volvelle Unlock

Because bistable e-ink holds its image at `0 mW` during deep sleep, `lock.rom` serves simultaneously as a persistent almanac/luggage card, an ambient status board, and the Factotum authentication gate.

### 5.1 Full-Screen Layout (`W × H`, `320×240` Baseline)

Rendered once upon lock/sleep entry with a clean full e-ink refresh:

```text
+--------------------------------------+
| [24x24]  VOLVELLE          LILLE O   | <- Header: volvelle-icn-24 + Ceva
|          2026-11-29  FORENOON WATCH  |    + sys/clock/now date & watch
+--------------------------------------+
|                                      |
|      [ E6B / Notched-C Graphic ]     | <- Concentric dial (interactive
|      RNS: 4a8f..91c2  MMSI 211692440 |    on touch / static in sleep)
|                                      |
+--------------------------------------+
| SPOOL: 4 queued (A:2 G:0 W:1)        | <- sys/rrcp/spool/stat summary
| LAST:  mail "Arrived Opua" 08:12     | <- Optional sys/state/last_note
+--------------------------------------+
| [ passphrase or align rings ]        | <- Factotum unlock prompt
+--------------------------------------+

```

* **Header (`y: 0..39`):** Blits the `24×24` 1-bit `volvelle-icn-24` emblem at `(8, 8)`, renders `VOLVELLE` in the display face (Ceva, `fonts/ceva-16x16.tal` or the `ceva.uf2`/`ceva.uf3` companions, HIG §4.1), renders the vessel and node callsign from `sys/config/identity.txt` (c_lang spelling, since Ceva is ASCII-only, so a vessel named `lille ø` renders as `LILLE OE` here), and renders `date` + `watch` from `sys/clock/now`.
* **Center Dial & Identity (`y: 44..163`):** Displays the node's public Reticulum destination hash and MMSI/owner contact line so a found device is identifiable even with a depleted battery.
* **Spool & Bulletin Strip (`y: 168..207`):** Displays `summary` from `sys/rrcp/spool/stat` and an optional single-line status note from `sys/state/last_note` (host-written, read-only: the newest notification title, `notifications.md` §3, or an app-set bulletin such as anchor watch status).
* **Context Broadsheet (`sys/context` present):** The host synthesizes a Dacar-redacted context projection at lock time, while the session is still warm (`context.md` §4.1), and `lock.rom` renders it into the card: a route horizon (current to destination grid, `DTG`/`ETA`, passage phase, for example `MAKING WAY, LANDFALL ~14:20`), a barometric pressure sparkline, and priority spool headers. The projection contains exactly what the panel renders. It is on-screen pre-authentication by design, so encrypting it would protect nothing the panel does not already show. The host regenerates it at every lock. The broadsheet answers the next likely question on the sleeping frame (HIG §1.3): when it already holds the answer, the device is never woken to ask it.
* **Unlock Prompt (`y: 212..239`):** Minimal passphrase input mask (`****`) or ring alignment indicator.

### 5.2 Two-Mode Factotum Unlock

1. **Keyboard Passphrase Mode (T-Deck Max / Desktop):**
* Typing characters buffers the passphrase in zero-page memory (echoing `*` per glyph).
* Pressing `Enter` writes `unlock <passphrase>` to `sys/factotum/ctl`, immediately zeroes the Uxn zero-page buffer, and checks the response:
* On `unlocked`: Host restores `status.rom` (VM #1) and `launcher.rom` (VM #2) with a clean full refresh.
* On `denied`: Flashes an inverted error bar (`[invalid key]`) and increments the failed-attempt counter.




2. **Concentric Volvelle Ring Mode (Touch / PWA), screen relock only:**
* Touching or dragging the center E6B / notched-C graphic rotates three concentric detents (`16` positions each, `4,096` combinations).
* The user aligns the detents and taps the center grommet. The ROM then writes `ring <d0> <d1> <d2>` to `sys/factotum/ctl`, which re-locks or unlocks the screen using the session key already resident in PSRAM. No on-screen QWERTY keyboard is needed.
* The ring never derives keys. With no session key resident (warm lock, deep sleep), the host refuses the write, and only the passphrase path of §5.2.1 unlocks. The `4,096` combinations are therefore a convenience, never the root of trust.

3. **Context Spokes (touch hosts, `sys/context` present):** The top context-ranked actions from the lock projection render as radial spokes around the dial. The user aligns the rings to a spoke and taps the grommet. The ROM unlocks and then writes that action to `sys/plumb` (open the ranked ROM, open the priority spool item). One motion goes from sleeping e-ink to the answer. Spokes carry only actions that need no further credentials, and the passphrase path remains the root of trust.



### 5.3 Deep-Sleep Refresh Cadence

* **Entry:** Runs once on lock/sleep transition with a full e-ink refresh, then arms `sys/clock/ctl` with `+3600` (top-of-hour) and enters deep sleep.
* **Scheduled Sleep Wakeups:** At each top-of-hour RTC/ULP wake (outside `quiet:2200-0600`), updates only the header `watch` / `date` and `sys/rrcp/spool/stat` lines via partial refresh and returns immediately to deep sleep.
* **Radio Piggyback:** If the LoRa/Wi-Fi radio wakes for a scheduled RRCP sync or receives an urgent LXMF bundle, `lock.rom` refreshes the spool/bulletin strip during that same wake window so display updates add zero extra CPU wake cycles.
