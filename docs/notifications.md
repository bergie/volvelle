# Volvelle Notifications & Alerting Specification (`100K`)

* **Version:** `100K` (Kelvin versioning, counting down toward `0K`)
* **License:** CC0-1.0
* **Scope:** The platform-level notification contract: the `notify/` Maildir, urgency normalization, UI surfaces, global alert modes, and the piezo buzzer policy. Wire transports and per-app producers are specified elsewhere (`comms.md` `volvelle.notify`, app-specific ingress graphs). This document defines what every host and ROM can rely on.

## 1. Principles

* **Hosts decide, ROMs render.** To preserve deep sleep and avoid waking Uxn VMs on every background radio packet, all notification and buzzer decisions execute in the **host ingress layer** immediately after writing to `notify/`, `mail/`, `chat/`, or any app-owned inbox. ROMs never cold-boot in the background to process alerts (`comms.md` §1).
* **Plain files.** A notification is a small UTF-8 text file, the same shape everywhere, parsable with the ROM's existing flat `key: value` reader (`utility.md` §7.6).
* **Visual first.** Every alert must be fully usable with no attention actuator at all (badges, counters, inversion). A non-visual attention signal is a progressive enhancement gated by the global alert mode, never the sole carrier (HIG §3). Which actuator fulfills it (piezo, speaker, LED, screen flash, vibration) is a platform decision (§6).
* **User sovereignty** (`factotum-like.md` §1): alert policy defaults protect the user from noise and third parties. The owner can always mute, re-enable, or re-route. Nothing restricts what the user runs on their own machine.

## 2. Notification Files (`notify/`)

