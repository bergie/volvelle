<!-- SPDX-License-Identifier: CC0-1.0 -->
# Utility Spec, Uxn profile (consolidated, `100K`)

Context document for LLMs writing personal utilities. The UI is a Uxn/Varvara ROM. The logic, networking, and storage are FBP host graphs built from the platform component set. This file is the complete spec for this profile. Load it, together with the Uxn/Varvara App Guidelines (`app.md`, `100K`), before writing any code for a utility. The conversation with the person then stays about the *problem* the utility solves, not about how to build it.

A utility is one app in one repository: a **bundle** made of a Uxn ROM (the UI), FBP graphs (logic, networking, persistence), and JSON Schemas (the contract for spool jobs and host ports). The ROM operates **standalone-first** over plain-text files and Maildirs in its working directory. It uses an RRCP `spool/` directory (`out/`, `in/`, `ctl`) plus an optional synthetic `factotum/` directory (§7.6, §7.14) to reach host adapters and remote peers. The same bundle runs bare in any stock Varvara emulator (`uxnemu`, `uxn11`), on desktop and mobile, on the LilyGO T-Deck Max, and in a browser. The host runtime (FBP flavor and its wiring) is each platform's choice, specified in its `platform_*.md`. A bundle is data: installing or updating it needs no reflash and no build on the target.

### Kelvin versioning (`100K`)

