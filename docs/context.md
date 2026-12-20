# Volvelle Context Engine Specification (`100K`)

* **Version:** `100K` (Kelvin versioning, counting down toward `0K`, provisional in place until first release)
* **License:** CC0-1.0
* **Profile:** Volvelle platform layer per `utility.md` (`100K`): a host-side context synthesizer (FBP runtime per platform, `platform_*.md`), `sys/context/` files read by Uxn/Varvara ROMs through the File device, Dacar capability gating per `factotum-like.md` (`100K`).
* **Scope:** Passive activity capture at host choke points, the context model, the `sys/context/` file contract, capability and privacy boundaries, `lib/context.tal`, and the ROM surfaces that consume context. Capture semantics and file formats are normative, and the learning passes are reference behavior (`utility.md` §1 idiom).

## 1. Purpose and lineage

HIG §1.3 requires information software to take context from the **environment** first, from **history** second, and to treat user interaction as the last resort. The platform currently gives ROMs no way to read either: they get their own persisted state (last-value prediction, `app.md` §7.4) and nothing else. This specification defines the platform service that fixes that. It follows two lineages: Bret Victor's [Magic Ink](https://worrydream.com/MagicInk/) (2006) with environment and history before interaction, anticipatory context, and the requirement that a platform provide safe access to what is technologically possible with a security model rather than amputation. The other lineage is the [Zeitgeist](https://zeitgeist-project.com/) event ontology (the four-tuple). It rejects Zeitgeist's fatal flaw: **no ROM is ever instrumented**. All capture happens at host choke points the platform already owns (`utility.md` §5.16, constraint 16), all learning runs host-side, and the ROM-facing contract is a handful of plain-text files implementable uniformly by all five hosts.

## 2. The context model: declared > observed > inferred > last-value

Context sources rank by provenance, and the synthesizer MUST respect the ranking when sources disagree:

1. **Declared intent** is user-authored plan: the Signal K active route (destination grid, waypoint sequence, `DTG`, `VMG`, `ETA`, passage phase), a navigator destination via a companion adapter, the next calendar event carrying a location, or a planned passage.
2. **Observed environment** is current grid, time bucket, motion state, link profile, power posture, and barometric trend.
3. **Inferred history** is the learning passes (§6).
4. **Last-value** is the ROM's own persisted state restore (`app.md` §7.4), the universal floor.

