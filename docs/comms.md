# Volvelle Communications, Messaging & Notification Producers (`100K`)

* **Version:** `100K` (Kelvin versioning, counting down toward `0K`)
* **License:** CC0-1.0
* **Profile:** Volvelle utility bundle per `utility.md` (`100K`): Uxn/Varvara ROMs (UI), FBP host graphs (runtime per platform, ingress bridges), RRCP spool jobs, and JSON Schemas
* **Scope:** Multi-identity contacts, Mail (`mail.rom`), Chat & Group Channels (`chat.rom`), Reader-to-Reply (`read.rom`), RRCP Media Triage, host plumber routing, and the `volvelle.notify` producer. System notification files, alert modes, and the buzzer are the platform contract in `notifications.md`.

---

## 1. Architectural Principles

1. **Zero-Idle UI ROMs:** Uxn ROMs (`mail`, `chat`, `read`, `edit`) are never cold-booted in the background to process incoming traffic. All wire protocol termination, cryptographic verification, storage writes, `notify/` injection, and buzzer triage happen in the **host ingress layer** (host graphs), per `notifications.md` §1.
2. **Plain-Text Canonical Storage:** While binary wire protocols (LXMF MsgPack, Meshtastic Protobuf, IMAP MIME, Winlink B2F) are spoken at the network edges, every artifact written to the working roots is human-readable UTF-8: **[RFC 5322](https://www.rfc-editor.org/rfc/rfc5322) [Maildir](https://en.wikipedia.org/wiki/Maildir)** for formal mail, **append-only TSV logs** for instant messaging, **Volvelle recfiles** for contacts (`pim.md` §3), and **frontmatter Markdown** for drafts and articles. The canonical on-disk format stack is `file_formats.md`.
3. **End-to-End Reticulum Cryptography:** Local Factotum holds the user's Reticulum identity (`X25519` / `Ed25519`). Any internet-bridged IM (ActivityPub DMs, Matrix, XMPP) or remote system alert (`volvelle.notify`) is terminated on a trusted user-controlled shore/boat node and **immediately re-encrypted to the handheld's RNS public identity** before entering RRCP custody. The cryptographic suite is a host/Factotum concern (`factotum-like.md` §4). Post-quantum or hybrid variants, when adopted, change hosts and bridge nodes, never ROM binaries, the VM, or the plain-text storage formats.
4. **Custody-Driven Bandwidth Triage:** Heavy attachments, rich color webcomics, and bulk mail bodies ride RRCP `W` (bulk) grade queues and wait in shore/boat custody until an unmetered window is active (broadband, or a sneakernet courier: a USB stick riding a mail run or marina visit, the ultimate bulk bearer, `utility.md` §7.6), while text, dithered line art, and urgent alerts flow immediately over metered satellite or LoRa links.
5. **Proactive Fetch, Reactive ROMs:** All external internet polling (mail retrieval (IMAP `IDLE` on shore, scheduled Winlink sessions on the boat, `comms.md` §3.3), feed polls, article fetches, GDACS hazard feeds, weather and tide APIs) runs **proactively on a gateway** (shore node, boat Pi, or a host-side background daemon when a desktop/mobile host is its own gateway), per its RRCP workload profile (Mail `mail-*`, [`profiles/mail.md`](https://github.com/bergie/rrcp) and Content Sync, [`profiles/content-sync.md`](https://github.com/bergie/rrcp), both Draft in the RRCP §10.3 registry). The gateway fetches on schedule and lands results in its local store and custody *before* any device connects, so device syncs are spool fetches at link speed, never live upstream sessions. ROMs and device host graphs never open external connections. A ROM that needs remote content enqueues a *request* (for example `spool/out/fetch/`, a `mail/promote` or Winlink `Sync WL2K` control job) that the gateway fulfills asynchronously and syncs back like everything else.

The comms stack follows the [Zen of Reticulum](https://reticulum.network/manual/zen.html): no center, cryptographic proof over institutional trust, and store-and-forward as the primary mode of existence rather than a fallback.

---

## 2. Shared Identity & Multi-Endpoint Contacts

Contacts are the PIM bundle's contact store, canonical in `pim.md` §3 as Volvelle recfiles (`contacts/<scope>/<uid>.rec`, `file_formats.md` §4.2), synced and shared per the `pim.md` §2 trust scopes, with vCard 4.0 appearing only as the boundary projection (`pim.md` §3.4). Contacts represent **people or services**, while individual network addresses are ordered **routes** attached to that entity:

### 2.1 Routing-relevant contact fields

```text
%rec: Contact

Type: contact
Uid: 7f3b9c12-4a10-4e8b-9d21-0c8e5a112233
Fn: Anna
RnsIdentity: 4e8f2a1b9c3d5e6f7a8b9c0d1e2f3a4b
Alert: vip
Route: lxmf 7a3f9c1204b8e110a94d2f0188c3e412 handheld
Route: lxmf 9b120e44f1a7c302d8e51109a4b7c201 boat-node
Route: sms +64210000000 nz-sim
Route: ap @anna@anna.example fediverse
Route: email anna@example.fi personal
Route: winlink OH1XXX@winlink.org ham
Rev: 2026-12-01T08:00:00Z
```

* **Routes:** repeated `Route:<proto> <address> [<label>]` fields (`lxmf <hash>`, `sms <number>`, `ap @user@instance`, `xmpp user@domain`, `matrix @user:server`, `meshtastic !id`, `irc nick@server`, `email <addr>`, `tel <number>`, `winlink <callsign>`). File order is preference order (the first `Route` is the first choice). The optional trailing `label` names the endpoint (`handheld`, `boat-node`, `nz-sim`, `fediverse`) for display and manual route cycling (§4.3). At the vCard boundary the mapping is `IMPP`/`TEL`/`EMAIL`/`X-WINLINK` with `PREF`/`X-LABEL` (`pim.md` §3.4).
* **Identity:** `RnsIdentity:<32-hex>` is the Reticulum identity hash for Factotum/Dacar resolution and RRCP peer lookup. It is an opaque name carrying no algorithm: future post-quantum Reticulum identities change host resolution, never this field (projected as `X-RNS-IDENTITY`).
* **Alert policy:** `Alert:vip | trigger | mute` (default `trigger`) is the per-contact attention policy, consumed by the notifications urgency normalization and global alert modes (`notifications.md` §4-§5, projected as `X-VOLVELLE-ALERT`).

### 2.2 Compiled Uxn Lookup Table (`contacts/index.tsv`)

The contact tree is owned by the PIM bundle (typically RRCP-shared). The comms host graph compiles its routing view into the comms working root as a flat tab-separated index whenever a contact file changes (a host-materialized table, `utility.md` §7.6), keeping Uxn ROMs free of contact-record parsing within their 64 KB RAM budget (`file_formats.md` §4.3):

```text
uid	fn	alert	proto	label	addr	pref
7f3b9c12-4a10-4e8b-9d21-0c8e5a112233	Anna	vip	lxmf	handheld	7a3f9c1204b8e110a94d2f0188c3e412	1
7f3b9c12-4a10-4e8b-9d21-0c8e5a112233	Anna	vip	lxmf	boat-node	9b120e44f1a7c302d8e51109a4b7c201	2
7f3b9c12-4a10-4e8b-9d21-0c8e5a112233	Anna	vip	sms	nz-sim	+64210000000	3
7f3b9c12-4a10-4e8b-9d21-0c8e5a112233	Anna	vip	ap	fediverse	@anna@anna.example	4
7f3b9c12-4a10-4e8b-9d21-0c8e5a112233	Anna	vip	email	personal	anna@example.fi	1
7f3b9c12-4a10-4e8b-9d21-0c8e5a112233	Anna	vip	winlink	ham	OH1XXX@winlink.org	2
```

* **Unknown senders:** inbound messages from unrecognized addresses create a provisional thread (`unknown-<addr>`) with a one-key `Save / Link` action to either generate a new `<uid>.rec` or append a `Route` field to an existing contact (`pim.md` §3.2). The same action resolves a picked row of the heard table (§2.4). Announces never create threads, and only inbound messages and this explicit save do.

### 2.3 Identity availability & announce stamps

RNS 1.6.2 enforces proof-of-reach stamps: an announce must carry a proof-of-work stamp before stamp-enforcing transports (MicroReticulum, reticulum-js 0.11+) will believe it. The handheld's Factotum destination therefore cannot make itself visible to the network until a stamp of the required cost has been mined, a CPU-bound computation taking **minutes, up to ~10 on the T-Deck Max after a fresh flash** (mined stamps persist and are reused across restarts, so this is a once-per-flash cost, not a once-per-boot one).

During that window every radio can read `on` in `net.rom` and the status strip can show a full signal set, yet the device is **not discoverable**. Peers' chat apps see no announce, inbound LXMF cannot be routed to the handheld, and `Share my address` hands out a hash nothing can deliver to yet. This is the single most confusing state a new user can hit (first boot, radios green, nobody can find them), and the UX must answer *why* at every point the user can notice it:

* **Empty views answer the real question** (`utility.md` §7.12, `design-rules.md`): while `announce:stamping` (`sys/rns/state`, `launcher.md` §2.2), the `chat.rom` thread list and the `mail.rom` inbox render their empty state as `[ NOT YET DISCOVERABLE, announcing in ~6 min ]`, not as an offline or error framing. The radios are fine, and only the announce is pending.
* **Identity surfaces show reachability, not just the hash:** the Factotum identity / share views gate the `Copy address` confirmation with the stamping state, so a user who copies their hash and reads it to a peer learns immediately why the peer's `Ping` fails.
* **Outbound is not blocked:** sending on a known path works during the window, and only being *found* waits. Compose views must not disable or warn on this account. Conflating it with an outage teaches the wrong model.
* **It completes silently and once:** when the stamped announce finally hits the wire, the empty-state frame reverts to the normal (empty) inbox wording, with no completion toast for a state the user may never have noticed on later boots.

### 2.4 Heard identities (`contacts/heard.tsv`)

Every announce the node hears is recorded by the comms host graph into `contacts/heard.tsv`, a host-materialized table (SPEC §2.4 single-writer rule 2, `utility.md` §7.6), written atomically by staging + rename and read-only to ROMs. It is the discovery surface that keeps announce traffic out of the thread list: announces never create chat threads, provisional or otherwise, and nothing is auto-saved. PIM recfiles stay the only durable contact store.

* **Shape:** one row per heard (destination, aspect) pair, so an identity announcing several aspects has several rows. TAB-separated columns, in order: `dest` (hex destination hash), `aspect` (`lxmf.delivery`, `nomadnetwork.node`, …), `name` (the announce's display name, empty when never announced with one), `pubkey` (hex public key when announce or link traffic carried it, empty otherwise), `last_heard` (Unix epoch seconds), `hops` (when a path is known, empty otherwise), and `state` (`heard` until the identity is saved as a contact or messaged, then `saved`).
* **Consumption:** the chat list's aggregate first row and the Lookup view (§4.3) are the ROM-side renderings. Picking a row runs the ordinary `Save / Link` action (§2.2), which appends a `Route: lxmf <dest>` field to an existing contact rec or mints a new one, and flips the row's `state` to `saved`.
* **Retention** (host policy, platform-configurable): a bounded LRU (DEFAULT 768 rows, oldest-heard evicted first, with `saved` rows and the currently open thread's peer never evicted) plus a silence TTL (DEFAULT 7 days) for `state=heard` rows with no route and no message exchange. A peer met at a meetup should still be findable days later, and the cap bounds the table under ~100 KB worst case.
* **No ambient cost:** intake is passive host work (SPEC §5, announce intake). It writes no notification, never wakes a suspended VM by itself, and foreground surfaces refresh through the ordinary file-change wake (E2) where the host provides it.

---

## 3. Formal Correspondence: `mail.rom` & Per-Account Maildirs

`mail.rom` handles subject-threaded, multi-recipient correspondence across **three daily accounts** (two standard IMAP/SMTP accounts and one [Winlink](https://winlink.org/) radio/telnet account). LXMF is excluded from `mail.rom` to remain aligned with the Reticulum ecosystem's conversational IM model (`chat.rom`).

### 3.1 Directory Layout (`mail/`)
```text
mail/
├── accounts.md              # Account definitions, addresses, signatures, alert defaults
├── personal/                # IMAP Account 1
│   ├── {cur,new,tmp}/
│   ├── sent/
│   └── archive/
├── work/                    # IMAP Account 2
│   ├── {cur,new,tmp}/
│   ├── sent/
│   └── archive/
├── winlink/                 # Winlink Account (<CALLSIGN>@winlink.org)
│   ├── {cur,new,tmp}/
│   └── sent/
├── media/                   # Deferred or dithered attachments referenced by relative path
└── outbox/                  # Outbound RFC 5322 files staged for RRCP ingestion
```

### 3.2 Canonical Message Format & Extensions
Messages are stored as standard RFC 5322 plain-text/Markdown `.eml` files with Volvelle routing and attachment headers:

```text
From: bergie@iki.fi
To: anna@example.fi
Subject: Passage weather window
Date: Tue, 01 Dec 2026 09:00:00 +1300
Message-ID: <20261201090000.8f2a@volvelle>
X-Volvelle-Account: personal
X-Volvelle-Priority: A
X-Volvelle-Attachments: grib-tasman.grb (420 KB, deferred, bundle:rrcp-991a)

Plain-text / Markdown body...
```

`X-Volvelle-Priority` carries the requested RRCP grade character (`0`/`A`/`G`/`W`, the standard grades of RRCP `SPEC.md` §2.2: flash, priority, normal, bulk), and the ingress maps it onto bundle grades.

### 3.3 Transport Bridges & Custody Topology

#### A. Two IMAP/SMTP accounts (shore gateway ⇄ RRCP ⇄ handheld)
* **Ingress (shore → handheld):**
  * A shore FBP worker watches both IMAP accounts (`IDLE` / `CONDSTORE`) as **periodic proactive work** per the Mail profile's gateway role ([`profiles/mail.md`](https://github.com/bergie/rrcp) §1.1, `comms.md` §1.5). Upstream mail is fetched on the gateway's schedule and held in its mailboxes, so the handheld's sync never waits on an IMAP session. The worker strips HTML bloat into clean Markdown (preserving links and `alt` text), and enqueues RFC 5322 bundles into the `mail/personal` and `mail/work` RRCP queues (graph-side `rrcp/Enqueue`, with payloads riding as RRCP items/Resources, not ROM-facing spool files).
  * **Link-tier staging:** headers and the first 4 KB of plain-text body ship at `A` (priority) grade across all links. Attachments exceeding 16 KB (and raw HTML parts) are split into separate `W` (bulk) RRCP bundles held in shore custody until unmetered broadband is active.
  * **On-demand fetch:** selecting `Fetch` on a deferred attachment in `mail.rom` writes a tiny control job (`schema: mail/promote`, `bundle: rrcp-991a`) promoting that bundle from `W` (bulk) to `0` (flash).
* **Egress (handheld → shore → SMTP):**
  * `mail.rom` writes composed messages to `mail/outbox/` and hands them to RRCP addressed to the shore node. Once the shore node ACKs RRCP custody, the local copy moves to `<account>/sent/`, and the shore bridge submits via SMTP MSA (`msmtp`/Postfix) and appends to IMAP `Sent`.
* **Bidirectional flag sync:** moving a message from `new/` to `cur/` or `archive/` emits a lightweight RRCP flag-sync op (`\Seen`, `Archive`) so upstream IMAP state stays consistent across the T-Deck Max, phone, and laptop.

#### B. Winlink account (boat `pat` router ⇄ RRCP ⇄ handheld)
* **Ingress & egress custody:** Winlink traffic routes between the handheld and the boat's Linux host running [pat](https://getpat.io/) (which interfaces with the HF transceiver and onboard network).
* **Network-end transport state machine (FBP host graph + `pat`):** the boat host monitors `@meri-imperiumi/signalk-internet` connectivity state:
  1. **Internet available (Starlink / shore Wi-Fi / LTE):** triggers `pat connect telnet` immediately when outbound mail arrives in the boat's `mail/winlink` spool route, plus a periodic background poll (default: every 30 minutes).
  2. **Offshore / no internet:** **never keys up the HF rig automatically on message compose.** Outbound messages remain safely in boat RRCP custody until either:
     * a scheduled HF propagation window fires (for example `07:00` and `19:00` UTC), or
     * the user explicitly triggers `Sync WL2K` from `mail.rom` (writing a `0`-grade (flash) control job, `schema: mail/winlink-sync`, with optional preferred RMS callsign/frequency).
     * executes `pat connect varahf` against the selected or nearest reachable RMS gateway (ranked via Signal K `navigation.position`).

### 3.4 `mail.rom` UI (320×240 e-ink)
* **Account filter tabs (`Alt+1`-`Alt+4` menu bindings, `app.md` §4.1):** `[All]` `[Pers]` `[Work]` `[WL2K]`. Printable digits keep type-to-filtering the list (HIG §5.3).
* **Two-line list density:**
  * Line 1: unread dot + resolved contact name + account tag (`[P]`, `[W]`, `[WL]`) + compact timestamp.
  * Line 2: subject line + attachment/deferred indicator (`[GRIB 420K]`).
* **Reader view:** collapsible headers, folded quoted replies (`> ...`), and the softkey bar: `Reply` | `ReplyAll` | `Archive` | `Fetch` | `Plumb` | `SyncWL2K`.
* **Composer handoff:** `Compose` and `Reply` generate a pre-filled RFC 5322 draft in `mail/tmp/` and plumb `to: edit` with `path:` + `return: mail` (`app.md` §7.6).
* **Pagination:** list and reader page per `app.md` §4.4 (`Space`/`b`, rocker). The reader view is a paginated document view, not a scroller.

---

## 4. Instant & Channel Messaging: `chat.rom`

`chat.rom` unifies **1:1 direct messages**, **store-and-forward channels**, and **live-presence rooms** into a single contact-centric conversation interface.

### 4.1 Storage Layout (`chat/`)
To avoid inode churn and slow directory scans on constrained flash filesystems, `chat.rom` uses **append-only per-thread TSV logs** so the ROM can seek directly to the tail (last 4 KB) in milliseconds:

```text
chat/
├── threads.tsv              # Index: slug | type(dm|channel|live) | name | last_ts | unread | alert_mode | default_route
├── <slug>/
│   ├── log.tsv              # Append-only: ts | dir(in|out) | proto | route_label | sender | status | text
│   └── media/               # Optional dithered images or deferred media pointers
└── outbox/                  # Outbound message drop files for local daemons / RRCP
```

* **`log.tsv` columns:**
  * `ts`: Unix epoch seconds
  * `dir`: `in` or `out`
  * `proto`: `lxmf`, `sms`, `ap`, `xmpp`, `matrix`, `mesh`, `rrc`, `irc`, `nanochat`
  * `route_label`: contact endpoint label (for example `handheld`, `nz-sim`) or channel identifier
  * `sender`: empty/`me` for 1:1 DMs, resolved contact name or raw callsign/nick for group threads
  * `status`: `pending` → `sent` → `propagated` → `delivered` | `failed`
  * `text`: single-line UTF-8 message body (`\n` escaped as `\n`, tabs as `\t`)

### 4.2 Supported Protocols & Key Custody Boundaries

| Protocol | Type | Transport & custody path | Encryption & auth |
| :--- | :--- | :--- | :--- |
| **[LXMF](https://github.com/markqvist/LXMF) (`lxmf.delivery`)** | 1:1 DM & LXMF group hubs | **Must run locally on the endpoint holding the RNS identity** (T-Deck Max µRNS or local `reticulum-js` sidecar) because fetching from LXMF Propagation Nodes requires `link.identify()`. | Native RNS end-to-end (`X25519` + `Ed25519`). |
| **SMS** | 1:1 DM | Boat Teltonika RUTX11 LTE router (host-graph HTTP/AT bridge) or Android companion bridge over local Wi-Fi/RNS. | Re-encrypted on boat bridge via `RNS.encrypt()` to T-Deck identity over local RRCP. |
| **ActivityPub DMs** | 1:1 DM | Shore single-user AP daemon (Snac/GoToSocial, host-graph bridge) extracts `direct` visibility notes and pushes via RRCP. | Shore bridge re-encrypts plaintext with `RNS.encrypt()` to T-Deck key, and only local Factotum decrypts. |
| **[Matrix](https://spec.matrix.org/) / [XMPP](https://xmpp.org/)** | 1:1 DM & rooms | Shore bridge (`mautrix` / `slixmpp`) terminates Olm/Megolm or SASL/OMEMO on shore node and pushes via RRCP. | Re-encrypted on shore bridge with `RNS.encrypt()` to T-Deck key. |
| **[Meshtastic](https://meshtastic.org/)** | Broadcast channels | Local boat/handheld serial or BLE bridge to paired Meshtastic radio (`LongFast` / private PSK channels). | Native Meshtastic AES-256 PSK on RF, with a local serial/RNS bridge to T-Deck. |
| **RRC / IRC / Nanochat** | Live-presence rooms | Direct RNS Link (RRC/Nanochat) or boat/shore IRC bouncer (`soju`/`ii`) **only while online**. | Ephemeral buffer (`type: live`). Compose input disables when the link is offline rather than queuing stale chat into RRCP. |

### 4.3 Endpoint Routing & UX in `chat.rom`
* **Default reply route:** automatically replies to the exact contact endpoint (`proto:label`) from which the last inbound message arrived, falling back to the highest-preference reachable route in `contacts/index.tsv` if that link is down.
* **Manual route cycle (`Alt+R` menu binding `Route`):** cycles through all configured IM endpoints for the active contact (`[lxmf:handheld]` → `[lxmf:boat-node]` → `[sms:nz-sim]` → `[ap:fediverse]`), showing live link availability in the transient header. `Tab` remains focus traversal (HIG §5.3).
* **Channel alert filtering (`alert_mode`):** per-thread setting (`all` | `mentions` | `trigger` | `mute`) prevents noisy public IRC, Matrix, or Meshtastic `LongFast` channels from triggering unread badges or buzzer alerts unless directly mentioned. It is normalized through the platform trigger table (`notifications.md` §4).
* **Live vs. stored:** live rooms (`type: live`) scroll within the visible buffer only, and stored threads page per `app.md` §4.4. Direct networking for live rooms rides the Console transport request (`app.md` §7.3) where a host offers it, degrading to read-only history otherwise.
* **Heard identities & Lookup:** the thread list's first row is `+ New, N newly heard`, where N counts `contacts/heard.tsv` rows of aspect `lxmf.delivery` in `state=heard` newer than the ROM's own per-aspect last-lookup cursor (§2.4), and announces never create thread rows. Opening it (or the manifest menu's `Lookup` verb from anywhere) enters the **Lookup** view: type-to-filter over the heard table by name fragment or hash prefix, newest first, with each match showing its hash prefix and age (an age that cannot be right is left blank until a clock source exists, per SPEC §2.3 clock honesty). Picking a row runs the ordinary `Save / Link` action (§2.2) or opens the thread when one exists. Adding an unheard 32-hex hash queues a path request, and the row's name fills in when the answer arrives instead of hours later at its next announce.
* **Contact QR:** a `QR` verb on the thread/contact view renders the contact card as a single QR symbol. The payload is `lxma://<address>:<public key>`, where `<address>` is the LXMF delivery destination hash and `<public key>` the RNS identity public key, both hex: the Reticulum ecosystem contact format that Columba- and MeshChatX-class phone scanners read, so a phone can add an identity without anyone typing hex (scanners that read only their own format or a bare hash will not scan it, so type the address there). The own card renders from `sys/rns/state` (`lxmf_addr:` + `pubkey:`), and a stored contact's card renders when the public key is known (the `pubkey` column of `contacts/heard.tsv`, §2.4). Without it the verb renders its honest unavailable state (`app.md` §7.5). Encoding is ROM-side through a shared `lib/qr.tal` (byte mode, one symbol, smallest version that fits the payload), with no host dependency, so the standalone ladder is intact, and QR is native 1-bit rendering as a static frame under the e-ink refresh discipline. The same renderer is the candidate surface for sealed `lxm://` paper-message URIs (`factotum-like.md` §4.3) while the packet fits one symbol, and multi-symbol QR for larger packets stays open.

---

## 5. Reader-to-Reply & RRCP Media Triage

### 5.1 Unified Article & ActivityPub Frontmatter (`read.rom` / `feeds.rom`)
When the shore ingestion worker fetches RSS feeds, web pages, or ActivityPub timeline items, it inspects HTML `<head>` / HTTP `Link:` headers for `rel="alternate" type="application/activity+json"` and `meta[name="fediverse:creator"]`. Any item with a Fediverse address carries social metadata in its Markdown frontmatter:

```yaml
---
title: "Building Delay-Tolerant Mesh Networks at Sea"
author: "Alice"
source_url: "https://alice.example/posts/mesh-at-sea"
protocol: "activitypub"
ap_object_id: "https://alice.example/objects/98234"
ap_actor: "https://alice.example/users/alice"
ap_handle: "@alice@alice.example"
ap_visibility: "public"
---
```

* **One-key reader reply:** when `ap_object_id` or `ap_actor` is present, `read.rom` activates a `Reply` softkey that generates a Markdown reply draft in `notes/drafts/` (`reader.md` §2) and plumbs `to: edit` with `return: read`.
* **Shore ActivityPub minting:** because ActivityPub S2S HTTP Signatures require fresh `Date` headers and the shore domain's `actor#main-key`, the handheld signs an **RRCP custody bundle** containing the reply intent. Upon receipt, the shore AP daemon verifies the RNS signature, stamps fresh `published` / HTTP `Date` headers, and federates the `Create Note`. Subsequent back-and-forth replies in that thread route automatically into `chat/<slug>/log.tsv` (`[ap]`).

### 5.2 Per-Feed Webcomic & Image Priority Rules (`notes/feeds.opml`)
Media handling is governed at shore ingestion time using `volvelle:media` attributes mapped onto the RRCP standard grades (`0` flash, `A` priority, `G` normal, `W` bulk, per [RRCP `SPEC.md` §2.2](https://github.com/bergie/rrcp)). The shore ingestion worker fetches every feed proactively on its own schedule (the RRCP Content Sync model, §1.5), so the device-side grades below describe delivery, not fetching:

```xml
<outline text="xkcd" xmlUrl="https://xkcd.com/atom.xml"
         volvelle:media="dither-2bit"
         volvelle:priority="A"
         volvelle:caption="title-attr" />

<outline text="Color Webcomic" xmlUrl="https://example.com/comic.rss"
         volvelle:media="defer-bulk"
         volvelle:priority="W" />

<outline text="Maritime Blog" xmlUrl="https://example.com/feed.xml"
         volvelle:media="alt-only" />
```

1. **`dither-2bit` (or `dither-1bit`):** shore worker downscales images to 320 px width, applies Atkinson/threshold dithering to the 4-color Varvara palette (`.icn`/`.chr`), and ships them at `A` (priority) grade over metered links, while optionally queueing full-resolution originals at `W` (bulk) for broadband sync.
2. **`defer-bulk`:** skips e-ink conversion and holds original color images in shore custody under RRCP `bulk` priority until unmetered broadband is active. Until then, `read.rom` renders a framed `alt`-text placeholder (`[Deferred: 420 KB, queued for broadband]`).
3. **`alt-only`:** strips decorative images completely, extracting `alt` text and `<img>` `title` captions (vital for webcomics like *xkcd*) into clean Markdown blockquotes.

---

## 6. Plumber Routing & Escape Hatches

All cross-ROM launches, document conversions, external OS fallbacks, and remote companion handoffs flow through the **platform deep-link contract** (`app.md` §7.6, `launcher.md` §2.8). ROMs write open requests (`to:` + keys) to `sys/plumb`, and the host resolver evaluates them against a host-side rule table (plumbing rules in the host's own configuration tree, never mounted into any ROM's view).

### 6.1 Comms routing table

| Inbound token / scheme | Resolves to |
|---|---|
| `mailto:` / `winlink:` | `to: mail` |
| `lxmf:` / `sms:` / `ap:` / `xmpp:` / `matrix:` | `to: chat` |
| Local `.md` / `.epub` / `.zim` | `to: read` with `path:` |
| `.tal` / `.txt` / Markdown with edit intent | `to: edit` with `path:` |
| `.gpx` / `geo:` / `.grib` | navigation / weather ROM, or the Signal K sink |

### 6.2 Sequential host resolver rules

1. **Internal Volvelle ROMs (same host):** the routing table above. An open request is delivered to the target's working root, and the target is exec'd or woken (`launcher.md` §2.8).
2. **Local document conversion (where supported):** `.pdf` / `.docx` with read intent → the host converts via its document adapter (`sys/doc/`, `reader.md` §8) and re-dispatches `to: read`.
3. **Host OS fallback ("real computer" hosts, that is macOS, Linux, Android):** unparseable JS-heavy web pages, rich color images, or unmatched file types open through the host OS (`open`, `xdg-open`, Android Intent). If the target file is still in `bulk` RRCP custody and broadband is up, the host pulls it on demand before opening.
4. **Remote companion forward (constrained-host catch-all, for example T-Deck Max):** unmatched requests wrap into a `flash`-priority RRCP bundle (`schema: plumb/handoff`) addressed to the user's designated companion node (phone or laptop), where they enter rule 1 of that host's resolver.

### 6.3 Silent local success vs. remote delegation notice

When a resolved action opens an OS window or switches focus to another local ROM, **no notification is emitted**. the visual screen transition is self-evident. **Only** when execution is delegated off-device (`plumb/handoff`, offline URL staging) or fails (no handler) does the resolver write a notification into `notify/new/` per the platform contract (`notifications.md` §2), so the user knows the action did not silently drop.

---

## 7. `volvelle.notify`, System Alert Producer (LXMF-in-RRCP)

System alerts, async shore job completions, and vessel telemetry warnings use **LXMF as a self-authenticating, end-to-end encrypted envelope transported inside RRCP**, keeping automated alerts strictly separate from human `lxmf.delivery` conversations in `chat.rom`. This section defines the *producer*. The local file, surfaces, and alerting contract live in `notifications.md`.

* **Reticulum aspect:** `volvelle.notify`, registered on the user's Factotum identity, protected by a strict allowlist of the user's own nodes, boat Pi, and shore server.
* **Transport:** carried as a `0` (flash) or `A` (priority) RRCP bundle (`schema: notify/volvelle`) rather than via external LXMF Propagation Nodes.
* **Local unpacking:** upon receiving a valid `volvelle.notify` bundle (or emitting a local plumber delegation event, §6.3), the host ingress layer verifies the sender signature (the algorithm follows the envelope's self-declared format and is resolved host-side by Factotum, `factotum-like.md` §4), decrypts with Factotum, and writes a platform notification file (`level`, `source`, `title`, `action` keys) into `notify/new/<seq>.msg` (`notifications.md` §2):

```text
schema: platform/notify
id: 20261201-070412-9b12
level: error
source: boat-pi
ts: 2026-12-01T07:04:12Z
title: Winlink connection failed
action: to=mail path=mail/winlink/new/20261201-0704.boat

No RMS gateway response on 7102.5 kHz USB after 3 retries.
--end--
```

* **Surfaces & alerting:** the unread counter, launcher badges, `lock.rom` bulletin line, global alert modes, and buzzer cadences are the platform contract, covered in `notifications.md` §3-§6.
* **External-data producers (RRCP Content Sync):** system alerts generated from gateway-fetched external data are also `volvelle.notify` producers, sourced from the content gateway's `/sys/spool/content/` store (Content Sync profile, `reader.md` §9.5):
  * **Hazard alerts (GDACS, meteorological warnings)** are **ttl**-class records keyed by canonical event ID with an explicit `expires_at`. Severity maps onto urgency: GDACS **Red/Orange gives `level: error` + trigger** (actuator per global mode), and **Green gives `level: warn`** (visual only). High-severity events ride the profile's flash grade (`0`), pushing immediately over every bearer while bulk-class spool traffic waits for bandwidth (§8). Expired or lifted (downgraded) events are pruned or tombstoned on the gateway before sync, so a device rejoining the mesh never replays yesterday's hazard, and the record's `updated_at`/`expires_at` render staleness per `utility.md` §7.9.
  * **Weather and tide data** are **replace**-class slots (profile §2, RRCP `SPEC.md` §2.3). Periodic gateway fetches overwrite one revision-counted snapshot per slot (`weather`, `tides-<station>`), never an event stream: a device offline for days re-reads one forecast, not twenty. Forecast data reaching ROMs arrives as host-materialized views (`forecast.tsv`, `sys/context/space`, `context.md` §4) and surfaces no notification unless a threshold crossing or hazard event accompanies it.

## 8. Alerting & Attention Actuator

Extracted to the platform level: urgency normalization (per-protocol indicators giving `level` + trigger), the `sys/alert` global modes (`normal` / `watch` / `silent`), and the `sys/buzz` cadences (fulfilled by whatever actuator the platform has: piezo, speaker, LED, screen flash) are specified in `notifications.md` §4-§6. This bundle's contribution to that contract is the producer mapping in §7 and the per-contact `alert:` / per-thread `alert_mode` settings (§2.1, §4.3).
