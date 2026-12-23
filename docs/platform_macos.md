# Volvelle on macOS (`Volvelle.app`)

*How to package and run the Volvelle shell (`org.volvelle.Shell`) as a native macOS application bundle that opens `.rom` files, handles `volvelle://` URIs, installs individual ROMs as Spotlight-launchable macOS apps, and runs CLI/TUI ROM variants in Terminal.*

Rather than packaging each Varvara ROM as a standalone macOS application with separate code-signing identities and duplicated runtimes, the macOS platform ships a single universal (`arm64` + `x86_64`) application bundle (`Volvelle.app`) under `platform/macos/`:

| Component | Role |
| --- | --- |
| `Volvelle.app` (`org.volvelle.Shell`) | Single macOS `.app` bundle containing `volvelle-host` (GUI), `volvelle-cli` (headless/TUI), `status.rom`, `launcher.rom`, bundled core ROMs, and the shared `sys/` system tree |
| `Info.plist` UTI & URL handlers | Registers `org.volvelle.uxn-rom` (`*.rom`) in Launch Services and `volvelle://` deep links via `NSApplicationDelegate` |
| Lightweight `.app` trampolines | Generates minimal `~/Applications/Volvelle/<Name>.app` bundles with `.icns` icons extracted from ROM metadata so individual ROMs appear natively in Spotlight, Dock, and Finder |
| `volvelle-cli` & `PATH` shims | Runs headless and terminal-UI ROMs (for example `edit`) natively in `Terminal.app`, `iTerm2`, or over SSH without initializing Cocoa or WindowServer, and generates executable shims for CLI-capable ROMs |

