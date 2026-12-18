# Volvelle & Single-ROM Apps on the Web

*How to run the Volvelle shell or a single Varvara ROM as an installable [progressive web app](https://developer.mozilla.org/en-US/docs/Web/Progressive_Web_Apps) in any modern browser.*

Browsers have no cross-app shared filesystem, so — like Android — the web supports two packaging modes:

| Setup | What it is | Where |
| --- | --- | --- |
| Full Volvelle | One PWA containing the whole shell: launcher ROM, all bundled apps, shared OPFS filesystem | `platform/web/index.html` |
| Single-ROM app | One PWA per app: a single ROM presented as a full self-contained app of its own — no launcher, no shell chrome | `platform/web/apps/<id>/` (platform) or any ROM repo's own output |

Both setups run on the same backend machinery: the vendored Varvara runtime ([uxn5](https://git.sr.ht/~rabbits/uxn5) core + device set), the Volvelle File device over [OPFS](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API), and the shared `volvelle-app` / `volvelle-runner` web components. The only difference is what the page boots and whether a launcher exists. The vendored console device extends upstream uxn5 (output-only upstream) with the Console transport request contract (`app.md` §7.3, host contract `launcher.md` §1.4): the runtime fulfills `nc <host> <port>` itself — a binary WebSocket to the resolved endpoint, no OS process — mapping open/close/error onto the `0x15`/`0x16` status bytes; reaching plain-TCP endpoints needs a ws↔tcp proxy in the path.

**Vendored uxn5 and Varvara 79K.** The vendored core is upstream uxn5 at `4f097f3` (2026-11-11; latest upstream as of 2026-12-08) — it predates the Varvara 79K core rework, and upstream uxn5 has no 79K sync yet (see `vendor/uxn5/VENDOR.md`). The shell wrapper (`js/volvelle-emu.js`) supplies the 79K behaviors the core lacks, for both the JS and WASM cores: vectors run under the stock entry-pointer snapshot/restore discipline (a vector cannot pass state through the stacks, and a leaky handler cannot wrap the stacks over ROM state), `DEI` on `System/wst`/`rst` (0x04/0x05) reports the 79K port view — the vector-entry depth, frozen for the whole vector — and a rewind `DEO` updates only that view, never the live stacks. Re-syncing uxn5 when upstream ports the 79K core is a vendoring decision (`utility.md` §6.6).

## What the generator produces

`tools/generate-pwa.mjs` turns an assembled `.rom` into a complete PWA directory:

```
outDir/
  index.html              loads the runtime, boots <volvelle-app rom="...">
  manifest.webmanifest    name/description/icons from ROM metadata
  icon.svg                24x24 icon extracted from the ROM's metadata
  icon-maskable.svg       same icon inside the maskable safe zone
  sw.js                   service worker: precaches the app, runtime-caches the rest
  <id>.rom                the ROM itself (copy mode)
  js/ vendor/ style.css   the Volvelle web runtime (copy mode)
```

The generated app behaves as follows:

- Boots the ROM directly with the same working-directory layout as the full shell (`apps/<id>/` in OPFS), so a ROM sees identical File device semantics in both setups.
- Restarts the ROM when it halts (System/state written) instead of returning to a launcher.
- **Alt+Esc** is the host intercept (launcher spec §1.3): in the full shell it returns to the launcher; in a single-ROM app it restarts the ROM. Bare `Esc` is always delivered to the ROM (back/cancel, HIG §5.2).
- Ignores the `launch` app-switching contract — there is nothing to switch to.
- Works fully offline: the [service worker](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API) precaches the page, manifest, icons and ROM at install, and runtime-caches everything else on first use.
- Bridges the `.snarf` clipboard to [`navigator.clipboard`](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard) under the §8.4 gesture gates: recognized copy/cut/paste chords grant one-shot crossings — one push opportunity per copy chord, one clipboard-served read session per paste chord — while ungated `.snarf` traffic remains the ROM's own working-directory file in OPFS. Cross-ROM transfer is user-driven (copy in one ROM, paste in another, each gesture observed and served once), never ambient sync.
- Follows the theme precedence ladder (`app.md` §5.2): the web has no dynamic user-generated color source, so [`prefers-color-scheme`](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-color-scheme) selects the Day/Night HIG §3 built-ins when no user `.theme` is installed, and the active palette updates the page `theme-color`; the ROM still sees only the 4-color Varvara palette (HIG §3).
- Persists per-app window geometry (where the browser allows) in OPFS alongside the ROM's own state file, so relaunch returns to the same window at the same point (`app.md` §7.4).
- Pagination keys: `PageUp`/`PageDown` and less-style `Space`/`b` page from the keyboard (`app.md` §4.4); browsers cannot intercept the volume rocker, so on touch phones a completed vertical swipe flips the page (HIG §5.4).

## App metadata: what to put in the ROM

The generator reads display metadata from the ROM's metadata block, so a single ROM carries its own app identity. Register it as the very first instruction at `|0100` (`;meta #06 DEO2`), per `app.md` §7.1:

```uxntal
@meta 00
	"Calculator 00
	"bergie 00
	"2025-11-28 00
	"Thermal 20 "tape 20 "calculator 00
	03
	56 004f  ( Varvara 79K )
	57 0064  ( Volvelle platform 100K )
	83 =appicon ( 24x24 2-tone icon )
```

What the generator uses:

- **Name** — the first line of the name string. Also drives the page `<title>`, manifest name, and the app id (lowercased, unless overridden with `--id`).
- **Description** — if the ROM declares the Volvelle platform degree (`57`), the fourth string is used. ROMs that pack a Hundred-Rabbits-style name block (`name\nsubtitle\nauthor\ndate`) get their second line as the subtitle instead.
- **Icon** — tag `83` points at a 24×24 icon in the Varvara [chr format](https://wiki.xxiivv.com/site/chr_format.html): 144 bytes, nine `8×8` `2bpp` tiles in row-major order (channel 1, then channel 2, per tile; zero = transparent, non-zero = ink). The generator extracts it and renders two SVGs: `icon.svg` (ink on transparent, `purpose: any`) and `icon-maskable.svg` (ink on paper, content scaled to 0.7 so it stays inside the maskable safe zone). ROMs without an `83` field get a monogram tile of the app name's first letter; you can also supply one with `--icon file.svg`.

ROMs missing the Volvelle degree field still work — they just fall back to the subtitle heuristic and monogram icon. Declaring the full metadata is the preferred form.

## Creating a PWA in a ROM repository

ROMs live in their own repositories (`edit`, `read`, `calculator`, …) and assemble their own `.rom`. To give one a PWA, vendor the Volvelle web runtime once from this repo, then run the generator against the assembled ROM.

One-time setup (and every runtime update):

```sh
# from the volvelle repo
cd platform/web
node tools/vendor-runtime.mjs ../../../edit/vendor/volvelle-web
```

(Sibling repos live next to the volvelle checkout, hence the three levels up — the same root the platform Makefile's `APP_ROOT` defaults to.)

This copies the uxn5 core, the device/host JS, `style.css`, and the generator itself into `vendor/volvelle-web/`. The vendored directory is self-contained — the generator finds the runtime next to itself.

Then generate (from the ROM repo root):

```sh
node vendor/volvelle-web/generate-pwa.mjs rom/edit.rom build/pwa
```

A typical `Makefile` integration:

```make
pwa: rom/edit.rom
	node vendor/volvelle-web/generate-pwa.mjs rom/edit.rom build/pwa
```

Serve the output directory over HTTP(S) — PWA install requires a secure origin (`localhost` qualifies). The whole `build/pwa/` tree is deployable as-is; nothing from the volvelle repo is needed at runtime.

### CLI reference

```
node generate-pwa.mjs <rom> <outDir> [--runtime dir] [--link base]
     [--id x] [--name x] [--description x] [--icon file.svg]
```

| Option | Meaning |
| --- | --- |
| `<rom>` | Assembled ROM; metadata is parsed from it |
| `<outDir>` | Output directory (created if missing) |
| `--runtime dir` | Runtime dir to copy from; defaults to the generator's own directory (the vendored layout) |
| `--link base` | Link mode: reference the runtime at `base` instead of copying it (see below) |
| `--id x` | Override the app id (defaults to the metadata name, lowercased) |
| `--name x` / `--description x` | Override manifest text |
| `--icon file.svg` | Replacement icon when the ROM has no `83` field |

The generator is also a library: `import { generateAppPwa } from './generate-pwa.mjs'` takes `{ romPath, outDir, runtimeDir, mode, linkBase, id, name, description, iconPath }`.

## Platform-bundled apps (link mode)

The apps bundled into the full Volvelle PWA (`platform/web/roms/`, listed in `roms/index.json`) get their single-ROM pages too, but through **link mode**: the generated pages under `platform/web/apps/<id>/` reference the one served runtime (`../../vendor/…`, `../../js/…`) instead of vendoring copies, keeping the repo small.

```sh
cd platform/web
make all          # assembles ROMs, regenerates index.json and apps/<id>/
make sync-apps    # after a new app release: re-vendor ROMs from their repos
```

The `apps/<id>/` directories are committed build artifacts, like the ROMs themselves.

## Testing

- `platform/web/test/smoke.test.mjs` verifies each generated manifest/page/service worker against the ROM's metadata, including that the icon SVG pixels match the metadata bitmap.
- `platform/web/test/browser.test.mjs` boots the full shell and a single-ROM app headlessly (launcher boot, app launch, keyboard reachability, Alt+Esc, restart-on-halt).
