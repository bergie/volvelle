# Volvelle System Apps Specification (`100K`)

* **Version:** `100K` (Kelvin versioning, counting down toward `0K`)
* **License:** CC0-1.0
* **Layer:** Ships and cools **with the Volvelle platform** (`100K`) — not utility bundles (`128K`), `utility.md`
* **Targets:** All Volvelle hosts with a system tree (`sys/`): T-Deck Max firmware, `volvelle-host` (`platform_flatpack.md`), Android shell (`platform_android.md`), macOS `Volvelle.app` (`platform_macos.md`), web full shell (`platform_web.md`)

## 1. The three ROM tiers

| Tier | ROMs | Mount & working root | Lifecycle |
|---|---|---|---|
| **System chrome** | `status`, `launcher`, `lock` | Resident/host-managed VM slots; system tree | Specified in `launcher.md`; never exec'd as foreground apps |
| **System apps** (this doc) | `net`, `power`, `spool`, `settings` | Platform-shipped under `sys/app/<slug>/`; exec'd into VM #2 via `sys/ctl` | Working root is the system tree itself; persistent settings live in `sys/config/` |
| **Utilities** | Any bundle per `utility.md` | Own working root `apps/<id>/` (platform_web.md OPFS layout); policy-gated `sys/` services | Installed as data, start at `128K`, cool independently |

System apps administer the **platform itself** — connectivity, energy, the spool, and the preference remainder. The set is **closed and small**: apps for user workflows are utilities, never system apps, and the four concerns are four ROMs — never a Settings monolith (HIG §1.2). A host may omit a system app whose hardware or service is absent (e.g. no cellular modem); the launcher renders only what is present and `status.rom` hides zone taps to absent apps.

## 2. Common contract

* **Launch & exit:** `exec sys/app/<slug>/<slug>.rom` written to `sys/ctl` (`launcher.md` §2.7) — from `status.rom` zone taps, the launcher, or a deep link (`app.md` §7.6: e.g. `spool` opened straight at a route via `open path: spool/out/mail`). `Esc` at the top level and `Softkey 1` (hold) return to `launcher.rom`.
* **Settings are host-applied config files.** Persistent preferences live as `sys/config/<slug>.conf` — flat `key: value` (`utility.md` §7.15). The ROM writes the file; the **host watches, applies, and persists** it (surviving reboots), and status files (§2 in `launcher.md`) always show effective state. No immediacy applies here either: a config write is a request the host honors on its next apply cycle.
* **Destructive actions** — purging spools, forgetting credentials, resetting config — are the only confirmed modals (HIG §7.3).
* **Degradation** (`app.md` §7.5): each section renders the absence of its service honestly (`ABSENT`), and spool views follow the graded, no-immediacy delivery semantics (`utility.md` §7.6).
* **UI:** standard `lib/ui/` + `lib/menubar.tal`, pagination per `app.md` §4.4, chrome discipline, UI state persistence per §7.4.

## 3. `net.rom` — connectivity manager

Target of the `status.rom` NET zone tap (`launcher.md` §3.2). Single job: connectivity, at three layers of abstraction — radios, IP bearers, and Reticulum interfaces.

