# Volvelle on SolarOS

*How to run the Volvelle shell as a [SolarOS](https://github.com/nilseuropa/solar_os) native module on ESP32-S3, with background RRCP/RNS custody as a companion job.*

SolarOS is an Apache-2.0 ESP32 operating environment with a shell, resumable sessions, background jobs, and signed native-module packaging (`pkg`). Decisive for Volvelle: it already hosts a family of "foreign computer" foreground apps — the Apple II Plus, C64, Game Boy, Amiga, Mac, Tiny386, and DOOM modules are all emulator hosts living inside SolarOS as resumable native ELF apps. The Volvelle host joins that family: the entire shell — both Uxn VMs, the dual-viewport composite, the synthesized `sys/` tree, the File device, Factotum — is guest state inside one resumable GUI module, and SolarOS sees a single app named `volvelle`. The Uxn core is the vendored stock C core; the stock-tooling invariant (SD40) holds unchanged: no VM or Varvara semantics are touched, all capability is host-side through the stock devices.

| Setup | What it is | SolarOS shape |
| --- | --- | --- |
| Full Volvelle (`volvelle` app module) | Lifecycle-ABI-2 resumable GUI app carrying the whole shell: VM #1 chrome + VM #2 foreground, full-shell launch mode, working roots under `<default-volume>/volvelle/apps/<id>/` | `pkg install volvelle` → `/modules/apps/volvelle.elf`; launched by name, by `.rom` file open, or `session create volvelle display0 [args]` |
| Single-ROM mode | The same module launched with a `.rom` path argument — full-screen, restart-on-halt, no chrome (§6.1) | `volvelle /volvelle/apps/edit/edit.rom`; `Files` opener for `.rom` (manifest `file_extensions`); shell Tab completion applies |
| Background custody (`volvelle-spool` job module) | Job-ABI-1 resident ELF: the host-graph runtime (E7), RRCP store-and-forward, µRNS custody, radio claims; drains `spool/out/`, fills `spool/in/`, materializes `spool/ctl` and the `sys/` state files | `pkg install volvelle-spool` → `/modules/jobs/volvelle-spool.elf`; started by the app module at boot or `/.shell/startup` |

Both artifacts build from this repository's vendored core (`vendor/`: stock Uxn core, MicroFlo `modernize`, microReticulum, monocypher, RRCP, dacar); ROMs arrive pre-assembled — stock-tooling assembly happens upstream of the device.

## The two-module split: foreground shell + background custody

The defining platform decision. A suspended SolarOS foreground module has zero CPU: `suspend` blocks the module worker until resume, and the cooperative contract (no hidden tasks, memory-policy admission) forbids running background work behind SolarOS's back. RRCP custody and RNS transport must continue while the shell is suspended or locked (§7.2, SD39: host-owned-key operations continue — that is what makes store-and-forward real, §4). SolarOS's answer is the native job: jobs continue across session switches, tick on their own interval with a deadline, get their own service tables, and their ELF stays resident until stopped.

| Concern | `volvelle` (app) | `volvelle-spool` (job) |
| --- | --- | --- |
| VMs, File device, `sys/` control files, Factotum VFS, E1 transports | yes | no |
| Host-graph runtime (E7), RRCP drain, µRNS custody, radio claims | no | yes |
| Keyring, RNS identity, stamp store | reads (Factotum VFS) | owns (keystore root) |
| Runs while | its session is foreground | always (until stopped/reboot) |

* **The interface between them is the filesystem — no IPC.** The foreground module writes `spool/out/<route>/<seq>.msg` jobs and consumes `spool/in/`; the job drains, validates, forwards, stages deliveries, and maintains the `.seq` counters; shared state files (`spool/ctl`, `sys/rns/state`, `sys/radio/state`, `sys/power/stat`, `notify/new/`) are the read-only view both sides render from. The single-writer rules (§2.4) apply across the two modules exactly as they apply across processes on any host; SolarOS's `queue` service exists if direct signaling is ever needed, but is not part of the DEFAULT.
* **Custody is not LoRa-only, and never holds standing links.** The job syncs over both bearers: mesh radio (RNode framing over its exclusive radio claim) and TCP (LXMF propagation and transport nodes, RRCP over Wi-Fi) — propagation-node fetching must run on the identity holder (§5, comms), which is the job. TCP is also the fallback when a build grants no radio: custody degrades to Wi-Fi-only, never to nothing. Custody dials **on a schedule and drops the link** — store-and-forward has no immediacy (§4), so the job holds no standing propagation connections; this keeps the shared TCP endpoint budget for the app's interactive E1 dials (whether SolarOS's endpoint limit is per-execution or firmware-global is verified at bring-up — see the admission experiment) and doubles as the power lever.
* **Custody windows follow power.** The job maps its tick cadence to `sys/power/stat` and the quiet hours of `sys/clock/ctl` (`quiet:`): charging/AC → continuous drain; discharging → scheduled drain windows and radio duty cycles (§7.1), urgent grade-0 handling excepted. Recorded platform limitation: SolarOS wakes from deep sleep on KEY, armed RTC, or RESET only — **no radio wake source** — so a grade-0 arrival surfaces at the next wake, never wakes the device (§7.1's radio-event wake source is absent here). Deep sleep ends the job; `/.shell/startup` restarts custody at boot, before the shell app relaunches.
* **Device-level attention.** Arrivals do not wake the suspended shell, but the job can surface them device-wide through SolarOS's `inbox` service (`publish`), gated by the Volvelle global alert mode and rate limits (§8.1). Publishes carry **metadata only** — unread count and source/route alias, never titles or bodies: the SolarOS inbox is a foreign store outside Volvelle's provenance and Dacar gating, so no notification content crosses it. The job gates further on lock class: the app records the current lock class in the host-owned store at every lock/unlock transition, and while a lock is active the job publishes only urgent-grade indicators, not per-message metadata. In-app notification surfaces still render at resume.
* **Boot-time activation.** The app module ensures the job at boot through the `jobs` service (`find`/`start`); a `job start volvelle-spool` line in `/.shell/startup` is the fallback after deep-sleep reboots. A job in `waiting` (worker-memory admission) or `failed` leaves `spool/ctl` unmaterialized — ROMs see exactly the E7 degradation vocabulary, `[ QUEUED: NO SPOOLER ]`, never a hung or faked state.
* **Radio arbitration.** The job holds the exclusive SolarOS resource claims for the LoRa radio / RNode / serial TNC; the app never touches the radio directly (E1 stays TCP-only on this platform; device-attachment verbs are not allowlisted here, §1.4). Transport ownership (E8) degrades as designed: one firmware process, so no election — within it, the job owns the mesh bearers and the app owns interactive TCP streams, disjoint by SolarOS's exclusive-claim model.
* **Identity (§5).** One identity per install, owned by the Volvelle keystore in the host-owned store; the job's µRNS loads it. SolarOS's own `reticulum` job carries a *different* node identity (its Credentials record) and its own LXMF store: the two MUST NOT run concurrently over the same radio — SolarOS's exclusive claims make the conflict an explicit resource-ownership error, never a silent split identity. DEFAULT: when installed, `volvelle-spool` owns the radio; running SolarOS's `reticulum` job is a user choice that stops it (or vice versa).
* **Why not ride SolarOS's messaging instead:** Volvelle's normative grammars — the spool message format (`utility.md` §7.6), RRCP envelopes, the `sys/` tree, Factotum identity ownership, provenance (§2.7) — are the conformance surface; SolarOS's messaging store and identity are foreign formats. Mirroring LXMF into SolarOS's chat/inbox surfaces through an adapter graph component is an optional bridge, never the substrate.

## Process model and lifecycle

SolarOS sessions are single-instance per app across the device, resumable, and switched with `Alt+Tab` / `session fg`. Guest state — both VMs included — survives suspend/switch inside the module, exactly as emulator guest state does.

* **Suspend/resume.** On `suspend_requested` the module flushes pending File writes (§2.6), closes live E1 transports (ROMs observe `0x15` → `0x00`), parks audio, and calls `suspend`. On resume it re-reads the watched `sys/` state files, delivers any pending `open` file (§6.3 — resume is a wake), clears held Controller state, and submits a full frame. A module that ignores suspend is restarted by SolarOS after five seconds — the §1.7 suspend duty is enforced by the platform.
* **Screen lock vs deep sleep (SD25).** `sys/ctl sleep` is module-internal: `lock.rom` replaces both viewports, session keys stay resident. SolarOS deep sleep starts a fresh boot on wake — vault-class semantics hold automatically (RAM, and with it the session keys, are gone); the module requests power transitions only through SolarOS's power service. The 24 h screen-lock residency bound is module policy.
* **Recorded deviation — coalesced wakes.** A suspended session executes nothing, so `sys/clock/ctl` minute arming, the E2 file-change wake, and the §7.2 lock-card minute refreshes deliver only at resume, user input, or module tick while foreground. The job keeps the underlying state files (`spool/ctl` counts, `notify/new/`, `sys/rns/state`) fresh throughout, so what a wake renders is current — the update latency, not the content, degrades. ROMs MUST NOT depend on E2 regardless (§7.3), so no ROM contract breaks.
* **Zero idle (§1.6).** VMs execute on boot, device events, the module's `tick_interval_ms`, and SolarOS event delivery; the module uses `cooperate()` at CPU-work checkpoints and never busy-polls. On e-ink boards only changed regions reach the panel — SolarOS's presenter owns refresh modes and waveforms (SA1: platform configuration, not spec constants).

## Device mapping

| Varvara device | SolarOS facility |
| --- | --- |
| `Screen` 0x20 | `video_open` with the module-derived RGB565 palette (exact Varvara rendering, DEFAULT), `video_open_index2` where the §8.3 theme ladder resolves to SolarOS's own display theme shades, `video_open_mono1` on true 1-bit panels (palette mapped onto the panel's two states — host-owned display mapping, §1.2). `video_acquire`/`video_exchange` zero-copy submission; `video_dimensions` → tier selection (§1.2) and the E3 fixed-screen pre-size (ROM resize writes refused). |
| `Controller` 0x80 | `read_key` events: logical `SOLAR_OS_KEY_*` codes, modifier field, press/release/repeat actions — mapped per the HAL table below. Session switches and queue overflow produce `reset`; the module clears held buttons (Varvara semantics match). |
| `Mouse` 0x90 | `read_pointer` (manifest opt-in): absolute rotated-surface coordinates → `Mouse/x`/`y` with the VM #1 strip pane offset applied (`y < 16` routing, §1.3); buttons mask → `Mouse/state` bits. |
| `File` 0xa0/0xb0 | The `fs` service table (both File devices keep independent open states, device id at the seam — §2.1): `stat`/`scandir` (cursor batches, never split mid-entry) → the `stat4\tname[/]\n` listing (§2.1, SD2/SD16 fills rendered module-side), `mkdir` parents (`mkdir -p`), `remove` (file or empty directory — canonical `unlink`, SD19, exact match), `rename` (native — `sys/fs/mv` maps directly, SD30), `write` with native append flag, `truncate`, `write_at`/`read_at` (64 KiB I/O bound; the File device is chunked by design), `sync` (per-write sync satisfies the SD12 bound outright — no A26 overlay needed), staged multi-item `replace` for §2.3 atomic swaps. The seam gives raw filesystem; Volvelle's host layer adds the resolved-path sandbox, per-ROM working roots, dotfile visibility, access modes, and per-ROM control-file instances (§2.1–§2.3). |
| `Console` 0x10 | `Console/write` → the host table's UTF-8 shell output (diagnostics-grade on display sessions). argv: launch arguments framed per `app.md` §7.6 and delivered as the canonical Console stream (types `0x2`/`0x3`/`0x4`, SD18). E1 transport fulfillment in-module over `stream.tcp` — see below. |
| `Datetime` 0xc0 | `calendar_read` / `rtc_read`; guests never set the host clock (SolarOS's own rule — clock honesty §2.3). `source:device` when SolarOS carries time, `source:none` honestly otherwise; mesh time only if the job's µRNS adopts it (§5). |
| `System` 0x00 | Palette writes → RGB565 for the next frame, re-opening video only when the palette bytes actually changed (diff before re-open); on e-ink the platform's event-driven frame cadence (§1.6) bounds how often a palette-changing ROM can cost a refresh. `System/state` → `set_exit_code` + halt semantics in-module: full shell → launcher, single-ROM → restart (§1.7). |
| `Audio` 0x30 | DEFAULT omitted on constrained boards (hosts MAY, §1.1); if built: `audio_open`/`audio_write` PCM16. |

* **E1 transport over `stream.tcp`.** An allowlisted `nc <host> <port>` request (§1.4) maps to `stream.tcp` `connect(name, host, port)` — DNS resolves at configuration time, inside the module's bounded connect window (SD29); the module opens the named endpoint and polls reads/writes with zero timeouts between VM events. The ROM-visible contract is the SD32 asynchronous dial: `exec` returns immediately, `0x15` = `0x02` connecting, link-event wakes fire from the module's tick on every state change; unresolvable → `0x01`, refused/unreachable → `0x02`, window exceeded → `0x03`. One live stream per VM is enforced in-module; destination policy (SD33) applies per provenance.
* **Path bound.** SolarOS filesystem paths resolve to at most 160 bytes (`SOLAR_OS_NATIVE_FS_PATH_MAX`) against Volvelle's 256-byte `MAX_NAME`; with the short data root this rarely binds, but a ROM-visible name whose resolved path exceeds it fails as missing-path behavior (`success = 0`) — honest, §2.1, recorded like SA5.
* **Atomicity.** Native `rename` gives `sys/fs/mv` its same-volume atomic swap; cross-volume staging follows the copy-rename-unlink shape on the destination volume (SD30). Where a multi-file swap is needed (`spool/in/` staging + `.seq` bump), the `fs` `replace` primitive stages up to 32 items and swaps them as a group; readers never observe partial content (§2.3).
* **Read-session pinning (SD36).** The `fs` table has no stream primitive — every chunk is an open/read/close — and no inode handle, so the module emulates SD36's pin: each read session caches the resolved path plus a stat identity (`size` + `modified_seconds` captured at open) and re-verifies per chunk, serving chunks from a module-side read-ahead buffer for the small-file case. A file replaced *without* size/mtime movement is the one case this can miss — recorded as a platform deviation narrower than SD36's guarantee, exercised by the corpus's race tests.
* **Change detection (E2 option).** The `fs` `revision()` counter makes cheap file-change wake detection possible: a module tick polls the revision and re-reads watched `sys/` state files only when it moves — a bounded-mtime-poll E2 (§7.3) at near-zero cost, still fully optional.

## HAL: SolarOS input → Varvara events

SolarOS delivers logical key bytes with a modifier field and press/release/repeat actions; board controls (five-way trackball, board buttons) arrive as the same logical codes. The module maps them so the same ROM navigates identically here and on every other platform (§1.3):

| SolarOS event | Delivered Varvara event |
| --- | --- |
| Printable ASCII, `KEY_ENTER` (`'\n'`), Backspace/Delete/Home/End | `Controller/key`, verbatim |
| `KEY_UP/DOWN/LEFT/RIGHT` | `Controller/button` bits §1.3 assigns to `Alt+H/J/K/L` (Up/Down/Left/Right), printable ASCII suppressed |
| `KEY_PAGE_UP/DOWN` | `Controller/key` `#0e`/`#0f` (§1.3 pagination row) |
| `KEY_F1`–`F3` | `Controller/key` `#f1`–`#f3` (softkeys) |
| Modifier field (Shift/Ctrl/Alt incl. composed `KEY_CTRL_*`/`KEY_SHIFT_*` codes) | Varvara modifier bits with the decoded key |
| `KEY_APP_EXIT` | Host intercept: flush + home (full shell) / restart (single-ROM) |
| `Alt+Tab`, `Alt+Left/Right`, `Ctrl+Alt+Del`, `Ctrl+Alt+Arrow` focus moves | SolarOS session shortcuts — never delivered to the module; they remain SolarOS host intercepts |
| Pointer/touch (`read_pointer`) | `Mouse/x`, `Mouse/y`, `Mouse/state` with pane offset |

Esc is delivered verbatim (`0x1b`, never host-intercepted, §1.3). Volvelle's `Alt+Esc` / softkey-hold host intercepts are module-level chords; where a board lacks a physical key, the manifest's ROM menu (HIG §5.3) remains the reachability floor.

## Storage layout

```text
<default-volume>/volvelle/
├── apps/<slug>/<slug>.rom        installed apps: launcher discovery contract (§2.3);
│                                 <slug>.rom copied in via Files / USB / sneakernet —
│                                 install convenience §6.4, slug validated at load
├── sys/                          synthesized per-ROM views; control files RAM-served
│                                 in-module (SD20 — SA5 never engages on this platform)
└── …                             spool, stamps, context ciphertext, graph state

/flash/volvelle/host/              keyring + RNS identity + provenance grants — pinned to
                                   internal flash regardless of the default volume
```

* ROMs see the §2.5 working-directory layout rooted at their `apps/<slug>/`; `graphs/` is visible read-only, `.kv/` absent from the ROM view entirely (SD8). System chrome ROMs (`status`/`launcher`/`lock`) are embedded in the app module ELF (the Apple II bundling precedent) and synthesized at the `sys/roms/<name>.rom` tree paths — physical location is platform detail (§2.2).
* The host-owned store is split by media: **keyring, RNS identity, and provenance grants live on internal flash** (`/flash/volvelle/host/`, always present on these boards) — on SD-backed boards the default volume is the removable card, and the most likely loss of a handheld is the whole card, so identity material never rides it. Stamp store, context ciphertext, spool, and ROM data follow the default volume (capacity; stamps are re-mineable, context is ciphertext). Small host preferences (theme choice, font scale, power config backing `sys/config/`) live in SolarOS NVS; `fs` writes sync before returning, satisfying the SD12 bound outright.
* **Threat model (explicit).** SolarOS native modules share the firmware address space — an MMU-less ESP32 has no process isolation between host modules, so the keyring boundary is **ROM-visibility** (the File-device sandbox), never module privilege. The module-level trust boundary is SolarOS's signed catalog; sideloading an ELF is trusting the sideloader — the same trust decision every SolarOS native module already asks. At rest, the platform layers are: (1) ESP-IDF **flash encryption is a provisioning requirement**, not a module action — it is owned by SolarOS's build and flash flow (release mode burns eFuses permanently, a deliberate provisioning act; a module cannot enable it, and where no ABI exposes security state it is reported honestly as unknown); (2) the keyring stays **passphrase-free by design**: `factotum-like.md` §4.5 pins load-or-mint with no interactive setup, and SPEC §7.2/SD39 pins host-owned-key custody continuing while locked — the transport loads `sys/rns/identity.key` at boot — so a passphrase-gated keyring would contradict the normative layer; flash encryption is the at-rest equivalent of "a key not stored beside the data" (the eFuse key is physically not beside it). Residual exposure: without provisioned flash encryption the internal-flash keyring is plaintext to anyone holding the device and flash — recorded, matching SolarOS's own credentials-file honesty; removable-media copies of keyring material never exist by the split above.
* Sneakernet is native here: `/usb0` USB mass storage and SD-card swap are ordinary volumes; the spool job imports courier files under the RRCP sneakernet profile with the physical bearer in the xferlog (§5).

## Deep links and OS integration

* **`.rom` file opener.** The manifest declares `file_extensions` `".rom"`: opening a ROM in `Files` launches the module in single-ROM mode with the file path as argv. This is the platform file-open intent channel.
* **argv transport.** `volvelle <path> [+<N>|+<L>:<C>|p<N>|key=value...]` from any display shell, or `session create volvelle display0 <path>` from a port shell — the first-argument positional grammar of `app.md` §7.6.
* **Delivery into a retained session.** SolarOS refuses a second copy of a single-instance app and reports the session owner; a `.rom` open while the shell is retained therefore surfaces the owner to the user, and deep-link delivery into the running shell queues as the target's `open` file in the data tree, discovered at resume (§6.3 boot-or-wake delivery; resume is a wake).
* **`volvelle://` URIs and OS-level URI handlers are absent on this platform** — on-device deep links reduce to file-open, argv, and plumb. Platform entry points are platform territory (§6.3).
* **`launch` interim contract:** not used here; the module honors `sys/ctl` (§6.2).

## Package and catalog

Each module ships a `module.toml` (`schema_version = 2`) plus ELF, following the SolarOS native-module schema:

| Field | `volvelle` (app) | `volvelle-spool` (job) |
| --- | --- | --- |
| `type` / `lifecycle_abi` | `app` / `2` | `job` / `1` |
| `required_capabilities` | `psram`, `gfx` (+ `sd` where the board carries one) | `psram` |
| `required_services` | `foreground`, `fs` (File-device substrate incl. directory semantics), `application` (argv/cwd/graphics-active), `memory`, `stream`, `stream.tcp` | `memory`, `thread`, `time`, `fs`, `libc`, `stream.tcp` (TCP-side custody), `radio` (mesh bearers), optional `inbox` (device-level attention) |
| Resource declaration | GUI class, resumable flag, pointer events, worker stack/priority, PSRAM minima for two 64 KB VMs + graphs + µRNS, `tick_interval_ms`, `.rom` opener | worker stack/priority, tick interval + deadline (drain cadence) |

* Memory minima are admission checks (SolarOS policy), never reservations or spec constants; a workload that does not fit refuses at launch — honest unavailability, not degradation inside a running ROM.
* Distribution: sideload (`/modules/apps/volvelle.elf`, `/modules/jobs/volvelle-spool.elf`) or the signed catalog (`pkg install`; catalog submission is an upstream decision). Version records sit beside the ELFs; `pkg upgrade` coordination requires closing the app session and stopping the job first — the module persists ROM state on every mutation (`app.md` §7.4), so a close/reopen is safe by contract.
* License: SolarOS is Apache-2.0; the Volvelle modules are separate dynamically-loaded artifacts speaking only versioned service tables — no source aggregation — and carry their own EUPL-1.2 notices, recorded in the catalog entry's license field. The vendored set audits compatible for that claim: MIT (ArduinoJson, ArxContainer/ArxTypeTraits, DebugLog, MsgPack, microflo, uxnasm, rweather/Crypto), Apache-2.0 (microReticulum, microStore), CC0 (rrcp), and the font licenses — several of the same components already ship inside Apache-2.0 SolarOS, which is the distribution precedent.
* **Flash cost of coexistence.** A second Reticulum stack appears only when the user installs SolarOS's `reticulum` module alongside Volvelle — the DEFAULT does not; its library image loads on demand and releases when its job stops, so the cost is flash duplication, not double residency. The same arithmetic applies to the plain `uxn` module's copy of the core: flash only, coexistence gated by the radio-claim and opener-precedence rules above.

## Conformance adapter (SD31)

The process-host driver contract (`--root`, `--headless`, `--single-rom`, clean-shutdown signal) maps onto the SolarOS QEMU targets:

| SD31 driver clause | SolarOS-QEMU equivalent |
| --- | --- |
| `--root <dir>` | QEMU hostfs binding the data root (`solar_os_qemu_hostfs_protocol.h`) |
| `--headless` | `qemu_esp32s3` headless target |
| `--single-rom <path>` | `volvelle <path>` delivered over the QEMU serial console |
| Input injection channel | the QEMU input protocol (`solar_os_qemu_input_protocol.h`) |
| Assertions | hostfs file state + serial output |

ROM-facing corpus ROMs run unchanged (AgentTest is installed by the runner only — stock hosts never implement it, §1.5); host-service tests (lock lifecycle, durability bounds, control-file consumption, clipboard gating) drive the same adapter. Firmware-only behaviors (panel refresh timing) assert as configuration state, not timing (SA3).

## Relationship to the upstream `uxn` module

SolarOS carries an initial upstream PR adding a plain Varvara 79K module (`uxn` app, `uxn-module` branch): the stock uxncli/uxn2 core vendored behind a `uxn_platform.h` seam, wired to `fs` (both File devices with independent open states), `foreground`, `application` and `memory`, with host tests asserting the upstream `uxncli` oracle byte for byte. For this platform that is prior art in the exact slot Volvelle occupies, and the provenance/seam/test conventions match Volvelle's own vendor discipline (recorded upstream commit, behavior-compatible local changes, oracle-tested).

* **What it is:** a bare Varvara host (§0's floor) — shell working directory as the File root, no `sys/` tree, no spool, no Factotum, no E1, no dual viewport, no policy layer. It runs one ROM from one directory.
* **What Volvelle builds on it (or beside it):** the `volvelle` module keeps its own vendored core compiled into its ELF; whether to rebase that vendor copy on the upstream seam is a deliberate re-vendoring decision (utility.md §6.6), flagged, not assumed. What transfers regardless: the seam shape (stateful File calls carrying device id, platform-owned presentation), the service choices (`fs` over `storage`, `application` for argv/cwd), and the host-test oracle pattern.
* **HAL deltas the PR does not cover** (Volvelle's layer, unchanged): `KEY_APP_EXIT` as home/restart intercept rather than a ROM halt, pagination keys `#0e`/`#0f`, softkeys `#f1`–`#f3`, printable-ASCII suppression when button bits fire, the §1.3 host-intercept chords.
* **Coexistence:** both modules declaring `.rom` openers raises an opener-precedence question in `Files` — a SolarOS upstream detail to resolve (pick, ask, or default); recorded in Open items.

## Open items

Upstream-facing and hardware decisions — recorded here, decided by the user, never acted on unilaterally:

* **T-Deck Max board profile** — SolarOS has `t_deck_plus` (TFT sibling) but no T-Deck Max (e-ink + 4-row keyboard) profile, and Volvelle's primary target is that device. Board support is a SolarOS contribution policy question (HIL evidence required upstream). Until then the platform covers SolarOS's existing board list: e-paper (CrowPanel 4.2/5.79, Waveshare 3.97, M5Stack PaperMono, Xteink X4 Pro, reTerminal E1001/E1003/Sticky), TFT/LoRa handhelds (T-Deck Plus, T-LoRa Pager, ThinkNode M9, SenseCAP Watcher), VGA32, and QEMU.
* **`.rom` opener precedence** when both the upstream `uxn` module and `volvelle` are installed — SolarOS's opener selection rule decides whether a file open reaches the plain runner or the Volvelle shell.
* **Signed-catalog entry** for both modules — upstream submission; sideloading works without it.
* **LXMF bridge** (optional): an adapter graph component mirroring Volvelle LXMF into SolarOS chat surfaces — a convenience, explicitly not part of the conformance surface.

Bring-up verification items — implementation risks to retire with cheap experiments, in this order:

* **Service-table admission for job executions** — the `radio` and `stream.tcp` tables are public ABI, but which executions they and `fs`/`inbox` are *granted* to is runtime policy ("a table with size zero is unavailable to the current caller"). One hello-job should claim a radio, open a TCP stream, and publish to the inbox — all three custody capabilities verified before building on them — and report whether `stream.tcp`'s endpoint limit is per-execution or firmware-global (the custody schedule assumes a floor for the app's interactive dials).
* **ELF and PSRAM budgets** — the native load cap is 2 MiB into executable PSRAM; the `volvelle` module (core + µRNS + monocypher + MicroFlo + RRCP + embedded system ROMs) should land well under it, and two resident ELFs plus guest state (two 64 KB VMs, ~230 KB of frame buffers, graph state) under 1 MB PSRAM — measure, don't assume, on the smallest target (2 MB-PSRAM boards).
* **`stream.tcp` runtime semantics** — the E1 mapping (connect-window timeout classification, endpoint limits, EOF/reset distinction) is ABI-verified but not runtime-verified; exercise a round-trip on QEMU before the corpus adapter depends on it.
* **E-paper refresh fidelity** — the presenter owns refresh modes (SA1); confirm the presenter diffs submitted frames or accept full-frame submits with the power cost recorded.
