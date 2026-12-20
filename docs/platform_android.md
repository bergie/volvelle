# Volvelle & Single-ROM Apps on Android

*How to package the Volvelle shell or a single Varvara ROM as an Android APK.*

Android enforces strict per-UID application sandboxing (`/data/data/<package>`), which prevents separate APKs from directly mounting a shared filesystem directory the way Linux Flatpaks mount `xdg-data/volvelle`. Because of this, Android supports two packaging modes built on the same native NDK library (`libvolvelle_host.so`):

| Setup | What it is | Where |
| --- | --- | --- |
| Full Volvelle (`org.volvelle.shell`) | One APK containing the full shell, launcher ROM, status bar ROM, shared `sys/` system tree, and **Pinned Home-Screen Shortcuts** for individual ROMs | `platform/android/` |
| Single-ROM APK (`org.volvelle.<id>`) | Standalone APK bundling one `.rom` as an independent Android app with its own isolated `apps/<id>/` working root, with no launcher | `platform/android/apps/<id>/` (platform) or any ROM repo's own output |

Both setups compile the exact same C/C++ core (`libuxn`, `MicroFlo`, [MicroReticulum](https://github.com/attermann/microreticulum), `monocypher`) via the [Android NDK](https://developer.android.com/ndk) (r30 LTS, `arm64-v8a`, `armeabi-v7a`, `x86_64`) into `libvolvelle_host.so`, rendered onto a single `SurfaceView` via [SDL2](https://www.libsdl.org/) Android (`SDLActivity`). No WebView or JavaScript VM is used. Until upstream [MicroFlo #202](https://github.com/microflo/microflo/pull/202) (`modernize`) is merged and released, the vendored `MicroFlo` builds from that branch rather than a tagged release. The 32-bit `armeabi-v7a` slice is mandatory, not optional: older 32-bit-only Android phones and e-ink devices still in daily use must keep running current ROMs rather than being needlessly e-wasted.

## Why Pinned Shortcuts are preferred for multi-ROM suites

In the Full Volvelle APK (`org.volvelle.shell`), installing a ROM via RRCP spool or `.rom` intent does not require building another APK:

1. **Launcher icons (`ShortcutManager`)**. The shell extracts the ROM's `24×24` tag `83` bitmap into an adaptive Android `Icon` and calls `ShortcutManager.requestPinShortcut()` with intent `volvelle://<id>/open` (the platform URI contract, `launcher.md` §2.8, where content deep links append `?<key>=<value>`). Deep links pin as `volvelle://<slug>/open?<key>=<value>` URIs, and the host translates the query parameters into the target's `open` file before exec (`launcher.md` §2.8).
2. **Separate Android Recents tasks**. The host activity declares `android:documentLaunchMode="intoExisting"`, so each pinned ROM opens as its own task card in Android's task switcher while sharing the exact same `sys/` tree, Factotum keyring, and single-owner USB/BLE LoRa transport inside `org.volvelle.shell`.
3. **External `sys/` sync via Storage Access Framework (SAF)**. Users can bind an external folder (for example `Documents/Volvelle/` synced via Syncthing) via `ACTION_OPEN_DOCUMENT_TREE`. The Kotlin wrapper passes the resolved tree file descriptors (`/proc/self/fd/<fd>`) to `libvolvelle_host.so`, so Termux, Obsidian, and Volvelle share live Markdown notes and RRCP spools.

Single-ROM APKs remain available for distributing an individual ROM as a standalone F-Droid / Obtainium APK without requiring the Volvelle shell.

## Single-ROM APK behavior

When `BuildConfig.SINGLE_ROM_MODE` is enabled (`assets/app.rom` present):

- Boots `assets/app.rom` directly with working directory mapped to `<filesDir>/apps/<id>/`.
- Renders the `320×16` `status.rom` bar above the `320×224` app viewport on a single `SurfaceView` (forwarding touch coordinates and hardware/soft keyboard events).
- Restarts the ROM when it halts (`System/state` written) instead of returning to a launcher.
- **Alt+Esc** (or Android system Back gesture when configured) restarts the ROM rather than returning to a launcher.
- Ignores the `launch` app-switching contract unless dispatching an explicit `volvelle://` Android `Intent`.
- Fulfills the Console transport request natively inside `libvolvelle_host.so` (`app.md` §7.3, host contract `launcher.md` §1.4). `nc <host> <port>` opens an NDK BSD socket. Android grants apps no usable shell, so nothing is ever spawned, and device-attachment verbs resolve through the USB/BLE JNI bridge below. Connect/close/error map onto the `0x15`/`0x16` status bytes.
- Retains the ROM's last viewport geometry across restart-on-halt and Recents-task switches (`app.md` §7.4), so relaunch returns to the same frame.
- Intercepts the volume rocker (`KEYCODE_VOLUME_UP/DOWN`) while Volvelle is foreground and delivers it as PageUp/PageDown (`Controller/key` `#0e`/`#0f`) for e-ink pagination (`app.md` §4.4). Volume adjustment stays with the system UI.
- Adapts to Android's platform theming (`app.md` §5.2). Absent a user-installed `.theme`, the host seeds the theme from [Material You](https://m3.material.io/styles/color/dynamic-color/overview) dynamic color's [user-generated source color](https://m3.material.io/styles/color/dynamic/user-generated-source) (the user's wallpaper or a color they picked), filling both Day and Night sides from the scheme's light/dark variants. A user-installed `.theme` wins, and with neither, the HIG §3 built-ins follow system day/night. The ROM sees only the standard 4-color palette (HIG §3).

## Hardware Transports (JNI Bridge)

Because Android restricts raw `/dev/ttyUSB*` and HCI Bluetooth access from NDK C++ code, a thin Kotlin layer bridges platform hardware APIs into `MicroReticulum` via JNI callbacks (activated only while the activity is in the foreground, with no persistent background service):

- **USB-Serial LoRa TNCs**. `UsbManager` detects CDC-ACM / CP210x / CH340 devices (T-Deck, Heltec, RAK4631) over USB-OTG and passes the raw `UsbDeviceConnection.getFileDescriptor()` directly to `MicroReticulum`'s POSIX serial interface.
- **BLE Reticulum**. `BluetoothGatt` scans and connects to Nordic UART Service (NUS) LoRa nodes, forwarding RX/TX characteristic notifications across JNI.

## What the generator produces

`tools/generate-android.mjs` turns an assembled `.rom` into a self-contained Gradle (AGP 9.x / Gradle 9.x) + CMake Android project directory:


```

outDir/
settings.gradle.kts
build.gradle.kts
app/
build.gradle.kts              applicationId, versionCode/Name from ROM metadata
src/main/
AndroidManifest.xml         Intent filters, USB OTG & BLE permissions, documentLaunchMode
assets/
app.rom                   the assembled ROM (copy mode)
status.rom                shared 320x16 status bar ROM
app.fbp.json              optional MicroFlo sidecar graph manifest
cpp/                        vendored CMakeLists.txt + libuxn/MicroFlo/MicroReticulum (copy mode)
java/org/volvelle/host/     thin SDLActivity + USB/BLE/SAF JNI bridge
res/
drawable/ic_launcher.xml  adaptive vector icon extracted from ROM metadata tag 83
values/strings.xml        app_name from ROM metadata

```

## App metadata: what to put in the ROM

The generator reads the standard `|0100` metadata block (`;meta #06 DEO2`, `app.md` §7.1):

- **Package ID & App Name**. Metadata name drives `app_name` and defaults `applicationId` to `org.volvelle.<id>` (overridable with `--package-id`).
- **Version**. The metadata date string (`YYYY-MM-DD`) converts into a monotonic integer `versionCode` (for example `20251128`) and `versionName`.
- **Adaptive Icon**. Tag `83` (`24×24` 2bpp Varvara `.chr`, 144 bytes) converts into an Android adaptive icon (`ic_launcher_foreground.xml` scaled to the 66% safe zone + solid paper `ic_launcher_background.xml`), falling back to a monogram vector or `--icon file.svg`.

## Creating an APK in a ROM repository

One-time setup (and every runtime update), vendor the Android NDK + Gradle runtime from the Volvelle repo into the sibling ROM repo:

```sh
# from the volvelle repo
cd platform/android
node tools/vendor-runtime.mjs ../../../edit/vendor/volvelle-android

```

Generate the Android project and build a release/debug APK (from the ROM repo root):

```sh
node vendor/volvelle-android/generate-android.mjs rom/edit.rom build/android
cd build/android && ./gradlew assembleRelease

```

A typical `Makefile` integration:

```make
apk: rom/edit.rom
	node vendor/volvelle-android/generate-android.mjs rom/edit.rom build/android
	$(MAKE) -C build/android -f ../../vendor/volvelle-android/build.mk release

```

### CLI reference

```
node generate-android.mjs <rom> <outDir> [--runtime dir] [--link base]
     [--package-id id] [--id x] [--name x] [--description x]
     [--icon file.svg] [--fbp file.json] [--shell]

```

| Option | Meaning |
| --- | --- |
| `<rom>` | Assembled ROM. Metadata is parsed from it |
| `<outDir>` | Output Gradle project directory |
| `--runtime dir` | Android NDK + Kotlin runtime dir to copy from. Defaults to the generator's own directory |
| `--link base` | Link mode. Points `CMakeLists.txt` and `sourceSets` at `base` instead of copying |
| `--package-id id` | Android `applicationId` (defaults to `org.volvelle.<id>`) |
| `--id x` | Override short app id used for `apps/<id>/` |
| `--name x` / `--description x` | Override Android manifest strings |
| `--icon file.svg` | Replacement vector icon when the ROM has no `83` field |
| `--fbp file.json` | MicroFlo sidecar graph manifest to bundle in `assets/` |
| `--shell` | Generate the multi-ROM `org.volvelle.shell` project with `ShortcutManager` and ROM store enabled |

The generator is also a library: `import { generateAppAndroid } from './generate-android.mjs'`.

## Plain Makefile build (no Gradle)

The shared runtime never depends on the Android build system. `platform/android/Makefile` compiles `libvolvelle_host.so` for `arm64-v8a`, `armeabi-v7a`, and `x86_64` by invoking the NDK clang toolchain directly (`$NDK/toolchains/llvm/prebuilt/<host>/bin/<triple><api>-clang++`) under plain POSIX `make`, with no Gradle, AGP, or CMake in the path. The thin Kotlin/`SDLActivity` bridge is the only part needing a Java toolchain, and even a sideloadable APK can be assembled without Gradle from the same Makefile using `android.jar` + `aapt2`, `d8`, and `apksigner` straight out of `build-tools`.

```sh
cd platform/android
make ABI=arm64-v8a libvolvelle_host.so      # direct NDK clang build, one ABI
make apk                                    # optional: aapt2 + d8 + apksigner, still no Gradle
```

The Gradle project generated by `generate-android.mjs` consumes the same sources (link mode by default), so the C/C++ core cannot rot with Gradle or AGP version churn: if the build system breaks, `make` still produces the runtime and its ROMs.

## Distribution & Testing

* **[F-Droid](https://f-droid.org/) & [Obtainium](https://github.com/ImranR98/Obtainium)**. Generated Gradle projects contain zero proprietary Google Play Services dependencies and produce deterministic NDK builds suitable for F-Droid metadata recipes and GitHub/Codeberg APK releases tracked by Obtainium.
* `platform/android/test/project.test.mjs` verifies generated `AndroidManifest.xml`, `build.gradle.kts`, and adaptive icon XML vectors against the ROM's metadata block.
* `platform/android/test/instrumentation.test.mjs` runs `connectedAndroidTest` on an Android emulator (`arm64-v8a` / `armeabi-v7a` / `x86_64`) to verify ROM boot, `ShortcutManager` pinning, SAF `sys/` mounting, and `Alt+Esc` restart-on-halt.