Both binaries compile the same native C/C++ core as Linux and Android (`libuxn`, `MicroFlo`, [MicroReticulum](https://github.com/attermann/microreticulum), `monocypher`). `volvelle-host` renders via [SDL2](https://www.libsdl.org/) wrapped in a thin Objective-C/Cocoa `NSApplication` bridge (with a clean renderer abstraction ready for future Metal/CoreGraphics replacement), while `volvelle-cli` links only POSIX/Foundation libraries so it runs in non-GUI sessions. No WebView or JavaScript VM is used. Until upstream [MicroFlo #202](https://github.com/microflo/microflo/pull/202) (`modernize`) is merged and released, the vendored `MicroFlo` builds from that branch rather than a tagged release.

## Why a Single Shell App Bundle

* **Zero per-ROM packaging or signing friction**. Distributing a `.rom` over HTTP, Gemini, Git, or an RRCP spool requires no Xcode project, `.icns` asset catalog, or Apple Developer notarization ticket per ROM.
* **Shared `sys/` tree & single transport owner**. All launched GUI and CLI/TUI ROMs share `~/Library/Application Support/Volvelle/sys/` (the on-disk home of the system tree, never visible to ROM code), sharing user documents (`apps/<id>/`), RRCP spools (`sys/rrcp/spool/`), ROM store packages, and the Factotum keyring. Multiple windows and terminal sessions (`volvelle-host` and `volvelle-cli` instances) coordinate over `$TMPDIR/volvelle-<uid>/` using `flock()` on `transport.lock` and a local Unix domain socket (`rns.sock`), while watching `sys/` changes via `kqueue` / `FSEvents`.
* **Native macOS GUI and Terminal presence without duplication**. Installing or pinning a ROM inside Volvelle generates a tiny (~12 KB) trampoline bundle under `~/Applications/Volvelle/<Name>.app` for Spotlight/Dock launching. When the ROM supports CLI/TUI execution, it also generates an executable `PATH` shim in `~/.local/bin/<id>` (or `~/Applications/Volvelle/bin/<id>`) delegating to `volvelle-cli`.

## Distribution & Sandboxing Posture

`Volvelle.app` targets **unsandboxed, Developer ID-signed and notarized `.dmg` / Homebrew Cask distribution** rather than the Mac App Store:

* **Why unsandboxed (`com.apple.security.app-sandbox` omitted):** Volvelle executes arbitrary user-installed Varvara ROMs, syncs live Markdown and RRCP spools across user-selected directories (such as Syncthing folders), spawns local trampoline bundles in `~/Applications/Volvelle/` and CLI shims in `~/.local/bin/`, edits arbitrary working-directory files from Terminal via `volvelle-cli`, and binds local TCP/UDP network interfaces for Reticulum mesh routing. Mac App Store review guidelines prohibit apps that download and execute dynamic bytecode/ROMs, and App Sandbox restrictions block `~/Applications/` bundle generation, arbitrary CWD file access from CLI shims, and unrestricted local sockets without per-file Security-Scoped Bookmarks.
* **Hardened Runtime (`--options runtime`) & Notarization:** Even without App Sandbox, Apple notarization requires Hardened Runtime. Because `libuxn` interprets Varvara bytecode in software without JIT compilation, `Volvelle.app` and `volvelle-cli` require **zero** JIT or unsigned-executable-memory entitlements. They need only `com.apple.security.network.client` and `com.apple.security.network.server` (if entitlements are declared at all).
* **Implications for future sandboxed builds:** If a restricted App Store build is ever pursued, the data root must move inside `~/Library/Containers/org.volvelle.Shell/Data/`, external folder sharing must adopt `NSOpenPanel` + Security-Scoped Bookmarks (mirroring Android's SAF model), per-ROM Spotlight launchers must fall back to `CSSearchableIndex` (CoreSpotlight) entries opening `volvelle://<id>/open` instead of writing `.app` bundles to `~/Applications/`, and `volvelle-cli` would be restricted to files explicitly passed as command-line arguments (resolved via macOS's sandbox path-extension mechanism) rather than arbitrary working-directory traversal.

## Opening `.rom` Files & `volvelle://` URIs

`Volvelle.app/Contents/Info.plist` registers two Launch Services integrations on installation:

1. **Uniform Type Identifier (`UTExportedTypeDeclarations` + `CFBundleDocumentTypes`)**. Declares `org.volvelle.uxn-rom` conforming to `public.data` with extension `rom` (`*.rom`) and `LSHandlerRank = Owner`. Double-clicking a `.rom` in Finder or running `open foo.rom` invokes `application:openURLs:` in the Cocoa delegate.
2. **Custom URL Scheme (`CFBundleURLTypes`)**. Registers `volvelle` (`volvelle://<id>` and `volvelle://<slug>/open?<key>=<value>`). The Cocoa delegate translates query parameters into the target ROM's `open` file (`launcher.md` §2.8) before exec or window focus.

### GUI Launch Modes & Platform Behavior (`volvelle-host`)

* **Full shell (`Volvelle.app` / `volvelle-host`)**. Boots `launcher.rom` beneath the `320×16` `status.rom` bar.
* **Single-ROM mode (`volvelle-host --app <path-or-id>`)**. Boots the specified ROM directly with working directory mapped to `~/Library/Application Support/Volvelle/apps/<id>/`, compositing `status.rom` (`320×16`) above the `320×224` app viewport.
* **Keyboard & Command-key mapping.** **Option+Esc (`Alt+Esc`)** is the host intercept (`launcher.md` §1.3). In the full shell it returns to `launcher.rom`, and in single-ROM mode it restarts the ROM. Bare `Esc` is always delivered to the ROM (`HIG` §5.2). Standard macOS shortcuts (`Cmd+A`, `Cmd+Q`, `Cmd+W`, `Cmd+M`) are handled cleanly, so `Cmd` does not collide with Varvara's `Ctrl`/`Alt` controller bits (`Controller/button`).
* **Host gestures use the macOS-idiomatic modifier** (SPEC.md §1.3, SD41). `Cmd+Esc` returns to `launcher.rom` in the full shell and restarts in single-ROM mode. `Cmd+Space` toggles the status strip and its focus. `Cmd+T` cycles the font-scale step. `Cmd+C`, `Cmd+X`, and `Cmd+V` are the gesture-gated clipboard chords (SPEC.md §8.4). The host consumes these chords. The ROM never sees `Cmd` as a controller modifier, and the granted opportunity expires at the next delivered input event or after 10 s, whichever comes first. The `Alt+` spellings (`Alt+Esc`, `Alt+Space`, `Alt+T`) remain honored synonyms of the same actions.
* **Restart-on-halt & window geometry**. In single-ROM mode, writing `System/state` restarts the ROM instead of returning to `launcher.rom`. Each ROM's last window frame (`NSWindow` screen coordinates and backing scale factor) is persisted in `~/Library/Application Support/Volvelle/state/<id>.json` (`app.md` §7.4) so relaunch restores exact placement across Retina and external displays.
* **Clipboard bridge (`.snarf`)** (SPEC.md §8.4). The bridge is gesture-gated in both directions: a `Cmd+C`/`Cmd+X` chord grants the foreground ROM one clipboard-push opportunity (the next qualifying `.snarf` write pushes to `NSPasteboard.generalPasteboard`, `NSPasteboardTypeString`), and a `Cmd+V` chord grants one served read session (the host serves clipboard bytes for that session and never materializes them into the ROM-visible file). Untrusted ROMs (§2.7) get no bridge in either direction.
* **Appearance (`NSAppearance`) & accent color**. Absent a user-installed `.theme` (`app.md` §5.2), the host seeds the theme from the user's system accent color ([`NSColor.controlAccentColor`](https://developer.apple.com/documentation/appkit/nscolor/controlaccentcolor), filling both Day and Night sides), and otherwise selects Day/Night palette polarity from `AppleInterfaceThemeChangedNotification` (`NSAppearanceNameDarkAqua` vs. `NSAppearanceNameAqua`) HIG §3 built-ins, while exposing only the standard 4-color Varvara palette to the ROM (`HIG` §3).
* **External `.rom` install prompt**. When opened from outside `sys/app/` (for example `~/Downloads/foo.rom`), `volvelle-host` runs the ROM immediately and offers an **"Install to Volvelle"** action that copies it to `sys/app/<id>/<id>.rom` (`launcher.md` §2.6) and creates a Spotlight launcher bundle (plus a CLI shim if the ROM declares CLI/TUI support).

## CLI & TUI Apps (`volvelle-cli`)

To support terminal-native variants specified by the Volvelle app guidelines (`app.md` §7.8, such as `edit` over SSH or in `Terminal.app` / `iTerm2`), `Volvelle.app/Contents/MacOS/volvelle-cli` provides a standalone headless/TUI runtime sharing the exact same `libuxn`, `MicroFlo`, `MicroReticulum`, and `sys/` storage code as `volvelle-host`, compiled without SDL2 or `NSApplication`:

### Terminal & Device Semantics

* **Headless / TUI Console (`uxncli` + escape sequences)**. Wires `stdin`, `stdout`, and `stderr` directly to the Varvara Console device (`0x10`-`0x1f`). When `isatty(STDIN_FILENO)` is true, `volvelle-cli` puts the terminal into raw mode (`tcsetattr`, restored on exit or `System/state` halt), advertises terminal dimensions via Console resize vectors on `SIGWINCH`, and maps terminal input sequences to Varvara Console/Controller events so full-screen TUI ROMs adapt cleanly to window resizing.
* **Zero WindowServer dependency**. Leaves the `Screen` device uninitialized (`Screen/width = 0`, `Screen/height = 0`), allowing ROMs and CLI subcommands (`volvelle ls`, `volvelle install`, `volvelle open <uri>`) to execute over SSH, inside `tmux`, or from automated shell scripts without a macOS Aqua GUI session.
* **Dual-mode & split-artifact ROM resolution**. When invoked for an installed app (`volvelle-cli --app <id>`), the runtime checks `sys/app/<id>/` for an explicit terminal variant (`<id>-cli.rom` or `cli.rom`) first, falling back to `<id>.rom`. Single-binary dual-mode ROMs can inspect `Screen/width` at `|0100` reset (`0` in `volvelle-cli`, `320` in `volvelle-host`) to branch between TUI Console rendering and 2-bit graphical `Screen` rendering.
* **File device scoping in Terminal**. When launched by installed app ID (`volvelle-cli --app <id>` or via a `<id>` `PATH` shim) with positional file arguments (for example `edit README.md`), `volvelle-cli` resolves relative CLI arguments against the caller's current working directory (`getcwd()`) and mounts the target directory/files into the ROM's File sandbox alongside `apps/<id>/` state. This preserves standard Unix CLI ergonomics while keeping `sys/` invisible to ROM code.
* **Clipboard & transport parity**. Bridges `.snarf` reads/writes to `/usr/bin/pbcopy` / `/usr/bin/pbpaste` (or OSC 52 over SSH when `$SSH_TTY` is set) and joins `$TMPDIR/volvelle-<uid>/transport.lock` + `rns.sock` so terminal apps share the active Reticulum node and Factotum keyring with open GUI windows.

### Exposing `volvelle` and Per-App Commands on `PATH`

* **Primary `volvelle` CLI entry point:**
  * **Homebrew Cask** links `Volvelle.app/Contents/MacOS/volvelle-cli` to `$(brew --prefix)/bin/volvelle` (and `volvelle-cli`) via `binary` stanzas.
  * **`.dmg` installs** expose an "Install Command Line Tools…" item in the `Volvelle` application menu that creates a symlink at `/usr/local/bin/volvelle` (or `~/.local/bin/volvelle` if `/usr/local/bin` is not writable) pointing to `Volvelle.app/Contents/MacOS/volvelle-cli`.

* **Per-app CLI shims (`~/.local/bin/<id>`):** When installing a ROM that bundles `<id>-cli.rom` or declares CLI/TUI capability in its `|0100` metadata (or when invoked via `volvelle install --cli <rom>`), `volvelle-host` / `volvelle-cli` writes an executable shim to `~/.local/bin/<id>`. The shim resolves the bundle deterministically (`/Applications/Volvelle.app` first, then `~/Applications/Volvelle.app`) with a plain dotfile override (`~/.volvelle/host`, one path per line) for non-standard installs. No Spotlight queries and no `mdfind`:
```sh
#!/bin/sh
APP_BIN="/Applications/Volvelle.app/Contents/MacOS/volvelle-cli"
if [ ! -x "$APP_BIN" ] && [ -x "$HOME/Applications/Volvelle.app/Contents/MacOS/volvelle-cli" ]; then
  APP_BIN="$HOME/Applications/Volvelle.app/Contents/MacOS/volvelle-cli"
fi
if [ -f "$HOME/.volvelle/host" ]; then
  APP_BIN="$(head -n 1 "$HOME/.volvelle/host")"
fi
exec "$APP_BIN" --app edit "$@"

```


Uninstalling the ROM from Volvelle removes both `~/Applications/Volvelle/<Name>.app` and `~/.local/bin/<id>`.

## Network Transports (v1: TCP/UDP-Only)

In v1, `MicroReticulum` and the Varvara Console transport contract (`app.md` §7.3, host contract `launcher.md` §1.4) operate strictly over **POSIX BSD TCP and UDP sockets** in both `volvelle-host` and `volvelle-cli`:

* **Reticulum interfaces (`MicroReticulum`)**. Supports `TCPClientInterface`, `TCPServerInterface`, and `UDPInterface` (including local multicast/broadcast peer discovery on `en0`/`utun*` interfaces), coordinated through the transport-ownership ladder below.
* **Transport ownership ladder (shared `rnsd` first).** A desktop Reticulum deployment is usually one machine-wide `rnsd` (the reference Reticulum daemon) owning the radio interfaces and the shared-instance socket on the loopback (the Python default `127.0.0.1:37428`, overridable with `VOLVELLE_SHARED_INSTANCE_PORT`). `volvelle-host` and `volvelle-cli` attach to whatever shared instance answers (the user's `rnsd` or another Volvelle process) before ever considering running their own transport. Only when nothing answers does the `flock()` election on `transport.lock` pick a transport owner among the running Volvelle processes, which then binds the real interfaces and serves the shared-instance socket for later arrivals. Attaching processes keep their own application identity (destinations and announces derive from the host keystore per SPEC §5, one identity per install); the shared instance owns the network I/O and the path/transport caches. A lost owner is observed as the Console link going dead (`0x15` → `0x00`), and the next launch re-runs the ladder.
* **Multi-window, multi-instance.** Volvelle is a multi-process desktop citizen: several `volvelle-host` windows may run at once, sharing the data root's `sys/` tree under the single-writer rules (SPEC §2.4). The transport ladder arbitrates the radio; the launcher index (`apps.txt`/`apps.meta`) is written staged + renamed so concurrent shells never tear it; window frames are per app id (`state/<id>.json`, last writer wins). Two windows running the *same* app share its working directory and files — the app's own persistence duties (app.md §7.4) govern, and the host applies no additional arbitration. Deep links route through Launch Services to whichever instance the OS chooses.
* **Console transport requests (`nc <host> <port>`)**. Fulfilled natively inside the host runtime using non-blocking BSD sockets (`getaddrinfo` + `connect` / `SOCK_DGRAM`), never spawning `/bin/sh` or `/usr/bin/nc`. Socket connect, close, and error states map directly onto the `0x15` and `0x16` Console status bytes.
* **Deferred hardware transports (serial first)**. When hardware backends are added, USB-Serial LoRa TNCs come first and stay dependency-free. `/dev/cu.*` devices (`/dev/cu.usbmodem*`, `/dev/cu.usbserial*`, `/dev/cu.wchusbserial*`) are plain POSIX BSD device files driven with `termios` on file descriptors, the same code path as Linux and Android, with no `IOKit` or `CoreBluetooth` linkage in `volvelle-host` or `volvelle-cli`. BLE Reticulum (`CoreBluetooth` Nordic UART Service) is layered behind serial under the same transport contract. Until then, any serial or BLE device-attachment verb in the Console transport grammar immediately reports the standard unavailable/error status byte (`0x16`).

## Creating Spotlight & Dock Launchers (`~/Applications/Volvelle/`)

When a user pins or installs a ROM inside Volvelle (from `launcher.rom`, an RRCP spool, `volvelle install`, or an opened `.rom` file), `volvelle-host` generates a lightweight native macOS `.app` trampoline in `~/Applications/Volvelle/<Name>.app`:

1. **Extract ROM metadata (`|0100`, `;meta #06 DEO2`, `app.md` §7.1)**. Reads the ROM's name, summary (Volvelle degree `57` fourth string, falling back to Hundred-Rabbits subtitle), and tag `83` (`24×24` 2bpp Varvara `.chr`, 144 bytes), rendering the bitmap to a multi-resolution `.icns` file (`16×16` through `256×256` nearest-neighbor pixel art, or monogram fallback).
2. **Write trampoline bundle**. Creates:
```text
~/Applications/Volvelle/<Name>.app/
  Contents/
    Info.plist        CFBundleIdentifier=org.volvelle.app.<id>, LSUIElement=false
    MacOS/<id>        executable script/stub invoking Volvelle.app --app sys/app/<id>/<id>.rom
    Resources/app.icns

```


The executable stub invokes `open -b org.volvelle.Shell --args --app sys/app/<id>/<id>.rom` (or executes `Volvelle.app/Contents/MacOS/volvelle-host` directly with `ARGV0` set so macOS displays `<Name>` in the menu bar and Dock).
3. **Register with Launch Services**. Calls `LSRegisterURL()` on the newly created bundle so Spotlight, Finder, and Launchpad index the ROM immediately without requiring a logout.
4. **Reconcile idempotently from `sys/app/`**. On every host launch and `sys/` change notification (kqueue / FSEvents), `volvelle-host` reconciles `~/Applications/Volvelle/` and `~/.local/bin/` against the system tree. Missing trampolines and shims are created, stale ones (ROM bytes or `|0100` metadata changed) are regenerated in place, and orphans whose `sys/app/<id>/` directory disappeared are removed. `LSRegisterURL()` runs only for created or changed bundles. Because `sys/` is the synced artifact (Syncthing folders, RRCP spools), a tree that arrives from another Mac self-heals its Spotlight/Dock/Terminal integration on first launch, and no machine-specific state is involved.

## Renderer Abstraction (SDL2 Now, Native Cocoa/Metal Later)

To start immediately on top of existing macOS `uxn` support while preserving a clean upgrade path to native drawing:

* **Internal `volvelle_renderer` vtable**. `volvelle-host` isolates framebuffer upload, `status.rom` + app viewport compositing, integer pixel scaling, and vsync behind a small C interface (`renderer_init`, `renderer_present_rgba`, `renderer_resize`, `renderer_destroy`).
* **v1 (`renderer_sdl2.c`)**. Uses `SDL2` (`SDL_CreateWindowFrom` attached to a Cocoa `NSWindow` or standard `SDL_Window` with `SDL_WINDOW_ALLOW_HIGHDPI`) and a streaming `SDL_Texture` with nearest-neighbor scaling (`SDL_HINT_RENDER_SCALE_QUALITY=0`).
* **v2 (`renderer_metal.m` / `CALayer`)**. Replaces `SDL2` with a Retina-native `CAMetalLayer` (or `CGImage` / `IOSurface` backing layer) inside an `NSView`, eliminating the external `SDL2` dylib dependency and enabling native macOS window tabbing, full-screen spaces, and ProMotion display sync without touching `libuxn`, `MicroReticulum`, or `volvelle-cli`.

## Repository Layout & Build Workflow

```text
platform/macos/
  Makefile                          builds universal Volvelle.app (GUI + CLI), .dmg, and runs tests
  Info.plist                        UTI (org.volvelle.uxn-rom), volvelle:// URL scheme, bundle metadata
  entitlements.plist                Hardened Runtime network client/server entitlements
  Volvelle.icns                     shell application icon
  src/
    core/                           shared libuxn, MicroFlo, MicroReticulum, sys/ storage, flock/rns.sock
    main_gui.c                      volvelle-host GUI entry point and event loop
    main_cli.c                      volvelle-cli headless/TUI entry point (termios, SIGWINCH, CWD mapping)
    cocoa_bridge.m                  NSApplicationDelegate (openURLs, NSPasteboard, NSAppearance, LSRegisterURL)
    renderer_sdl2.c                 v1 SDL2 nearest-neighbor viewport compositor
    trampoline.m                    ~/Applications/Volvelle/<Name>.app, .icns, and ~/.local/bin/<id> generator
    rom_meta.c                      |0100 metadata + tag 83 2bpp .chr -> RGBA/.icns renderer
  roms/                             bundled status.rom, launcher.rom, phone.rom, lock.rom, edit.rom

```

Building, bundling, and signing locally:

```sh
cd platform/macos
make all        # compiles arm64 + x86_64 volvelle-host & volvelle-cli, assembles ROMs, builds Volvelle.app
make dmg        # creates compressed Volvelle.dmg (and signs/notarizes when SIGN_IDENTITY is set)

```

### Build Configuration (`Makefile` variables)

| Variable | Meaning |
| --- | --- |
| `ARCHS` | Target architectures. Defaults to `arm64 x86_64` (`lipo` universal binaries for both `volvelle-host` and `volvelle-cli`) |
| `SDL2_PREFIX` | Path to static or vendored `SDL2` (`pkg-config --variable=prefix sdl2`). Linked only into `volvelle-host`, so `volvelle-cli` has zero GUI library dependencies |
| `SIGN_IDENTITY` | Optional Developer ID Application certificate string for `codesign --options runtime` (signs `volvelle-cli` inside `Contents/MacOS/` before signing `Volvelle.app`) |
| `NOTARY_PROFILE` | Optional `xcrun notarytool` keychain profile for `.dmg` notarization and stapling |

## Testing

* `platform/macos/test/bundle.test.mjs`. Validates `Volvelle.app/Contents/Info.plist` (`plutil -lint`), UTI and `volvelle://` URL scheme declarations, universal Mach-O slice architectures (`lipo -info` on both `volvelle-host` and `volvelle-cli`), `otool -L` verification that `volvelle-cli` links no AppKit/SDL2 frameworks, and `rom_meta.c` tag `83` `.icns` pixel parity against known ROM metadata blocks.
* `platform/macos/test/host.test.mjs`. Runs `volvelle-host` headlessly (`SDL_VIDEODRIVER=dummy`) to verify `.rom` argument launch, `volvelle://` deep-link `open` file generation, `--app` single-ROM mode (`Option+Esc` restart-on-halt), `flock()` transport election across two instances, TCP/UDP Console transport sockets, and idempotent `~/Applications/Volvelle/<Name>.app` trampoline reconciliation.
* `platform/macos/test/cli.test.mjs`. Spawns `volvelle-cli` attached to a pseudo-terminal (`pty`) to verify `Screen/width == 0` headless detection, `SIGWINCH` resize delivery, dual-artifact (`<id>-cli.rom` vs `<id>.rom`) resolution, CWD file argument mounting, `~/.local/bin/<id>` shim generation (deterministic bundle paths + `~/.volvelle/host` override), and `flock()` socket sharing with `volvelle-host`.