Notifications live in a well-known [Maildir](https://en.wikipedia.org/wiki/Maildir) in each ROM's working root, following the single-writer rules (`utility.md` §7.6). The **host writes** complete files into `notify/new/` (atomically, staging + `sys/fs/mv`), and the **foreground ROM consumes** them by moving to `notify/cur/` or deleting.

Format: flat `key: value` headers, blank line, UTF-8 body, final `--end--`, under 2048 bytes:

```text
schema: platform/notify
id: 20261201-070412-9b12
level: error
source: boat-pi
ts: 2026-12-01T07:04:12Z
title: Winlink connection failed
action: to=mail

No RMS gateway response on 7102.5 kHz USB after 3 retries.
--end--
```

* **`level`** (required): `info` | `warn` | `error`. It drives urgency normalization (§4) and rendering (inversion, `[ ALERT ]` glyphs, never color alone, HIG §3).
* **`source`** (required): originating node slug or ROM id.
* **`title`** (required): one-line subject, ASCII-sanitized for strip rendering.
* **`action`** (optional): open-request parameters for deep linking (`app.md` §7.6, `launcher.md` §2.8), `key=value` pairs such as `to=mail path=mail/winlink/new/...`. `level: error` vessel alerts commonly carry `to=buzz` style cues instead (producer's choice, unknown keys ignored).
* Remote-origin notifications must be **signature-verified by the host** (Factotum, `factotum-like.md`) before they are written. Local producers (plumber delegation failures, custody events) are inherently trusted. Verification algorithms follow the envelope's declared format and are resolved host-side by Factotum (`factotum-like.md` §4), never by ROM code.

## 3. Surfaces

* **`status.rom` strip:** the unread `notify/new/` count renders in the SPL zone alongside spool counts (or as a CTX transient alert on arrival), per HIG §6.1's minimum-information rule. Arrival raises the strip automatically on hosts implementing the file-change wake (`launcher.md` §3.3).
* **`launcher.rom`:** actionable notifications render as badge rows on the homescreen. Activating one executes the `action` via `sys/plumb` and consumes the file (move to `cur/`).
* **`lock.rom`:** the bulletin strip shows the newest notification title (`launcher.md` §5.1).
* **App ROMs:** render their own `notify/` Maildir inline where it is task-relevant (for example `mail.rom` surfacing custody failures), using the §5.12 states of `utility.md`.

## 4. Urgency Normalization

The ingress layer normalizes protocol-specific urgent indicators into the notification's `level` plus a boolean **trigger** flag, so downstream policy (§5, §6) is protocol-independent. Producer mappings (normative for the comms stack, `comms.md` §7):

| Producer | Urgent indicator |
|---|---|
| Meshtastic | literal `BEL` (`0x07`) in message text |
| LXMF | explicit alert field in MsgPack `fields`, or `0x07` in content/title |
| Email | `X-Priority: 1`, `Importance: high`, or `[URGENT]` / `[ALERT]` in `Subject:` |
| Winlink | B2F `Precedence: Z` (Flash) or `O` (Immediate) |
| GDACS / meteorological hazards | Red/Orange severity → `level: error` + trigger, and Green → `level: warn` (visual only). ttl-class records with `expires_at` (`comms.md` §7) are pruned before sync when expired or lifted, so a rejoining device never replays stale hazards |
| Chat channels | direct `@mention` of the user's name/callsign, or `0x07` from a non-muted peer |
| Local system | `level: warn` / `level: error` notifications |

* **Sender-initiated urgency.** Most of these are conventions the *sender* uses to mark a message worth interrupting for. Meshtastic's embedded `BEL` is the canonical example: regular text never signals, and a message containing `BEL` asks for the receiver's attention. The platform honors the convention but treats every wire-received trigger as unverified input.
* **Abuse limits.** On unsecured third-party sources (public meshes, channels, unknown senders) a trigger is a spam vector. The ingress layer therefore: (1) downgrades triggers from unknown/unverified senders to **visual-only** (badge and counter update, no actuator request) until the sender is a saved, identified contact (`comms.md` §2). (2) It rate-limits actuator requests per source, demoting further hits to visual-only within the window. (3) It always honors per-contact/per-thread `mute` and the global modes (§5). Verified own-node alerts (Factotum-signed `volvelle.notify`, `comms.md` §7) skip the downgrade but are still rate-limited against storms.

## 5. Global Alert Modes (`sys/alert`)

A host-maintained `sys/alert` file (read-only to ROMs) holds the global mode, toggled from `status.rom` / `launcher.rom`:

| Mode | Behavior |
|---|---|
| `normal` | Attention signal on `vip` senders/channels and any normalized trigger unless the sender/channel is `mute` (per-contact `alert:` setting, `comms.md` §2.1) |
| `watch` (passage / night watch) | Suppresses normal mentions and standard triggers. Signals only on `vip` senders, Winlink Flash (`Z`), or `level: error` vessel alerts |
| `silent` (sleep / airplane) | Actuator disabled completely. Audible app output goes quiet. Visual badges and counters update only |

## 6. Attention Actuator (`sys/buzz`)

* **Platform-defined actuator.** The physical "something important arrived" mechanism is up to the platform: piezo pulses on the T-Deck, speaker tones on desktop/PWA, LED blink, screen flash, or vibration. What is normative is the contract (cadence requests gated by the global mode, §5), not the hardware. Platforms with no non-visual actuator fulfill requests with a brief visual attention pulse (for example an inverted status-strip flash) or no-op. The visual surfaces (§3) always carry the information regardless.
* **Execution:** the actuator runs on a non-blocking task owned by the host (hardware PWM, Web Audio, vibration API, compositor flash, `platform_web.md`). It never blocks a VM or the ingress layer. It is deliberately not the Varvara Audio device (`app.md` §7.7).
* **ROM requests:** a ROM may request an alert by writing a cadence name (`chime`, `urgent`, `alarm`) to the write-only `sys/buzz` control file. The host honors it only according to the active global mode (§5) and per-contact `alert:` settings.
* **Cadences** are pulse patterns a platform maps onto its actuator (piezo pulses directly, and a speaker tone, LED blink count, or screen-flash repeats of the same count/duration elsewhere):

| Cadence | Pattern | Used for |
|---|---|---|
| `chime` | 60 ms single pulse | VIP DM, `@mention`, or incoming `0x07` in `normal` mode |
| `urgent` | 80 ms × 2 double-chirp | Winlink `Z/O` precedence, `level: warn`, or `vip` message during `watch` |
| `alarm` | 200 ms × 3 triple-pulse | `level: error` for critical vessel telemetry, anchor alarm, hardware fault |

* **Silent success emits nothing:** actions whose effect is visibly self-evident (a local ROM switch, an OS window opening) produce no notification and no buzz. Only delegated-off-device or failed actions notify (§2, `comms.md` §6.3).
