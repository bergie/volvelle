# Volvelle on Linux (Flatpak)

*How to package Volvelle as a single Flatpak (`org.volvelle.Shell`) that opens `.rom` files and installs individual ROMs as native Linux desktop launchers.*

Instead of packaging each 12 KB Varvara ROM as its own Flatpak with separate OSTree metadata and sandbox boundaries, the Volvelle Linux platform ships a single [Flatpak](https://docs.flatpak.org/) (`org.volvelle.Shell`) under `platform/linux/`:

| Component | Role |
| --- | --- |
| `org.volvelle.Shell` | Single Flatpak containing `volvelle-host`, `status.rom`, `launcher.rom`, bundled core ROMs, and the shared `sys/` system tree |
| MIME & URI registration | Registers `application/x-uxn-rom` (`*.rom`) and `x-scheme-handler/volvelle` on the host desktop |
| Dynamic desktop launchers | Uses [`org.freedesktop.portal.DynamicLauncher`](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.DynamicLauncher.html) (with XDG fallback) to install `.desktop` files and icons for individual ROMs |

The Flatpak runs on the native C/C++ host binary (`volvelle-host`): `libuxn` (Varvara core + device set), `MicroFlo` (runtime FBP graph loader), and [MicroReticulum](https://github.com/attermann/microreticulum) (Reticulum/LXMF/RRCP stack over `libsodium` or `monocypher`), rendered via [SDL2](https://www.libsdl.org/) against `org.freedesktop.Platform//26.08`. No JavaScript runtime or WebView is bundled. Until upstream [MicroFlo #202](https://github.com/microflo/microflo/pull/202) (`modernize`) is merged and released, the vendored `MicroFlo` builds from that branch rather than a tagged release.

## Why a Single Shell Flatpak

- **Zero per-ROM packaging friction.** Anyone can distribute a `.rom` over HTTP, Gemini, Git, or an RRCP spool without writing a Flatpak manifest, AppStream XML, or running `flatpak-builder`.
- **Single sandbox & shared `sys/` tree.** All launched ROMs execute inside `org.volvelle.Shell`'s sandbox (`~/.var/app/org.volvelle.Shell/data/volvelle/sys/`, the on-disk home of the system tree, never visible to ROM code). The sandbox natively shares user documents (`apps/<id>/`), RRCP spools (`sys/rrcp/spool/`), ROM store packages, and the Factotum keyring.
- **Single hardware transport owner.** Multiple open windows (`volvelle-host` instances) coordinate inside the same sandbox over `$XDG_RUNTIME_DIR/volvelle/`. The first window acquires `flock()` on `transport.lock`, owns USB-Serial/BLE LoRa devices, and serves `rns.sock`. Additional windows attach as local clients and watch `sys/` tree changes via `inotify`.

## Sandbox Permissions (`finish-args`)

```yaml
app-id: org.volvelle.Shell
runtime: org.freedesktop.Platform
runtime-version: '26.08'
sdk: org.freedesktop.Sdk
command: volvelle-host
finish-args:
  - --socket=wayland
  - --socket=fallback-x11
  - --socket=pulseaudio
  - --device=all
  - --allow=bluetooth
  - --system-talk-name=org.bluez
  - --filesystem=xdg-data/applications:create
  - --filesystem=xdg-data/icons:create

```

* `--device=all` and `--allow=bluetooth` + `org.bluez` expose USB-Serial LoRa TNCs (`/dev/ttyACM*`, `/dev/ttyUSB*`) and BLE Reticulum nodes directly to `MicroReticulum`.
* `--filesystem=xdg-data/applications:create` and `xdg-data/icons:create` serve as a fallback for minimal window managers (Sway, i3, River) where `org.freedesktop.portal.DynamicLauncher` is unavailable.

## Opening `.rom` Files & `volvelle://` URIs

`org.volvelle.Shell` exports two host integrations on installation:

1. **MIME package (`/app/share/mime/packages/org.volvelle.Shell.xml`)**. Maps `*.rom` to `application/x-uxn-rom`. Double-clicking a `.rom` in any file manager passes the file through Flatpak's Document Portal (`/run/user/<uid>/doc/.../<file>.rom`) to `volvelle-host`.
2. **Desktop entry (`org.volvelle.Shell.desktop`)**. Declares `MimeType=application/x-uxn-rom;x-scheme-handler/volvelle;`, routing both file opens and `volvelle://<id>` URIs into `volvelle-host`.
3. **Deep links**. `volvelle://<slug>/open?<key>=<value>` URIs (from a file manager, portal, or another app) are translated into the target ROM's `open` file (`launcher.md` §2.8) before exec or focus, so a ROM opens straight to the referenced content.

### Launch Modes

* **Full shell (`volvelle-host`)**. Boots `launcher.rom` beneath the `320×16` `status.rom` bar. `Alt+Esc` returns from an active app to `launcher.rom`.
* **Single-ROM mode (`volvelle-host --app <path-or-id>`)**. Boots the specified ROM directly with working directory mapped to the data root's `apps/<id>/`, compositing `status.rom` (`320×16`) above the `320×224` app viewport.
* Restarts the ROM when it halts (`System/state` written) instead of opening `launcher.rom`.
* **Alt+Esc** restarts the ROM, and bare `Esc` is always delivered to the ROM.
* Fulfills the Console transport request natively (`app.md` §7.3, host contract `launcher.md` §1.4). `volvelle-host` parses the request grammar itself (BSD sockets, never `/bin/sh`), and device-attachment verbs (USB-serial, BLE) go through the flock-elected transport owner. A ROM's direct stream therefore never contends with the RNS stack for the same hardware, and connect/close/error map onto the `0x15`/`0x16` status bytes.
* Restores each ROM's last window geometry from the data root on relaunch (`app.md` §7.4), so placement and sizing survive restart-on-halt even on window managers without geometry memory.
* When opened from an external Document Portal path (`/run/user/.../doc/`), `volvelle-host` runs it immediately and offers an **"Install to Volvelle"** action to copy it into `sys/app/<id>/<id>.rom` (the installed-app contract, `launcher.md` §2.6) and create a desktop launcher.



## Creating `.desktop` Launchers (`DynamicLauncher` Portal)

When a user pins or installs a ROM inside Volvelle (from `launcher.rom`, an RRCP spool, or an opened `.rom` file), `volvelle-host` creates a native host `.desktop` entry without leaving the sandbox:

1. **Extract ROM metadata (`|0100`, `;meta #06 DEO2`, `app.md` §7.1)**. Reads the ROM's name, summary (Volvelle degree `57` fourth string, falling back to Hundred-Rabbits subtitle), and tag `83` (`24×24` 2bpp Varvara `.chr`, 144 bytes). It renders the bitmap to a 128×128 PNG `GBytesIcon` (or monogram fallback).
2. **Request user confirmation (`PrepareInstall`)**. Calls `org.freedesktop.portal.DynamicLauncher.PrepareInstall` over D-Bus with the app name, `GBytesIcon`, and target desktop ID (`org.volvelle.Shell.<id>.desktop`). The host desktop displays a native confirmation prompt and returns a one-time `token`.
3. **Register launcher (`Install`)**. Calls `DynamicLauncher.Install` with the `token` and a generated `.desktop` payload whose `Exec=` line invokes:
```ini
Exec=/usr/bin/flatpak run --command=volvelle-host org.volvelle.Shell --app sys/app/<id>/<id>.rom

```


`xdg-desktop-portal` validates and writes the `.desktop` file and icon on the host, making the ROM searchable in GNOME Shell, KDE Plasma, and XDG application menus, and automatically removes all dynamic launchers if `org.volvelle.Shell` is uninstalled.
4. **Minimal WM fallback**. If `org.freedesktop.portal.DynamicLauncher` is absent on the session bus, `volvelle-host` writes the `.desktop` file and PNG icon directly to `$XDG_DATA_HOME/applications/` and `$XDG_DATA_HOME/icons/hicolor/128x128/apps/` using the granted `xdg-data` permissions.
5. **Idempotent reconciliation from `sys/app/`**. The launcher set is reconciled against the system tree on host start and on every `sys/` change (inotify). Missing `.desktop` entries are created, stale ones (ROM bytes or `|0100` metadata changed) are regenerated in place, and orphans whose `sys/app/<id>/` directory disappeared are removed (portal `Delete`/re-`Install` where available, and direct file replacement in the fallback path, with the host tracking the launcher IDs it created in its data root). Because `sys/` is the synced artifact (Syncthing folders, RRCP spools), a tree that arrives from another machine self-heals its desktop integration on first launch.

## Repository Layout & Build Workflow

```
platform/linux/
  Makefile                          builds org.volvelle.Shell Flatpak and runs tests
  org.volvelle.Shell.yml            flatpak-builder manifest
  org.volvelle.Shell.desktop        primary shell desktop entry + MIME/URI handlers
  org.volvelle.Shell.metainfo.xml   AppStream metadata for Flathub / GNOME Software
  org.volvelle.Shell.mime.xml       application/x-uxn-rom (*.rom) definition
  src/
    main.c                          volvelle-host CLI, flock/rns.sock election, SDL2 loop
    portal_launcher.c               D-Bus client for org.freedesktop.portal.DynamicLauncher
    rom_meta.c                      |0100 metadata + tag 83 2bpp .chr -> PNG renderer
  roms/                             bundled status.rom, launcher.rom, phone.rom, lock.rom

```

Building and installing locally:

```sh
cd platform/linux
make host       # builds volvelle-host alone with plain cc against system SDL2, with no Flatpak and no D-Bus
make all        # assembles bundled ROMs and builds Flatpak repo
make install    # flatpak-builder --user --install --force-clean build org.volvelle.Shell.yml

```

The host runtime itself never depends on the Flatpak toolchain. `make host` compiles `volvelle-host` and the shared core with a plain POSIX Makefile against system SDL2, MicroFlo, and MicroReticulum, with no `flatpak-builder`, no D-Bus session, and no portals. The Flatpak manifest consumes the same sources, and the `.desktop` reconciliation above works identically for a non-Flatpak `make host` build (writing directly to `$XDG_DATA_HOME`), so the runtime cannot rot with build-system churn.

## Testing

* `platform/linux/test/desktop.test.mjs`. Validates `org.volvelle.Shell.desktop`, `org.volvelle.Shell.mime.xml`, `appstreamcli validate`, and `rom_meta.c` tag `83` PNG pixel parity against known ROM metadata blocks.
* `platform/linux/test/headless.test.mjs`. Runs `volvelle-host` under `weston --backend=headless` / `xvfb-run` with a mock `org.freedesktop.portal.DynamicLauncher` D-Bus service. It verifies `.rom` MIME opening, `--app` single-ROM mode (`Alt+Esc` restart-on-halt), `flock()` transport election across two windows, and `.desktop` generation.