Specifications, the Volvelle platform component set, and utility bundles use **[Kelvin versioning](https://wiki.xxiivv.com/site/kelvin_versioning.html)**: integer degrees count down toward `0K`, which is frozen forever. A supporting component is always strictly cooler than anything it supports, or both are at `0K` together. When a platform cools, everything that depends on it cools with it. Nothing is tested in use yet, so everything deliberately starts, and stays, at a somewhat high temperature. Degrees are provisional while unreleased. Specifications change in place at their current temperature. Only a released, tested-in-use degree is immutable.
- **This specification:** `100K`, pinned in `SPEC_VERSION` as `100K`. Once a Kelvin degree is released, its contract is immutable. Breaking changes drop the degree (`100K` to `99K`).
- **Ladder:** Varvara `79K` (metadata field `56` = `004f`), then the Volvelle specifications and platform, which ship together as one `100K` (metadata field `57` = `0064`) layer and cool together, then utility bundles.
- **Utilities:** Start at `128K` and count down in integer Kelvin degrees. The degree is carried in ROM metadata field `58` (a `u16` Kelvin value, `app.md` §7.1) and mirrored in the signed manifest's `version=<degree>K` line, which is derived from field `58` of the assembled ROM. It stays strictly warmer than the current Volvelle platform degree (`57`) until both reach `0K` together.

Related context documents, to load alongside this one:

- `app.md`: Uxn/Varvara App Guidelines: Small Screens, Keyboard-First (`100K`). **Authoritative for everything inside the ROM**: progressive enhancement across T-Deck Max (`320x240`, pure keyboard, no trackball), smartphone, and laptop, PalmOS/Psion EPOC/Plan 9 Acme UI conventions, per-view user-editable Acme command bars, the host-level `.snarf` clipboard, typography (`Atkinson Hyperlegible Mono`, `Atkinson Hyperlegible Next`, `Ceva`), metadata (`56`, `57`, `58`, `83`, `a0`), plain-text storage rules, and its testing checklist.
- `varvara.md`: Varvara device reference (`79K`) in the Volvelle agent context library (`~/.pi/agent/context/`), synthesized from the wiki spec for offline use (canonical spec: [wiki.xxiivv.com/site/varvara](https://wiki.xxiivv.com/site/varvara.html)).
- `factotum-like.md`: The Factotum Spec, the Varvara Factotum & Multi-Principal Capability Specification (`100K` / A35).
- `components.md`: The Platform Component Set & RRCP Spool Specification (`100K`): audited platform component set, exact platform port types, RRCP spool components, Factotum components, and Reticulum verb components.
- `~/.pi/agent/context/component-basics.md` (NoFlo 2.x patterns), `~/.pi/agent/context/package-installation.md` (first-party package distribution), `~/.pi/agent/context/signalk-visuals.md` (Signal K UI rules).

## 1 Normative language

- **MUST / MUST NOT**: hard constraint. Never override. If the task seems to require breaking one, say so and stop.
- **DEFAULT**: do this unless there is a concrete reason not to. If you deviate, state the reason in one line in the README under "Deviations".
- **ASSUMPTION `(A#)`**: a `100K` placeholder the maintainer has not confirmed (listed in §13). Follow it, and mention in your report that you relied on it.

## 2 When the spec is silent

Choose the most conservative option that is consistent with the stack, graceful standalone degradation, and the aesthetic. Prefer fewer dependencies, fewer features, plain-text formats, and native platform APIs. File-format choice follows §7.15. State the assumption in one line in the README under "Assumptions". Do not ask the person about technical choices the spec could have answered. Ask only about the problem.

## 3 Interaction workflow

Follow this order. Keep the person's attention on the problem.

1. **Restate the problem** in two or three sentences, in the person's terms.
2. **Inventory I/O and offline behavior**: what files, accounts, local devices, public APIs, Reticulum peers, or Signal K data must the utility touch? What works standalone in bare `uxnemu`, what requires `factotum/`, and what goes through `spool/`? What needs a direct Console stream (`app.md` §7.3), only for latency-sensitive classes like real-time chat? List what the person must see and do across Compact (`320x240`), Regular (smartphone), and Large (laptop) screens.
3. **Identify required host capabilities (§8)**: state in one line what capabilities the host must supply. Example: "Requires local file, IMAP/SMTP, and Winlink/Pat adapters on desktop or phone, or RRCP forwarding to a companion from T-Deck. It degrades to an offline multi-account Maildir reader standalone".
4. **Ask at most three questions**, all about the problem (inputs, outputs, accounts, edge cases). If the answer can be assumed safely, assume and state it.
5. **Design before code.** Write down, in the README or a design note:
   - the ROM's category (information, manipulation, or communication software, HIG §1.3), and for information views the questions the default view must answer with zero interaction: what is relevant, what the viewer compares, and what decision she is making. Compose screens per [design-rules.md](design-rules.md).
   - a **frame inventory**: every view's static frame composed on the character grid, as whole-cell subdivisions of the read-back viewport per the Swiss grid discipline (`design-rules.md` §2). Annotate each frame with the questions it answers, and make it pass the paper-baseline audit (`design-rules.md` §6). Design frames before any interaction wiring. Code animates between frames that already pass.
   - the working directory layout (plain-text files, Maildirs, account subtrees, single-writer rules, and standalone behavior).
   - the spool contract: every `schema` and `aspect` routed through `spool/out/` and `spool/in/` with its JSON Schema (§7.6).
   - the host graph(s) (`graphs/host.json`, and `graphs/device.json` + `graphs/companion.json` where constrained devices farm out heavy adapters) as nodes with named, typed ports drawn from the platform component set (§7.3).
   - the ROM's screens, per-view default Acme command bars, key maps, and which working files and spool schemas each screen reads and writes.
   - the Factotum capabilities needed (protocols, roles, scopes), as the `needs` line of the bundle's signed manifest (§7.14).
6. **Build in this order**: schemas, host components (pure logic first, and only if the platform set cannot express them), graphs, adapters, spool/directory fixtures and conformance tests, ROM file/spool library, ROM screens, wiring, tests.
7. **Run the acceptance checklist** (§15) and report any item you could not satisfy.
8. **Report briefly**: what was built, standalone versus host capabilities, assumptions relied on, deviations, platform requests, and anything the person must do by hand (vendoring, claim code, creating the data directory).

## 4 Glossary

- **Utility**: one app, one repository. Ships as a bundle.
- **Bundle**: the installable unit: assembled ROM with symbols, graphs (`.fbp` sources plus runtime artifacts, `file_formats.md` §4.4), schemas, signed manifest, README, CHANGELOG, and LICENSE. Pure data: it installs without a reflash or build on the target. Sources always live in the bundle's repository and MAY also travel in the tarball (§6.9). When transported as a single file, it is a deterministic ustar tar with one wrapper directory (`app.md` §7.9).
- **ROM**: the Uxn/Varvara program that is the UI: screen, keyboard, UI state, per-view Acme command bars, `.snarf` clipboard, and direct plain-text file / Maildir I/O. No network or heavy transformation logic.
- **Working directory (app root)**: the ROM's Varvara File device root. Holds app-owned plain-text files and Maildirs, `spool/`, `blobs/`, optional `factotum/`, and `.snarf`. Hosts also surface the user's single home `.theme` here, so ROMs load it by its literal name (`app.md` §5.2, `lib/theme.tal`).
- **Spool (`spool/`)**: the RRCP-backed asynchronous job and notice queue (`spool/out/`, `spool/in/`, and read-only `spool/ctl`) bridging the ROM to local host graphs and remote companions (§7.6).
- **Host graph**: FBP graph that drains `spool/out/`, populates `spool/in/`, syncs shared folders via RRCP, and runs adapters. The FBP flavor (for example MicroFlo or NoFlo) is the platform's choice, specified in its `platform_*.md`. Graphs stay within the runtime-parity subset (`components.md` §1), so one graph JSON runs on any of them.
- **Host environment**: where the ROM and host graph run. *Bare Uxn*: stock `uxnemu` / `uxn11` with no Volvelle host. *Device*: firmware Varvara VM + on-device FBP runtime on the T-Deck Max. *Desktop/mobile*: platform host runtime + native Varvara emulator. *Browser*: in-browser FBP runtime + JS/WASM Uxn VM over a shared virtual filesystem.
- **Companion**: a second host graph on a machine with reach or compute the device lacks (internet, local OS files, Winlink/Pat, Signal K), linked over Reticulum via RRCP and `host-link` (§7.13).
- **Capability profile**: how a host fulfills a utility's needs: *Self-contained / Mesh-native*, *Heavy / External Reach*, or *Signal K*.
- **Platform component set**: the audited set of FBP components at Kelvin degree `100K`, implemented in at least two runtimes (runtime parity, `components.md` §1), from which all graphs are assembled.
- **Adapter**: components that wrap an external effect behind a fixed port contract. The only host-environment-specific layer.
- **Factotum**: the host cryptographic service and keystore policy engine, exposed to the ROM as a synthetic `factotum/` directory over the File device and to host graphs via `factotum/*` platform components (§7.14).
- **Provenance record**: the user, device, bundle/ROM hash, and author established when loading a bundle. Governs filesystem/spool mounts, `spool/ctl` routes, and Factotum authority (§7.14).

## 5 Hard constraints at a glance

1. **Build:** the only build steps are vendoring and assembling the ROM with the vendored assembler. The build needs nothing but POSIX `make`, POSIX tools, and a stock Varvara VM: no Node.js, no npm, no package manager. No bundler, transpiler, minifier, or generator that must run before the bundle works. Source and assembled ROM are both committed.
2. **Dependencies are vendored** under `vendor/` with a manifest. No CDN. No runtime `npm install`. No runtime code fetching.
3. **The UI is a Uxn ROM written in Uxntal following `app.md` (`100K`). Host logic and I/O are FBP graphs from the platform component set.** Which FBP runtime each platform uses is that platform's choice (`platform_*.md`). No web UI, no other UI toolkit.
4. **No JavaScript in the bundle by default.** Graphs assemble only platform components. Utility-specific JS components are the one recorded Deviation (A19), and only those files carry `// @ts-check` JSDoc types (§6.4).
5. **Standalone-first ROM:** the ROM owns presentation, UI state, per-view Acme command bars, `.snarf` clipboard, and direct plain-text file / Maildir reads and writes in its working directory. Heavy parsing (JSON, XML, GRIB, MIME, MsgPack), networking, and background sync belong in host graphs.
6. **The ROM boundary is its working directory (`data`/`Maildir` + `spool/` + `factotum/`).** All data crossing between ROM, host, and mesh is untrusted and validated.
7. **Fixed platform component set (`100K`).** Graphs use only the audited set. No dynamic component loading.
8. **No mode flags** on components or in the ROM. Layout and pointer affordances derive dynamically from `Screen/width`, `Screen/height`, and observed input (`app.md` §3.4).
9. **All external effects go through adapters.** Logic components never touch OS files outside configured roots, network, storage, or Reticulum directly.
10. **Portable ROM only:** standard Varvara devices (`79K`), no reserved devices, and no process spawning. The Console transport request (`app.md` §7.3) is the one sanctioned direct-network surface: a request the host fulfills (natively on Volvelle VMs, `launcher.md` §1.4), never a process model the ROM may assume. No absolute paths appear anywhere in a bundle, not even built from untrusted data. Host services are reached through relative working-directory paths: the bundle's own data files, `spool/`, `blobs/`, `factotum/`, and the host-synthesized, policy-gated `sys/` system tree (for example `sys/plumb` and `sys/ui/font-scale`, `launcher.md` §2). System ROMs and utilities differ in mount breadth and policy, never in path form.
11. **Small screen first:** `320x240` pure keyboard is the floor, progressively enhancing to smartphone and laptop (`app.md` §3.4).
12. **Time displays** are local ship/device time with no zone specifier, or UTC with a `Z` suffix. Dates are `YYYY-MM-DD`.
13. **Secrets** (private keys, claim codes, passwords, API tokens) are never logged, never written into working directories, `.snarf`, or `spool/`, and never placed in persistent URLs. The one exception: a one-time claim code typed into the ROM travels in a single `spool/out/` job deleted on read (§10 Pairing).
14. **No keys and no cryptography in the ROM or graphs.** Signing, verification, sealing, unsealing, and capability attenuation go through Factotum (§7.14), gated by provenance. This boundary is also the platform's crypto-agility story: the suite lives in the host Factotum and can change, while ROMs, graphs, and the VM stay frozen. Post-quantum or hybrid variants arrive as new registry protos (`factotum-like.md` §4).
15. **No system audio.** ROMs make no input or UI sounds (HIG §2.2). Alerts ride the host attention actuator (`notifications.md` §6, with piezo, speaker, LED, or screen flash per platform). Deliberate audio (players, voice apps, games) drives host-side playback through working-directory contracts, ships a sound on/off option, and goes quiet in the global `silent` mode (`app.md` §7.7). The Varvara Audio device is not part of the Volvelle app surface.
16. **Contracts simple enough to be implemented uniformly.** Every ROM-facing platform contract (spool message grammar, metadata header, `factotum/` VFS, `sys/` tree, `.theme`, `.snarf`) is implemented independently by every host: bare Varvara, the firmware VM, desktop, Android, and web. A complex contract is therefore incorrect in different ways on different hosts, and the platform becomes the unreliable union of its implementations. A contract MUST stay simple enough for five independent hosts to implement it identically. When a feature cannot be specified that simply, its complexity MUST move to the encoding side (host graphs, adapters, vendored assemblers, generation scripts), producing what the ROM merely reads. The ROM is a decoding platform, and the tooling is the encoder. The same razor governs the specs themselves as they cool: every line held at the `100K` layer is a line all five hosts must match forever ([Magic Ink](https://worrydream.com/MagicInk/), *Simplicity*).

## 6 Stack and repository

### 6.1 Stack

| Concern | Choice | Rule |
|---|---|---|
| UI | Uxn/Varvara ROM in Uxntal, one ROM per utility | MUST. Follow `app.md` (`100K`). No web UI. |
| Host logic, sync, I/O, networking | FBP graphs built from the `100K` platform component set (runtime per platform, `platform_*.md`) | MUST. Host graphs drain `spool/out/`, populate `spool/in/`, sync working files, and wrap external adapters. |
| ROM to host | Working directory plain-text files/Maildirs + RRCP `spool/` (`out/`, `in/`, `ctl`) | MUST. See §7.6. |
| Types | JSON Schemas for spool payloads, and platform port types (Bang/Bool/Int/Str/Bytes, `components.md` §1) for graph ports | MUST. See §6.4. |
| Build | Assemble the ROM, and vendor dependencies | MUST. See §6.3. No other build step. |
| Dependencies | Vendored, minimal | MUST. See §6.6. |
| Targets | Varvara `79K` hosts at `320x240` and up (bare or Volvelle-hosted), and the FBP host runtime per platform (`platform_*.md`) | See §6.2, §9. |

### 6.2 Platform baseline (A20, A11)

- **ROM:** target Varvara `79K` (metadata field `56` = `004f`) and Volvelle platform `100K` (metadata field `57` = `0064`). Use only standard devices. MUST boot cleanly on a bare Varvara emulator (`uxnemu`, `uxn11`) as well as Volvelle hosts. It degrades gracefully when `spool/ctl` or `factotum/` are absent.
- **Primary device:** LilyGO T-Deck Max (`320x240`, pure hardware keyboard, no trackball). Smartphone and laptop/desktop screens progressively enhance layout and pointer affordances (`app.md` §3.4).
- **Host side:** the platform's FBP host runtime. It is a platform dependency that bundles never vendor, install, or interact with. Browser host shells use **[Baseline](https://web.dev/baseline)** web platform features only.

### 6.3 Build: assemble and vendor only

MUST NOT use: bundlers, transpilers, minifiers, template compilers, or code generators that must run before the bundle works.

A bundle is not a JavaScript project. The build needs nothing but POSIX `make`, POSIX tools, and a stock Varvara VM: no Node.js, no npm, no package manager. Orchestration is a `Makefile` at the repository root (plain POSIX make, with no Node-based task runner and no npm scripts) with:
- `make rom`: assembles `src/main.tal` into `rom/<utility-id>.rom` and `rom/<utility-id>.rom.sym` with vendored Drifblim under a stock Varvara VM (`uxncli`). The vendored assembler resolves the whole `~include` tree in-stream (`app.md` §8).
- `make vendor`: refreshes `vendor/` with POSIX tools: fetch, detached-signature and `sha256sum` verification (§6.6). This is the only target allowed to reach the network, and only when invoked deliberately. `rom`, `check`, and `test` never fetch.
- `make check`: validates `schemas/` and `graphs/` with the platform's vendored validators (JSON well-formedness, schema conformance, graph port contracts).
- `make test`: runs the fixture and conformance suite (§7.11): graph fixtures over the platform's test runtime, and ROM behavior headless under `uxncli`.

`check` and `test` exercise the bundle's data (schemas, graphs, fixtures) and the ROM. They never require a package manager. Only the recorded Deviation (A19, utility-specific JS components) may pull JavaScript into a bundle, restricting it to platforms whose FBP runtime is JS (for example the web platform).

**Standalone buildability:** `vendor/`, the manifest and every vendored copy, is committed to the repository. A clean checkout therefore builds and tests offline with nothing but POSIX `make`, POSIX tools, and a stock Varvara VM (`uxncli`-class, `app.md` §8, `file_formats.md` §6.3). Every Makefile target except a deliberate `make vendor` MUST NOT touch the network. A missing or hash-mismatched vendored copy is a build failure, never a re-fetch.

Both `.tal` source and assembled `.rom` are committed (A21), verified by a build-reproducibility test.

### 6.4 Types and schemas

- JSON Schemas in `schemas/` are the source of truth for spool message payloads (`<utility-id>/<schema-name>` in `schemas/<schema-name>.json`, no cross-file `$ref` in `100K`). Host graph port contracts are the platform component set's typed ports (Bang, Bool, Int, Str, Bytes, `components.md` §1). Graphs MUST NOT depend on schema validation at runtime. Where the platform's runtime supports it, JSON Schemas MAY validate graph-port payloads as a development-time enhancement only.
- **ROM-facing schemas** use the flat subset in §7.6 (A28). Host adapters validate all ROM-written messages against the full schema.
- Utility-specific JS components (the Deviation, A19) are the only permitted host-side JavaScript, and only on platforms whose FBP runtime is JS: every such file starts with `// @ts-check` under a `jsconfig.json` (`checkJs: true`, `strict: true`, `noEmit: true`, native ESM, `allowJs: true`).

### 6.5 Repository layout

```
my-utility/
├── README.md              # problem, capability profile, standalone vs hosted behavior,
│                          # directory layout, spool table, Acme tag defaults & key map
├── CHANGELOG.md           # Keep a Changelog: `## [Unreleased]` and `## [<degree>K] - <date>` sections
├── AGENTS.md              # tells LLM agents to follow pinned specs (100K)
├── SPEC_VERSION           # "100K"
├── LICENSE                # EUPL-1.2 (A8)
├── Makefile               # build entry: rom, vendor, check, test targets (§6.3)
├── src/                   # every source a human edits
│   ├── main.tal           # entry: reset vector (metadata first), vectors, screen table
│   ├── screens/           # one file per screen: <screen>.tal
│   ├── lib/               # file.tal, spool.tal, factotum.tal, ui.tal, snarf.tal
│   ├── adapters/<n>/      # Deviation (A19) only: utility-specific adapter components
│   └── components/        # Deviation (A19) only: utility-specific JS components + index.js
├── rom/                   # build output, committed
│   ├── <utility-id>.rom   # assembled from src/*.tal by `make rom`
│   └── <utility-id>.rom.sym
├── graphs/
│   ├── host.fbp           # primary host graph, canonical source (file_formats.md §4.4)
│   ├── host.json          # runtime artifact the host boots (until fbpc.rom, proposals.md P10)
│   ├── device.*           # optional: constrained device graph forwarding heavy jobs (same pairing)
│   └── companion.*        # optional: companion graph for heavy or remote adapters (same pairing)
├── schemas/               # JSON Schemas for spool messages and graph port contracts
├── test/
│   ├── doubles/
│   └── fixtures/
│       ├── workdir/       # sample working directory files & Maildirs
│       └── spool/         # sample spool/out and spool/in messages, valid and invalid
├── scripts/
│   └── vendor.sh          # POSIX vendor refresh (make vendor)
├── vendor/
│   ├── vendor.rec          # vendoring manifest: one pinned record per dependency (§6.6)
│   └── <package>/...      # vendored sources, tool ROMs, fonts (.uf1), and libraries, unmodified
└── (no bin/: the platform's host runtime launches graphs/host.json, §9)
```

### 6.6 Vendoring

- **Everything is vendored.** Volvelle libraries are vendored into `src/lib/` (`ui.tal`, `menubar.tal`, `manifest.tal`, and the planned `snarf.tal`, `spool.tal`, `factotum.tal`). Font atlases and the canonical `.uf1`/`.uf2`/`.uf3` companions are vendored from `fonts/` and included from `src/`. Tooling ROMs, including the Drifblim assembler fork, are vendored as data under `vendor/` (`app.md` §8). The same rule covers any other third-party code. A bundle repo has no external dependency that is not present, pinned, and hash-verified inside `vendor/`.
- **The manifest is a recfile:** `vendor/vendor.rec` (`file_formats.md` §4.2), with one record per vendored dependency, parseable by the same POSIX line tools as everything else. Fields: `Name`, `Kind` (`lib | font | tool | code`), `Version` (the exact pin, see below), `Sha256` (hex digest of the vendored copy), `Source` (provenance, its scheme naming the preference tier, see below), `License` (SPDX), and `Justification` (one line: why this dependency exists).
- **Source preference (take the highest tier available):**
  1. **`release:`, the dependency's rngit release.** A signed, immutable release artifact. `scripts/vendor.sh` verifies the detached signature at fetch time. First-party packages (`@reticulum/*`, `dacar`, NoFlo, `signalk-*`) are distributed this way: signed rngit releases over Reticulum, with npm as a mirror.
  2. **`rngit:`, the dependency's rngit repository** at an exact commit or tag, when no release exists yet (the normal case while degrees are unreleased and provisional).
  3. **`git:`, another git repository** at an exact commit or tag (upstream projects outside rngit).
  4. **`url:`, a static artifact URL**, last resort. Provenance is weakest, so the `Sha256` pin and `Justification` carry all the trust. Fetch it once, hash it, and never silently re-fetch it.

  A bare URL is never preferred over a fetchable git pin, and an upstream repo is never preferred over its own rngit mirror or release: earlier tiers inherit signature and mesh distribution, so trust weakens as the tier number grows.
- **Pins are exact.** `Version` is either a full git SHA (always valid, and the default while degrees are unreleased and provisional) or an exact released Kelvin degree for Volvelle dependencies. Moving references (branch names, mutable tags, semver ranges, `latest`) are **FORBIDDEN**. Re-vendoring is always a deliberate edit of the manifest, never a floating fetch.
- **Update flow:** bump `Version` (and `Sha256`) in `vendor/vendor.rec`, and run `make vendor`. `scripts/vendor.sh` (POSIX shell) fetches the pinned ref from the tiered `Source` (it verifies the detached signature on `release:` tiers and always verifies the `Sha256` digest), copies the artifact into `vendor/<name>/` unmodified, and the manifest plus vendored copies land in one atomic commit. Audit tooling hashes every vendored file against the manifest and fails on a missing copy or mismatch. No audit step may require reaching the upstream. Where `Source` resolves locally, the audit hashes it too and flags drift, since re-vendoring is an intentional act.
- **The platform (FBP runtime and firmware Varvara VM at `100K`) is not vendored. `README.md` names the platform Kelvin degree (`100K`).**

### 6.7 Licensing (A8)

- DEFAULT license is EUPL-1.2 (`SPDX-License-Identifier: EUPL-1.2` in every source file).

### 6.8 README and AGENTS requirements

The bundle is designed for disassembly: the repository always carries source, assembled ROM and symbols, graphs, schemas, the CHANGELOG, and this README, so a user can understand, repair, or extend the utility without its author online. A tarball that also carries `src/` keeps that guarantee fully off-grid (§6.9). A tarball without sources names the bundle's repository in its README. Off-grid, there is no tech support.

`README.md` MUST contain: problem statement, ROM category (information, manipulation, or communication, HIG §1.3), capability profile (standalone, Factotum, or host and companion adapters), run instructions (bare `uxnemu`, desktop/mobile, companion pairing), working directory layout, spool table, default per-view Acme command bars and key map, Factotum `needs=` line, Assumptions, Deviations, and Platform requests, target platform degree (`100K`), vendoring instructions, and, when the release tarball omits `src/`, the bundle's repository (§6.9).

### 6.9 Packaging: the bundle tarball

When a bundle travels as one file (web download, USB sneakernet, mail attachment, rngit release artifact), it is a deterministic ustar tar (`app.md` §7.9). The archive holds exactly one wrapper directory, named `<utility-id>-<degree>K`. The release tool reads the degree from field `58` of the assembled ROM and builds the name from it. Nobody maintains the name by hand. The wrapper keeps extraction out of the current working directory. Extraction yields one directory whose contents are a subset of the repository layout (§6.5):

```
hello-128K/
├── manifest               # signed bundle manifest, ndb attribute-value lines (factotum-like.md §2.2)
├── README.md              # contents per §6.8
├── CHANGELOG.md           # Keep a Changelog
├── LICENSE                # EUPL-1.2 (A8)
├── rom/
│   ├── hello.rom          # assembled bytecode only, never appended bytes (app.md §7.9)
│   └── hello.rom.sym      # assembler symbols
├── graphs/
│   ├── host.fbp           # canonical graph source (file_formats.md §4.4)
│   ├── host.json          # runtime artifact the host boots (until fbpc.rom, proposals.md P10)
│   ├── device.*           # optional: constrained device graph, same pairing
│   └── companion.*        # optional: companion graph for heavy or remote adapters, same pairing
├── schemas/               # JSON Schemas for spool messages and port contracts
├── src/                   # optional: main.tal, screens/, lib/, adapters/, components/ (§6.5)
├── Makefile               # optional: travels with src/
├── vendor/                # optional: travels with src/, vendor/vendor.rec at minimum
├── test/                  # optional: doubles/, fixtures/
├── AGENTS.md              # optional
└── SPEC_VERSION           # optional
```

- **Always present:** `manifest`, `README.md`, `CHANGELOG.md`, `LICENSE`, `rom/<utility-id>.rom`, `rom/<utility-id>.rom.sym`, a `graphs/` directory with the primary host graph in both forms, and `schemas/`.
- **Optional:** `src/`, `Makefile`, `vendor/`, `test/`, `AGENTS.md`, and `SPEC_VERSION`. A tarball that carries `src/` MUST also carry `Makefile` and `vendor/vendor.rec`, so a rebuild stays pinned to the vendored toolchain (§6.3, §6.6).
- **Never present:** `.git/`, build intermediates beyond the committed ROM pair, and host runtime state (`spool/`, `blobs/`, `.kv/`, `factotum/`). The bundle is data, never a captured working directory.
- **Sources are optional in the tarball.** The repository always carries them (§6.5). A tarball without `src/` names the bundle's repository in its README, so a user can fetch the sources. A tarball with `src/` keeps the disassembly guarantee fully off-grid (§6.8).
- Over RRCP the payloads MAY travel individually, hash-addressed and bound by the same manifest (`app.md` §7.9). The tarball is the sneakernet and rngit-release form.

## 7 Architecture

### 7.1 Overview

```
 ┌────────────── Varvara VM ──────────────┐        ┌────────── Volvelle Host ──────────┐
 │  ROM (Uxntal, app.md 100K)         │        │  Host Graph (FBP)                 │
 │   • Reads/writes plain files/Maildirs ─┼────────┼─▶ Working Directory (rrcp-sync)   │
 │   • Per-view Acme command bar & .snarf  │        │                                   │
 │   • Drops jobs in spool/out/ ──────────┼────────┼─▶ RRCP Spool Router               │
 │   • Reads notices from spool/in/ ◀─────┼────────┼──   ├─ local adapters (phone/PC)  │
 │   • Calls factotum/ VFS ───────────────┼──┐     │     └─ RRCP mesh -> companion     │
 └────────────────────────────────────────┘  │     │  factotum/* components ───────────┤
                                             ▼     ▼                                   │
                                       ┌─────────────────┐                             │
                                       │ Factotum Engine │◀── Provenance & Dacar Policy│
                                       │ (Host Keystore) │                             │
                                       └─────────────────┘                             │
```

- **Bare Uxn host (`uxnemu`, `uxn11`):** Runs directly over an ordinary directory on disk with no `spool/ctl` and no `factotum/`.
- **Desktop and mobile (capable host):** The platform host runtime runs beside a native Varvara emulator, fulfilling `spool/out/` jobs locally via local adapters and syncing shared directories over RRCP.
- **Device (T-Deck Max):** Firmware Varvara VM runs beside the on-device FBP runtime. Local tasks run on-board, while heavy and external `spool/out/` jobs batch and forward over Reticulum to a paired companion node.
- **Browser:** The in-browser FBP runtime runs beside a JS/WASM Uxn VM over an IndexedDB-backed virtual filesystem.

### 7.2 UI layer: the ROM

MUST follow `app.md` (`100K`):
- Progressive enhancement across Compact (`320x240`, pure keyboard, no trackball), Regular (smartphone), and Large (laptop/desktop) tiers.
- Chrome discipline: no persistent header, tag line, or footer. The per-view Acme command bar is summoned with `:`, and status feedback is transient toasts plus the `status.rom` strip (resident and shown by default on Volvelle hosts, hidden only while toggled, and absent entirely on bare Varvara and per-app PWAs, HIG §2.2).
- Per-view user-editable Acme command bars (`ui-tagline`) and the host-level 4096-byte `.snarf` clipboard (`ui-header`, `ui-list`, `ui-buffer`, `ui-modal`).
- Typography using the shared font atlases (`fonts/atkinson-*.tal`) and canonical `.uf1`/`.uf2`/`.uf3` companions with width-table text wrapping where provided.
- Standalone-first direct reading and writing of plain-text files and Maildirs. Asynchronous `spool/` usage carries the **no immediacy assumption** (§7.6): a job drains now, tonight, or at the next scheduled window, the peer may be absent, and any job may fail. Render queue state and age honestly, never imminent-delivery progress. Factotum VFS calls degrade gracefully (lock or hide) when `factotum/` is absent.
- Dirty-region redraws (`DIRTY_ROW`, `DIRTY_TAG`, and similar) prevent full-screen e-ink flashes.

### 7.3 Host graph layer

- **Platform component set (`100K`):** Graphs use only audited components implemented in at least two FBP runtimes (runtime parity, `components.md` §1). Utility-specific JS components are a recorded Deviation (`src/components/`) and restrict the bundle to platforms whose FBP runtime is JS (for example the web platform).
- **No mode flags:** Configuration ports carry values, never behavior switches.
- **Errors:** Every fallible component wires its `error` outport to the standard MsgPack error envelope (`[uint8 code, str source, str message]`, `components.md` §1) or uses assembly-style error accumulation. Port types come from the platform component set. Graphs never depend on JSON Schema validation at runtime (§6.4).
- **Capability-based assembly:** Provide `graphs/host.json` (capable hosts run all adapters locally) and, where constrained devices are supported, `graphs/device.json` + `graphs/companion.json` to farm out heavy adapters over RRCP.

### 7.4 Division of labour: ROM, Host Graph, and Companion

| | ROM (Varvara VM) | Local Host Graph (platform FBP runtime) | Companion Graph (platform FBP runtime, when needed) |
|---|---|---|---|
| **Owns** | Screen, keyboard/pointer UI, Acme command bars, `.snarf`, direct plain-text file & Maildir I/O, `spool/` & `factotum/` VFS calls | Draining `spool/out/`, writing `spool/in/` & `spool/ctl`, `rrcp-sync`, local adapters (capable hosts) or RRCP mesh forwarding (T-Deck) | Heavy compute, HTTP/APIs, OS files outside app root, IMAP/SMTP, Winlink/Pat, Signal K |
| **Standalone (`uxnemu`)** | Runs normally over local working files. Queues jobs in `spool/out/` | Not present | Not present |
| **Phone / Laptop** | Runs in native Varvara emulator | Runs `host.json` locally. Fulfills `spool/out/` directly | Optional (multi-device sync or always-on background polling) |
| **T-Deck Max (ESP32-S3)** | Runs in firmware Varvara VM | Runs `device.json` on the on-device FBP runtime. Batches outbound spool over RRCP | Runs `companion.json` over Reticulum. Pushes distilled `.tsv`/Maildir updates |

### 7.5 Adapters

| Adapter | Purpose | Implementations |
|---|---|---|
| `rrcp-spool` | Watches `spool/out/`, delivers to `spool/in/`, maintains `spool/ctl`, routes jobs locally or over RRCP | Native FS, firmware FS/RAM overlay, browser VFS |
| `rrcp-sync` | Syncs app-owned working directories / Maildirs across paired peers via RRCP | Native FS + native Reticulum (reticulum-js in browser), firmware FS + native Reticulum |
| `factotum` | In-memory client to host Factotum engine for `factotum/*` graph components (§7.14) | Desktop keystore, firmware NVS/secure element, WebCrypto |
| `storage` | Key-value and blob persistence for host state (HLC clock, sync cursors, spool metadata) | IndexedDB, data dir, flash/NVS, SK config |
| `files` | Confined read/write/list in a host root outside the working directory | Desktop, mobile, companion |
| `clock` | Now, ticks, scheduled intervals | System clock, controllable double |
| `reticulum` | Announce, links, packets, resources, radio power control | reticulum-js, native device stack, SK connection plugin |
| `signalk` | Delta subscription, REST, meta | Signal K plugin companion only |

### 7.6 The ROM boundary: Working Directory & RRCP Spool (D18)

```
<working-root>/          the ROM's Varvara working directory, File device cannot reach outside
├── <data files / Maildirs / account subtrees>/   app-owned plain-text state (for example notes/, internet/, winlink/)
├── spool/
│   ├── ctl              read-only (host-maintained): available spool routes & link status
│   ├── out/<route>/     ROM writes job requests (<route>/<seq>.msg), host validates, routes & deletes
│   ├── in/<route>/      host writes responses/notices (<route>/<seq>.msg), ROM processes & deletes
│   └── tmp/             host staging area for atomic rename into spool/in/ and Maildir new/
├── blobs/               large payloads sent by reference (attachments, sub-grids)
├── factotum/            synthetic VFS served by host: cryptographic sessions (§7.14)
├── sys/                 host-synthesized system tree, policy-gated: `sys/plumb`,
│                        `sys/ui/font-scale`, `sys/context/` and more (`launcher.md` §2,
│                        `context.md`)
├── .theme               Varvara theme (`app.md` §5.2)
└── .snarf               host-level clipboard bridge (`app.md` §4.3, standalone: plain file)
```

**Single-writer rules:**
1. **Append/create-only message directories (`spool/out/<route>/`, `spool/in/<route>/`, Maildir `new/`, `cur/`):** One writer creates complete files. The reader consumes by deleting (or copy-then-delete). Routes are subdirectories named as advertised in `spool/ctl` (`components.md` §4).
2. **Host-materialized tables (`forecast.tsv`, `peers.tsv`, `accounts.tsv`):** Written atomically by the host via `spool/tmp/` + `rename`. Read-only to the ROM.
3. **ROM-owned working files (`drafts/`, user notes):** Written by the ROM. Synced by `rrcp-sync` on save or idle.
4. **Multi-account utilities (A39, D22):** Separate each account into `<working-root>/<account-id>/` (for example `internet/` and `winlink/`) listed in `accounts.tsv`, and tag `spool/out/` jobs with `account: <account-id>`.
5. **`sys/` system tree:** Host-owned and synthesized per ROM. ROMs write only its documented writable control files (`sys/plumb`, `sys/factotum/ctl`) and read the rest.

**`spool/ctl` capability discovery (A40):**
```
status=online link=mesh peers=1
route=mail/imap state=mesh-queued
route=mail/winlink state=mesh-queued
route=lxmf/send state=local
```
When `spool/ctl` is absent, the ROM runs standalone and labels `spool/out/` jobs `[ QUEUED: NO SPOOLER ]`.

**Message format (`<seq>.msg`):** Eight-digit counter filename (`00000042.msg`). Counters are per-route and per-direction, persisted by the host in the `spool/<out|in>/<route>/.seq` dotfile (`components.md` §4). Headers are `key: value` (`id`, `schema`, optional `account`, `in-reply-to`, `ref`), then a blank line, then a flat body (`key: value`, single-space continuation lines, tab-delimited rows), and a final line `--end--`. Limits: 2048 bytes max per message (use `blobs/` plus a Reticulum `Resource` for larger payloads), and 32 pending files max per route directory. Host graphs consume and produce these files through the `mailbox/*` platform components (`components.md` §4), which parse the plaintext format into typed MsgPack records inside graphs. The `port` inport carries the route name as advertised in `spool/ctl`.

**Delivery semantics (no immediacy).** Spool networking is store-and-forward with unbounded latency. A job may drain immediately, or sit until the next scheduled window (tonight's Starlink internet hour, the next HF call, `comms.md` §3.3), or ride a sneakernet courier: a USB stick or microSD carried by hand between nodes that share no network at all (RRCP's sneakernet convergence layer, `SPEC.md` §4.3: plain files on dumb media, all intelligence at the endpoints). Multi-day latency is boring when TTL covers the trip. A job's grade policy applies to a courier visit like any other bearer, with bulk cargo as the natural fit. The other party may or may not be there when the job finally arrives. Any operation may also fail: custody expires into tombstones, validation rejects, and adapters return error envelopes. ROMs and graphs MUST NOT block on delivery and MUST NOT promise the user immediacy. Show queue state and age instead of a progress UI implying imminent completion (for example `[ QUEUED ]`, `12 h`). They MUST keep every flow correct when a job lands hours later or never. The exception is software doing its own networking (`app.md` §7.3 Console transports): a live session handles timing and failure however fits its medium.

**Completeness is graded, not atomic.** Partial delivery is by design. On a metered, expensive uplink (for example Starlink Ocean Data), text, headers, and small payloads flow first (RSS items, weather GRIB), while `bulk`-graded payloads (images, podcast MP3s, large attachments) remain in remote spool custody until an unmetered window (landfall, home Wi-Fi). Apps MUST remain fully functional over partial data: render deferral placeholders (`[Deferred: 420 KB, queued for broadband]`, `comms.md` §5.2), keep `--` for missing values (§7.9), and read "job done" as "this payload arrived", never "the set is complete". Grades (`rrcp/Enqueue`, the RRCP standard priority grades `0`/`A`/`G`/`W` for flash, priority, normal, and bulk) are the lever that trades link cost for completeness.

**Retention classes bound reconnection backlog (RRCP `SPEC.md` §2.3, [`profiles/content-sync.md`](https://github.com/bergie/rrcp) §2).** The gateway classes periodic external content (feeds, articles, weather, hazards) and syncs it accordingly. **`replace`** slots (weather, tides, feed indices, article pool) overwrite in place with a monotonic `rev`, so a device rejoining after days of absence downloads exactly one snapshot, never a backlog. **`ttl`** events (hazard alerts) carry `expires_at` and are pruned gateway-side before sync. **`append`** logs (feed entries) keep history, but the gateway deduplicates them by canonical identity and bounds them by a catch-up cap on pull. No utility may sync a replace-class slot by replaying history.

**ROMs request, gateways fetch.** The exception to "no network in the ROM" is not live HTTP. It is the spool request: a user action that needs remote content (a tapped uncached link, `ReqGrib`, a promoted attachment, a Winlink sync) writes a job to `spool/out/`, and the ROM renders queue state, never a spinner. The content gateway fulfills the request asynchronously, through its own fetch schedule and bearer policy, and the result syncs back through ordinary spool delivery. A device-side spool fetch is always link-speed. Only the gateway talks to the internet.

### 7.7 State and persistence
- Working files and Maildirs persist directly on disk and sync via `rrcp-sync`.
- UI state (view, selection, scroll, zoom step, entered fields, requested size) persists in the working root, as `<utility-id>.state` or `key: value` lines via `ui/kv-save`, written on every mutation. A suspend or terminate at any point therefore restores the exact prior view. A documented escape hatch resets UI state without touching user data (`app.md` §7.4).
- Optional `prefs.tsv` stores UI preferences and customized per-view Acme command bars.
- Utilities with host databases provide `export` and `import` spool jobs with confirmation previews before overwriting.

### 7.8 Screens and navigation
- Screens are declared in `src/main.tal` (`home` default). Chrome is summoned, never persistent: the Acme command bar appears on `:` (`app.md` §4.2), and status surfaces transiently (toasts) or in the `status.rom` strip (resident on Volvelle hosts, HIG §2.2).

### 7.9 Data formatting (A15)
- Host graphs pre-format external telemetry/numbers into display strings in `.tsv`/`.msg` files (3 sig digits default, `.` decimal, missing/stale `--`).
- Time MUST be 24-hour local time with no zone (`14:30`) or UTC with `Z` (`04:30Z`). Dates are `YYYY-MM-DD`.
- Staleness is indicated in text (`12 min`) plus non-color glyph and dimming.

### 7.10 Security basics
- ROMs and bundle graphs are untrusted data (A33). `rrcp-spool` validates every `spool/out/` message against its JSON Schema and attaches provenance before routing on capable hosts. The constrained-device graph forwards jobs unvalidated over RRCP, and the companion validates them on arrival.
- Link-less bearers carry no link attestation: on a sneakernet stick (RRCP `SPEC.md` §4.3) the Dacar `cap` token is the entire security model. Receivers verify the capability, the payload digest, and size bounds. The xferlog records the physical bearer, so every delivery stays auditable.
- Third-party/unsigned ROMs run in isolated sandbox directories with no `factotum/`, `sys/` services, or external `spool/` routes unless explicitly granted by user policy.
- ROMs validate `--end--` and bounds-check every inbound file read and `.snarf` paste (4096-byte cap).

### 7.11 Testing
- `make test` covers schemas, graphs with adapter doubles, `rrcp-spool`/`rrcp-sync` conformance, deterministic `.rom` assembly, and standalone `uxncli`/`uxnemu` execution without `spool/ctl` or `factotum/`. It runs with POSIX make and the platform's vendored test runtime, never a package manager.

### 7.12 States every view must handle
- Loading, empty, error, offline or standalone (`[ STANDALONE ]`), stale, and incomplete or deferred states. Partial sync is normal (§7.6): render placeholders for payloads still in remote custody rather than pretending the set is complete. Connection and spool status is **never a persistent on-screen row** owned by the ROM. It appears in the `status.rom` strip (resident and shown by default on Volvelle hosts, `Alt+Space` toggles it, and no strip exists on bare Varvara or per-app PWAs, HIG §2.2), in transient toasts on state change, and as the `[ STANDALONE ]` badge when `spool/ctl` is absent. Capability-gated features render their unavailable state (a disabled verb with a toast, `app.md` §7.5), whether the service was never present or dropped mid-session.

### 7.13 Capability-based spool routing & `host-link`
- `rrcp-spool` dispatches `spool/out/` jobs to local adapters when bound on the current host (phone/laptop), or wraps them in RRCP envelopes with attenuated Dacar provenance tokens and forwards them over Reticulum (`host-link`) to a paired companion when running on a constrained device (T-Deck Max).

### 7.14 Cryptographic operations: Factotum (D20, A41)
- One host Factotum keystore and policy engine with **two native frontends**:
  1. **ROM frontend (`factotum/` VFS):** Synthetic directory (`ctl`, `clone`, `<sid>/ctl`, `<sid>/data`) over Varvara's File device.
  2. **Host graph frontend (`factotum/*` platform components):** Audited components (`factotum/Sign`, `factotum/Verify`, `factotum/Seal`, `factotum/Unseal`, `factotum/Attenuate`) calling the Factotum engine in memory over typed ports.
- Implements the Factotum proto registry (`factotum-like.md` §4): the required trio of `ed25519` (`sign`/`verify`), `dacar` (`attenuate`/`verify`), and `lxmf-paper` (`seal`/`unseal`, including self-sealed `index.lxm` and sent copies for encrypted-at-rest LXMF threads), plus any registered post-quantum or hybrid protos the host adopts. The suite evolves host-side only. ROMs keep requesting protos by name and never see key material or algorithm details. `kosync` is deferred pending a native kosync-over-Reticulum design ([proposals.md](proposals.md) P3).
- Signed bundle manifests declare `rom_sha256`, `graphs_sha256`, `schemas_sha256`, `version=<degree>K`, `sig-algo=` (the manifest signature's algorithm ID, required from day one), and `needs=` (registry proto names).

### 7.15 File formats

* **Plain text is the default substrate.** Store user data in the plain-text format most suitable for the app's purpose: one human-readable file per thing, exactly like the rest of this spec (Maildir messages, TSV tables, Markdown documents, `key: value` spool jobs). Plain text has been readable for nearly fifty years, carried through the whole microcomputer, PC, cloud, and mobile transition, and stays readable for as long as there are computers. You can search it with grep, compare it with diff, and sync it with `rrcp-sync`, and it never depends on a vendor staying in business. Formats tied to a particular piece of software, a company, or an online service rarely outlive a decade of business-model churn. Treat them as import sources, never as storage.
* **Canonical formats are fixed platform-wide.** The canonical on-disk stack is `file_formats.md` (`100K`): [Markdown](https://commonmark.org/) for prose, Volvelle recfiles for records, configs, and spools (`file_formats.md` §4.2), attribute-value ndb for identity and infrastructure records (`file_formats.md` §4.9), headered TSV for tabular data, the FBP DSL for graphs, Ledger-style `.journal` for accounting, and [Maildir](https://en.wikipedia.org/wiki/Maildir) with [RFC 5322](https://www.rfc-editor.org/rfc/rfc5322) for mail. Where a bundle reaches beyond the stack, prefer standardized (or pseudo-standard) formats over inventing: [ICS](https://www.rfc-editor.org/rfc/rfc5545) and [vCard](https://www.rfc-editor.org/rfc/rfc6350) at external sync boundaries (`pim.md` §3.4, §4.6), [OPML](http://opml.org/spec2.opml) for subscription lists, and JSON for machine interchange (`schemas/`). Committee-designed formats can be complex and carry warts, but they embody decades of accumulated footgun handling and buy interoperability with the wider ecosystem (Obsidian vaults, Pat and Winlink, CalDAV clients, feed readers). Use them as specified, do not fork their grammars, and keep extensions graceful (frontmatter-style pseudo-standards degrade to plain text).
* **ndb and recfiles split by role.** Both formats hold attribute-value records. Use ndb (`.ndb`) for infrastructure, identity, and routing: network peers, Reticulum destinations, RRCP spool mappings, `sys/` service bindings, and host and device topologies. The shape follows the Plan 9 `/lib/ndb/local` model, where compact single-line tuples make cross-referencing easy. Use recfiles (`.rec`) for application state, logs, and user and agent content. That covers app manifests, configuration files, append-only event and telemetry logs, and sidecar files (for example margin annotations or agent threads), where blank-line-separated records with `Key: Value` fields fit naturally. Files pinned by an owning spec keep that spec's format: the signed bundle manifest stays ndb (`factotum-like.md` §2.2), and `vendor/vendor.rec` stays a recfile (§6.6).
* **Bespoke formats only where no standard fits**: small app-internal state and logs (for example `calculator.state` and `chat/<slug>/log.tsv`). Keep them flat and line-oriented, self-describing (`key: value`, explicit terminators like the spool `--end--`), documented in the bundle README, and trivially convertible onward.
* **Binary at the edges only.** Where data is genuinely binary (rasters, EPUB/ZIM containers, `.icn` glyphs, `widget.pbm`), use established container formats and keep binary out of the interchange path: plain-text metadata and indexes on top, binary payloads in `blobs/` or caches (`reader.md` §2 is the reference pattern). Never invent a bespoke binary container.
* **Ecosystem-native formats are established formats.** The XXIIVV/Varvara family is `.icn` (1-bit icons), `.chr` (2bpp tiles, for example the `0x83` app icon, HIG §8.1), `.uf2`/`.uf3` (bitmap fonts, `fonts.md`), and `.tal`/`.rom` (source and assembled programs). Netpbm (`.pbm` P4) covers `widget.pbm` rows (`launcher.md` §4.4) and reader thumbnails (compiled runtime artifacts of the ASCII Netpbm sources, `file_formats.md` §4.7 and §5). These formats are minimal, documented, and tool-supported ([file formats](https://wiki.xxiivv.com/site/file_formats.html), [Netpbm](https://en.wikipedia.org/wiki/Netpbm)). They are already the platform's shared vocabulary for sprites, fonts, and widget rasters. Reach for them before inventing anything. They also degrade gracefully into the plain-text world: atlases convert to `.tal` tables, PBM is trivially parseable, and a `.rom` is plain data.
* **Encoding and time:** UTF-8 everywhere. Dates are `YYYY-MM-DD`, and times follow constraint 12.

## 8 Capability profiles

| Profile | Capabilities Needed | Bare Uxn (`uxnemu`) | Laptop / Phone | T-Deck Max |
|---|---|---|---|---|
| **1. Self-contained / Mesh-native** | Local files, RRCP sync, Reticulum/LXMF, Factotum | Full local editing and reading. `lxm://` locked if Factotum absent | Runs locally on-device | Runs locally on-device |
| **2. Heavy / External Reach** | External OS files, HTTP/APIs, IMAP/SMTP, Winlink/Pat, `ledger`, GRIB | Offline browsing and drafting. Jobs queue in `spool/out/` | Fulfilled locally by `host.json` | `device.json` forwards `spool/out/` via RRCP to companion |
| **3. Signal K** | Vessel telemetry, SK Resources API, notifications | Offline browsing of cached `.tsv` tables | Connects to SK server or runs as SK plugin | `device.json` forwards `spool/out/` via RRCP to SK companion |

## 9 Deployment & host environments

- **Bare Uxn:** Copy `.rom` into any working directory and run with `uxnemu` or `uxn11`.
- **Desktop, mobile, and companion CLI:** the platform's host runtime runs `graphs/host.json` locally beside a native Varvara emulator, or headless as an always-on RRCP companion (`--data-dir`, `--no-ui`, `--emulator`, `--print-claim`, `invite`, `--reset-owner`).
- **Signal K plugin companion:** `signalk-node-server-plugin` running inside the Signal K server process.

## 10 Identity, access, and Reticulum

- **Identity:** X25519 + Ed25519 keypair (16-byte hash), one identity per app install by default. Announces are deliberate only: presence is a deliberate act, and the user chooses when, how often, and to whom to announce ([Zen of Reticulum](https://reticulum.network/manual/zen.html), Announcing Presence). The host keystore is the single root of identity backing both `factotum/` and the `reticulum` and `lxmf` adapters. The identity suite is a host concern: future post-quantum or hybrid Reticulum identities land as new Factotum protos and host keystore versions, and the 16-byte identity hash stays an opaque name for ROMs and stored formats. No ROM or file format change is needed.
- **No sideloading concept:** bundles are pure data (§4) and run from wherever the user puts them, however they arrived. Any app-browsing or installing interface is a convenience, never a gate. Policy and provenance protect the user from third-party software and external parties, never the owner from their own machine (`factotum-like.md` §1).
- **Browser identity:** IndexedDB with `navigator.storage.persist()` and mandatory PBKDF2 + AES-GCM / 64-byte raw backup. The backup blob is a host-versioned keystore artifact, never a ROM-visible format: a future post-quantum or hybrid identity suite changes the host backup handler, never ROM code or interchange formats.
- **Dacar access control:** host identity is the root trust anchor (`admin` on `<utility-id>:*`). A 32-byte random privacy salt and a persisted hybrid logical clock complete the state. The provenance record gates directory mounts, `spool/ctl` routes, and Factotum sessions.
- **Grant sync:** Dacar grant and revocation deltas travel as sealed LXMF paper messages over RRCP (`cmd=lxm`, [RRCP SPEC §9](https://github.com/bergie/rrcp)). Revocations ride at grade `0`, bootstrap anchors at `A`, and grants at `G`, with envelope TTLs sized to the receivers' Dacar intake horizon. The store itself never leaves the device (the artifact is a host concern, §7.14). Trust anchors and the spool cap-salt stay an out-of-band provisioning step (RRCP §9.4), and grant state converges over the paper-carrier workload. Store-and-forward gives eventual consistency only. Enforcement-critical checks stay on Dacar's synchronous Challenge, never on the spool.
- **Pairing (`v1`):** The companion CLI prints `claim=<code> host=<destination-hash>` (80+ bits entropy, Crockford base32, 10m TTL). The user enters it on the ROM pairing screen into a single `spool/out/` `pair` message, deleted immediately on read.
- **Connectivity labels (toast / status strip):** `[ STANDALONE ]`, `[ OFFLINE ]`, `[ GATEWAY ]`, `[ HEARD ]`, `[ PATH ]`, `[ LINK ]`, `[ DENIED ]`.
- **RRCP spool policy:** Durable outbound queue with byte/age/link thresholds driving radio power (`A34`) and `spool/flush` commands.

## 11 FBP Protocol 2 utility profile (stub, A9)

- Encapsulated inside `host-link` (`0x02` capabilities, `0x47`/`0x49`/`0x4A` send, `0x48` status, `0x17` rejections, `0x20`-`0x29` read-only signatures/schemas, gaps `P1`-`P6`).

## 12 Decided (D1-D28)

| # | Decision |
|---|---|
| D1-D15 | Original Utility Spec decisions (amended by D16-D23). |
| D16 | UI is a Uxn/Varvara ROM in Uxntal following `app.md` (`100K`). No web UI. |
| D17 | Host logic, sync, I/O, and networking live in FBP host graphs (runtime per platform, `platform_*.md`). ROM owns UI state and direct plain-text file / Maildir I/O. |
| D18 | Standalone-first working directories + RRCP `spool/` (`out/`, `in/`, `ctl`) + `rrcp-sync`. |
| D19 | One bundle runs across bare Varvara, desktop/mobile, T-Deck Max, and browser hosts. The FBP runtime is each platform's choice (`platform_*.md`). |
| D20 | Dual-frontend Factotum (`factotum/` VFS for ROM, `factotum/*` platform components for graphs). |
| D21 | Capability-based spool routing: local fulfillment on capable hosts, RRCP companion forwarding on constrained devices. |
| D22 | Multi-account utilities isolate accounts in `<working-root>/<account-id>/` and tag `spool/out/` jobs with `account:`. |
| D23 | Varvara (`79K`), the Volvelle specifications and platform (one `100K` layer, cooling together), and utility bundles (starting at `128K`) use Kelvin versioning, counting down toward `0K`. A supporting component is always strictly cooler than anything it supports. |
| D24 | Suspend-anywhere persistence: ROMs persist UI state on every mutation and restore it on launch. State validation never wedges the boot path. An unconfirmed escape hatch resets UI state, never data. Hosts restore window geometry where they own windows (`app.md` §7.4). |
| D25 | Graceful degradation ladder: every feature declares the host capability it needs (bare files, spool, factotum, sys tree, console transport). Absent capabilities remove or visibly disable features, never break, hang, or fake success, and standalone remains the product (`app.md` §7.5). |
| D26 | User sovereignty: no sideloading concept and no store monopoly. ROMs are ordinary files runnable however they arrived. Any app-installer ROM is convenience, never a gate. Security policy protects the user from third parties, not the owner from their own machine (`factotum-like.md` §1). |
| D27 | Deep links: one open-request contract (`path`, `cursor`, `page`, ROM-declared keys) delivered as stock-emulator argv, host-written `open` file, `sys/plumb` messages, or `volvelle://` URIs. The request is consumed at boot or wake, overriding state restoration once (`app.md` §7.6, `launcher.md` §2.8). |
| D28 | Bundle packaging: the single-file tarball is a deterministic ustar tar with one wrapper directory `<utility-id>-<degree>K` (degree from ROM field `58`). Core payload: `manifest` (ndb), README, CHANGELOG, LICENSE, the `rom/` pair, `graphs/` (sources plus runtime artifacts), and `schemas/`. Sources are optional in the tarball, always present in the repository (`app.md` §7.9, `utility.md` §6.9). |

## 13 Assumptions (A1-A42)

- `A1`-`A38`: Carried forward as refined for `100K` (`A16` `SPEC_VERSION` = `100K`, `A22` working root + `spool/`, `A26` durable `spool/out/` + RAM write-back overlay on T-Deck, `A30` `app.md` at `100K`, `A33` signed bundle manifest covering ROM + graphs + `needs=` + `sig-algo=`).
- `A39`: Multi-account isolation under `<working-root>/<account-id>/` + `accounts.tsv`.
- `A40`: Read-only `spool/ctl` advertises routes and link status. Absence indicates `[ STANDALONE ]`.
- `A41`: Host graphs access Factotum via in-memory `factotum/*` platform components, never OS FUSE/VFS mounts.
- `A42`: ROMs use the shared `ui.tal` / `snarf.tal` primitives and the shared font atlas set (`Atkinson Hyperlegible Mono`, `Atkinson Hyperlegible Next`) per `app.md` (`100K`).

## 14 External references

- `app.md` (`100K`), `factotum-like.md` (`100K`), and `components.md` (`100K`) are sibling documents in this repository. `varvara.md` (`79K`) is a local offline copy of the [Varvara spec](https://wiki.xxiivv.com/site/varvara.html) in the agent context library. Also [Drifblim](https://git.sr.ht/~rabbits/drifblim) (pinned), [FBP Protocol 2](https://flowbased.github.io/fbp-protocol/) (`2.0.0-alpha.1`), [Dacar](https://github.com/bergie/dacar) (`1.0`), [RRCP](https://github.com/bergie/rrcp), [reticulum-js](https://reticulum.js.org/) (pinned), [MicroReticulum](https://github.com/attermann/microreticulum), [NoFlo](https://noflojs.org/), [MicroFlo](https://microflo.org/), and [fbp-spec](https://github.com/flowbased/fbp-spec).

## 15 Acceptance checklist

- [ ] `make check` passes: schemas validate, graphs type-check against the platform port contracts, and no Node/npm is needed anywhere in the build.
- [ ] `make test` passes (schemas, graphs with doubles, spool/Maildir conformance, `.rom` reproducibility, standalone `uxncli`/`uxnemu` run).
- [ ] Metadata registers as first reset instruction with Varvara `79K` (`56`), Volvelle `100K` (`57`), the utility bundle degree (`58`), the four identity strings, and 24x24 icon (`83`). The signed manifest's `version=` line matches field `58` of the assembled ROM.
- [ ] ROM passes `app.md` (`100K`) checklist: Compact (`320x240` keyboard-only, no persistent app chrome), Regular (smartphone), Large (laptop), `:`-summoned per-view Acme command bars, host-level 4096-byte `.snarf` clipboard, shared font atlases, and dirty-region redraws.
- [ ] Working directory obeys single-writer rules and isolates multi-account subtrees (`<root>/<account-id>/`).
- [ ] No keys, credentials, or secrets appear in logs, working directories, `.snarf`, `spool/`, or committed files.
- [ ] Suspend and relaunch restores the exact prior view from state. Corrupt state falls back to defaults. The escape hatch resets UI state without touching user data.
- [ ] User-facing data uses plain text in standardized or pseudo-standard formats where they exist (§7.15). Bespoke formats are flat, self-describing, documented, and binary stays at the edges.
- [ ] `SPEC_VERSION` (`100K`), `README.md`, and `vendor/vendor.rec` (exact pins, EUPL-1.2-compatible licenses) are complete.
- [ ] The release tarball extracts to one `<utility-id>-<degree>K` directory with the §6.9 member list, and two builds from the same inputs produce byte-identical archives.