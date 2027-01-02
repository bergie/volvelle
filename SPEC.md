# Volvelle Host Specification

* **Degree:** `100K`, in flux. The Volvelle specifications and platform ship as one layer. The degree is stamped at first release (expected to be `100K`). Later dev cycles cool it integer-by-integer toward `0K`. Until the stamp, this document changes in place. After the stamp, its contract is immutable, and breaking changes drop the degree ([Kelvin versioning](https://wiki.xxiivv.com/site/kelvin_versioning.html)).
* **Status:** Working specification. This document consolidates the normative host contract. It formerly spread across `docs/utility.md` §7, `docs/launcher.md` §1-§2, and `docs/app.md` §7. `proposals.md` P13 named the artifact `host.md`. The shipped name is `SPEC.md`.
* **License:** CC0 1.0 Universal (Public Domain)
* **Audience:** Implementers of Volvelle hosts. This document tells how a Volvelle host must **work**, never how it is made. Implementation choices belong to the `platform_*.md` documents and the reference implementations under `platform/`. These choices include the FBP runtime, the renderer, the storage backend, and the packaging. Where a pin here was informed by a reference implementation, §12 records the decision. Together with the Varvara specification, the normative documents listed in §11, and the conformance corpus (§10), this file is sufficient to build a conforming host.

## 0. Scope and conformance

A **Volvelle host** is a runtime that can boot a Uxn/Varvara ROM and provide, alongside the stock devices, the Volvelle contracts this document defines. A host that implements only the stock Varvara devices and a plain working directory is a **bare Varvara host**. This bare host is the floor every Volvelle host must degrade toward, and the baseline ROMs MUST remain fully usable on it. A bare Varvara host is not a conforming Volvelle host. It is the substrate beneath one.

Conformance is behavioral, not structural, and every clause belongs to one of three obligation classes:

* **Required core.** A conforming Volvelle host MUST implement §1 (the VM contract) and §2 (the storage contract) completely, **except the clauses marked as extensions in those sections** (E1 console transport, E3 fixed screen, E6 chrome within §1, E5 `sys/` tree within §2, E4 `factotum/` in §3). The §6.1 launch modes are core. Within §6.3 the argv transport is core, and the `open`-file and plumb transports ride E5.
* **Extensions.** Every service beyond the core is an **extension** listed in the registry (§1.5). These services are the Factotum VFS (§3), the host-graph runtime (§4), the transports (§5), the chrome and power lifecycle (§7), and the host services (§8). Each extension is either **unconditional** or carries a **condition** recorded in the registry. The condition is the capability whose presence activates it. E8 is conditional on multiple host processes. The E11 actuator is conditional on attention hardware. The §7 power duties are conditional on bistable battery devices. The §5 identity duties are conditional on the host carrying identity at all. Outside its condition an extension is absent. A ROM MUST NOT depend on any extension for correctness, and degrades along the ladder in `app.md` §7.5. Features become visibly unavailable: badges, disabled verbs, `[ STANDALONE ]`. They never become broken, hung, or fake success. Where a host *does* implement an extension, it MUST conform to that section in full. A half-implemented service is a non-conformance.
* **Independent implementations.** Implementers develop host implementations against this specification, not as forks of the reference repository. Nothing here requires sharing code, structure, or language with any existing host.
* **The conformance corpus is the executable definition** (§10). Every normative clause maps to at least one corpus ROM, and passing the corpus is the definition of a conforming host. Where this document and the corpus disagree, this document is wrong and gets fixed. Both move together.

### 0.1 Normative language

- **MUST / MUST NOT**: hard constraint. Never override.
- **MAY**: an allowed option. Conformance does not depend on it.
- **DEFAULT**: do this unless there is a concrete reason not to. State deviations.
- **ASSUMPTION `(SA#)`**: a provisional assumption listed in §12. Follow it and note it. **DECISION `(SD#)`**: a pinned decision listed in §12.

### 0.2 Kelvin versioning

Specifications, the platform component set, and utility bundles use Kelvin versioning: integer degrees count down toward `0K` (frozen forever). The ladder is Uxn `0K` (frozen), then Varvara `78K`, then the Volvelle specifications and platform, then utility bundles (starting at `128K`). The Volvelle layer ships as one layer and cools as one layer. A supporting component is always strictly cooler than anything it supports. Once the layer's degree is stamped, every line it carries is a line all conforming hosts must match forever. The same razor governs the contracts and this document: a clause a host cannot implement identically across platforms is wrong. Its complexity belongs on the encoding side (`utility.md` §5, constraint 16).

### 0.3 Glossary

- **Host**: the process or runtime running the VM and fulfilling the contracts herein.
- **Foreground ROM**: the ROM owning the interactive viewport (VM #2). **System chrome**: the resident `status.rom` (VM #1) and the lock screen (§7.2).
- **Working directory (app root)**: the ROM's File-device root. The ROM reads and writes its plain-text state there.
- **System tree (`sys/`)**: the host-synthesized virtual file tree mounted into a ROM's working directory, wholly or in policy-gated subtrees.
- **Host graph**: the FBP network serving a ROM. It drains `spool/out/`, fills `spool/in/`, and runs adapters. The runtime fulfilling it is the platform's choice (§4).
- **Bundle**: the installable unit: ROM, graphs, schemas, manifest, and documentation, with optional sources. It is pure data (`utility.md` §6.5, §6.9).
- **Transport owner**: the host process holding exclusive access to shared hardware transports when several host processes coexist (§7.4).

## 1. The VM contract

### 1.1 Core

A Volvelle host runs a conforming Varvara `78K` Uxn core. The core has 64 KB main memory, the full instruction set, and the standard device set (`System` `0x00`, `Console` `0x10`, `Screen` `0x20`, `Audio` `0x30`, `Controller` `0x80`, `Mouse` `0x90`, `File` `0xa0`/`0xb0`, `Datetime` `0xc0`). Device registers not specified here follow the canonical Varvara specification (`varvara.md` context doc and the upstream wiki).
* **Stock-tooling invariant (SD40).** The Uxn specification is `0K`, frozen forever. The Varvara device specification sits at `78K`, strictly cooler than this layer (§0.2). Volvelle owns neither and cannot edit either. Volvelle never modifies either, reinterprets either, or forks the VM core: no new opcodes, no changed instruction semantics, no altered canonical device behavior, no host-specific ROM behavior a stock VM would not reproduce. Every ROM must assemble with stock Uxn tooling and run identically on a stock Uxn VM. Vendored forks of upstream tools (the Drifblim include-tree fork, the uxn5 console extension) are behavior-compatible: same bytes in, same bytes out, canonical device semantics intact. They are never a vehicle for new VM semantics. Capabilities beyond the stock device set are delivered **above** the VM, as host-side contracts through the stock devices. The File device and synthetic trees are the sanctioned extension surface (§1.5's extension registry and the `0x13`-`0x17` Console pads pattern), never a change to what the VM is. If upstream cools further, the platform adapts to upstream, never the reverse. That cooling is a Varvara device revision, never an Uxn change. A ROM, bundle, or host feature that requires modifying the Uxn VM or its specification to work is non-conforming by definition (§0), regardless of how it degrades.

* Varvara defines the **Audio device**, but it is not part of the Volvelle app surface. Hosts MAY implement it. ROMs make no UI sounds. Deliberate audio is host-side playback (`app.md` §7.7).
* ROMs are pure bytecode loaded at `0x0100`. The host zero-initializes RAM above the load point. Appended bytes violate the platform contract. Hosts must refuse or ignore them unless the platform records a deviation (`app.md` §7.9).
* A non-zero write to `System/state` (`0x0f`) ends the ROM. GUI full-shell hosts load the launcher. Single-ROM modes restart the ROM. Console sessions surface the byte (`& 0x7f`) as the process exit code. Non-zero means failure.

### 1.2 Display and the dual-viewport geometry

* **Strict 4-color Varvara palette** (`Screen/r,g,b`). The host exposes only the palette. ROMs see nothing platform-specific. All shipped ROMs MUST remain legible in pure 1-bit monochrome (two-tone legibility, HIG §3).
* **Geometry.** In full-shell hosts the screen is split into two logical viewports:

  | VM slot | ROM | Viewport | Lifecycle |
  |---|---|---|---|
  | VM #1 (system chrome) | `sys/roms/status.rom` | `W × 16` (`y: 0..15`) | Resident while unlocked. Suspended while the lock screen is active. Receives pointer events in `y < 16`, and keyboard focus only when toggled (`Alt+Space` or Softkey 2 hold) |
  | VM #2 (foreground) | `sys/roms/launcher.rom` or `sys/app/<slug>/<slug>.rom` | `W × (H - 16)` (`y: 16..H-1`) | Single active foreground slot. In-place replacement on launch. Defaults to the launcher |
  | Lock | `sys/roms/lock.rom` | `W × H` | Replaces both when locked or in deep sleep |

  Each VM is an isolated 64 KB Uxn instance with non-overlapping viewports. Hosts composite the two viewports onto the physical panel. The composite is transparent to ROM code. VM #2's `Mouse/y` is offset so `y = 0` is the top of its pane.
* **Tier selection** (the ROM-visible contract, `app.md` §3.4) is a total partition evaluated in this precedence: **Large** when `width >= 800 && height >= 600`, else **Compact** when `width <= 400 && height <= 320`, else **Regular**. (800×480 is Regular, and 900×1000 is Large.)
* **Scaling.** Physical panel dimensions and logical framebuffer dimensions are independent. The host owns the mapping between them: integer scaling and panel margins. The ROM sees only the logical viewport via `Screen/width`/`Screen/height` read-back. Hosts scale at integer multiples only, never smooth-scaling. ROMs never scale sprites or fonts.
* **Fixed hardware screen (extension E3).** A host MAY own the pane size. It pre-sizes the `Screen` device so the ROM reads its true viewport via `Screen/width`/`Screen/height` DEI2, and MAY refuse ROM resize writes. ROMs MUST tolerate the refusal and lay out from the read-back values (`app.md` §3.2). *Degradation:* on hosts without this behavior, ROM resize writes take effect normally. The ROM contract is identical either way.
* **E-ink refresh discipline.** On bistable panels the host drives partial refreshes from the dirty rectangles the ROMs' redraws imply. It forces a full clean refresh at lock entry, at unlock, and after a host-configured number of partials to clear ghosting. The reference hosts default to 32. The value is platform configuration, adjustable from `power.rom` (`system-apps.md` §4), and never a spec constant.

### 1.3 Input: the normalized HAL

The host normalizes platform input before delivering Varvara `Controller` (`0x80`) and `Mouse` (`0x90`) events. The same ROM therefore navigates identically on the T-Deck Max (4-row QWERTY, capacitive touch, 3 softkeys, no trackball) and on the web and desktop:

| Physical (T-Deck Max) | Physical (PWA, desktop) | Delivered Varvara event |
|---|---|---|
| `Alt + H / J / K / L` | Arrow keys, or `Alt+HJKL` | `Controller/button` bits `0x40 / 0x20 / 0x10 / 0x80` (printable ASCII suppressed) |
| `Esc` (tap) | `Esc` | `Controller/key` `0x1b`, verbatim, and never host-intercepted |
| Softkey 1-3 (tap) | desktop and touch softkey affordance | `Controller/key` `#f1`-`#f3` |
| Softkey 1 (hold) / `Alt+Esc` | `Alt+Esc`, browser Back gesture | Host intercept: flush pending writes, load launcher (full shell) or restart (single-ROM) |
| Softkey 2 (hold) / `Alt+Space` | `Alt+Space` | Host intercept: toggle status strip + focus between VMs |
| Softkey 3 (hold) / `Ctrl+Alt+L` | `Ctrl+Alt+L` | Host intercept: zero Factotum session keys, load `lock.rom` |
| Printable `0x20..0x7e`, `Enter`, `Backspace` | standard keys | `Controller/key` |
| Volume rocker (where fitted) | `PageUp` / `PageDown` | `Controller/key` `#0e` / `#0f` (Volvelle-assigned, HIG §5.1) |
| Capacitive touch down/move/up | pointer or mouse | `Mouse/x`, `Mouse/y`, `Mouse/state` |

* **Modifier bits** are Varvara's: `0x01` Ctrl, `0x02` Alt, `0x04` Shift, `0x08` Home. Host keyboard mapping MUST keep platform modifier keys from colliding with the Varvara Ctrl and Alt bits as *raw keys*. Hosts MAY **additionally** map platform-conventional chords (for example macOS `Cmd+C`, `Cmd+V`, `Cmd+X`, and `Cmd+A`) to the **same Varvara events** their Volvelle bindings deliver (`Ctrl+C`, `Ctrl+V`, `Ctrl+X`). The ROM then sees one event vocabulary, and the platform chord is a second way to invoke the same action (SD26). An added mapping MUST deliver exactly the event its Volvelle binding delivers, and MUST NOT shadow or redefine a Volvelle-specified binding's meaning. OS-level actions with no ROM equivalent (quit, window close, minimize) remain host-handled and never reach the ROM.
* **Tier-A host-intercepted chords** (never delivered to ROMs) are the rows marked "Host intercept" above. The full chord tables are HIG §5.1-§5.2.
* **Idiomatic shortcut modifiers (SD41).** The Tier-A host-intercepted chords and the host-fulfilled gestures (the §8.4 clipboard chords) use the platform's idiomatic shortcut modifier: `Cmd` on macOS, `Ctrl` on Windows and Linux desktops, `Alt` on T-Deck Max. The chord tables spell the modifier-flexible form. Each `platform_*.md` pins the platform's concrete forms, and a host MAY honor the table's spelling and other synonyms alongside. The modifier choice is host UX for host-consumed gestures: the ROM never sees the platform modifier as a Varvara modifier bit. ROM-facing (Tier-B) bindings keep the Varvara-canonical `Ctrl`/`Alt` vocabulary (SD26).
* **Key repeat and press/release.** Hosts deliver key auto-repeat as repeated `Controller/key` events at the platform's repeat cadence. `Controller/button` bits are press/release (down/up) events per Varvara's controller semantics. A held key MUST NOT re-deliver its `Controller/key` character on release.
* **Pointer routing**: touch and pointer events route to VM #1 when `y < 16` or an overlay is open, else to VM #2 with the pane offset applied.

### 1.4 Console device

The Console device (`0x10`-`0x1f`) carries three roles. The first two are stock Varvara. The third is a named Volvelle extension.

* **stdio console.** Program output goes to `Console/write` (`0x18`, `0x19` error). Stdin arrives via the Console vector with type byte `0x1`. The canonical Console pads `0x13`-`0x16` are Volvelle's extension register space. `0x13`/`0x14` carry the terminal column and row counts. Hosts MAY keep them readable via DEI at all times, not only during resize delivery, so a Console front-end ROM can query terminal size at boot. Graphical hosts leave them `0x00`. Resize is delivered by firing the Console vector with the Volvelle-assigned type byte `0x5` (canonical types are `0x0`-`0x4`), columns in `0x13`, rows in `0x14`, clamped to `255` (8-bit registers). `0x15`/`0x16` carry the transport link state and code (below). The `addr`/`mode`/`exec` ports (`0x1c`/`0x1e`/`0x1f`) are canonical Varvara ports. Upstream gives them process-spawning semantics. Volvelle keeps the port interface and fulfills the request itself (a request, not a process, `app.md` §7.3). Headless hosts leave `Screen/width`/`Screen/height` at `0` so ROMs select a Console front-end at reset (`app.md` §7.8).
* **argv.** Command-line arguments arrive via the Console vector in canonical form. Each argument byte arrives with type `0x2`. A line-feed spacer byte with type `0x3` separates arguments. A final line-feed byte with type `0x4` ends the argument stream. Positional grammar: the first argument is a `path`, `+<N>` a cursor offset, `+<L>:<C>` a line and column pair, `p<N>` a page, and `key=value` ROM-declared keys (`app.md` §7.6).
* **Transport fulfillment (extension E1, normative clause).** A Volvelle-controlled VM fulfills the Console transport request in-process, with no shell in the path:

  1. The ROM writes a NUL-terminated request into RAM. It points `Console/addr` (`0x1c/0x1d`) at it. It latches `Console/mode` (`0x1e`) to `#03` (write + read) and writes any byte to `Console/exec` (`0x1f`) to connect. `mode #08` plus `exec` closes. A close MUST NOT reconnect.
  2. The host parses the request itself. The grammar is normative, not an example. A request is one verb followed by arguments: ASCII, single spaces between fields, NUL-terminated, at most 264 bytes including NUL (SD29: `nc ` plus a maximum 253-byte DNS name, a space, a 5-digit port, and NUL). In `100K` the allowlist carries exactly one verb: `nc <host> <port>`. `<host>` is a DNS name (ASCII, IDN in Punycode form, 1-253 bytes total, labels 1-63) or an IP literal (IPv4 dotted quad with octets without leading zeros, or IPv6 in `[brackets]`). `<port>` is a decimal integer 1-65535. Empty arguments, unknown verbs, over-length fields, or non-ASCII bytes fail the exec with `0x16` = `0xff`. DNS resolution happens inside the host's bounded connect window, and its timeout consumes that window. Resolution failure gives `0x16` = `0x01`. Connection failure (refused, unreachable) gives `0x02`. Exceeding the bounded connect window gives `0x03`. Device-attachment verbs (serial, BLE) are platform extensions to the allowlist (`platform_*.md`). A ROM-supplied string is NEVER passed to a shell or interpreted as anything but a transport request.
  3. **One live stream per VM, with a connecting state.** A ROM holds at most one live transport stream. A second `exec` while a stream is open or connecting fails with `0x16` = `0x04` (busy). `exec` returns immediately: the dial runs asynchronously, and its outcome arrives as a **link-event wake**. The vector fires with type `0x0` (no data) whenever the link state changes, so the ROM re-polls `0x15`/`0x16` instead of guessing. Send goes to `Console/write` (`0x18`). Receive arrives via the Console vector from `Console/read` (`0x12`). Transport data bytes arrive at type `0x1`, the same type as stdin, so one handler serves both. Link events arrive at type `0x0`. Receive is non-blocking. Hosts MAY batch internally (collect bytes, fire the vector once per byte within one host-to-VM crossing) to amortize crossing cost. Hosts MUST NOT silently drop received bytes. Under memory pressure they apply backpressure, pausing reads from the underlying stream, until the ROM drains.
  4. Status bytes: `0x15` is the link state (`0x01` live, `0x00` dead, `0x02` connecting). `0x16` is the status code: `0x00` success or clean EOF, `0x01` resolution failure, `0x02` connection failure (refused, unreachable, reset), `0x03` connect timeout, `0x04` stream busy (a stream is already open or connecting), `0xfe` denied by policy, `0xff` malformed or unallowlisted request, and further codes are host-defined. **Reset state:** both registers read `0x00` at boot. A dial sets `0x15` = `0x02` immediately, and its terminal outcome arrives on the link-event wake. Each exec result and each link failure writes `0x16`. A successful connect leaves `0x16` = `0x00` for the link's life. A deliberate close leaves `0x15` = `0x00` and `0x16` = `0x00`. Dead renders `[ OFFLINE ]` in the ROM. (The type byte at `0x17` and the link state at `0x15` are distinct registers. The ROM ignores `0x17` and polls `0x15`/`0x16`.)
  5. Transport resolution is a platform choice (`platform_*.md`). The host can offer any byte-stream: sockets, WebSocket bridges, serial and radio drivers. The request grammar, mode semantics, status bytes, and 8-bit-clean fidelity stay identical.
  6. *Availability is policy-gated like every other capability.* A host grants transport verbs per ROM provenance (`utility.md` §7.10). Grants MAY restrict destinations, not just verbs: host and port patterns narrow which `nc` targets a ROM may reach. **Destination DEFAULT (SD33):** public destinations only. Loopback, private LAN ranges, and link-local metadata addresses require an explicit grant. IPv4 octets carry no leading zeros. Untrusted ROMs get no transport verbs. Their exec attempts fail with `0x15` = `0x00` and `0x16` = `0xfe`, so a ROM can distinguish denial from a malformed request.
  7. *Degradation:* a host without the extension delivers a plain stdio console, and the ROM runs standalone or spool-only.

### 1.5 Host extensions registry

This registry lists every clause the master rule protects, with its degradation rule. Extensions are individually optional (§0). When present, they MUST conform fully.

| # | Extension | Normative section | Degradation rule (absent) |
|---|---|---|---|
| E1 | Console transport fulfillment | §1.4 | Plain stdio console. Spool or standalone path |
| E2 | File-change wake | §7.3 | Timer wake only |
| E3 | Fixed-hardware screen | §1.2 | ROM resize writes take effect |
| E4 | Synthetic `factotum/` VFS | §3 | Absent directory. `lib/` fallback |
| E5 | Synthetic `sys/` tree, plumb & open dispatch | §2.3, §6.3 | Absent tree, `[ STANDALONE ]`, plumb verbs toast `[ NO PLUMB ]` |
| E6 | Dual-VM chrome | §1.2, §7.2 | Full-screen single VM. No strip |
| E7 | Host graph runtime | §4 | `spool/ctl` absent. `[ QUEUED: NO SPOOLER ]` |
| E8 | Transport-owner election (multi-process hosts) | §7.4 | Single process. No election needed |
| E9 | Context engine | §8.2 | `sys/context/` absent |
| E10 | `.snarf` clipboard bridge | §8.4 | `.snarf` is a plain working-directory file |
| E11 | Notifications & attention actuator | §8.1 | No `notify/` Maildir. Visual-only attention |
| E12 | Theme seeding & platform theming | §8.3 | HIG §3 built-ins. Plain `.theme` file semantics |

The AgentTest device (`0xd0`, TAP harness used by `lib/tap.tal`) is a **test-harness extension**, not part of the host surface. Stock hosts MUST NOT implement it. The corpus runs with it installed by the runner.

### 1.6 Execution model: zero idle

A VM executes only during its boot vector or when a device, file, or timer event fires. Hosts MUST NOT busy-poll VMs. Frame vectors tick at the platform's frame cadence: 60 Hz on animated hosts, and event-driven on e-ink hosts where only dirty regions are refreshed. Timer wake, minute-boundary wake, and file-change wake (§7.3) arrive as host-initiated vector resumes.

### 1.7 Suspend, halt, and restart

The host MAY suspend, terminate, or restart any ROM at any moment (warm lock, launcher switch, crash, halt-restart). The **whole host** may likewise vanish at any instant, without any software observing it: power loss, brownout, a watchdog reset, or a hardware reset button wired below the software (the T-Deck Max's side RESET button reaches the ESP32-S3 reset line directly, `platform_solaros.md`). An unplanned restart (SD42) is a routine lifecycle event, never an error path: the host boots through its standard launch mode (§6.1) under vault-class lock semantics (§7.2) and owes the boot-time-resume duty of §6.2. State persistence is the ROM's duty on every mutation (`app.md` §7.4) precisely so that suspend, crash, and reset are indistinguishable to the ROM. The host's duty is to make suspend safe and to restore ROMs to a consistent working directory on relaunch. Making suspend safe means flushing queued File writes to durable storage before suspending (§2.6); the §2.6 durability bound is what carries the unplanned restart, since no suspend notification precedes it. A halted foreground ROM gives the launcher in full shell, a restart in single-ROM modes, and an exit code in a console session.

## 2. Storage contract

### 2.1 File device semantics

Both File devices (`0xa0`, `0xb0`) implement identical semantics over the ROM's working directory. Port map (canonical): `vector a0/a1`, `success a2/a3`, `stat a4/a5`, `delete a6`, `append a7`, `name a8/a9`, `length aa/ab`, `read ac/ad`, `write ae/af`.

* **Name write** (`name` DEO2): resets the open state (position, list, write mode) and sets `success` to `0`. The path is sandboxed to the working directory: relative paths only. Any `..` component rejects the path. The joined path length MUST stay under 256 bytes including NUL (`MAX_NAME`).
* **Containment.** Sandboxing is by **resolved path**, not lexical form. On hosts backed by a filesystem with links, the host MUST verify that the operation's target remains inside the working directory. The security property is **check-and-use atomicity**: the containment verification and the filesystem operation MUST observe the same object. A path that escapes between check and use (a symlink swapped in by another process, a hard link planted mid-path, SD37) MUST NOT grant access. Where the OS supports it, this means resolving against the working root's directory handle (`openat`-style) or equivalent, rather than resolving a name and opening it later. The spec pins the property, not the syscall. Concurrent mutation of the directory tree by host services or other processes MUST NOT let an operation escape the root. Host-side recursive cleanup and atomic renames obey the same property. A path that escapes (symlink or otherwise) MUST behave exactly like a missing path (`!` stat, `success = 0`).
* **Read** (`read` DEO2): if the name is unreadable or missing, `success = 0`. If the name is a file, copy up to `length` bytes from the current position into RAM at `read`. `success` is the bytes copied. Reads continue chunked from the last position until EOF (`success = 0`). If the name is a directory, the read streams a directory listing in chunks under the same continuation rules.
* **Directory listing format**: each entry is `<stat4>\t<name>[/]\n`: a 4-character stat field, a TAB, the name, and a trailing `/` for directories. The stat field is the file size as right-aligned **zero-padded** hex when it fits in 4 hex digits. A size that does not fit fills `?`. Directories fill `-`. Entries `.` and `..` never appear. This is the upstream Varvara `file` device's format. The `?` fill for oversized sizes is normative: hosts MUST NOT substitute truncation.
* **Dotfile visibility**: within `spool/` subtrees, dotfiles are host-managed state (the per-route `.seq` counters, `components.md` §4) and never appear in directory reads. Elsewhere, dotfiles (`.theme`, `.snarf`) list and read like any file.
* **Stat** (`stat` DEO2): reads up to `length` bytes of size info into the stat buffer. `success` is the bytes written. A missing path fills the buffer with `!`. A directory fills `-`. A file fills the size as right-aligned **zero-padded** hex over `length` bytes (one hex nibble per byte, low nibble in the last byte). A size that does not fit fills `?`.
* **Write** (`write` DEO2): if the name ends in `/`, create the directory and all missing parents (`mkdir -p`). `success = 1` per write, **idempotent** when the directory already exists. If the name is a file, create missing parent directories on first write. The first write applies the `append` flag: a clear flag truncates (creating the file if absent), and a set flag appends. Once open for writing, subsequent writes append regardless of the flag. Writing a name **without** a trailing `/` onto an existing directory fails (`success = 0`). `success` is the bytes written.
* **Device state transitions.** A device's open state is whichever operation last opened it: the first `read` after a name write opens for reading (position `0`), and the first `write` opens for writing. An interleaved opposite operation re-opens. A `write` after reads resets the stream and discards read position, and a `read` after writes re-opens the file for reading. ROMs therefore use one File device per direction, or re-issue the `name` write when switching. `stat` and `delete` do not alter the pending read/write stream position.
* **Delete** (`delete` DEO): removes the file or an empty directory, with canonical `unlink` semantics (SD19): a non-empty directory fails. Recursive removal is host-side cleanup, never ROM-visible. `success` is 1 on success, 0 otherwise. Delete MUST NOT remove the working root itself, any host-owned mount (§2.2), or any read-only entry (§2.3). Such targets fail with `success = 0` regardless of what the ROM could reach lexically.
* **Access modes are enforced at the File device.** The read-only and write-only designations in §2.3 and §2.5 are not advisory. A write to a read-only path and a read of a write-only control file return the missing-path behavior (`success = 0`), honestly, at the device level.
* **8-bit fidelity.** All reads and writes are raw bytes. Hosts MUST NOT transform, translate, or inject content.
* **Listing entries.** A directory entry's rendered size is bounded: 4 stat characters, one TAB, the name (bounded by the 256-byte `MAX_NAME` slot including NUL), the optional `/`, and the newline. Names are raw bytes. UTF-8 is the platform's recommendation, never an interpretation the host applies. A ROM reads long listings in `length`-sized chunks. The host never splits entries mid-entry. A buffer smaller than the next entry therefore cannot make progress: the read returns `success = 0` and the read session ends. This is canonical semantics, not a truncation. A retrying ROM must supply a buffer at least as large as its longest expected entry (≤ `MAX_NAME` + 8). The host retains nothing across the ended session.
* **Concurrency.** Both File devices (`0xa0`/`0xb0`) hold independent open states. Two devices on the same path serialize at the storage layer, and each maintains its own position. A ROM suspended mid-write is flushed per §2.6 before suspension. Synthetic files change only by atomic rename (§2.3). A ROM mid-read therefore sees either the complete old or the complete new content, never a torn mix. **A read session pins its file**: the host resolves the handle by inode at open, and it stays pinned until EOF or a new `name` write (SD36). The host MUST NOT re-resolve by name per chunk, so a file renamed or replaced mid-read never rewires an open session. Multiple host processes sharing one working directory see the same storage. The single-writer rules (§2.4) make that safe, and the corpus's host-service tests (§10) exercise the races.
* **Producer cancellation.** A producer MUST NOT delete a message file it wrote (§2.4 rule 1). Deletion is the consumer's authority. Cancellation rides the same authority through the sanctioned path: a cancel is a control job the owning consumer honors (the `spool.rom` route-deletion contract, `system-apps.md` §5), never a raw delete from a producer. A crashed producer's stale `<n>.tmp` staging siblings are garbage-collected by the **host** after a bounded window (DEFAULT 1 h), not by ROM code.

### 2.2 Working directories and mounts

* Each ROM runs with its own working directory. The host implements it as a **prefix-scoped view** over a shared host tree (reference layout: `apps/<id>/` for utility working roots and `sys/` for the system tree). The physical location is a platform detail never visible to ROM code.
* **Mount policy.** System chrome ROMs mount the full shared tree **except the keyring** (§3: keyring paths are host-internal and excluded from every mount, including chrome's). Foreground utility ROMs receive their own working directory plus a **policy-gated view** of `sys/`. At minimum that view carries the writable control files their policy grants (`sys/plumb`, `sys/ctl` subsets) and the service files their provenance grants (`sys/factotum` when Factotum is granted, `sys/context/` views per capability, `sys/ui/`, `sys/fs/`). Unresolvable requests through the sandbox fail honestly (§2.1 missing semantics).
* **Writable control files are per-ROM instances.** A control file (`sys/ctl`, `sys/plumb`, `sys/fs/mv`, `sys/radio/ctl`, `sys/buzz`, `sys/clock/ctl`, `sys/rrcp/spool/ctl`, `sys/factotum/ctl`) is synthesized per ROM. Each ROM's mounted view carries its own private instance, not a shared endpoint. Two ROMs therefore never compete for one message slot and never lose each other's commands (SD22). One ROM's written passphrase is never readable through another ROM's `sys/factotum/ctl` instance. The host consumes each instance independently. Shared *state* files (`sys/*/state`, `spool/ctl`) remain the one shared read-only tree.
* **Global command ordering (SD28).** Per-ROM messages are processed independently. Commands that act on shared state (radio power, clock wake, foreground switching, attention, spool draining) are serialized by the host in a **deterministic order**. The host defines the order (DEFAULT: arrival order across ROM instances, then the ROM's own write order). The observable result MUST be deterministic enough to test. Conflicting commands (one ROM requests airplane on, another off) resolve by that order, never by silent loss. Both messages were retained, and the host applies both in sequence.
* **Sensitive verbs are foreground/system by DEFAULT (SD33).** The following commands are granted to the **foreground ROM and system chrome only**: commands that switch the foreground ROM (`sys/ctl` `exec`/`home`/`sleep`/`hibernate`), master radio power (`sys/radio/ctl` `airplane`), the Factotum lock (`sys/factotum/ctl` `lock`), and the attention actuator's `alarm` cadence. A background ROM's write to them is dropped with a host-side log (and a toast to that ROM, where the host renders one). Policy MAY extend or narrow these grants. The corpus tests the DEFAULT.
* **Host-owned entries:** `graphs/` (the bundle's host graph, pinned at install) is visible but **read-only**, enforced per §2.1: a ROM MUST NOT be able to rewrite its own graph. A ROM attempting to write it fails. The host MAY additionally omit it from listings. `.kv/` (graph `storage/*` state, `components.md` §7) is **not part of the ROM's File-device view at all**. Reads and listings see missing semantics. Graph state is therefore never observable by ROM code, and visibility does not rest on a secrets convention (`utility.md` §5 constraint 13 still keeps secrets out of working directories entirely).
* The mounted `sys/` is the *shared* tree's view for state and a per-ROM view for control. Host state files (`sys/*/state`) are the same files across ROMs. Writable control files are per-ROM instances (above). Per-ROM synthesized state (context views) is session-scoped and removed at teardown (§8.2).

### 2.3 The system tree (`sys/`)

All files are UTF-8 lines in one of three line forms, scoped to the `sys/` tree (the table at the end of this section summarizes every file shape, including the message-shaped ones). Scalar `key:value` lines carry key, colon, value, with **no space** after the colon in host-written files. `key=value` attribute records are ndb-style (`sys/rns/state` interface lines, `sys/radio/ctl`). Line-oriented commands (`exec <path>`, `unlock <passphrase>`, `+<sec>`, `src<TAB>dst`) are neither of those: they are the files' own command grammar. Host-written files use exactly the forms in the table below. Hosts parsing ROM-written control files MUST tolerate optional whitespace after `:` or `=`. The no-space rule is `sys/`-scoped: notification files (§8.1) and spool messages (`utility.md` §7.6) use the spaced `key: value` form. Message-shaped files (`sys/plumb`, the `open` request) carry `key:value` headers, one blank line, and an optional free-form body. When the host materializes an `open` file from a plumb message, it re-serializes the keys in the host-written form rather than copying the plumb bytes verbatim. The corpus asserts the host-written grammar byte-exactly. ROMs write only the documented writable control files. Everything else is read-only to them (enforced per §2.1).

| File | Access | Contents |
|---|---|---|
| `sys/net/state` | r/o | Active IP bearer: `bearer:cell\|wifi\|eth\|none`, `label:` (≤16 UTF-8 bytes, no ASCII control characters, `OFF-GRID` when none), `tech:4G\|5G\|LTE\|WiFi\|LoRa\|none`, `signal:0..4`, `online:0\|1` |
| `sys/radio/state` | r/o | `airplane:on\|off` (master switch: while on, every radio reads off regardless of stored values, and exiting restores stored values), `wifi/bt:on\|off`, `lora:on\|rxonly\|active\|off`, `cell:on\|stby\|off`, `peers:`, `rssi:` |
| `sys/radio/ctl` | w/o | `airplane=on\|off` plus per-radio `key=value` lines. Writes while airplane is on are accepted and stored. They take effect only on airplane exit |
| `sys/rns/state` | r/o | Local RNS node view: `identity:` (32-hex), `pubkey:` (hex, the node's public key, as announced), `lxmf_addr:` (32-hex, the local LXMF delivery destination, absent when the host runs no LXMF router), `announce:ready\|stamping`, `announce_eta:` (seconds, absent/0 when ready), `ifaces:` count, one `iface=<name> type=<Type> state=up\|down\|radio-down\|absent` line per interface (line-only keys appended) |
| `sys/rrcp/spool/stat` | r/o | `queued:`, `urgent:` (flash-grade count), `active:` (transfers in flight), `summary:` per-grade counts (`A:2 G:0 W:1`, where grades `0/A/G/W` are RRCP's standard priorities) |
| `sys/rrcp/spool/ctl` | w/o | `flush`: trigger an immediate spool drain over available bearers |
| `sys/power/stat` | r/o | `pct:`, `mv:`, `state:discharging\|charging\|full\|ac` |
| `sys/clock/now` | r/o | `source:device\|gps\|mesh\|manual\|none`, `iso:` local RFC-3339, `utc:` RFC-3339 `Z`, `epoch:`, `date:` `YYYY-MM-DD`, `time:` `HH:MM` (24-hour), `watch:NIGHT\|FORENOON\|AFTERNOON\|EVENING`. With `source:none` the time-derived keys are omitted, never faked (clock honesty, below) |
| `sys/clock/ctl` | w/o | `+<sec>` arm a wake for the requesting VM at the next boundary that is a multiple of `<sec>` (`+60` arms the next minute boundary, `+3600` the next top of hour). The arming is **per-VM** (SD34): a new write replaces that ROM's armed timer, never another ROM's. The device wakes when any VM's timer or host policy calls. `quiet:HHMM-HHMM` suppresses non-urgent sleep refreshes during quiet hours |
| `sys/widget/epoch` | r/o | Monotonically increasing ASCII integer, incremented atomically whenever any `sys/app/<slug>/widget.pbm` is replaced via `sys/fs/mv` |
| `sys/app/<slug>/` | r/o | Installed apps: `<slug>.rom` (slug `^[a-z0-9-]{1,10}$`), optional `favorite` marker, optional `widget.pbm` (Netpbm P4: `P4\n<width> <height>\n` header, `#` comments permitted, `width <= 160` multiple of 8, `height <= 16`, payload `ceil(width/8) * height` bytes MSB-first), optional `group.txt`. Presence or absence is the launcher's discovery contract. Read-only **except a producer's own slug**: staging + `sys/fs/mv` of `widget.pbm` into `sys/app/<own-slug>/` is the sanctioned write path (§2.3 `sys/fs/mv` row) |
| `sys/roms/<name>.rom` | r/o | Replaceable system chrome ROMs (`status`, `launcher`, `lock`), addressed by tree path in `sys/ctl`. `<name>` follows the same slug grammar `^[a-z0-9-]{1,10}$` |
| `sys/ctl` | w/o | `exec <tree path>` loads a ROM into VM #2. `home` loads the launcher. `sleep` enters the **screen lock** (session key resident, SD25). `hibernate` enters the **vault lock + deep sleep** (session keys zeroized). A pending `open` request in the target's root is delivered at boot (§6.3) |
| `sys/plumb` | w/o | Plumb message: `to:<slug-or-scheme>` plus free-form `key:value` keys and optional body. The host resolves it, writes the message (minus `to:`) as the target's `open` file, and execs or wakes it. Unresolvable destinations are dropped with a host-side log, never a ROM error |
| `sys/fs/mv` | w/o | Atomic rename: `src<TAB>dst`, both relative to the writer's mounted root(s). The host validates containment **and destination write policy**. A writer may rename only into a root it may write (a utility ROM cannot rename into another slug's `sys/app/<other>/`). Cross-mount targets (EXDEV-class) are staged by the host on the **destination filesystem**: copy `src` to `<dst>.tmp` there, rename it over `dst` atomically, then unlink `src`. This preserves the same never-observe-a-partial-file guarantee across filesystems (SD30). A `dst` of `widget.pbm` bumps `sys/widget/epoch`. Producers stage as `<name>.tmp` siblings |
| `sys/ui/font-scale` | r/o (system app w/o) | Host-global zoom step, for example `scale:1` (HIG §4.3). Host-owned, and the `Alt+T` host chord cycles it |
| `sys/factotum/ctl` | r/w | System lock control, distinct from the `factotum/ctl` key listing (§3): `locked` / `unlocked <principal-id>`, `unlock <passphrase>`, `ring <d0> <d1> <d2>` (screen relock only, refused when no session key is resident), and `lock` zeroizes keys |
| `sys/alert` | r/o | One line `mode:normal\|watch\|silent`, the global alert mode (`notifications.md` §5) |
| `sys/buzz` | w/o | Cadence request: `chime` \| `urgent` \| `alarm`. Honored per the global alert mode and rate limits |
| `sys/notify/stat` | r/o | `unread:N` across all installed apps' `notify/new/` counts |
| `sys/state/last_note` | r/o | Newest notification title, for the lock bulletin |
| `sys/config/<slug>.conf` | r/w by system apps | Host-applied persistent preferences: `net.conf` (bearer priority `prefer:`), `rns.conf` (RNS interface records: `iface=<name> type=<Type> enabled=<yes\|no> [host= port= addr= network_name= ifac= lbt=]` with normative types `AutoInterface`, `TCPClient`, `TCPServer`, `Serial`, `RNode`, `BLE`, `Pipe`, `WebSocket`), `power.conf`, `launcher.txt` (ordering), `identity.txt` (display callsign only, never keys) |
| `sys/fonts/` | r/o | Canonical UFX companions (`atkinson.uf1`/`uf2`/`uf3`, `atkinson-mono.*`, `ceva.uf2`/`uf3`) plus HIG-cell atlases (`fonts.md`) |
| `sys/context/*` | r/o (views) | Capability-gated session views (`posture`, `space`, `focus`, `related`, `why`, `ignore`), §8.2 |

**Announce stamping honesty.** Where the host's Reticulum stack enforces announce proof-of-reach stamps, the host withholds an announce until the destination's stamp is mined, independent of radio state. `announce:stamping` is a cryptographic ledger, not a connectivity fault. Interfaces may all read `up` while the node cannot announce. Hosts keep the mined stamp store across restarts so the stamping window stays the exception after a fresh flash. (Upstream Reticulum protocol versions are background, not frozen by this layer. The host follows the RNS stack it embeds, and the ROM-visible file grammar above is the frozen surface.)

**Clock honesty.** `source:` names the authority the host currently trusts: `device` (the host's own clock: hardware RTC or platform OS clock), `gps`, `mesh` (adopted through the RNS stack's time sync under a quorum policy, §5), `manual` (user-set), or `none`. The clock-hardware distinction is indistinguishable to ROMs and irrelevant to them. With no source established the time-derived keys are omitted. A surface that cannot know the time renders its absent state (`--:--`), never a guessed value, and any age that cannot be right is left blank. A mesh-time adoption that moves the clock re-fires the node's announce and shifts the host's time-keyed bookkeeping (paths, receipts, spool timestamps) by the delta. Pre-adoption entries never silently expire because the clock jumped.

**Control files: message atomicity.** A control-file message (`sys/plumb`, `sys/fs/mv`, `sys/ctl`, `sys/clock/ctl`, `sys/radio/ctl`, `sys/buzz`) is the content of **one File `write` DEO2**. Hosts MUST consume control files only between VM events (never mid-message): the poller reads a file only when no ROM write is in flight against it, and processes what it read atomically. Because a fresh name write followed by `write` truncates (§2.1), a second unconsumed write **replaces** the pending message. ROMs MUST NOT rely on multi-write concatenation. A message split across two writes with a fresh open between them is two messages, and the later one wins. At most one message is pending per control file. A ROM MUST NOT expect two writes in one event to be processed separately. A message MAY carry multiple command lines where the file's grammar defines commands (`sys/radio/ctl`). Single-command files (`sys/ctl`, `sys/fs/mv`, `sys/buzz`) carry one command per message. Consumers of message directories (`spool/out/`) likewise require complete files. A `spool/` message is created by a single write DEO2 (create plus full content in one operation). A file that fails the completeness validation of `utility.md` §7.6 (over the byte limit, truncated body, missing `--end--`) is rejected and deleted, never retried.

**Consumption.** The host's poller consumes write-only control files: read, then unlink. Consumption is unconditional once actual content is observed. An empty file (a pre-created mount placeholder, or a ROM's open-before-write race) is not a message and MUST survive. Hosts MUST NOT leave a message pending across a poll after its content landed. Read/write control files (`sys/factotum/ctl`, `sys/ui/font-scale`, `sys/config/*`) are **not** consume-on-read: a write updates the file in place, and the host processes the write without unlinking. `sys/factotum/ctl` atomically replaces its content with the current status line (`locked` / `unlocked <principal-id>`) after processing a command, so a written passphrase never lingers on a subsequent read.

**Passphrase handling.** `unlock <passphrase>` travels through a control file because that is the File device's only channel. Hosts MUST consume it immediately, and MUST NOT persist, log, or journal it. Where the platform allows, hosts serve the `sys/` control files from RAM-backed storage, never journaled to flash, so a consumed file's bytes never reach wear-leveled media. Where a platform cannot avoid flash residency, it records that limitation in `platform_*.md` (SA5).

**Atomicity.** Hosts write every synthetic file atomically: stage a `.tmp` sibling, rename over the target (the same primitive `sys/fs/mv` exposes). Readers never observe a partial file.

**Grammar summary.** The file grammars this section defines, in one place:

| Form | Where | Shape |
|---|---|---|
| `key:value` scalar | `sys/` state files | key, `:`, value. No space in host-written files. Whitespace tolerated when parsing ROM-written files |
| `key=value` record | `sys/rns/state` interfaces, `sys/radio/ctl`, `spool/ctl` | space-separated `key=value` attributes, one record per line |
| command line | `sys/ctl` (`exec`, `home`, `sleep`), `sys/clock/ctl` (`+<sec>`, `quiet:`), `sys/buzz` (cadence name), `sys/rrcp/spool/ctl` (`flush`) | one command per line or message. Vocabulary pinned per file |
| two-field record | `sys/fs/mv` | `src<TAB>dst`, one rename per message |
| message shape | `sys/plumb`, the `open` request | `key:value` headers, blank line, optional free-form body |
| message file | `spool/.../<seq>.msg`, `notify/new/` | `utility.md` §7.6 / §8.1: `key: value` headers (spaced), `--end--` terminator |

### 2.4 Single-writer rules

Every path has exactly one writer class (`utility.md` §7.6):

1. **Append/create-only message directories** (`spool/out/<route>/`, `spool/in/<route>/`, Maildir `new/`, `cur/`): one writer creates complete files. The reader consumes by deleting (or copy-then-delete).
2. **Host-materialized tables** (`forecast.tsv`, `peers.tsv`, `accounts.tsv`, `heard.tsv`): written atomically by the host via staging + rename. They are read-only to ROMs.
3. **ROM-owned working files** (drafts, user notes): written by the ROM. The host's `rrcp-sync` syncs them.
4. **Multi-account utilities**: account subtrees `<working-root>/<account-id>/` listed in `accounts.tsv`. `spool/out/` jobs are tagged `account: <account-id>`.
5. **`sys/` system tree**: host-owned. ROMs write only its documented control files.

### 2.5 The ROM-visible working directory

```text
<working-root>/
├── <data files / Maildirs / account subtrees>/
├── spool/
│   ├── ctl                  read-only (host-maintained): routes & link status
│   ├── out/<route>/<seq>.msg
│   ├── in/<route>/<seq>.msg
│   └── tmp/
├── blobs/                   large payloads, by reference
├── factotum/                synthetic VFS when granted (§3)
├── sys/                     policy-gated system tree (§2.3)
├── notify/                  notification Maildir (§8.1)
├── graphs/                  bundle's host graph: host-owned, read-only (§2.2)
├── .theme                   Varvara theme file (§8.3)
├── .snarf                   host-level clipboard bridge (§8.4)
└── <utility-id>.state       UI state snapshot (app.md §7.4)
```

The spool message format, limits (2048 bytes max per message, 32 pending per route), sequence counters (per-route/per-direction `.seq` dotfiles, eight-digit ids wrapping after `99999999`), delivery semantics (no immediacy, graded, retention classes), and the flat `key: value` body grammar are normative in `utility.md` §7.6 and `components.md` §4. The host graph's `mailbox/*` components implement them. SPEC does not restate them.

### 2.6 Durability

* **Bounded flush.** File-device writes MUST reach durable storage within a bounded interval. **DEFAULT**: flush within one second of the write, or before any suspend or teardown, whichever comes first. A suspend or crash MUST NOT lose writes the ROM observed as successful beyond the last flush point. Batching beyond the bound is a recorded deviation. **Durable** means the write survives host process death. Where the platform's storage has write-back caches, the durability boundary is the flush point the platform documents (fsync or journal commit). A write acknowledged at the File device but not yet durable is within the flush bound, not lost.
* **Host-owned stores** are never ROM-visible, with the one read-only exception of §2.2 (`graphs/`, and `.kv/` is absent from the ROM view entirely). They include the Factotum keyring, Dacar store artifacts, RNS caches, context ciphertext, and window-geometry state (plain JSON, atomically written, sane-bounds validated). Host-versioned artifacts may evolve freely. ROM-visible formats do not.
* **Device deviation.** Constrained-device hosts MAY implement the A26 write-back overlay (durable spool on flash, RAM overlay for app working files) as a recorded deviation. The flush bound applies to durable writes only. The overlay's consistency rules live in `platform_*.md`.
* **KV persistence for graphs:** `storage/*` components persist under `.kv/<ns>/<key>` in the working root, MsgPack-encoded (`components.md` §7). They are read-only to the ROM (§2.2).

### 2.7 Untrusted ROMs

ROMs and bundle graphs are untrusted data (`utility.md` §10, A33). **Every host carries an access-control (policy) layer**: a grant function over a provenance record that gates each outbound channel per ROM. **Minimal provenance (core-defined, SD21):** user, device, and `rom_sha256`. Every host, core-only or not, can build this from the loaded ROM bytes and its own identity. The `author` field is `null` until E4's signed-manifest path (`factotum/`, `factotum-like.md` §2.2) establishes it. E5 alone never does. How the ACL layer is built is a host-implementation detail. A per-ROM allow/deny table plus an interactive confirmation prompt is a complete conforming layer. The reference capability system (delegated grants, attenuation, grant sync) is Dacar (`factotum-like.md` §5), required only where a host uses those features. What stays normative is the DEFAULT that untrusted ROMs are isolated (no `factotum/`, no `sys/`, no transports, no external spool routes, no `.snarf` bridge) until granted (SD15). **Every outbound channel is policy-gated by the same provenance.** Direct transports (§1.4), spool routes, and Factotum capabilities are granted per ROM. The sandbox's filesystem paths are the only channel always available.

## 3. The synthetic `factotum/` VFS (extension E4)

The ROM-facing contract is normative in `factotum-like.md` (`100K`). This section states the host's obligations. *Degradation:* hosts MAY omit the service entirely (no `factotum/` directory). ROMs treat a failed `factotum/ctl` read as an empty capability set.

* A host **providing the service** implements the synthetic `factotum/` directory (`ctl`, `clone`, `<sid>/ctl`, `<sid>/data`) over the File device, per the Factotum spec's VFS namespace.
* The service MUST implement the required proto registry entries: `ed25519` (`sign`/`verify`), `dacar` (`attenuate`/`verify`), `lxmf-paper` (`seal`/`unseal`), and the host-owned `aead` (`encrypt`/`decrypt`) for at-rest stores. Post-quantum and hybrid suites arrive as new registered protos, never reinterpretations.
* **Provenance.** The host establishes a provenance record (user, device, `rom_sha256`, verified author) before mounting `factotum/`. The mount exposes exactly the capability intersection of user policy (`policy.ndb`), the author manifest (`needs=`), and device context. Anonymous ROMs default to interactive confirmation (`needconfirm`) or denial.
* **Keyring** (load-or-mint, mode `0600`): the identity key, the AEAD master key, and the RRCP namespace salt live in **host-internal storage, physically separate from any mounted tree and not a deny-list within the shared tree**. They are invisible to every ROM-visible mount, including the system chrome's full-tree mount (§2.2). Where `factotum-like.md` §4.5 names them with `sys/`-prefixed paths, those are host-data-root paths, not ROM-visible mounts. The naming discrepancy there is recorded for amendment (SD5).
* **Session lifecycle.** Sessions (`clone` slots `00`-`ff`) are reclaimed automatically when the owning ROM terminates or resets. Constrained hosts provide a **minimum of four concurrently open sessions per ROM**, a per-ROM floor and not a system-wide count. Buffers and keys are zeroized on close, reset, and ROM termination.
* **Streaming minimums.** Hosts accept at least 4,096-byte raw-mode and stream inputs. `mode=stream` incremental hashing works for arbitrarily large files.
* **One engine, two frontends.** Host graphs call the same engine in memory via the `factotum/*` platform components (§4). ROMs see only the VFS. Private key material never crosses either frontend.

## 4. The host-graph and spool contract (extension E7)

*Degradation:* hosts MAY omit the runtime entirely. ROMs queue into `spool/out/` and render `[ QUEUED: NO SPOOLER ]`.

* **The host ships an FBP runtime able to fulfil the interface and behavioral contract.** Which runtime it is, is the platform's choice and is not mandated by this spec. Conformance is defined by what the runtime does, not what it is written in. The runtime MUST load the graph format the bundle ships, today `graphs/host.json` (the JSON graph is the only committed form. The human-editable FBP DSL and its compiler are proposed in `proposals.md` P10. They would replace or complement the JSON form as a deliberate amendment of this document). It MUST implement the audited `100K` platform component set with its pinned port types and semantics (Bang/Bool/Int/Str/Bytes, latch/trigger firing, the standard error envelope, `components.md` §1). It MUST pass the shared fbp-spec conformance suites (§10 there) so one graph runs on any conforming host. Runtime parity keeps graphs portable: the audited set exists in at least two runtimes. A host's runtime must support every graph it is asked to serve. Constrained runtimes MUST meet the equivalent of the network limits stated in `components.md` §1 (bounded nodes, edges, and messages, cooperative scheduling), whatever their configuration mechanism.
* No mode flags. The standard error envelope. The five wire-safe port types.
* **Boot beside the ROM.** When an installed bundle ships a host graph inside its working directory, the host boots it over the app's own working root (the same root the ROM's File device resolves against). A missing or failing graph NEVER blocks the ROM. The graph is a feature ladder, and the ROM stays usable standalone.
* **`spool/ctl` materialization.** While a host graph serves the app, the host materializes `spool/ctl` with a `status=` line and one `route=<name> state=<state>` line per advertised route (`local` when fulfilled locally, `mesh-queued` when forwarded). This is the `key=value` grammar of `utility.md` §7.6 (A40), distinct from the system-tree `key:value` grammar. The host removes the file when it stops serving the app. Absence means `[ STANDALONE ]`. The exact `status=` value spelling is not frozen (SD6).
* **Spool fulfillment.** Host graphs drain `spool/out/` (validate against the message schema, attach provenance, route to local adapters or wrap in RRCP envelopes toward a companion), populate `spool/in/` via atomic staging, and maintain the `.seq` counters. The constrained-device graph (`graphs/device.json`) forwards jobs unvalidated. The companion (`graphs/companion.json`) validates on arrival (A33).
* **Delivery semantics** are store-and-forward with no immediacy. Jobs may drain now, tonight, or via a sneakernet courier. Any job may fail into an error envelope or tombstone. Grades (`0/A/G/W`) trade link cost for completeness. Retention classes (`replace`/`ttl`/`append`) bound reconnection backlog. ROMs and graphs never block on delivery and never promise the user immediacy. The wire formats live in RRCP `SPEC.md`, and the component contracts in `components.md` §6.
* **No runtime-specific components.** Graphs use only the audited component set. Utility-specific components in a bundle's FBP runtime language are the recorded Deviation (A19) and restrict the bundle to platforms whose runtime speaks that language.

## 5. Networking and transports

* **One identity per install (conditional).** Wherever the host carries identity at all (Factotum, an RNS stack, any identity-dependent service), the host keystore is the single root of identity: one X25519+Ed25519 Reticulum identity (16-byte hash, 32-hex) per install, loaded-or-minted by Factotum and shared by the transport and both Factotum frontends (`utility.md` §10). One installation is one identity regardless of how many people use it. Volvelle is a single-user personal platform, and the identity belongs to the installation. The `user` of the provenance record (SD21) is that installation's **local principal**: the device owner on dedicated hardware, or the host OS user account or profile on multi-user desktops. It is a provenance name, never a second Reticulum identity. Presence is a deliberate act: announces happen on deliberate schedules, never ambient. A core-only host carries no identity and no keystore. Identity-dependent services are absent and degrade (E4/E7).
* **Single transport owner (conditional, E8).** Where a host runs multiple host processes that can run ROMs, the processes elect one transport owner via a host-local mutual-exclusion mechanism. They share Reticulum and Factotum state over a host-local channel. Ownership is advisory, and failover is required: when the owner dies, the host releases its exclusion and another process acquires it. A ROM's Console transport request is fulfilled by the owning host. A ROM's direct stream never contends with the RNS stack for the same hardware. A single-process host has no election to run (E8 degradation). The concrete mechanism is platform detail (`platform_*.md`).
* **Connectivity states.** Host state supplies the vocabulary ROMs render. It includes the link-state enum `0..5` (`OFFLINE`, `GATEWAY`, `HEARD`, `PATH`, `LINK`, `DENIED`, `components.md` §5) rendered as `[ OFFLINE ]` to `[ DENIED ]`. `[ STANDALONE ]` is the no-host badge outside the enum. The capability-degradation badges `[ QUEUED: NO SPOOLER ]` (`app.md` §7.5) and `[ NO PLUMB ]` (`app.md` §7.6) complete the vocabulary. Division of labor: the host exposes state via `spool/ctl` and `sys/`. ROMs render it.
* **Owner death.** When the transport owner dies, attached ROMs observe their Console links go dead (`0x15` changes to `0x00`) and reconnect through the successor owner. A failed dial is a normal failure, never a crash.
* **Announce stamps.** Proof-of-reach stamping may defer announces, path requests, and link-request key generation by minutes. Hosts surface `announce:stamping` with an ETA and never render it as a fault (§2.3).
* **Announce intake.** Hearing announces is passive. Only the node's own announces are deliberate acts (§5's presence rule). Intake updates the host's RNS caches and the owning bundle's materialized heard table (`comms.md` §2.4). It writes no notification and never wakes a suspended VM on its own. Announce churn on a busy hub therefore costs no wake cycles (§7.1). Foreground surfaces refresh through the ordinary file-change wake (E2) where the host provides it.
* **Mesh time.** Where the host's RNS stack offers time sync, the host MAY adopt mesh time under a quorum policy: independent sources agreeing within tolerance, optionally restricted to trusted-node authorities (`system-apps.md` §4). Adoption sets `sys/clock/now` `source:mesh` and carries the §2.3 clock-honesty duties (re-announce after the jump, bookkeeping shifted by the delta).
* **Sneakernet.** Plain files on dumb media (USB, microSD) are a supported bearer. All intelligence is at the endpoints. Custody follows the RRCP sneakernet profile, and the xferlog records the physical bearer.

## 6. Lifecycle, launch, and deep links

### 6.1 Launch modes

| Mode | Behavior |
|---|---|
| Full shell | Boots `status.rom` (VM #1) and `launcher.rom` (VM #2). `Alt+Esc` returns to launcher |
| Single-ROM | Boots the given ROM full-screen (no chrome). Restarts on halt, and `Alt+Esc` restarts. Ignores the `launch` app-switch contract |
| Headless / console | `Screen` uninitialized (`width == 0`). Console or TUI front-end. argv deep links. Exit code from `System/state` |

### 6.2 App switching

The target app-switch contract is `sys/ctl` (`exec <path>`, `home`, `sleep`, §2.3). The M1 web host's interim `launch` file contract is valid until the system-tree host lands on that platform (SD7). Under that contract, the launcher ROM writes the selected app id to a `launch` file, and the host consumes it. A conforming host MUST honor `sys/ctl` when its system tree is mounted.

* **Boot-time resume (quick resume).** The host records which ROM was foreground across restarts (host-side state, one slug). After an unplanned restart (§1.7), a full-shell host MUST offer one-action resume of the interrupted session. DEFAULT is the launcher suggestion surface (`launcher.md` §4.2, `context.md` §8): the interrupted session carries strong recency weight, so it surfaces at the top of the suggestion row wherever no stronger declared or observed context applies (`context.md` §2). A host without the context extension — and any host — MAY instead relaunch the interrupted foreground ROM directly after unlock. Single-ROM modes simply restart their ROM (§6.1). Completing the resume is the ROM's own last-value state restore (`app.md` §7.4) and, where delivery is pending, the §6.3 boot delivery of `open`: the reboot costs the user at most an unlock plus a relaunch, never re-entry of context.

### 6.3 Deep links: the open request

One semantic contract, four transports (`app.md` §7.6, D27): stock-emulator argv (Console type `0x2`), the host-written `open` file, `sys/plumb` messages, and `volvelle://<slug>/open?<key>=<value>` URIs. Host duties:

* Translate URIs (and OS file-open intents) into the target's `open` file **atomically** before exec or wake.
* **URI hygiene:** percent-decoded query keys and values MUST NOT contain newlines or control characters (`0x00-0x1f`, `0x7f`). Hosts reject the URI (or the offending parameter) outright. The corpus tests rejection, never sanitization. Each decoded key and value is capped at 255 bytes. The whole `open` file is capped at 2048 bytes. The common keys (`path`, `cursor`/`line`/`col`, `page`, `mode`) are reserved. Unknown keys pass through verbatim for the ROM to ignore.
* **URI parsing rules (pinned, SD23):** a duplicate query key rejects the URI (first occurrence wins is not a behavior to infer). Parameter order is insignificant. Malformed percent-encoding (`%` not followed by two hex digits) rejects the URI. `+` is a literal plus, and form-encoding's space translation is NOT applied. Decoded strings MUST be valid UTF-8, or the URI is rejected. A fragment component (`#`) rejects the URI. Keys are case-sensitive. The slug is matched against the `^[a-z0-9-]{1,10}$` grammar, and an unknown slug queues nothing (the request is dropped with a host-side log, like an unresolvable plumb).
* **Locked behavior:** while the lock screen is up, `exec` and `open` delivery queue until unlock. An incoming deep link never bypasses the lock. The pending queue is bounded: **one `open` request per target**. A newer request replaces a queued older one. After unlock, the host delivers the queued request and the ROM consumes it normally. Whether an external `volvelle://` URI may foreground an unlocked app without confirmation is a policy question. DEFAULT is that OS-initiated URIs behave like the user tapping the app (trusted user action), and policy MAY require confirmation per ROM provenance.
* Deliver `open` at boot. Deliver to already-running targets by any host-initiated wake. The file-change wake (E2) is one mechanism, but the host that wrote the file MAY wake the target VM directly. Wake-delivery of open requests does not depend on E2.
* Leave consumption (apply known keys, delete the file, ignore unknown keys) to the ROM.

Platform entry points (OS handlers for `.rom` files and `volvelle://` URIs) are platform integration in `platform_*.md` territory.

### 6.4 Installing and reconciling

* ROMs are ordinary files, and there is no gate (D26). A host MAY offer an install convenience for externally-arrived ROMs: copy into `sys/app/<id>/<id>.rom`. The host derives the id from the ROM metadata, lowercased, and MUST validate it against the slug grammar `^[a-z0-9-]{1,10}$`. An id that does not conform is rejected (or the user is asked for a conforming one), never silently mangled into a slug that differs from what ROMs and plumb routing expect.
* Per-ROM packaged modes (single-ROM apps of whatever packaging) exist for distribution convenience. They run the same ROM bytes with the same working-directory layout (§2.5) and no system chrome.
* Desktop integration (native launchers, shortcuts, file-type registration) is platform detail.

## 7. Power, wake, and suspension (device lifecycle)

### 7.1 Zero-power floor

Hosts on bistable-display, battery-powered devices suspend VMs between events. They hold the display at zero draw between refreshes. They run radios on duty cycles. They schedule bulk work for power surplus (`utility.md` §1). Wake sources: RTC minute and hour arming via `sys/clock/ctl`, radio events (urgent grade-`0` arrivals), and user input.

### 7.2 Lock and deep sleep

**The two lock classes (SD25, normative here).** A **screen lock** is entered by `sys/ctl sleep`, the idle timeout, or a warm-lock action that does not name zeroization. It replaces both VMs with `lock.rom`, keeps the Factotum session key resident, and unlocks via the ring path (`ring <d0> <d1> <d2>`) or the passphrase. A **vault lock** is entered by Softkey 3 (hold) or `Ctrl+Alt+L`, by `sys/factotum/ctl lock`, or by deep-sleep entry. It zeroizes the Factotum session keys. Only the passphrase path unlocks. Deep sleep is always vault-class. `lock.rom` renders once with a full clean refresh in either class and arms its wake per class. Screen lock wakes on minute-boundary arming (`sys/clock/ctl` `+60`). Deep sleep wakes only on top-of-hour (`+3600`), radio events, or user input. During quiet hours (`quiet:`) only urgent sleep refreshes occur. Radio piggyback: a wake already needed by a scheduled RRCP sync or urgent delivery also refreshes the lock card's spool and bulletin strip. Display updates add zero extra CPU wake cycles. An unplanned restart (§1.7, SD42) is vault-class by definition: RAM-resident session keys are gone, exactly as in deep sleep, so the ring unlock is refused for want of a resident key and only the passphrase path unlocks.

**The lock transition is a lifecycle boundary (SD24).** On entry, pending File writes flush first (§2.6). In-flight Factotum operations complete or are cancelled (host choice), with buffers zeroized after. **Factotum calls split by key class (SD39)**. Operations using the *user's session key* (ROM-initiated `factotum/` sessions and user-scoped `factotum/*` graph components) are suspended. They return the denied or needconfirm envelope until unlock, never a crash. Operations using **host-owned keys** (the RNS transport, RRCP store-and-forward custody, and other host-identity work) continue. That is what makes the radio-piggyback sync below possible. Live Console transports close, and ROMs observe `0x15` change to `0x00`. `sys/ctl` and `open` delivery queue until unlock (§6.3). Notifications continue to accumulate in `notify/new/` (the strip is suspended, the Maildir is not). On unlock, vault-class locks re-derive session keys. Screen-class locks resume without re-derivation. Suspended VMs resume, and queued deep links deliver in arrival order. **The screen-lock residency bound:** a screen lock keeps the session key resident for a host-configured interval (DEFAULT 24 h). After that interval, the host escalates to vault class. Deep-sleep entry escalates immediately.

### 7.3 File-change wake (E2)

A Volvelle host extension: the host watches the `sys/` state files consumed by its resident ROMs (filesystem watcher or bounded mtime poll). It wakes the owning VM when a watched file changes, delivering no ROM-visible device state. The ROM re-reads on its next poll. Hosts without the extension fall back to timer wake only. ROMs MUST NOT depend on the extension (they re-check state files on every wake regardless of cause).

### 7.4 Multi-process coordination (E8)

Host processes sharing one data root elect a single transport owner (§5) and watch `sys/` changes across processes. The mechanism (lock files, sockets, the platform's file-notification API) is platform detail. The obligations are: one transport owner at a time, ownership released on process death, and `sys/` state consistent for every attached process.

## 8. Host services

### 8.1 Notifications (extension E11)

* **The `notify/` Maildir** (`notifications.md` §2): the host writes complete files into `notify/new/` atomically (staging + rename). The foreground ROM consumes by moving to `notify/cur/` or deleting. Format: flat `key: value` headers (`schema: platform/notify`, `id`, `level: info|warn|error`, `source`, `ts`, `title`, optional `action`), blank line, UTF-8 body, final `--end--`, under 2048 bytes. The host signature-verifies remote-origin notifications before writing them.
* **Urgency normalization** and abuse limits (downgrade unknown senders to visual-only, per-source rate limits, and mute and global modes always win) are normative in `notifications.md` §4.
* **The attention actuator** (`sys/buzz`): platform-defined hardware (piezo, speaker, LED, screen flash, vibration). The contract is the cadence request, global-mode gating, and rate limiting. Hosts with no non-visual actuator fulfill with a brief visual pulse. It never blocks a VM. Global modes: `normal`, `watch`, `silent`.
* **`sys/notify/stat`** materializes the unread count for the strip.

### 8.2 The context engine (extension E9)

The host-side context engine (`context.md`) captures events **only at host choke points** (File-device opens, plumb dispatch, ROM lifecycle, daemon activity). ROMs are never instrumented. Host obligations:

* Capture semantics (event = actor / interpretation / manifestation / subject) are contract. Scoring internals are implementation. The same user session produces the same event stream on every conforming host (capture conformance, `context.md` §9).
* `sys/context/` views (`posture`, `space`, `focus`, `related`, `why`, `ignore`) are mounted strictly per capability grant, are read-only to ROMs, are removed at ROM teardown, and are cleaned at next host boot.
* The durable store persists only as ciphertext through Factotum `aead` (store-scoped derived keys). A missing, tampered, or foreign-key blob restores empty, never an error.
* Context never syncs: no spool, no RRCP, no exceptions (CE6).
* The privacy blacklist (`sys/context/ignore`, host-owned) drops matched paths before the ring: never indexed, never scored.

### 8.3 Themes (extension E12)

The theme precedence ladder (`app.md` §5.2) is a host obligation. The ladder is: first, a user-installed `.theme`. Second, absent one, a palette derived from the platform's own dynamic user-color scheme where one exists. Third, the HIG §3 built-ins following system appearance. Fourth, the HIG §3 Day default. Hosts surface the user's single home `.theme` into every ROM's working directory by its literal name. **Byte layout** (SD17, verified against `lib/theme.tal`): six raw bytes are three big-endian 16-bit shorts in **R, G, B** order. Within each byte the high nibble is the even color (0 or 2) and the low nibble the odd (1 or 3). The high byte packs colors 0 and 1, and the low byte packs colors 2 and 3. The ROM only ever sees the 4-color Varvara palette, while the host maps the active palette onto its own appearance conventions.

### 8.4 Clipboard (`.snarf`, extension E10)

The `.snarf` file in the ROM's working directory is the host-managed bridge to the single system clipboard, a **host-internal clipboard** the host maintains as the intermediary. Where the platform has an OS clipboard, it syncs to the host-internal one under these gates. Where it does not (the device), the host-internal clipboard is the intermediary. The bridge is **directional and gesture-gated in both directions**. The clipboard is a user-held surface, never ambient ROM input:

* **ROM to host clipboard (push, gesture-gated):** the host recognizes a **copy gesture** delivered to the foreground ROM. The gesture is the platform-idiomatic modifier plus `C`/`X` (§1.3's idiomatic-modifier rule: `Cmd+C`/`Cmd+X` on macOS, `Ctrl+C`/`Ctrl+X` on Windows and Linux, `Alt+C`/`Alt+X` on T-Deck Max), or the host-synthesized menu copy binding. That gesture grants the ROM **one clipboard-push opportunity** (SD27). The next qualifying `.snarf` write consumes it. Writes without an outstanding opportunity update the ROM's local `.snarf` only. An unused opportunity expires at the next input event the host delivers to that ROM, or after a host-defined short interval (DEFAULT 10 s), whichever comes first. A programmatic `.snarf` write therefore can never reach the host clipboard without a user gesture behind it.
* **Host clipboard to ROM (pull-on-paste):** the host MUST NOT proactively materialize clipboard contents into ROM-visible `.snarf` files. When a ROM reads `.snarf`, the host serves clipboard content only if it has **delivered a host-recognized paste chord** (the platform-idiomatic modifier plus `V` per §1.3: `Cmd+V` on macOS, `Ctrl+V` on Windows and Linux, `Alt+V` on T-Deck Max, or the host-synthesized menu paste binding) to that same ROM. It serves it **once per chord, as one complete read session**. A serving read is the whole read-to-EOF stream opened by the current `name` write. A ROM reading in chunks (64-byte reads until `success = 0`) sees clipboard bytes throughout that session. The session ends at EOF, a new `name` write, or a switch between read and write on the same device, not at the first read DEO2. After the session, subsequent reads return the file's own content until the next observed chord. The paste opportunity itself expires like its push counterpart: at the next input event the host delivers to that ROM, or after the same host-defined short interval (DEFAULT 10 s), whichever comes first (SD35). A password left in the clipboard therefore reaches a ROM only through an explicit paste the host observed and served once.
* **Untrusted ROMs (§2.7) get no bridge at all.** Their `.snarf` is an ordinary working-directory file with no clipboard sync in either direction. `.snarf` may also be withheld by policy like any other capability.
* On bare emulators, `.snarf` is an ordinary file (both directions are plain file semantics). Format: raw UTF-8 or printable ASCII, no headers or terminators. The 4096-byte cap is the ROM's, and the bridge mirrors it. **Secrets never persist in the ordinary `.snarf` file.** The transient clipboard-served read is a reflection of the host clipboard, never written by the host into the working directory. The constraint of `utility.md` §5 (constraint 13) governs what ROMs themselves persist. Factotum capabilities never flow through it.

## 9. Host classes

How a host is packaged, rendered, or implemented is `platform_*.md` territory. What this spec pins is the **capability envelope** of each host class: which contracts apply, and which degradations are honest for that class:

| Class | Contracts that apply | Notably absent |
|---|---|---|
| **Full-shell host** (system chrome present) | §1-§2 core. E6 dual-VM chrome and E5 system tree implied by the class. E1-E12 otherwise **where implemented** (§0's conditional-obligations rule: the class names what its users get, never converts an optional extension into a core duty) | none |
| **Single-ROM host** (one app, no chrome) | §1-§2 core. E1-E12 where implemented, minus chrome-dependent clauses (status strip focus rules). E5 `sys/` tree where the platform mounts one | E6 |
| **Headless / console host** | §1.1 core, §2 core, Console stdio and argv (§1.4). Screen uninitialized (`width == 0`) | Screen, Mouse, chrome, pointer |
| **Constrained device host** (battery + bistable display + radios) | Full shell plus §7's power/lifecycle duties in full: deep-sleep floor, duty cycles, radio policy, stamp-store persistence (the file-change wake, E2, remains optional per §1.5). Factotum minimums (§3: ≥4 sessions per ROM, bounded buffers) when Factotum is implemented | none |
| **Multi-process host** | §7.4 election/failover obligations (E8) | none |
| **Sandboxed-platform host** (OS-enforced confinement) | §2 core storage over whatever confined storage the OS grants. Deep-link translation over the OS's handler mechanism | Host-owned paths outside the confinement are platform-mapped, never ROM-visible either way |

A platform may span classes (the same runtime as full shell, single-ROM, and headless). The class is a property of the running instance, not the package. Where a class lacks hardware (no radios, no actuator, no pointer), the corresponding `sys/` files report their honest absent state, and the ROM ladder degrades (§0). A class never fakes state it cannot know.

## 10. Conformance corpus

The corpus (`proposals.md` P5.4, grown from `devices.test.rom`) is the executable half of this specification, in two categories:

* **ROM-facing conformance**, the existing corpus: corpus ROMs run under a stock-class runner (headless, AgentTest device installed, console argv, watchdog) and assert observable device behavior: File-device semantics, listing and stat formats (including the `?` fill, zero-padded hex, and the small-buffer rule), sandbox rejections, access-mode enforcement, control-file consumption and message atomicity, per-ROM control instances and global command ordering, deep-link handling and URI hygiene, argv framing, exit codes, HAL events, degradation paths (extension removed gives graceful states), and metadata parsing.
* **Host-service conformance**, black-box integration tests against the host's own surfaces, not through ROMs. These tests reach the lifecycle and security properties that ROM-visible testing cannot reach: Factotum zeroization and keyring isolation, filesystem race resistance (check-and-use atomicity, §2.1), multi-process transport-owner failover, flash durability bounds, notification signature verification, context-engine privacy (blacklist-before-ring, teardown, ciphertext at rest), and clipboard gesture gating. Both categories are part of the same conformance suite. A host passes the corpus only with both.
* Every normative clause above maps to at least one test in one of the two categories. The corpus marks the clauses it exercises; the clause→test map is `docs/corpus.md`.
* Hosts with different FBP runtimes, renderers, and storage backends pass the same corpus. Context capture is conformed by replaying scripted sessions on every host (`context.md` §9).
* **The host-service driver interface is pinned (SD31).** Black-box host-service tests launch an arbitrary conforming host as a process, written in any language, with a minimal harness contract. The host accepts `--root <dir>` (data root), `--headless` (no UI), and `--single-rom <path>` (single-ROM mode). It responds to SIGTERM and SIGINT with a clean shutdown that flushes queued writes (§2.6). Otherwise it exposes no interface the tests depend on. The runner drives everything else through the filesystem and `sys/` tree the tests set up. Reference-host internals are never an interface the corpus may reach.
* Corpus ROMs and test suites are built from source in this repository. The corpus itself is versioned with the spec and never depends on reference-host internals.

## 11. Normative references

This document defines the host surface. The following documents are part of the same platform layer and own their domains:

* `app.md` is the ROM guidelines document: everything inside the ROM (UI, metadata, degradation ladder, deep-link handling, storage discipline).
* `utility.md` is the utility and bundle profile: working directory, spool message grammar, Factotum needs, capability profiles, and bundle packaging.
* `factotum-like.md` is the `factotum/` VFS and proto registry (§3 normatively requires it).
* `components.md` is the platform component set, its conformance suites, and the mailbox and spool conventions (§4 requires the set).
* `launcher.md` is the system ROMs document (`status`, `launcher`, `lock`): their behavior. The host contracts they consume live here.
* `notifications.md`, `context.md`, `file_formats.md`, `fonts.md`, `hig.md`, `comms.md`, and `system-apps.md` are domain specifications.
* The **conformance corpus** (§10, `proposals.md` P5.4) is the executable definition of conformance.
* `proposals.md` is informative context only (P13 provenance, adopted-proposal tracking). It is never normative for host implementers.
* RRCP `SPEC.md` is the spool wire protocol (github.com/bergie/rrcp, CC0, referenced throughout as "RRCP SPEC.md"). It is external, so it is pinned. The vendored engine (`vendor/rrcp`, commit recorded in `vendor/rrcp/VENDOR.md`) pins the wire format. The commit a Volvelle doc first cites is recorded with that citation. Re-vendoring is always a deliberate act (`utility.md` §6.6). Its §2.3 carries the retention classes. Its §10.3 registry carries the Mail (`mail-*`, `profiles/mail.md`) and Content Sync (`content-*`, `profiles/content-sync.md`) profiles as **Draft**: documented, awaiting first reference implementations.

## 12. Decisions and assumptions

Decisions (SD#). Bundle-side decisions remain in `utility.md` §12:

| # | Decision |
|---|---|
| SD1 | `SPEC.md` (repo root) is the normative owner of the host contract. P13's `host.md` name is superseded by it. Cross-references to `launcher.md §1-§2` keep resolving (that document retains its structure as a pointer and summary layer for system-ROM behavior). |
| SD2 | The File device semantics codified here (§2.1) match the upstream-derived portable core: `stat4\tname[/]\n` listings, right-aligned hex stat, `!`/`-` fills, and the `?` fill for sizes that do not fit (verified against the reference core's `put_stat`/`put_statfile`). |
| SD3 | Control-file message atomicity is one message per write DEO2, consumed only between VM events (§2.3). `spool/` messages are single-write creations. |
| SD4 | The console status values are pinned: `0x15` `0x01` live and `0x00` dead, and `0x16` `0x00` success, `0xfe` denied by policy, and `0xff` malformed-unallowlisted (§1.4). Vector-delivery type bytes are `0x17`'s domain. argv framing is the canonical console form: per-byte type `0x2`, `0x3` spacers, `0x4` end marker (SD18). |
| SD5 | The Factotum keyring is host-internal and excluded from every mount. `factotum-like.md` §4.5's `sys/`-prefixed keyring paths are host-data-root paths and get reworded there in the same amendment cycle. |
| SD6 | `spool/ctl` line grammar (`status=` plus `route=<name> state=<state>`, the `key=value` form of `utility.md` §7.6/A40) is frozen. The exact `status=` value is not, until the corpus pins one spelling. Candidate values the corpus will test against: `local`, `online`, `offline`. |
| SD7 | The M1 web `launch` contract is interim (§6.2) and is removed before the platform layer freezes. |
| SD8 | `graphs/` is visible to the ROM read-only (§2.2). `.kv/` is absent from the ROM's File-device view entirely. Graph state is never observable by ROM code, not merely unwriteable. |
| SD9 | The `sys/` tree carries three line forms: scalar `key:value` (no space, host-written), `key=value` attribute records (`sys/rns/state`, `sys/radio/ctl`), and line-oriented commands (`sys/ctl`, `sys/clock/ctl`, `sys/buzz`). Hosts parsing ROM-written control files tolerate optional whitespace after `:`/`=`. Host-written forms are byte-exact and corpus-asserted (§2.3). Values and names carry no ASCII control characters. |
| SD10 | Deep-link `volvelle://` values are hygiened per §6.3: no control characters, 255-byte key/value cap, 2048-byte file cap, reserved keys. Hosts **reject**, never sanitize (the corpus tests one behavior). Deep-link delivery queues while locked. |
| SD11 | OS-clipboard bridging is directional (§8.4): push on ROM write, pull-on-read for paste, and no proactive materialization into ROM-visible files. |
| SD12 | Durability bound: flush within one second or before suspend (§2.6, DEFAULT). Device hosts may deviate via the A26 write-back overlay. |
| SD13 | Tier selection is a total partition with Large > Compact > Regular precedence (§1.2). |
| SD14 | Host classes (§9) are capability envelopes, not package descriptions. Platform implementation detail stays in `platform_*.md`. |
| SD15 | An access-control layer is a host concern (§2.7): provenance, an isolation DEFAULT for untrusted ROMs, and per-ROM grants. Its implementation is free. Dacar is the reference implementation (`factotum-like.md`), not a conformance requirement. A "no-security" host is a policy configuration (grant-everything for trusted ROMs), never the absence of the ACL layer. Deviations are recorded in the bundle README. |
| SD16 | File-device stat hex is zero-padded over all `length` bytes. `?` fills sizes that do not fit. Verified against the canonical `put_stat`/`put_statfile` (upstream uxn). |
| SD17 | The `.theme` byte layout: six bytes are three big-endian 16-bit shorts in R, G, B order. Within each byte the high nibble is the even color (0 or 2) and the low nibble the odd (1 or 3). `lib/theme.tal`'s `theme/apply`/`theme/classify` are the reference. |
| SD18 | argv framing follows the canonical Varvara console (`CONSOLE_ARG` `0x2`, `CONSOLE_EOA` `0x3`, `CONSOLE_END` `0x4`). The earlier "final type `0x2`" wording in `app.md` §7.6 was wrong and is fixed. |
| SD19 | File-device `delete` follows the canonical `unlink`: files and empty directories only. Recursive removal is host-side cleanup, never ROM-visible (correcting this document's earlier recursive claim). |
| SD20 | `sys/` control files are served from RAM-backed storage where the platform allows (§2.3). Flash residency is a recorded platform limitation (SA5). |
| SD21 | Minimal provenance is core-defined (§2.7): user, device, and `rom_sha256`. The `author` field is `null` until E4's signed-manifest path establishes it. E5 alone never does. A core-only host builds a complete provenance record without any crypto service. |
| SD22 | Writable `sys/` control files are per-ROM synthesized instances (§2.2). Two ROMs never share one message slot, so concurrent writers cannot silently lose each other's commands. State files stay shared read-only. |
| SD23 | Deep-link URI parsing is pinned (§6.3): duplicate keys reject, order insignificant, malformed percent-encoding rejects, `+` is a literal plus, decoded values must be valid UTF-8, fragments reject, keys case-sensitive. |
| SD24 | The lock transition is a lifecycle boundary (§7.2): flush, then Factotum quiesce, then transports close, then delivery queues, then unlock resumes in arrival order. |
| SD25 | Two lock classes (§7.2): screen lock (idle timeout, `sys/ctl sleep`) keeps the session key resident, so the ring unlock works. Vault lock (Softkey 3, `sys/factotum/ctl lock`, deep sleep) zeroizes it, so only the passphrase unlocks. |
| SD26 | Platform-conventional chords (for example macOS `Cmd+C`) are permitted **additions**. Hosts MAY map them onto the same Varvara events their Volvelle bindings deliver: a second way to invoke the same action, never a new one. They MUST NOT shadow or redefine a Volvelle-specified binding (§1.3). |
| SD27 | Clipboard push is gesture-gated symmetrically with pull (§8.4): a host-recognized copy chord grants one push opportunity, consumed by the next `.snarf` write. Expiry is at the next delivered input event or a short interval (DEFAULT 10 s). |
| SD28 | Global command ordering (§2.2): per-ROM control messages are applied independently. Shared-state operations serialize in a host-defined deterministic order (DEFAULT: arrival order across ROM instances). |
| SD29 | Console transport: the request is capped at 264 bytes including NUL (`nc ` plus a 253-byte DNS name, a space, a port, and NUL). `0x16` splits connect timeout (`0x03`) from stream-busy (`0x04`). DNS resolution runs inside the bounded connect window (§1.4). |
| SD30 | Cross-mount `sys/fs/mv` stages on the destination filesystem: copy to `<dst>.tmp`, atomic rename, then unlink `src` (§2.3). This preserves the no-partial-read guarantee across filesystems. |
| SD31 | The host-service conformance driver interface (§10) is the **process-host** form: `--root`, `--headless`, `--single-rom` and a clean-shutdown signal contract. Non-process hosts (PWA, firmware) implement equivalent platform adapters: programmatic entry points and an input-injection channel defined in their `platform_*.md`. The input-gating tests run against them through those adapters. Nothing else of the host is an interface the corpus may reach. |
| SD32 | The transport dial is asynchronous (§1.4): `exec` returns immediately, `0x15` enters `0x02` connecting, and every link-state change (dial success, dial failure, reset, EOF) fires the vector as a link event (type `0x0`). Transport data bytes arrive at type `0x1`, the same as stdin. |
| SD33 | Sensitive shared-state verbs (`sys/ctl` exec/home/sleep/hibernate, radio airplane, Factotum lock, `alarm` cadence) are granted to the foreground ROM and system chrome by DEFAULT. Background writes are dropped with a host-side log (§2.2). |
| SD34 | `sys/clock/ctl` `+<sec>` arms a wake **per requesting VM** at the next boundary that is a multiple of `<sec>`. A new write replaces only that ROM's armed timer (§2.3). |
| SD35 | Paste grants expire like push grants: at the next delivered input event or a short interval (DEFAULT 10 s) (§8.4). |
| SD36 | Read sessions pin by inode until EOF or a new `name` write (§2.1). There is no per-chunk re-resolution, so renames never rewire an open session. |
| SD37 | Hard links are covered by the check-and-use containment property (§2.1): a hard link planted inside the working directory granting access to an inode outside it fails the property the same way a symlink escape does. |
| SD38 | Producer cancellation rides consumer authority (§2.1): a cancel is a control job the owning consumer honors (`system-apps.md` §5), never a raw producer delete. Hosts garbage-collect stale `.tmp` staging siblings after a bounded window (DEFAULT 1 h). |
| SD39 | Factotum calls split by key class at lock (§7.2): user-session-key operations suspend until unlock. Host-owned-key operations (RNS transport, RRCP custody) continue. This enables the radio-piggyback sync while locked. |
| SD40 | The stock-tooling invariant (§1.1): the Uxn specification is `0K` (frozen forever) and the Varvara specification `78K`. Both are strictly cooler than this layer and not Volvelle's to change. Every ROM assembles with stock Uxn tooling and runs identically on a stock VM. All Volvelle capability beyond the stock devices is a host-side contract through the stock devices (the extension-registry and Console-pads pattern). Vendored tooling forks stay byte-compatible with stock. Upstream may cool further (Varvara, never Uxn). The platform adapts to upstream, never the reverse. A ROM or host feature that requires a VM or spec change is non-conforming by definition. |
| SD41 | Host-recognized chords (the Tier-A intercepts and the host-fulfilled gestures, §8.4) use the platform's idiomatic shortcut modifier: `Cmd` on macOS, `Ctrl` on Windows and Linux desktops, `Alt` on T-Deck Max. `platform_*.md` pins the concrete forms. The modifier is host UX for host-consumed gestures and never reaches the ROM as a Varvara modifier bit. ROM-facing bindings keep the Varvara-canonical `Ctrl`/`Alt` vocabulary (§1.3). |
| SD42 | The unplanned whole-host restart (power loss, watchdog, a non-interceptable hardware reset button such as the T-Deck Max's side RESET, §1.7) is a routine lifecycle event, never an error path. The host boots through its standard launch mode under vault-class lock semantics and owes the §6.2 boot-time-resume duty. ROMs gain no new duty: every-mutation persistence (`app.md` §7.4) and the §2.6 durability bound already make suspend, crash, and reset indistinguishable to a ROM. |

Assumptions (SA#). They are provisional while the layer is unstamped:

* **SA1**: E-ink refresh cadences, quiet-hour defaults, and partial-refresh thresholds are platform configuration, never spec constants (§1.2 aligns).
* **SA2**: Transport-owner election mechanisms are conventional, not wire formats. Only the election semantics (§5, §7.4) are contractual.
* **SA3**: The corpus may assert cross-host determinism for capture semantics only where the underlying clock and scheduling are controllable. Timing-dependent assertions use injected clocks.
* **SA4**: Hosts without non-visual actuators fulfill buzz cadences with a visual pulse. The corpus asserts the gating, not the actuator hardware.
* **SA5**: Flash remanence of consumed control files applies only where a platform cannot serve them from RAM-backed storage (§2.3). It remains acceptable at this layer until a dedicated secure-unlock channel exists.

## 13. Preservation-guarantee audit (P13)

The audit runs at each release. The honest open item is recorded, not hidden.

* **Keep**: the repository is the complete archive: source, tests, docs, vendored dependencies, licenses, toolchains, all readable offline.
* **Build**: the bootstrap path needs no network and no vendor accounts: vendored assemblers, committed ROM artifacts, and the C99 and ES2022 language tiers (`file_formats.md` §6).
* **Behavior**: this document and the corpus exist and are complete against each other. At least one implementation beyond the reference passes the corpus.
* **Governance**: every spec is CC0. Bundles are data with no gatekeeping runtime. The frozen Varvara core upstream is small enough to reimplement. No single organization controls anything an independent maintainer could not fork. **Open item:** 100r stewards upstream uxn/Varvara. Volvelle's mitigation is the shallow fork point, not ownership.
