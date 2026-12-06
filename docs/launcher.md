# Volvelle Built-In System ROMs Specification (`100K`)

* **Version:** `100K` (Kelvin versioning; initial baseline specification, counting down toward `0K`)
* **License:** CC0 1.0 Universal (Public Domain)
* **Target Runtime:** Volvelle Dual-VM Uxn/Varvara Host (ESP32-S3 / LilyGO T-Deck Max `320×240` 1-bit e-ink, and Web/Desktop PWA shells)
* **System Typography:** canonical UFX companions under `sys/fonts/` in the system tree — `atkinson.uf1` / `atkinson-mono.uf1` (`8×8`, hand-tuned cut: cap 7, x-height 5), `atkinson.uf2` / `atkinson-mono.uf2` (`16×16`, em 15), `atkinson.uf3` / `atkinson-mono.uf3` (`24×24`, em 24), proportional width tables, drawn at pen origin; display companions `ceva.uf2` (`16×16`, em 14) and `ceva.uf3` (`24×24`, em 23) — plus the HIG-cell atlases from `fonts/` (`atkinson-8x16.tal`, `atkinson-mono-8x16.tal`, `atkinson-16x24.tal`, `ceva-16x16.tal`, half-major tile layout).

---

## 1. Architectural Overview & VM Lifecycle