A declared route is the user telling the machine where she is going, and it dominates scoring whenever present. The payoff is **anticipatory context**: as `DTG` shrinks, destination-linked subjects rise in `sys/context/focus` and `sys/context/related`. Pilotage notes, tide tables, berth and customs checklists surface before being asked. The lock-screen broadsheet can read *this is your landfall*, not merely *this is now* (Magic Ink's "this is your trip home tonight" frame, rendered on zero-milliwatt e-ink).

The route horizon is **contract fields, not sources**: any adapter that can produce (destination grid, waypoint sequence, `DTG`, `VMG`, `ETA`, passage phase, provenance) feeds the same record. Signal K is the reference adapter (`utility.md` §8, profile 3). Car and phone navigator adapters arrive later as companion adapters with zero contract change.

## 3. Event capture (normative)

ROMs are never instrumented. Four host-side choke points capture activity as events:

### 3.1 Event record (host-internal)

A fixed-size binary struct (32-48 bytes indicative, interned 32-bit FNV-1a hashes) in a bounded ring buffer (512 events, ~24 KB, indicative, `CA1`). Four-tuple, after Zeitgeist:

* **Actor:** the initiating agent, `rom:<slug>` for the foreground ROM, or `sys:rrcp-spooler`, `sys:signalk-bridge`, `sys:context`. It separates deliberate foreground actions from background daemon activity.
* **Interpretation:** compact verb vocabulary (~8): `Access`, `Modify`, `Create`, `Send`, `Receive`, `Arrive`, `Depart`, `Nudge`.
* **Manifestation:** `UserActivity` (keyboard/pointer input while unlocked), `WorldActivity` (external physical or radio reality), `ScheduledActivity` (timers, sync windows).
* **Subject:** URI or path in the existing plumb token grammar (`launcher.md` §2.8, no parallel URI scheme), plus kind and up to 4-8 interned tag hashes.
* **Snapshot ("smack-in"):** capture-time `/sys/` state stamped onto every event: time bucket, motion state, link profile, power posture, current grid, and route horizon (§2).

The struct layout never crosses the ROM boundary and is not a cross-host contract. What **is** contract is the capture semantics below, and the same user session produces the same event stream on every host.

### 3.2 File device choke point

Every open through the Varvara File device of a **content file** (a read of more than 0 bytes records `Access`, and a write records `Modify`, or `Create` if the file did not exist) emits an event. To keep the persist-on-every-mutation regime (`app.md` §7.4) from flooding the ring with state noise, capture MUST be scoped by exclusion list. These paths are never events, and the list is part of the contract: `*.state`, `prefs.tsv`, `open`, `.snarf`, `.theme`, `spool/**`, `blobs/**`, `sys/**`, and host-materialized read-only tables (`forecast.tsv` and peers). A dwell filter (2 s indicative) ignores batch scans (directory enumeration, thumbnail walks) so they never masquerade as human reading. Foreground ROM + unlocked device ⇒ `UserActivity`, and Console TUI sessions (`uxncli`) count as foreground.

### 3.3 Plumber choke point

Every message through `sys/plumb` emits an `Access` on the plumb subject plus a co-occurrence link between source and destination (`grid://RF74` plumbed from `lxmf.rom` to `map.rom` links that peer and that grid). A plumb with `dst: context` and a `nudge` payload emits a high-weight `Nudge` event, the ROM's only feedback channel (§4).

### 3.4 Lifecycle choke point

ROM launch, switch, idle, and lock transitions emit focus events feeding the sequence learner (`read.rom -> edit.rom`). On lock or idle beyond threshold, `UserActivity` tagging pauses so background radio activity is cleanly `WorldActivity`.

### 3.5 Daemon choke point

The RRCP spooler emits `Receive`/`Send` (`WorldActivity`, actor `sys:rrcp-spooler`) with subject tags parsed from message headers. The Signal K bridge emits `Arrive`/`Depart` on grid-boundary or waypoint-radius crossings and route-horizon updates.

## 4. The `sys/context/` contract (normative)

Plain-text house formats (`key: value` lines and TSV tables), mounted into a ROM's `sys/` tree strictly per its Dacar capability tokens. Absent on bare Varvara hosts (the standalone floor): `lib/context.tal` returns empty reads, and ROMs fall back to last-value prediction (`app.md` §7.5 ladder). All files are read-only to ROMs.

| File | Capability | Contents |
| --- | --- | --- |
| `sys/context/posture` | `context.env` | Motion state, link profile, power posture, time bucket, watch: coarse situational state. **Never directly writable by ROMs.** Overrides go via the plumb verb `context posture override=<value>`, gated by `context.admin`. Any ROM must not be able to poison every other ROM's ambient context. |
| `sys/context/space` | `context.space` | Current grid, barometric trend, weather summary, route horizon (destination grid, waypoint sequence, `DTG`, `VMG`, `ETA`, passage phase, provenance). Weather and tide inputs are **replace**-class gateway slots (RRCP Content Sync profile §1, `utility.md` §7.6). The host reads the latest fetched snapshot and computes the trend, never a live API call. Mounts follow the capability grant, not hardware presence: the file carries the keys the host can compute, absent lines mean unknown, and present-but-stale values render staleness per `utility.md` §7.9. |
| `sys/context/focus` | `context.activity` | Ranked ROMs, active tags, and top matching spool/Markdown subjects, as a TSV with score column. |
| `sys/context/related` | `context.activity` | Top 5-8 subjects related to the current one, a TSV with score column. `lib/context.tal` renders them as Tufte margin sidenotes (`design-rules.md` §3). |
| `sys/context/why` | `context.activity` | Plain-text scoring breakdown: inspectable reasoning, loosely specified, diagnostic only. |
| `sys/context/ignore` | `context.admin` (read) | Host-owned privacy blacklist (path patterns, peer hashes). **Never writable by app ROMs**, because a third-party ROM must not be able to un-ignore private paths. Edited only through the settings system app (`system-apps.md`), which holds `context.admin`. Matching paths are dropped *before* the ring buffer: never indexed, never scored. |

* **Never syncs:** context events and derived files MUST NOT enter `spool/`, RRCP, or `rrcp-sync` under any circumstances. Context is personal and stays on-device.
* **Reset:** a settings-app action wipes the ring buffer and counters. It must never wedge the boot path or any ROM.
* **Single-writer:** all `sys/context/` files are host-materialized (§7.6 rules, `utility.md`). ROMs write only via plumb (`nudge`, gated overrides).

### 4.1 Encryption at rest (normative)

Machine-derived behavioral history is surveillance data the user never explicitly wrote, and it is encrypted by default at the platform level. The split with the platform's plain-text philosophy (`utility.md` §7.15) is principled: **user-authored data stays plain text** (repairable, greppable, fifty-year-readable), while **the context engine's stores are ciphertext** outside a warm session.

* **The authoritative store is encrypted.** Persisted event-ring segments, decayed counter tables, and any synthesized cache MUST persist only as ciphertext through the platform's at-rest service: Factotum proto `aead` (`factotum-like.md` §4.4), keys derived from the host keystore, never exposed to ROMs or graphs (`utility.md` §5, constraint 14, where graphs call `factotum/*` components and never touch key material). Blobs are self-describing (algorithm-ID header), so at-rest agility follows the registry rule: a new suite is a new proto, not a reinterpretation.
* **ROM-facing files are session-scoped views.** The mounted `sys/context/` files are synthesized views, not the store. Hosts MUST remove them at ROM teardown (the `spool/ctl` removal precedent) and clean orphans at next host boot. They never sync (CE6) and are never authoritative.
* **The lock projection is prepared before lock.** `lock.rom`'s broadsheet view is synthesized by the host at lock time, while the session is still warm, and contains exactly what the panel renders. It is on-screen pre-authentication by design, so encrypting it would protect nothing the panel does not already show. It is regenerated at every lock and is the one deliberately plaintext derived artifact.
* **Warm lock and deep sleep seal the store.** After session keys are zeroed (warm lock, deep sleep), the ciphertext is unreadable until passphrase unlock. No context consumer runs while locked, and the lock screen renders the prepared projection. A device seized while sleeping yields ciphertext plus a broadsheet.

## 5. Capability gating

Four capability names exist in the `factotum-like.md` registry: `context.env`, `context.space`, `context.activity`, `context.admin`. Defaults follow `utility.md` §7.10. Third-party and unsigned ROMs get **no** context services unless explicitly granted by user policy, and grants are per-capability, deliberate acts. First-party signed utilities get `env`+`space`+`activity` by default. `context.admin` is held by the settings system app only. System ROMs receive **purpose-redacted projections** rather than raw history. `lock.rom` gets its broadsheet view, not the user's reading record, and the launcher gets `focus` ranking, not message contents.

## 6. Synthesizer reference behavior (DEFAULT, not contract)

Three tiny integer passes run on event arrival or a slow background tick, inside the cooperative runTick budget, with bounded PSRAM:

* **Decayed naive Bayes:** integer counters correlating snapshot features (`underway`, `landfall`, `lora`, `night-watch`) with subjects and actors. Decay by bit-shift (for example `(score * 245) >> 8` per slow tick, tuned for a ~1-week half-life, indicative, `CA2`) so routines fade without deletion.
* **Episode counting (Winepi-lite):** the last ~3 `UserActivity` events within a 15-minute window learn sequences (`GRIB → lxmf → logbook`) and boost the next likely subjects.
* **Co-occurrence + grid match (Apriori-lite):** subject tags, peer hashes, and current + destination grids matched against recent events, writing `related`.

The algorithms are implementation, not contract: hosts MAY differ in scoring internals provided capture semantics (§3) and file formats (§4) are identical. This is the same agility pattern as Factotum protos (algorithm agility host-side, contract frozen).

## 7. `lib/context.tal`

A vendored shared library (the `lib/ui/` pattern, `utility.md` §6.6). It reads `sys/context/` keys with graceful fallback when a file or capability is absent, iterates `related` lines into `lib/ui/` margin columns, and dispatches `nudge` messages through `sys/plumb`. Bounded buffers per `app.md` §8, with no assumptions beyond the File device.

## 8. ROM surfaces (consumers, never instruments)

* **Ambient lock broadsheet & unlock spokes:** `lock.rom` reads a Dacar-redacted context projection and renders a zero-milliwatt 1-bit broadsheet tailored to passage phase (`Z`/ship time, current → destination grid, `DTG`/`ETA`, pressure sparkline, priority spool headers), refreshing only on meaningful state deltas. The top context-ranked actions render as radial spokes around the volvelle unlock wheel, and dialing a spoke unlocks the device and fires that plumb. Spec'd with `lock.rom` in `launcher.md` §5.
* **Context-aware plumb routing:** plumbing a grid square or attachment branches on `posture` (pilotage notes when `underway`, refit notes when `docked`, and dithered previews over LoRa).
* **Launcher ranking** from `focus` (a single suggestion row above the alphabetical list, never a reorder, `launcher.md` §4.2), a context-aware continue-reading slot on the book shelf, ranked by time bucket (`reader.md` §6), and **reader margin sidenotes** from `related`.
* Context surfaces are content, never chrome (HIG §2.2): they render per `design-rules.md`, answer questions (HIG §1.3), and degrade cleanly to nothing standalone.

## 9. Conformance and testing

* **Capture conformance:** scripted File-device / plumb / lifecycle sessions replayed on every host must produce the same event semantics, applying constraint 16 to capture.
* **Privacy:** `ignore` honored before the ring buffer, no context bytes in any spool, RRCP, or `rrcp-sync` fixture, a third-party ROM observing nothing ungranted, context files never leaving the device, the store at rest being ciphertext (keystore sealed while locked), and ROM-facing views absent after teardown.
* **Budget:** bounded ring + counters on the T-Deck Max (PSRAM and tick budget asserted on-device).
* **ROM side:** `lib/context.tal` headless TAP tests, absent-file and absent-capability fallback, and `nudge` round-trip through `sys/plumb`.

## 10. Decisions and assumptions

Decisions:

* **CE1, no ROM instrumentation.** Capture only at host choke points (Zeitgeist's lesson), and ROMs remain context-ignorant code.
* **CE2, provenance hierarchy.** Declared > observed > inferred > last-value, and scoring MUST respect the ranking when sources disagree.
* **CE3, two-format discipline.** ROM-facing files are plain-text house formats (contract), and the event struct and learning algorithms are host-internal (implementation).
* **CE4, host-owned controls.** `sys/context/ignore` and posture overrides are never writable by app ROMs. Edits go through the settings system app or `context.admin`-gated plumb verbs.
* **CE5, capability defaults follow `utility.md` §7.10.** Third-party/unsigned ROMs get nothing by default, and grants are explicit per capability.
* **CE6, context never syncs.** No spool, no RRCP, no `rrcp-sync`, no exceptions.
* **CE7, route horizon is fields + provenance, not sources.** Signal K is the reference adapter, and navigator adapters are deferred, contract-ready.
* **CE8, lock surfaces extend `launcher.md` §5**, where `lock.rom` is specified. This document cross-references, it does not own the lock UI.
* **CE9, encryption at rest is platform-level.** The context store persists only as ciphertext through Factotum proto `aead` (`factotum-like.md` §4.4), and keys never leave the host keystore. User-authored data is unaffected: the split is machine-derived data encrypts, user-written data stays plain text.
* **CE10, session-scoped views, pre-locked lock projection.** ROM-facing files are removed at ROM teardown. The lock broadsheet is synthesized at lock time and contains exactly what the panel shows.

Assumptions:

* **CA1**: A 512-event ring (~24 KB) suffices as the short-term working set. Long-term memory lives in the decayed counter table, not the ring. Constants are implementation-tunable.
* **CA2**: Decay constants target a ~1-week half-life, tuned at reference-implementation time.
* **CA3**: File mounts follow capability grants, not hardware presence, and hosts materialize the keys they can compute.
* **CA4**: The at-rest blob format is self-describing (algorithm ID, store name, nonce, ciphertext, tag), following the dacar/lxmf-paper self-description precedent. Future suites arrive as new protos.

## 11. Sources

* Bret Victor, [Magic Ink: Information Software and the Graphical Interface](https://worrydream.com/MagicInk/) (2006). Context before interaction, environment and history inference, anticipatory context, and the Generality requirement (safe access, security over amputation).
* GNOME [Zeitgeist](https://zeitgeist-project.com/) gives the four-tuple event ontology (actor / interpretation / manifestation / subject). Its per-app instrumentation requirement (inserting a library and emitting events from every application) is precisely what this design rejects. Only the ontology and the temporal-activity idea are taken.
* Classic episode and association algorithms, Winepi (Mannila, Toivonen & Verkamo, 1997) and Apriori (Agrawal & Srikant, 1994), are used here as scaled-down integer references, not vendored code.