* **Views:**
  * **Radios** — the **airplane master switch** (`airplane=on|off`: one toggle that shuts every radio off, overriding duty cycles and sync windows until exited; stored per-radio values restore on exit — HIG §6.1's `A`), plus per-radio power and mode: Wi-Fi and Bluetooth (`on | off`), LoRa (`on | rxonly | active | off`), Cellular (`on | stby | off`). Live state from `sys/radio/state`; writes `sys/radio/ctl` (`launcher.md` §2.2). LoRa-only off-grid operation is simply the per-radio combination (Wi-Fi/BT/cell off, LoRa on), not a separate mode.
  * **Bearers** — Wi-Fi network browser + connect flow, cellular modem panel (radio power, APN, SIM state), and the bearer priority order → `sys/config/net.conf` (e.g. `prefer: wifi,cell,lora`).
  * **Reticulum** — the local RNS node's interface table (name, type, transport, enabled, live state from `sys/rns/state`) with add/edit/enable/disable → `sys/config/rns.conf` (§3.1). Config edits are requests honored on the host's next apply cycle — no immediacy (`utility.md` §7.6). The panel also surfaces the announce-stamp state (`announce:stamping`, `launcher.md` §2.2) with its plain-language meaning, not a raw field: interfaces all `up` plus `Announce: mining proof-of-work — reachable in ~7 min` is normal first-flash behavior, not a fault. Tapping through while stamping explains the window (RNS 1.6.2 proof-of-reach: peers cannot route to the node until the mined stamp is announced; mined stamps persist across restarts) instead of offering a `Retry` that cannot help — the only honest remedy is waiting, and the ETA line already says how long.
* **Credentials:** Wi-Fi passphrases ride a **one-shot control file** (written by the ROM, consumed and deleted by the host on read — the pairing-claim pattern, `utility.md` §10); hosts store them in their own keystore (NVS/keychain). Secrets are never written into `sys/config/` plain text (§5.13), and RNS interface configs never contain identity keys — the node's identity stays in the Factotum/host keystore (`factotum-like.md`). The same rule covers IFAC access passphrases (§3.1): `network_name=` and the code size ride the config; the passphrase is provisioned through the same one-shot credential control file and stored in the host keystore, keyed by interface name.

### 3.1 RNS interface configuration (`sys/config/rns.conf`)

ndb-style records, one per configured interface. The host validates, applies to its RNS node ([reticulum-js](https://reticulum.js.org/) / [MicroReticulum](https://github.com/attermann/microreticulum)), and persists the file:

```text
iface=auto type=AutoInterface enabled=yes
iface=lille-oe type=TCPClient enabled=yes host=10.9.9.1 port=4965
iface=rnode1 type=RNode enabled=yes port=/dev/ttyACM0 ifac=64 lbt=auto
iface=boat-ble type=BLE enabled=yes addr=E6:5F:01:AA:BB:CC
```

* **Known types** (normative set; unknown types are preserved verbatim, like unknown contact-record fields — `pim.md` §3.2): `AutoInterface`, `TCPClient`, `TCPServer`, `Serial`, `RNode`, `BLE`, `Pipe`, `WebSocket` — the common RNS interface family. (`uxn-networking.md` maps several of these onto Console transports for *standalone* ROMs; this file configures the *host's* node.)
* `enabled=no` keeps the record but brings the interface down; hosts report `state=down` in `sys/rns/state`.
* **Radio coupling:** an interface whose transport radio is powered off reports `state=radio-down` until the radio returns, and RRCP drains prefer interfaces that are up — `power.rom` profiles gate the windows.
* **Access codes (IFAC):** `network_name=` and `ifac=off|64|128` (DEFAULT `off`) configure an interface access code — an **access filter, not encryption**: Reticulum's end-to-end cryptography is unchanged, and the code is configuration, never keyring material. Either the name or the passphrase alone activates the filter; both absent is plain. The passphrase never appears in `rns.conf` — it rides the one-shot credential control file and lives in the host keystore keyed by interface name (§3 Credentials). `ifac=64|128` is the code size for packet-switched interfaces (DEFAULT 128 for the TCP family); LoRa-family interfaces pin 64 — a full 500 B packet plus a larger code does not fit the RNode two-frame split, so short packets would still pass while resource segments (photos, voice, long messages) would be lost. A mismatch in name, passphrase, or size renders as a link that is up but carries nothing: dropped packets log at debug level only, and the honest surface state is `state=up` with no traffic moving.
* **Listen-before-talk (radio-family interfaces):** `lbt=auto|<dBm>|off` (DEFAULT `auto`) defers TX while the channel reads busy, up to `lbt_max_ms=` (DEFAULT 2000). `auto` calibrates the threshold 6 dB above the interface's own measured noise floor — device self-EMI sits near −98 dBm on the Max class, so a threshold fixed on a bench can be wrong in the field; a number pins it in dBm; `off` disables.

## 4. `power.rom` — energy & time manager

Target of the BAT / clock zone tap. Single job: energy policy and time behavior.

* **Views:** battery panel (pct/mv/state from `sys/power/stat`, discharge trend), profile picker — `passage | anchorage | home` — mapping to radio duty windows and sync schedules, e-ink refresh cadence (partial-refresh limit, default 32 per `launcher.md` §1.2), quiet hours, time source (`device` / GPS / mesh / manual) and timezone-vs-UTC display preference.
* **Actions:** profile and cadence → `sys/config/power.conf`; quiet hours → `sys/clock/ctl` (`quiet:2200-0600`); wakeup arming → `sys/clock/ctl` (`+60` / `+3600`).
* **Host coupling:** profile changes re-threshold the sync policy consumed by the RRCP drain graphs (grade/age/byte thresholds, `components.md` §6 `rrcp/Drain` — A34). Computation follows energy: non-urgent and bulk-grade work drains when power is surplus (charging, shore power) and defers when it is scarce — the Max's small battery is the norm, not an edge case.
* **Mesh time:** the mesh is a first-class time source, not a fallback — a LoRa-only device with no battery-backed RTC and no NTP may have no other trustworthy clock. The picker selects among `device` (the host's own clock — hardware RTC or platform OS clock), GPS, mesh, and manual; the ROM-visible result is `sys/clock/now` `source:` (SPEC §2.3). Mesh adoption is quorum-gated: the host adopts mesh time when at least `time_min_sources=` independent peers agree within `time_tolerance=` seconds (power.conf DEFAULTs 2 and 120), optionally restricted to a `time_trusted_nodes=` authority list. Adoption carries the clock-honesty duties (SPEC §2.3): the host re-announces after a clock jump and shifts its time-keyed bookkeeping — paths, receipts, spool timestamps — by the delta, so pre-adoption entries never silently expire because the clock moved; every surface leaves ages blank rather than guessing until a source exists.

## 5. `spool.rom` — queue manager

Target of the SPL zone tap / OPEN QUEUE quick action. Single job: the RRCP queue — exploring it, reprioritizing it, and pruning it.

* **Exploring views:**
  * **Route list** — pending counts, byte totals, grades, and oldest age per route (`sys/rrcp/spool/stat`, `spool/ctl`). Periodic external-content routes (RRCP Content Sync profile) render their retention class beside the grade — `feed`, `weather`, `hazards` — so the user sees what syncs eagerly (`replace`/`ttl`, latest-revision-only) versus what waits in custody (`append`, bulk): a device rejoining after days of absence never looks like it is about to download twenty days of weather.
  * **Job list** — per route: `<seq>`, `schema`, grade, age, size, state; sorted grade-then-age, paginated (`app.md` §4.4), with type-to-filter and command-bar filters (`schema:`, `state:`, `grade:`).
  * **Job detail** — full inspection of the plain-text `<seq>.msg` (headers + body, the §7.6 format) plus its custody trail, without leaving the ROM; `Plumb` hands the raw file to `reader.rom` when it is long. Because job *files* are plain text, the queue itself is never opaque. Binary payloads referenced by `ref:` — MP3s, compressed images, GRIB (`blobs/<ref>`, `components.md` §4) — render as a **metadata card** instead of content: kind, size, SHA-256, and local-vs-remote-custody state (`[ DEFERRED ]` while in remote spool custody), with `Save` (host copies the blob into a chosen app directory), `Open` (plumb to the owning app), or plain `Plumb`. Content preview exists only for text payloads — binary stays at the edges (`utility.md` §7.15).
  * **Tombstone log** — dead jobs with reasons, filterable and purgeable.
* **Reprioritizing:** grade edits write a `spool/grade` control job (`seq=…`, `grade=` a single RRCP grade character) — effective when the next drain window opens (no immediacy, `utility.md` §7.6). Grades are the RRCP standard priority grades ([`SPEC.md` §2.2](https://github.com/bergie/rrcp)): `0` **flash** (all bearers, including LoRa and satellite), `A` **priority** (LoRa and up), `G` **normal** (BLE, metered cellular/satellite and up), `W` **bulk** (unmetered Wi-Fi / cheap cellular only). A job drains when its grade ≤ the active link's `max_grade` (`rrcp/Drain` `availGrade`, the same 0/A/G/W scale). Verbs operate per job or per route (`Promote route`, `Demote to bulk`).
* **Removing:** cancel/delete a pending job, and purge tombstoned entries — both behind confirm modals (destructive, HIG §7.3). Deletion removes the `.msg` from the spool directory on the user's behalf, exercising the same consume-by-delete authority as the host drain (single-writer rule 1, `utility.md` §7.6).
* **Honest display:** ages and grades always visible; `[ DEFERRED ]` marks payloads held in remote custody until an unmetered window — including cargo handed to a sneakernet courier, which stays visible as in-custody with its age until the custody signal or ledger receipt walks back (the xferlog records `bearer=sneakernet`, RRCP `SPEC.md` §4.3); a "sync now" request never promises delivery.
* **Deep links:** opened at a specific route or job via the open-request contract (`app.md` §7.6).
* **Console variant:** a natural `uxncli` TUI — list, filter, grade, and prune are line-native operations (`app.md` §7.8; the `edit` spec §9 pattern).

## 6. `settings.rom` — platform preferences (the remainder only)

Owns exactly what no other system app does:

* Theme picker (`.theme` from the shipped palette set, HIG §5.2) and default polarity (day/night, `Alt+I`).
* Launcher favorites and ordering (`sys/config/launcher.txt`, `launcher.md` §4.2).
* Identity *display* label / callsign (`sys/config/identity.txt`) — display only, never keys (`factotum-like.md`).
* Default alert mode (`sys/alert`, `notifications.md` §5) and font zoom default (`sys/ui/font-scale` initial step, HIG §4.3).
* About: platform degree (`57` field), system app inventory, storage usage.

If a settings screen needs a live service, that service's ROM owns it — `settings.rom` must never grow into a monolith.

## 7. Packaging, Kelvin & absence

* System apps ship inside the platform: sources in the platform repo, assembled into `sys/app/<slug>/<slug>.rom`, metadata per HIG §8.1 (Varvara `79K` in field `56`, platform degree in field `57`), widgets per the `widget.pbm` protocol where useful.
* They **cool together with the platform** at `100K` — they are platform surface, not `128K` utilities, and not independently versioned.
* Adding a system app is a platform-layer decision (a change to the closed set above), not an install; anything else belongs in `apps/<id>/` as a utility bundle.