Volvelle separates system chrome from host firmware by running three replaceable Uxn/Varvara ROMs stored under `sys/roms/` in the system tree. All hardware access, radio management, cryptographic unlocking, and display refresh scheduling occur through Plan 9-style virtual files under that tree and standard [Varvara](https://wiki.xxiivv.com/site/varvara.html) devices (`System`, `Screen`, `Controller`, `Mouse`, `File`, `Datetime`); direct byte-stream transports ride the Console transport fulfillment (§1.4). **All Volvelle paths are relative:** the host synthesizes the system tree into a ROM's working directory under `sys/`, so ROMs never reference absolute paths. System ROMs mount the full tree; foreground app ROMs receive only the policy-gated subtrees their provenance grants (e.g. `sys/plumb`, `sys/ui/font-scale`, and `sys/factotum` when Factotum is granted — `utility.md` §5.10, §7.6). Where the tree lives on the host disk (Flatpak data root, Android `filesDir`, OPFS) is a host detail, never visible to ROM code.

### 1.1 Concurrent Dual-VM Topology

The host maintains two isolated 64 KB Uxn VM instances with non-overlapping screen viewports and strict zero-idle execution (a VM executes only during its boot vector or when an external device/file/timer event fires):

| VM Slot | Active ROM | Logical Viewport (`W × H`) | Lifecycle & Focus Ownership |
| --- | --- | --- | --- |
| **VM #1 (System Chrome)** | `sys/roms/status.rom` | `W × 16` (`y: 0..15`) | Resident while unlocked; suspended while `lock.rom` is active. Receives pointer events in `y < 16` and keyboard focus only when toggled via `Alt+Space` or Softkey 2 (hold). |
| **VM #2 (Foreground)** | `sys/roms/launcher.rom` or `sys/app/<slug>/<slug>.rom` | `W × (H - 16)` (`y: 16..H-1`) | Single active foreground slot (in-place replacement on launch). Defaults to `launcher.rom` on unlock or exit to launcher. |
| **Full-Screen Lock** | `sys/roms/lock.rom` | `W × H` (`y: 0..H-1`) | Replaces both VM #1 and VM #2 when locked or entering deep sleep. |

### 1.2 Display Scaling & Monochrome Palette Contract

* **Color Model:** Strictly 1-bit / 4-color Varvara palette (`#FFFFFF` paper background, `#000000` primary ink, plus optional 2-bit highlight/dim roles). All built-in ROMs MUST remain legible in pure 1-bit monochrome without anti-aliasing.
* **Viewport Scaling:**
* **T-Deck Max (`320×240` physical):** `W = 320`, `H = 240` (`1:1` pixel mapping).
* **Mobile / Desktop / AR Web PWA:** Host exposes logical dimensions `(W, H)` scaled at integer multiples (`2×`, `3×`) so `status.rom` always spans full width at `16` logical pixels high (`W × 16`) and `launcher.rom` fills `W × (H - 16)`.


* **E-Ink Refresh Discipline:**
* Each ROM updates only dirty bounding boxes via `.Screen/auto` / host dirty-rect tracking so the e-ink driver triggers fast partial refreshes (`~150 ms`).
* A full clean refresh is forced on `lock.rom` entry, on unlock, and automatically after a host-configurable number of partial refreshes (default: `32`) to clear ghosting. The cadence is platform detail — governed by the panel driver (e.g. the T-Deck Max `GDEQ031T10` controller) and adjustable from `power.rom` (`system-apps.md` §4); specs never hardcode it.



### 1.3 Normalized Hardware Input Contract (HAL)

To ensure identical navigation across the LilyGO T-Deck Max (4-row QWERTY keyboard + capacitive touch + 3 softkeys, **no trackball**) and Web/Desktop hosts, the host HAL normalizes platform inputs before delivering events to Varvara `Controller` (`0x80`) and `Mouse` (`0x90`):

| Physical Input (T-Deck Max) | Physical Input (PWA / Desktop) | Varvara Event Delivered | Target VM & Action |
| --- | --- | --- | --- |
| `Alt + H / J / K / L` | `ArrowLeft/Down/Up/Right` or `Alt+HJKL` | `Controller/button` bits `0x40 / 0x20 / 0x10 / 0x80` (suppressing printable ASCII key) | Active VM directional navigation |
| `Esc` (tap) | `Esc` | Delivered verbatim to the focused VM (`Controller/key` `0x1b`) | Back / cancel inside the ROM (HIG §5.2); never host-intercepted |
| `Softkey 1–3` (tap) | Browser touch softkey strip | Host intercept → delivers `Controller/key` `#f1`–`#f3` to the focused VM | Positional menu-bar action (HIG §5.3, §7) |
| `Softkey 1` (hold), or `Alt+Esc` (PWA/desktop) | `Alt+Esc`, or Browser Back gesture | Host intercept → flushes pending spool/`kv` writes, loads `sys/roms/launcher.rom` into VM #2 | Return to Launcher |
| `Softkey 2` (hold) or `Alt + Space` | `Alt + Space` | Host intercept → shows/hides the `status.rom` strip and toggles keyboard focus between VM #2 and VM #1 | Toggle system chrome (HIG §5.2) |
| `Softkey 3` (hold) | `Ctrl + Alt + L` | Host intercept → wipes Factotum PSRAM keys & loads `sys/roms/lock.rom` | Immediate warm lock & sleep card |
| Printable `0x20..0x7e`, `Enter` (`0x0d`), `Backspace` (`0x08`) | Standard keyboard keys | `Controller/key` (`0x83`) | Focused VM |
| `Volume Up / Down` (rocker, where fitted) | `PageUp` / `PageDown` keys | `Controller/key` `#0e` / `#0f` (Volvelle-assigned, HIG §5.1) | Pagination in the focused VM (`app.md` §4.4) |
| Capacitive touch down/move/up | Pointer / Mouse | `Mouse/x`, `Mouse/y`, `Mouse/state` (`0x92..0x96`) | Routed to VM #1 if `y < 16` (or overlay open), else VM #2 (`y - 16`) |

### 1.4 Console Transport Fulfillment (Volvelle Host Extension, `100K`)

The ROM-side contract is the Console transport request (`app.md` §7.3): spool-first networking, with a direct Console byte stream reserved for latency-sensitive app classes. Varvara itself has no network device; Volvelle-controlled VMs — the T-Deck firmware VM, the WASM/PWA runtime, and the native hosts (`volvelle-host`, `libvolvelle_host.so`) — fulfill the request in-process instead of spawning a child:

* **No shell in the path.** Hosts parse the request grammar themselves and treat the first word as an allowlisted transport verb (`nc <host> <port>` byte-stream; device-attachment verbs per platform). A malformed or unallowlisted request fails the exec with status `0xff 0xff` — a ROM-supplied string is never passed to any shell.
* **Constant ROM-visible semantics** across backends: the request grammar, mode semantics (`#03` streaming, `#08` close-only — close MUST NOT reconnect), the status bytes (`0x15` live/dead, `0x16` code), and 8-bit-clean byte-stream fidelity. Receive is non-blocking and delivered vector-per-byte; hosts MAY batch internally (collect bytes, fire the vector once per byte in a single host→VM crossing) to amortize crossing cost.
* **Transport resolution per platform:** browser/WASM — a binary WebSocket to the resolved endpoint (plain-TCP far ends need a ws↔tcp proxy in the path); native desktop — BSD sockets, device verbs through the platform transport owner; T-Deck firmware — the serial and radio drivers the firmware already owns, subject to radio power policy.
* **Optional per host.** Hosts without the extension deliver a plain stdio console; ROMs degrade to spool/standalone (`app.md` §7.3) and MUST NOT depend on the extension for correctness.

---

## 2. Shared `sys/` Virtual Filesystem Contract

The three built-in ROMs perform no direct hardware I/O. All telemetry, network state, spool counts, widgets, and authentication flow through flat UTF-8 `key:value` virtual files under `sys/`, the system tree each ROM reads relative to its own working directory (§1). The context engine's synthesized files (`sys/context/`, `context.md`) follow the same contract — host-materialized, Dacar-gated per ROM.

### 2.1 `sys/net/state` (Read-Only)

Reports the active upstream IP/cellular/Wi-Fi bearer for display in `status.rom`:

```text
bearer:cell
label:Spark NZ
tech:4G
signal:3
online:1

```

* `bearer`: `cell` | `wifi` | `eth` | `none`
* `label`: Carrier operator name (e.g., `Spark NZ`), Wi-Fi SSID (e.g., `Starlink`), or `OFF-GRID` when `bearer:none`. Maximum 16 UTF-8 bytes.
* `tech`: `4G` | `5G` | `LTE` | `WiFi` | `LoRa` | `none`
* `signal`: Integer `0..4`
* `online`: `1` (IP route available) or `0`

### 2.2 `sys/radio/state`, `sys/radio/ctl` & `sys/rns/state`

* `sys/radio/state` (read-only): the airplane master plus one line per radio and mesh telemetry:
```text
airplane:off
wifi:on
bt:off
lora:active
cell:stby
peers:4
rssi:-91

```
`airplane`: `on | off` — the master switch: while `on`, every radio reads `off` here regardless of stored values, and no duty cycle, sync window, or per-radio control may power a radio; exiting airplane restores the stored per-radio values. `lora`: `on | rxonly | active | off`; `cell`: `on | stby | off`; `wifi` / `bt`: `on | off`. `peers` and `rssi` report LoRa/RNS mesh telemetry for the status strip (`HIG §6.1`).

* `sys/radio/ctl` (write-only): accepts `airplane=on|off` plus per-radio `key=value` lines (`wifi=on`, `bt=off`, `lora=active`, `cell=on`); writes arriving while airplane is on are accepted and stored but take effect only after airplane exits. The bare LoRa shorthand (`active`, `rxonly`, `off`) remains valid for the single-radio quick-toggle path.

* `sys/rns/state` (read-only): the local RNS node's effective view — written by the host from `sys/config/rns.conf` (`system-apps.md` §3.1):
```text
identity:3b7a1c9d0e2f4a6b8c0d2e4f6a8b0c2d
announce:stamping
announce_eta:412
ifaces:3
iface=auto type=AutoInterface state=up peers=2
iface=rnode1 type=RNode state=up bitrate=13629
iface=boat type=TCPClient state=down

```
`state`: `up | down | radio-down | absent` — `radio-down` means the interface's transport radio is currently powered off (`sys/radio/ctl`).
* **Announce stamping (`announce` / `announce_eta`):** RNS 1.6.2 proof-of-reach stamps are enforced on the wire: an announce carries a proof-of-work stamp the receiving transport verifies, so the node's destination cannot announce until a stamp of the required cost has been mined — **independent of radio state**. `announce`: `ready | stamping`; while `stamping`, `announce_eta` estimates seconds to a mined stamp (absent or `0` when `ready`). Interfaces may all read `up` while the node is still undiscoverable: `stamping` is a cryptographic ledger, not a connectivity fault, and must never be rendered as an error (HIG §7.9). Mining is bounded work on the host stack (µRNS budgets it off the main loop) and typically completes in minutes on the Max — worst case ~10 minutes on a fresh flash, because mined stamps persist across restarts and are revalidated on load; only a changed stamp cost or invalidated store re-triggers the full wait. After firmware update the host should keep the previous stamp store where the destination material is unchanged, so the post-flash stamping window stays the exception, not the routine.

### 2.3 `sys/rrcp/spool/stat` & `sys/rrcp/spool/ctl`

* `sys/rrcp/spool/stat` (read-only) — grade letters are the RRCP standard priority grades (`0` flash, `A` priority, `G` normal, `W` bulk, [RRCP](https://github.com/bergie/rrcp) `SPEC.md` §2.2):
```text
queued:4
urgent:1
active:0
summary:A:2 G:0 W:1

```
`queued` totals pending jobs, `urgent` counts flash-grade (`0`) jobs — the inverted-pill trigger, §3.1 — `active` counts transfers in flight, and `summary` gives pending counts per grade letter.


* `sys/rrcp/spool/ctl` (write-only): Accepts `flush` (triggers immediate spool drain over available bearers).

### 2.4 `sys/power/stat` (Read-Only)

```text
pct:84
mv:4010
state:discharging

```

* `state`: `discharging` | `charging` | `full` | `ac`

### 2.5 `sys/clock/now` & `sys/clock/ctl`

* `sys/clock/now` (read-only):
```text
iso:2026-11-29T09:40:00+13:00
utc:2026-11-28T20:40:00Z
epoch:1795898400
date:2026-11-29
time:09:40
watch:FORENOON

```


* `sys/clock/ctl` (write-only):
* `+60`: Arm next minute-boundary wakeup (`:00` seconds) while device is unlocked.
* `+3600`: Arm next top-of-hour wakeup (`:00` minutes) while device is in deep sleep (`lock.rom`).
* `quiet:2200-0600`: Suppress non-urgent sleep-screen clock refreshes during quiet hours.



### 2.6 `sys/widget/epoch` & `sys/app/<slug>/`

* `sys/widget/epoch` (read-only): Monotonically increasing ASCII integer incremented atomically by the host whenever any `sys/app/<slug>/widget.pbm` is replaced via `sys/fs/mv`.
* `sys/app/<slug>/`:
* `<slug>.rom`: Executable Uxn ROM binary (`<slug>` matches `^[a-z0-9-]{1,10}$`).
* `favorite`: Optional empty marker file; presence pins the app to the default `launcher.rom` home list.
* `widget.pbm`: Optional Netpbm binary bitmap (`P4`) rendered on the app's launcher row.



### 2.7 `sys/factotum/ctl` & `sys/ctl`

* `sys/factotum/ctl` (read/write):
* Read returns `locked` or `unlocked <principal-id>`.
* Write `unlock <passphrase>` derives the session key into PSRAM/memory and unlocks the system.
* Write `ring <d0> <d1> <d2>` is a **screen relock only**: it unlocks from the session key already resident in PSRAM (aligning the volvelle rings, `4096` combinations). When no session key is resident — after a warm lock (`lock` zeroes the keys) or deep sleep — the write is refused and only the passphrase unlock is accepted.
* Write `lock` zeroes session keys and transitions the host to `lock.rom`.


* `sys/ctl` (write-only):
* `exec <path>`: Loads `<path>` into VM #2 (e.g., `exec sys/app/mail/mail.rom`); paths are relative to the system tree root. A pending `open` request in the target's working root (§2.8) is delivered at boot.
* `home`: Loads `sys/roms/launcher.rom` into VM #2.
* `sleep`: Suspends VM #1/VM #2, renders `lock.rom`, and enters low-power sleep.
* A halt carries the `System/state` byte as the ROM's **exit code**: GUI hosts restart a halted ROM (single-ROM modes), while console-driven sessions (e.g. a `$VISUAL`-style front-end launched by an external tool) surface the byte as the process exit code — nonzero = failure.

### 2.8 `sys/plumb` & the `open` Request (Deep Links)

ROMs hand content off to other ROMs by writing a plumb message to `sys/plumb` (HIG §5.3); hosts open a ROM straight to a piece of content by writing an **open request** into the target's working root and exec-ing (or waking) it. Both use the same shape — flat UTF-8 `key: value` lines, optional blank line, optional free-form body, no terminator:

```text
to: edit
path: notes/todo.md
cursor: 1037
```

* **`sys/plumb` (ROM-write-only, host-consumed):** `to:` carries the destination slug (`edit`) or a scheme; remaining keys and the body are free-form. The host resolves the destination — slug match always accepted, scheme match via the host's routing table (`comms.md` §6.1; ROM-declared `Plumb:` hints are a proposal, [proposals.md](proposals.md) P2) — then writes the message (minus `to:`) as the target's `open` file and execs it into VM #2, or wakes it if already foreground. An unresolvable destination is dropped with a host-side log line, never surfaced as an error to the plumbing ROM (a content-kind `Open As …` fallback is proposed, [proposals.md](proposals.md) P7).
* **`open` (host-write-only, in each ROM's working root):** common keys are `path` (relative to the target ROM's working root), `cursor` (byte offset, or `end` for the append position), `line` / `col`, `page` (`N` for paginated views, `app.md` §4.4), and `mode` (target-defined context hint — a reader's context mode, an editor's temp session); ROMs declare additional keys in their README and ignore unknown keys. Hosts write `open` atomically (staging file + `sys/fs/mv`) so ROMs never see a partial request. The ROM consumes it at reset — read, apply, delete — and on every wake delivered by the file-change extension (§3.3) for already-running targets; hosts without the wake support boot-time open only. An explicit open overrides state restoration (`app.md` §7.4) for the opened content; consuming deletes the file, so the next boot restores normally.
* **Platform entry points:** `volvelle://<slug>/open?<key>=<value>` URIs (percent-encoded) route through the same contract — Android pinned shortcuts and the Flatpak URI handler translate query parameters into the target's `open` file. **argv is the bare-Varvara entry point:** stock emulators deliver command-line arguments via Console type `0x2`, so `uxnemu edit.rom notes/todo.md +1037` is a deep link with no Volvelle host at all; the positional grammar (`path`, `+<N>`, `+<L>:<C>`, `p<N>`, `key=value`) is defined in `app.md` §7.6. The M1 web host's `launch` file remains the interim app-switch contract until the system-tree host lands.

### 2.9 `sys/fs/mv` — atomic rename control file

* **`sys/fs/mv` (write-only):** the platform's atomic-rename primitive. A producer (ROM or graph) that cannot rename through the File device writes `src<TAB>dst` — both paths relative to the writer's mounted root(s) — to `sys/fs/mv`; the host validates that they stay inside the writer's roots, renames atomically, and (for `sys/app/<slug>/widget.pbm`) bumps `sys/widget/epoch`. Hosts use the same primitive internally for every synthetic-file update (`sys/` state files, `open` requests, `notify/new/` delivery), so readers never observe a partial file. Staged siblings follow the `.tmp` convention (`widget.pbm.tmp`).

---

## 3. `status.rom` — Pinned System Telemetry & Quick-Management Bar

### 3.1 Geometry & Visual Layout (`W × 16`)

`status.rom` occupies `y: 0..15` using the `atkinson-mono-8x16` atlas (`fonts/atkinson-mono-8x16.tal`, 8×16 glyph cells, 40 columns at `W = 320`). The strip is resident and shown by default; `Alt+Space` / `Softkey 2` (hold) toggles it (HIG §5.2). No home button is rendered; `Softkey 1` (hold), or `Alt+Esc` on web hosts, returns to `launcher.rom`. Zones are fixed columns per HIG §6.1.

```text
0123456789012345678901234567890123456789
09:42   L+W   u2 d1   mail        84%

```

* Zone semantics (column ranges, tokens, and graphic equivalents) are canonical in **HIG §6.1**; this section records only the launcher-specific deltas:
* **NET extension:** on Large-tier viewports (`W >= 480`) the zone may extend with the bearer label: `L+W Spark NZ` (source files: `sys/radio/state` and `sys/net/state`).
* **SPL extension:** an `urgent > 0` backlog renders as an inverted white-on-black pill (`48×16` px).
* **BAT extension:** `<pct>+` when charging.
* **Graphic-first rendering (HIG §2.3, §6.1):** zones render as glyphs wherever a graphic carries the state faster than words — the radio set (Wi-Fi arcs, Bluetooth rune, LoRa wave, cellular bars, airplane), a mesh dot with peer count for RNS, spool arrows, and the segmented battery pill. The mesh dot renders hollow with a sweeping arc while `announce:stamping` (`sys/rns/state`) — the radios are up but the node cannot yet announce, so a filled dot would promise reachability the stack cannot honor. The text tokens are the defined minimum footprint; glyphs come from the shared pictograph atlas.
* **M1 web host:** the strip reads a consolidated host-written `status.txt` (one `key:value` line per zone) instead of the individual `sys/` files; the zone layout is identical (see `apps/status/status.tal`).



### 3.2 User Management Dispatch & Quick-Toggle Overlay

`status.rom` keeps resident memory minimal by dispatching management tasks to the platform system apps (`system-apps.md`: `net`, `power`, `spool`) or a transient 1-row action strip:

1. **Direct Zone Tap / Keyboard Activation:**
* **NET (`L+W`):** Opens the transient `W × 24` quick strip at `y: 16..39` (the SPL strip pattern, temporarily clipping the top 24px of VM #2): one glyph toggle per radio — Wi-Fi, Bluetooth, LoRa, Cellular — reading live state from `sys/radio/state` and writing `sys/radio/ctl` directly, plus a `[NET…]` entry that writes `exec sys/app/net/net.rom` for full management (bearer priority, credentials, RNS interface configuration — `system-apps.md` §3).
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
* `Left`/`Right` (`Alt+H`/`Alt+L`) cycles focus across NET → SPL → CTX → BAT.
* `Enter` activates the focused zone; `Esc` or `Alt+Space` dismisses focus back to VM #2.



### 3.3 Wake & Refresh Policy

* On boot/unlock, reads all four `sys/*/state` files, renders the full `W × 16` strip, and writes `+60` to `sys/clock/ctl`.
* Wakes exclusively when `sys/clock/ctl` timer fires or a state file's mtime updates, redrawing only the modified zone's bounding rectangle.
* **File-change wake (Volvelle host extension, `100K`):** Stock Varvara has no file-change event, so mtime wake is a named Volvelle host extension: the host watches the `sys/` state files consumed by its resident ROMs (a filesystem watcher or bounded mtime poll) and wakes the owning VM when a watched file changes, delivering no ROM-visible device state — the ROM simply re-reads the file on its next poll. Hosts that do not implement the extension fall back to timer wake only, and ROMs MUST NOT depend on the extension for correctness (they re-check state files on every wake regardless of cause).

---

## 4. `launcher.rom` — Niagara-Style Launcher & Netpbm Widget Host

### 4.1 Geometry & Screen Layout (`W × (H - 16)`)

On `320×240` hardware, `launcher.rom` renders in the `320×224` pane below `status.rom`:

```text
+--------------------------------------+
| > re_                              A | <- Row 0 (y: 0..19): Filter bar
| ---------------------------------- C |    (visible when filter non-empty)
| [>] reader     [ widget.pbm 160x16 ] F | <- App Row 1 (selected)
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
* Each valid app directory `sys/app/<slug>/` MUST contain `<slug>.rom`, where `<slug>` is a single lowercase English domain noun matching `^[a-z0-9-]{1,10}$` (HIG §1.1; names describe the function — `calculator`, `edit`, `files`, `keys`, `logbook`, `mail`, `notes`, `reader`, `spool`, `weather`; distinct initial letters are a nice-to-have, never a goal).
* App arrival is out of band by design — ROMs are ordinary files (RRCP spools, `sys/roms/`, portal "Install to Volvelle" actions) and the launcher merely indexes what is present; any future app-browsing/installing ROM is a convenience layer, never a gate (HIG §1, `factotum-like.md` §1).
* **Default View (Empty Filter Buffer):** Displays apps containing `sys/app/<slug>/favorite`, sorted alphabetically (or by `sys/config/launcher.txt` order if present). Selection index defaults to `0`.

#### 4.2.1 M1 Web-Host Contract (Interim)

Until the system-tree host ships, the web platform implements a reduced launcher contract (see `apps/launcher/launcher.tal`): the shell writes `apps.txt` (one app id per line) and `apps.meta` (`id TAB display name TAB flags`, extracted from each ROM's metadata — ROMs carrying the Volvelle platform degree `0x57` are marked first-class) into the launcher ROM's working directory; `Enter` writes the selected id to `launch`; `Esc` exits via `System/state`. The `sys/app/` discovery, `widget.pbm` rows, and alphabet wave rail activate when the system-tree host lands.
* **Filtered View (Non-Empty Filter Buffer):** Searches **all** installed `sys/app/<slug>/` entries (favorites and non-favorites) matching `strncasecmp(slug, filter_buf, filter_len) == 0`, sorted alphabetically, with selection index reset to `0`.
* **Context Suggestion Row (`sys/context/focus` present):** The default view additionally renders one suggestion row above the alphabetical list — the app ranked top in `sys/context/focus` for the current time bucket and posture (`context.md` §8) — marked with a hint glyph and launched by `Enter` like any row. A suggestion is a hint, never a reorder: it occupies its own row, the alphabetical list and its cursor stay untouched, `Down` moves into the list proper, and `Esc` on the suggestion row dismisses it for the session. Absent, empty, or ungranted context leaves the default view unchanged; the M1 web-host contract (§4.2.1) omits the row.

### 4.3 Type-to-Filter & Navigation Behavior

* **Prefix Type-to-Filter:**
* Typing `[a-z0-9-]` appends to `filter_buf` (max 16 bytes), immediately narrows the visible list, highlights match `#0`, and renders the filter prompt `> <filter_buf>_` at the top of the pane.
* `Backspace` pops the last character from `filter_buf` (or resets selection to `0` if `filter_buf` is already empty).
* `Esc` clears `filter_buf` completely, returning to the pinned favorites list.
* `Enter` launches the highlighted app by writing `exec sys/app/<slug>/<slug>.rom` to `sys/ctl`.
* **Zero-Match Plumb Fallback:** If `filter_buf` matches zero apps, `launcher.rom` displays `[no match — Enter to plumb]` and pressing `Enter` writes `filter_buf` directly to `sys/plumb`.


* **Directional Navigation:**
* `Up` / `Down` (`Alt+K` / `Alt+J` on T-Deck Max) moves the row cursor up/down, scrolling the viewport window (`8` visible rows of `24px` height on `320×224`).
* `Right` (`Alt+L`) focuses the selected row's widget (if interactive) or expands a role folder (`sys/app/<slug>/group.txt`).


* **Touch & Alphabet Wave Rail (`x >= W - 16`):**
* Tapping a row selects it; tapping an already-selected row launches `<slug>.rom`.
* Touching or dragging vertically along the rightmost `16px` column activates the **Niagara Alphabet Wave**: `launcher.rom` maps `y` to the sorted set of unique first letters among installed apps, draws a floating `24×24` 1-bit letter badge (`[ M ]`) beside the thumb, and jumps the list to the first app starting with that letter. Releasing touch keeps that section visible for one-tap launch.



### 4.4 Netpbm (`P4`) Inline Widget Protocol

Each app row allocates a `160×16` pixel slot on its right half (`x: 136..295` on `320px` width; `x: W - 184 .. W - 25` on wider screens) for live telemetry rendered by either the app's `.rom` or its background `.fbp` graph.

1. **File Format:** Raw binary [Netpbm](https://en.wikipedia.org/wiki/Netpbm) PBM (`P4`) at `sys/app/<slug>/widget.pbm`:
* Header: `P4\n<width> <height>\n` (ASCII decimal, `#` comment lines permitted).
* Constraints: `width <= 160` (multiple of 8), `height <= 16`.
* Payload: `ceil(width / 8) * height` bytes, MSB-first (`1` = foreground ink, `0` = transparent background).
* The P4 frame is a **compiled runtime artifact** (`file_formats.md` §5): its human-editable canonical source is ASCII Netpbm (`file_formats.md` §4.7), from which producers compile or stream the packed rows.


2. **Typography & Producers:**
* Producers (Uxn ROMs or FBP graph nodes) composite text using the shared 1-bit glyph atlases (`fonts/atkinson-*.tal`, half-major tile layout) or canonical `sys/fonts/*.uf1` companions alongside 1-bit primitives (sparklines, progress bars, inverted pills).
* Producers MUST write to `widget.pbm.tmp` and atomically rename via `sys/fs/mv` so `launcher.rom` never reads a half-written frame.


3. **Zero-Polling Invalidation:**
* `launcher.rom` caches the last seen integer from `sys/widget/epoch`. It re-reads `widget.pbm` files only when gaining focus or when `sys/widget/epoch` increments.



---

## 5. `lock.rom` — Persistent Lock Card, Wallpaper & Volvelle Unlock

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

* **Header (`y: 0..39`):** Blits the `24×24` 1-bit `volvelle-icn-24` emblem at `(8, 8)`, renders `VOLVELLE` in the display face (Ceva, `fonts/ceva-16x16.tal` or the `ceva.uf2`/`ceva.uf3` companions — HIG §4.1), vessel/node callsign from `sys/config/identity.txt` (c_lang spelling — Ceva is ASCII-only, so a vessel named `lille ø` renders as `LILLE OE` here), and `date` + `watch` from `sys/clock/now`.
* **Center Dial & Identity (`y: 44..163`):** Displays the node's public Reticulum destination hash and MMSI/owner contact line so a found device is identifiable even with a depleted battery.
* **Spool & Bulletin Strip (`y: 168..207`):** Displays `summary` from `sys/rrcp/spool/stat` and an optional single-line status note from `sys/state/last_note` (host-written, read-only: the newest notification title, `notifications.md` §3, or an app-set bulletin such as anchor watch status).
* **Context Broadsheet (`sys/context` present):** The host synthesizes a Dacar-redacted context projection at lock time, while the session is still warm (`context.md` §4.1), and `lock.rom` renders it into the card: route horizon — current → destination grid, `DTG`/`ETA`, passage phase (`MAKING WAY — LANDFALL ~14:20`) — a barometric pressure sparkline, and priority spool headers. The projection contains exactly what the panel renders — it is on-screen pre-authentication by design, so encrypting it would protect nothing the panel does not already show — and is regenerated at every lock. The broadsheet answers the next likely question on the sleeping frame (HIG §1.3): when it already holds the answer, the device is never woken to ask it.
* **Unlock Prompt (`y: 212..239`):** Minimal passphrase input mask (`****`) or ring alignment indicator.

### 5.2 Two-Mode Factotum Unlock

1. **Keyboard Passphrase Mode (T-Deck Max / Desktop):**
* Typing characters buffers the passphrase in zero-page memory (echoing `*` per glyph).
* Pressing `Enter` writes `unlock <passphrase>` to `sys/factotum/ctl`, immediately zeroes the Uxn zero-page buffer, and checks the response:
* On `unlocked`: Host restores `status.rom` (VM #1) and `launcher.rom` (VM #2) with a clean full refresh.
* On `denied`: Flashes an inverted error bar (`[invalid key]`) and increments the failed-attempt counter.




2. **Concentric Volvelle Ring Mode (Touch / PWA) — screen relock only:**
* Touching or dragging the center E6B / notched-C graphic rotates three concentric detents (`16` positions each, `4,096` combinations).
* Aligning the detents and tapping the center grommet writes `ring <d0> <d1> <d2>` to `sys/factotum/ctl`, which re-locks/unlocks the screen using the session key already resident in PSRAM — no on-screen QWERTY keyboard needed.
* The ring never derives keys: with no session key resident (warm lock, deep sleep), the host refuses the write and only the passphrase path of §5.2.1 unlocks. The `4,096` combinations are therefore a convenience, never the root of trust.

3. **Context Spokes (touch hosts, `sys/context` present):** The top context-ranked actions from the lock projection render as radial spokes around the dial; aligning the rings to a spoke and tapping the grommet unlocks and then writes that action to `sys/plumb` (open the ranked ROM, open the priority spool item) — one motion from sleeping e-ink to the answer. Spokes carry only actions that need no further credentials, and the passphrase path remains the root of trust.



### 5.3 Deep-Sleep Refresh Cadence

* **Entry:** Runs once on lock/sleep transition with a full e-ink refresh, then arms `sys/clock/ctl` with `+3600` (top-of-hour) and enters deep sleep.
* **Scheduled Sleep Wakeups:** At each top-of-hour RTC/ULP wake (outside `quiet:2200-0600`), updates only the header `watch` / `date` and `sys/rrcp/spool/stat` lines via partial refresh and returns immediately to deep sleep.
* **Radio Piggyback:** If the LoRa/Wi-Fi radio wakes for a scheduled RRCP sync or receives an urgent LXMF bundle, `lock.rom` refreshes the spool/bulletin strip during that same wake window so display updates add zero extra CPU wake cycles.
