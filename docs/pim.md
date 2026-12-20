# Volvelle Personal Information Manager Specification (`100K`)

* **Version:** `100K` (Kelvin versioning, counting down toward `0K`)
* **License:** CC0-1.0 (Specification) / EUPL-1.2 (Reference Implementations)
* **Profile:** Volvelle utility bundle per `utility.md` (`100K`): Uxn/Varvara ROMs (`contacts`, `cal`, `tasks`), FBP sidecar graphs (runtime per platform), JSON Schemas
* **Target Systems:** LilyGO T-Deck Max (ESP32-S3, `320×240` e-ink, pure hardware keyboard with no trackball, HIG), desktop/mobile hosts (PWAs, `platform_*.md`), and POSIX host nodes (boat/laptop/phone running the sidecar graphs)

## 1. Overview & Design Principles

Volvelle manages the classic PDA triad of Contacts, Calendars, and Tasks as plain-text, human-inspectable files in directory hierarchies synchronized across nodes via RRCP and governed by Factotum identities and Dacar capability tokens.

### Architectural tenets

* **Volvelle canonical formats at rest** (`file_formats.md`): contacts and calendar events are stored natively as Volvelle Recfiles (`.rec`, `file_formats.md` §4.2), self-describing `Key: Value` records that parse in a single linear pass inside a 64 KB Uxn VM. [RFC 6350](https://www.rfc-editor.org/rfc/rfc6350) vCard and [RFC 5545](https://www.rfc-editor.org/rfc/rfc5545) iCalendar are the **boundary interchange** formats, projected by host graphs only at external sync boundaries (CardDAV/CardDAV clients, email attachments, Winlink, §3.4 and §4.6). Tasks use frontmatter Markdown (`file_formats.md` §4.1), directly editable in `edit.rom` and Obsidian.
* **Directory-as-trust-boundary:** access control and replication scopes operate at the directory level, never via per-line ACLs inside monolithic files. Private records never share a folder with shared records.
* **One-file-per-entity + derived fast indices:** each contact, calendar event (or recurring series), and active task lives in its own file (`<uid>.rec` for contacts and events, `<id>.md` for tasks) to prevent offline merge collisions over delay-tolerant LoRa/HF links. Host nodes maintain flat `index.tsv` caches inside each folder so constrained Uxn ROMs render list views in a single sequential file read.
* **Edge normalization & projection:** resource-intensive tasks run as deterministic FBP sidecar graphs on capable host nodes (phone, laptop, boat server), keeping the Uxn ROMs small, fast, and deterministic. These tasks include VTIMEZONE resolution, complex RRULE expansion, free/busy redaction, Obsidian Tasks extraction, and CalDAV/CardDAV HTTP serving.
* **Delay-tolerant sync** (`utility.md` §7.6): replication happens on RRCP schedules (right away, tonight's internet hour, or the next HF window), and deliveries are graded, not atomic. All flows stay correct under partial delivery and `.sync-conflict-*` pairs (§7).

## 2. Filesystem Layout & Trust Scopes

All PIM data lives in the bundle's working root (relative paths, `utility.md` §7.6). Host-local, never-synced metadata is dot-prefixed so it falls under the RRCP default ignore set:

```text
contacts/
  personal/                 # Private address book (own fleet only)
    index.tsv               # Host-maintained fast lookup index
    <uid>.rec               # Canonical contact record (file_formats.md §4.2)
  shared/<group>/           # Shared address book (for example boat, crew, family)
    index.tsv
    <uid>.rec

cal/
  personal/                 # Private events (own fleet only)
    index.tsv
    <uid>.rec               # Canonical event record (file_formats.md §4.2)
  shared/<group>/           # Shared read/write calendar (for example boat, passage)
    index.tsv
    <uid>.rec
  freebusy/                 # Derived, redacted availability (read-only to external peers)
    freebusy.ics            # Published boundary artifact: rolling 90-day opaque VFREEBUSY window (§4.4)
  inbox/                    # Incoming external iTIP invites / proposals awaiting RSVP
    <uid>.ics               # Boundary-staged iCalendar invites (§4.5)

tasks/
  personal/                 # Private tasks (own fleet only)
    index.tsv
    <id>.md                 # Materialized Markdown task file
    archive/YYYY-MM.tsv     # Archived completed tasks (> 7 days old)
  shared/<group>/           # Shared read/write task lists (for example boat-refit)
    index.tsv
    <id>.md
    archive/YYYY-MM.tsv

.pim/                       # Local host-only metadata (never synced to shared peers)
  scopes.conf               # Scope routing & ACL policy table
  backlinks.tsv             # Maps task <id> -> Obsidian note path & line number
  dav.conf                  # Local CalDAV/CardDAV bridge configuration
```

### Multi-user Dacar access model

Each directory corresponds to an independent RRCP folder manifest signed by its contributing Factotum principals and authorized via Dacar capability tokens (signatures and tokens carry explicit algorithm IDs per the Factotum registry, `factotum-like.md` §4):

| Scope pattern | Sync targets | Dacar capability | Conflict policy |
|---|---|---|---|
| `contacts/personal/`, `cal/personal/`, `tasks/personal/` | User's own devices only | read, write (single principal) | Timestamp LWW (`Rev` / `LastModified` / `updated`) |
| `*/shared/<group>/` | Authorized group principals | read, write (multi-principal) | Preserve `.sync-conflict-*`, merge by §7 rules |
| `cal/freebusy/` | External scheduling contacts / groups | read (published by owner) | Single-writer overwrite from the owner's projector graph |
| `cal/inbox/` | Local device / own fleet | read, write (populated by local intake spool) | Pending user triage (accept moves into `cal/personal/` or `cal/shared/<group>/`) |

### Daily-note convention (`notes/journal/`)

`notes/journal/YYYY-MM-DD.md` holds one Markdown file per day under the user tree, created on the first note of the day, with optional frontmatter, as ordinary CommonMark renderable by `read.rom` and external editors (Obsidian vault-compatible, `file_formats.md` §4.1). Status: accepted (P21, partial, with the review stroll remaining proposed).

* **Capture plumb (normative):** the daily-note shortcut is routing, not a feature. It writes the ordinary plumb (`launcher.md` §2.8) `to: edit` with `path: notes/journal/<today>.md`, `cursor: end`, and the ROM-declared `return:` key. A not-yet-existing day file opens as an empty editor buffer and is created on first save, and an existing one opens at its append position, ready to continue. The notes ROM's `daily` verb, the pinnable `volvelle://edit/open?path=…` deep link, and the reader's `d` key (`reader.md` §5.4) all produce this identical plumb. The verb is simply the canonical path.
* **Date source:** `<today>` comes from the Varvara `Datetime` device (`0xb0`, host-local year/month/day), the same date the launcher status strip shows. The convention itself introduces no clock or network dependency.
* **Scope guard:** no capture mode, no template system, and no dates inferred from content. A note participates in the convention only by its filename. The stroll over past days stays with P21's proposed review view.

## 3. Contacts Specification (`contacts/<scope>/`)

### 3.1 Canonical recfile format (`<uid>.rec`)

Files are Volvelle Recfiles (`file_formats.md` §4.2): UTF-8 without BOM, Unix `LF` endings only, one field per line, no line folding, and records separated by blank lines, with one contact record per file. Values extend to end of line, so commas, colons, and `@` need no escaping.

Volvelle's routing fields unify classical telephony/email with mesh and off-grid transports (`comms.md` §2):

```text
%rec: Contact

Type: contact
Uid: 7f3b9c12-4a10-4e8b-9d21-0c8e5a112233
Fn: Mark Qvist
N: Qvist;Mark
Org: Reticulum Network
Email: mark@unsigned.io
Tel: +64-21-555-0199
Route: lxmf 8a4f9c2b1e0d7a6c5b4a3f2e1d0c9b8a handheld
Route: meshtastic !9e8d7c6b boat-node
Route: matrix @mark:matrix.org fediverse
Route: winlink W1AW
RnsIdentity: 3b7a1c9d0e2f4a6b8c0d2e4f6a8b0c2d
Tz: Pacific/Auckland
Categories: reticulum,dev
Note: Creator of Reticulum. Prefer LXMF or email when offshore.
Rev: 2026-12-01T08:00:00Z
```

### 3.2 Supported contact fields

* **Required:** `Type: contact`, `Uid`, `Fn`.
* **Identity & routing:**
  * `RnsIdentity:<32-hex>`: primary Reticulum destination/identity hash (used for Factotum/Dacar resolution, RRCP peer lookup, and free/busy ACLs).
  * `Route:<proto> <address> [<label>]` (repeatable): multi-protocol messaging and contact handles (`lxmf <hash>`, `meshtastic !id`, `matrix @user:server`, `xmpp user@domain`, `ap @user@instance`, `irc nick@server`, `sms <number>`, `email <addr>`, `tel <number>`, `winlink <callsign>`). File order is preference order (the first `Route` is the first choice). The optional trailing `label` names the endpoint (`handheld`, `boat-node`, `nz-sim`, `fediverse`) for display and manual route cycling, which the comms routing projection reads (`comms.md` §2.1-§2.2). Winlink rides its own `winlink` proto, distinct from `Email`, so `mail.rom` routes it via Vara HF / Winlink telnet only (`comms.md` §3).
  * `Alert:vip|trigger|mute` (default `trigger`): per-contact attention policy, consumed by the comms stack and the notifications urgency normalization (`comms.md` §2.1, `notifications.md` §4-§5).
* **Standard PIM fields:** `N`, `Nickname`, `Org`, `Title`, `Tel`, `Email`, `Adr`, `Tz`, `Geo`, `Bday`, `Categories`, `Note`, `Rev` (ISO-8601 UTC timestamp, `file_formats.md` §4.3).
* **Unknown fields:** preserved verbatim when edited by external tools. They project to `X-` vCard properties at the boundary (§3.4) and are ignored by `contacts.rom`.

### 3.3 Derived index (`contacts/<scope>/index.tsv`)

Tab-separated, sorted lexicographically by `fn` (case-insensitive):

```text
uid	fn	primary_handle	rns_hash	categories
7f3b9c12-4a10-4e8b-9d21-0c8e5a112233	Mark Qvist	lxmf:8a4f9c2b1e0d7a6c5b4a3f2e1d0c9b8a	3b7a1c9d0e2f4a6b8c0d2e4f6a8b0c2d	reticulum,dev
```

### 3.4 Boundary projection: vCard 4.0

vCard is not a storage format (`file_formats.md` §4.2). Projection graphs emit and accept [RFC 6350](https://www.rfc-editor.org/rfc/rfc6350) vCard 4.0 only at external sync boundaries: CardDAV PUT/GET (§6), received `.vcf` attachments (§8.3), and import/export with external address books:

```text
BEGIN:VCARD
VERSION:4.0
UID:urn:uuid:7f3b9c12-4a10-4e8b-9d21-0c8e5a112233
N:Qvist;Mark;;;
FN:Mark Qvist
ORG:Reticulum Network
EMAIL;TYPE=work:mark@unsigned.io
X-WINLINK:W1AW
IMPP;TYPE=lxmf:lxmf:8a4f9c2b1e0d7a6c5b4a3f2e1d0c9b8a
X-RNS-IDENTITY:3b7a1c9d0e2f4a6b8c0d2e4f6a8b0c2d
IMPP;TYPE=meshtastic:meshtastic:!9e8d7c6b
IMPP;TYPE=matrix:matrix:@mark:matrix.org
TEL;TYPE=cell,voice:+64-21-555-0199
TZ:Pacific/Auckland
CATEGORIES:reticulum,dev
NOTE:Creator of Reticulum. Prefer LXMF or email when offshore.
REV:20261201T080000Z
END:VCARD
```

Field mapping: `Route` maps to `IMPP`/`TEL`/`EMAIL`/`X-WINLINK` (route order becomes `PREF`, and the label becomes `X-LABEL`), `RnsIdentity` to `X-RNS-IDENTITY`, `Alert` to `X-VOLVELLE-ALERT`, `Rev` to `REV` (basic-format timestamp), and unknown rec fields to `X-` properties. Folding, escaping, and line unfolding never appear on disk. The projection graphs own them.

## 4. Calendars Specification (`cal/<scope>/`)

### 4.1 Canonical event record (`<uid>.rec`)

Each file in `cal/personal/` and `cal/shared/<group>/` is one Volvelle Recfile event record (`file_formats.md` §4.2), one VEVENT-equivalent per file, which may define a recurring series via `Rrule`.

To allow deterministic parsing on a 64 KB Uxn VM without an embedded Olson timezone database:

* Timestamps are normalized to UTC extended ISO-8601 (`YYYY-MM-DDTHH:MM:SSZ`, `file_formats.md` §4.3), and a date-only value (`YYYY-MM-DD`) marks a floating all-day event.
* No embedded timezone definitions: the original Olson zone name is preserved in `Tzid` for UI display on host devices.
* Explicit `Dtend` (or an ISO-8601 `Duration`): all timed events include an explicit UTC end.

```text
%rec: Event

Type: event
Uid: 20261215T090000Z-haulout@lille-oe.de
Summary: Lille Oe Haul-out at Port Whangarei
Location: Port Whangarei Marine Centre, Slip 4
Dtstart: 2026-12-14T20:00:00Z
Dtend: 2026-12-14T23:00:00Z
Tzid: Pacific/Auckland
Status: confirmed
Transp: opaque
Categories: boat-refit,haulout
Organizer: urn:rns:1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d cn=Bergie
Attendee: urn:rns:9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c cn=Partner partstat=accepted
Dtstamp: 2026-12-01T09:00:00Z
LastModified: 2026-12-01T09:00:00Z
```

### 4.2 Supported RRULE subset (Uxn-safe)

`cal.rom` evaluates recurring events natively using integer date math for the following canonical RRULE subset, carried in the `Rrule` and `Exdate` fields (RFC 5545 value syntax, so boundary projection needs no translation):

* `FREQ=DAILY | WEEKLY | MONTHLY | YEARLY`
* `INTERVAL=<positive-int>` (default 1)
* `COUNT=<positive-int>` or `UNTIL=<YYYY-MM-DDTHH:MM:SSZ>`
* `BYDAY=MO,TU,WE,TH,FR,SA,SU` (for `FREQ=WEEKLY`)
* `Exdate: <YYYY-MM-DDTHH:MM:SSZ>[,...]` (comma-separated exception timestamps)

If an external calendar invite arrives with complex rules (for example `BYSETPOS=-1`, `BYYEARDAY`, `FREQ=SECONDLY`), the host intake graph expands occurrences within a 2-year rolling window into explicit `Rdate` entries (or individual linked event records carrying `RecurrenceId`), so `cal.rom` renders them accurately without complex rule logic.

### 4.3 Derived index (`cal/<scope>/index.tsv`)

Sorted by `dtstart_utc` ascending (recurring events use their first occurrence and carry the `rrule` in column 6 so `cal.rom` knows to evaluate recurrence):

```text
uid	dtstart_utc	dtend_utc	transp	status	rrule	summary
20261215T090000Z-haulout@lille-oe.de	2026-12-14T20:00:00Z	2026-12-14T23:00:00Z	opaque	confirmed		Lille Oe Haul-out at Port Whangarei
```

### 4.4 Free/busy projection (`cal/freebusy/freebusy.ics`)

A host-side projection graph watches `cal/personal/` and any configured `cal/shared/<group>/` folders and emits a single compact, sanitized `cal/freebusy/freebusy.ics` whenever a source event changes. `freebusy.ics` is a published boundary artifact, not canonical storage (`file_formats.md` §4.2): iCalendar is the interchange shape external peers expect, and the projection graph is its only writer.

* **Filter:** include only events where `Status` is `confirmed` (or unset) and `Transp` is `opaque` (or unset). Exclude `Transp: transparent` and `Status: cancelled`.
* **Horizon expansion:** expand all matching single and recurring (RRULE/RDATE minus EXDATE) events over the rolling window `[now − 24h, now + 90d]` in UTC.
* **Interval coalescing:** sort all `[start, end)` intervals by start and merge overlapping or immediately adjacent intervals. Merging adjacent intervals prevents observers from inferring the number or duration of individual meetings.
* **Redaction & serialization:** emit a single VCALENDAR containing a VFREEBUSY component (RFC 5545 §3.6.4) with zero titles, locations, descriptions, or attendee lists:

```text
BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Volvelle//FreeBusy Projector 100K//EN
METHOD:PUBLISH
BEGIN:VFREEBUSY
UID:freebusy-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d
DTSTAMP:20261201T093000Z
DTSTART:20261130T093000Z
DTEND:20270301T093000Z
FREEBUSY;FBTYPE=BUSY:20261214T200000Z/20261214T230000Z
FREEBUSY;FBTYPE=BUSY:20261216T010000Z/20261216T043000Z
END:VFREEBUSY
END:VCALENDAR
```

Because `freebusy.ics` is typically under 2 KB, it replicates effortlessly over low-bandwidth LoRa/Reticulum links to external peers holding a Dacar read token on `cal/freebusy/`, subject to the usual spool delivery semantics (immediate to days later, `utility.md` §7.6).

### 4.5 External scheduling & [iTIP](https://www.rfc-editor.org/rfc/rfc5546) intake (`cal/inbox/`)

* **Inbound:** when an `.ics` attachment arrives via IMAP, Winlink (`comms.md` §3), or an RRCP/LXMF message with `METHOD:REQUEST`, the host intake graph normalizes timestamps to UTC, strips VTIMEZONE, and writes `cal/inbox/<uid>.ics`.
* **Triage in `cal.rom`:** `cal.rom` badges pending items in `cal/inbox/`. Pressing Accept, Tentative, or Decline:
  * Records the user's `partstat` (`accepted|tentative|declined`) on the corresponding `Attendee` field (§4.1).
  * Converts the invite into a canonical `<uid>.rec` (UTC-normalized, VTIMEZONE stripped) and writes it into `cal/personal/` (or the chosen `cal/shared/<group>/`) if accepted/tentative, or deletes it if declined.
  * Queues an outbound `cal/itip` spool job (`spool/out/cal/itip/<seq>.msg`) carrying the iCalendar `METHOD:REPLY` response (the boundary format, §4.6), addressed per the organizer URI (`urn:rns:…` goes over LXMF on the mesh, and `mailto:…` goes to the originating email/Winlink account). Delivery follows the standard spool semantics: it reaches the organizer whenever a link and schedule allow (`utility.md` §7.6).

### 4.6 Boundary projection: iCalendar

As with contacts (§3.4), iCalendar is not a storage format (`file_formats.md` §4.2). Projection graphs emit and accept [RFC 5545](https://www.rfc-editor.org/rfc/rfc5545) VCALENDAR/VEVENT only at external sync boundaries: CalDAV (§6), iTIP invites and replies (§4.5), and import/export with external calendars. Outbound projection renders the §4.1 record fields back to iCalendar (`Dtstart` to `DTSTART`, `Rrule` to `RRULE`, `Attendee` to `ATTENDEE;CN=…;PARTSTAT=…`, and so on), and inbound projection applies the §4.1 normalizers. `cal/freebusy/freebusy.ics` (§4.4) is the one iCalendar file served as-is, because it exists only for external consumption.

## 5. Tasks Specification (`tasks/<scope>/`)

### 5.1 Materialized task file schema (`tasks/<scope>/<id>.md`)

Tasks use frontmatter + optional Markdown body so they are directly editable in `edit.rom`, Obsidian, and `tasks.rom`:

```markdown
---
id: a94f1c20
status: open
title: Inspect Yanmar raw-water impeller
due: 2026-12-05
scheduled: 2026-12-02
priority: high
recurrence: every 3 months
updated: 2026-12-01T06:30:00Z
updated_by: bergie
---
Check spare gasket kit in starboard locker first.
```

* **id:** 8-character lowercase hex string.
  * Obsidian-originated: `sha256(normalized_note_relpath + "\0" + normalized_title + "\0" + occurrence_idx)[:8]`.
  * Direct-created: cryptographically random 8-hex string.
* **status:** `open | done | cancelled`.
* **priority:** `highest | high | normal | low`.
* **due / scheduled:** `YYYY-MM-DD` (optional).
* **recurrence:** human-readable interval string compatible with Obsidian Tasks (`every day`, `every 2 weeks`, `every 3 months`, `every year`).
* **updated:** ISO-8601 UTC timestamp (`YYYY-MM-DDTHH:MM:SSZ`).
* **updated_by:** Factotum principal alias or short RNS hash.

### 5.2 Derived index (`tasks/<scope>/index.tsv`)

Sorted by (`status == 'open'` first), then `due` ascending (empty due dates last), then priority descending:

```text
id	status	due	priority	title
a94f1c20	open	2026-12-05	high	Inspect Yanmar raw-water impeller
```

### 5.3 Bi-directional Obsidian Tasks sync (FBP bridge)

On host nodes that hold the user's `notes/` tree, two event-driven FBP pipelines keep inline [Obsidian Tasks](https://github.com/obsidian-tasks-group/obsidian-tasks) (`- [ ] ...`) synchronized with `tasks/<scope>/` without ever exposing `notes/` to shared task peers.

**Scope precedence (notes → `tasks/<scope>/`)**

* Explicit scope tag on the task line matching `.pim/scopes.conf` (for example `#boat-refit` into `tasks/boat-refit/`).
* `task_scope: <scope>` in the containing note's frontmatter.
* Path prefix rule in `.pim/scopes.conf` (for example `notes/boat-refit/**` into `tasks/boat-refit/`).
* Ignore lines tagged `#no-sync` or inside fenced code blocks.
* Default fallback: `tasks/personal/`.

**Pipeline A: forward projection (`notes/` → `tasks/`)**

* **Trigger:** filesystem modification or RRCP commit in `notes/**/*.md` (excluding files currently locked by Pipeline B's 2-second echo guard).
* **Parse:** match `^\s*[-*]\s+\[([ xX-])\]\s+(.+)$` outside code fences. Extract Obsidian Tasks tokens:
  * `📅 YYYY-MM-DD` → `due`
  * `⏳ YYYY-MM-DD` → `scheduled`
  * `✅ YYYY-MM-DD` → completion date (when `[x]`)
  * `🔺 / ⏫ / 🔽` → `highest / high / low`
  * `🔁 <rule>` → `recurrence`
  * Strip extracted tokens and the routing `#<scope>` tag to form the clean title.
* **Reconcile:**
  * Write or update `tasks/<scope>/<id>.md` if the parsed state differs from disk and the note's mtime is newer than the file's `updated` timestamp.
  * Record `id ⇥ note_relpath ⇥ line_num ⇥ line_sha256` in the private `.pim/backlinks.tsv` (never written into shared `tasks/shared/<group>/` files, preventing private note-path leakage).
  * If a previously linked id for that note was deleted from the Markdown file, set `status: cancelled` (or delete `<id>.md` if in `personal/`).
* **Re-index:** atomically regenerate `tasks/<scope>/index.tsv`.

**Pipeline B: reverse sync (`tasks/` → `notes/`)**

* **Trigger:** RRCP commit or local write to `tasks/<scope>/<id>.md` (toggled in `tasks.rom` on the T-Deck Max, edited by a shared peer, or updated via CalDAV).
* **Lookup:** check `.pim/backlinks.tsv` for `<id>`:
  * **Case 1, backlink exists (Obsidian-originated task):**
    * Acquire the transient 2-second echo-suppression guard on `note_relpath`.
    * Locate the target line (checking `line_num` first, scanning ±20 lines by title/hash if lines shifted).
    * Patch the checkbox (`[ ]` ↔ `[x]` / `[-]`), append/remove `✅ YYYY-MM-DD`, and update title or `📅 YYYY-MM-DD` if changed.
    * **Recurrence:** if status transitioned `open → done` and `recurrence` is non-empty, compute the next due date and insert a new open `- [ ] <title> 🔁 <recurrence> 📅 <next_due>` line immediately above the completed line in the note (which Pipeline A then projects as a new `<id>.md`).
  * **Case 2, no backlink (peer- or `tasks.rom`-created task):**
    * Format `- [ ] <title> 📅 <due> #<scope>` and append it to the scope's designated inbox note (configured in `.pim/scopes.conf`, for example `notes/boat-refit/inbox.md` or `notes/inbox.md`), then record the new entry in `backlinks.tsv`.

### 5.4 Archival hygiene

Once per day, a host janitor scans `tasks/<scope>/` for files with `status: done` or `status: cancelled` whose `updated` timestamp is older than 7 days:

* Appends a compact tab-separated record (`id ⇥ completed_date ⇥ updated_by ⇥ title`) to `tasks/<scope>/archive/YYYY-MM.tsv`.
* Removes `tasks/<scope>/<id>.md` so LittleFS flash usage and RRCP directory manifests stay lean over multi-year operation.

## 6. [CalDAV](https://www.rfc-editor.org/rfc/rfc4791) & [CardDAV](https://www.rfc-editor.org/rfc/rfc6352) Bridge (`volvelle-dav`)

Any POSIX host node (for example a boat Raspberry Pi on LAN, or `127.0.0.1` on a laptop/phone) can run `volvelle-dav`, a stateless WebDAV/CalDAV/CardDAV HTTP adapter backed directly by `contacts/`, `cal/`, and `tasks/`.

### 6.1 Collection mapping

| HTTP endpoint | Backing folder | DAV resource type | Permitted methods |
|---|---|---|---|
| `/dav/<user>/contacts/personal/` | `contacts/personal/` | CARDDAV:addressbook (VCARD) | GET, PUT, DELETE, PROPFIND, REPORT |
| `/dav/<user>/contacts/<group>/` | `contacts/shared/<group>/` | CARDDAV:addressbook (VCARD) | GET, PUT, DELETE, PROPFIND, REPORT |
| `/dav/<user>/cal/personal/` | `cal/personal/` | CALDAV:calendar (VEVENT) | GET, PUT, DELETE, PROPFIND, REPORT |
| `/dav/<user>/cal/<group>/` | `cal/shared/<group>/` | CALDAV:calendar (VEVENT) | GET, PUT, DELETE, PROPFIND, REPORT |
| `/dav/<user>/cal/freebusy/` | `cal/freebusy/` | CALDAV:calendar (VFREEBUSY) | GET, PROPFIND, REPORT (read-only) |
| `/dav/<user>/tasks/personal/` | `tasks/personal/` | CALDAV:calendar (VTODO) | GET, PUT, DELETE, PROPFIND, REPORT |
| `/dav/<user>/tasks/<group>/` | `tasks/shared/<group>/` | CALDAV:calendar (VTODO) | GET, PUT, DELETE, PROPFIND, REPORT |

### 6.2 Zero-database sync tokens & ETags

* **Resource ETag:** SHA-256 hex digest of the underlying file (matching the RRCP manifest entry digest).
* **Collection getctag / sync-token ([RFC 6578](https://www.rfc-editor.org/rfc/rfc6578)):** derived directly from the RRCP directory version vector / manifest hash (`urn:rrcp:vv:<base64url>`). REPORT sync-collection compares the client's previous manifest snapshot against the current directory manifest to return exact `200 OK` (added/modified) and `404 Not Found` (deleted) hrefs without maintaining an external SQL database.
* **Translation rules:**
  * **Contacts & calendars:** translated on the fly between `.rec` and the boundary formats (vCard 4.0 (§3.4) and iCalendar (§4.6), per `file_formats.md` §4.2). Inbound PUT runs the §4.1 UTC/VTIMEZONE normalizer before writing the record.
  * **Tasks:** translated on-the-fly between `<id>.md` frontmatter and RFC 5545 VTODO (`UID`, `SUMMARY`, `STATUS:NEEDS-ACTION|COMPLETED|CANCELLED`, `DUE;VALUE=DATE`, `PRIORITY:1|3|5|9`, `RRULE`, `DESCRIPTION`).

## 7. Offline Conflict Resolution & RRCP Integration

When two disconnected nodes mutate the same file concurrently, RRCP materializes the Syncthing-compatible conflict name `<stem>.sync-conflict-<YYYYMMDD>-<HHMMSS>-<node><ext>` (RRCP `SPEC.md` §6.2) alongside `<stem>.<ext>`. Host nodes resolve conflicts automatically on RRCP commit, without user prompts, whenever deterministic rules apply:

* **Contacts (`<uid>.rec`):** field-level union merge. Multi-valued fields (`Route`, `Email`, `Tel`, `Categories`) are unioned by value, and single-valued fields (`Fn`, `N`, `Org`, `Note`) take the version with the newer `Rev` timestamp.
* **Calendars (`<uid>.rec`):** higher `LastModified` (or `Dtstamp`) wins for `Dtstart`, `Dtend`, `Summary`, `Location`, and `Status`, while `Attendee` partstat updates merge per attendee URI so two invitees replying offline never overwrite each other's RSVP.
* **Tasks (`<id>.md`):** completion is monotonic (`done > cancelled > open` unless explicitly reopened with a newer `updated` timestamp). Title, due, and priority take the newer `updated` timestamp.
* **Index rebuild:** after any conflict resolution or RRCP directory commit, the host node atomically regenerates `index.tsv` (folding in any ROM overlay, §8.4) and re-triggers the `cal/freebusy/freebusy.ics` projection if a source calendar changed.

## 8. Uxn ROM Contracts (`contacts.rom`, `cal.rom`, `tasks.rom`)

All three ROMs target the Volvelle Varvara profile (`app.md`): `320×240` e-ink with the HIG §3 palette, pure hardware keyboard, no trackball, standard devices only, working-directory file access, and the §7.5 capability ladder. Standalone means full local browsing and editing, and sidecar features (free/busy projection, Obsidian sync, DAV) appear when a host graph runs.

### 8.1 Shared parser library (`lib/dirtext.tal`)

A shared Uxntal module (< 1 KB assembled) provides streaming, zero-heap parsing over Varvara's File device:

* **Record reader:** streams `Key: Value` lines per the recfile grammar (`file_formats.md` §4.2), skipping `#` comments and `%rec:` descriptors and splitting records on blank lines into caller-provided fixed buffers.
* **Field tokenizer:** splits a line into field-name and value slices on the first `: `, with no heap, no lookahead, and bounded line length.
* Line unfolding and vCard/iCalendar escaping never occur in ROM: they are boundary concerns owned by host projection graphs (§3.4, §4.6).

### 8.2 ROM responsibilities & flash/RAM budgets

| ROM | Primary view | Files read | Local write actions |
|---|---|---|---|
| `contacts.rom` | Incremental search list (`index.tsv`) + detail card (`<uid>.rec`) | `contacts/*/index.tsv`, `contacts/*/<uid>.rec` | Create/edit `<uid>.rec` (updates `Rev`), plumb handle to a comms ROM |
| `cal.rom` | Month grid + day agenda + event detail + `cal/inbox/` badge | `cal/*/index.tsv`, `cal/*/<uid>.rec`, `cal/inbox/*.ics` | Create/edit `<uid>.rec` (UTC), RSVP to `cal/inbox/<uid>.ics` (§4.5), write overlay rows (§8.4) |
| `tasks.rom` | Scope tabs + filtered open/done list (`index.tsv`) + detail view | `tasks/*/index.tsv`, `tasks/*/<id>.md` | Toggle `status: open/done`, quick-add new `<id>.md` (updates `updated` & `updated_by`) |

### 8.3 Inter-ROM deep links (`sys/plumb`, `open`, argv)

PIM ROMs integrate with the rest of Volvelle via the platform deep-link contract (`app.md` §7.6, `launcher.md` §2.8): `sys/plumb` messages, host-written `open` files, or argv:

* **Contact → comms:** selecting an IMPP, EMAIL, X-WINLINK, or TEL row in `contacts.rom` plumbs `to: chat` (or `to: mail` for EMAIL/X-WINLINK per `comms.md` §6.1) with the handle as body, to compose immediately.
* **Event / task → editor:** pressing `E` on an event or task plumbs `to: edit` with `path: <file>` and `return: <pim-slug>`. The editor returns to the PIM list via its exit plumb.
* **Comms / reader → PIM:** a received `.vcf` or `.ics` attachment is normalized by the host intake graph into a contact or inbox record (§3.4, §4.5), then plumbs `to: contacts` (or `to: cal`) with the record path for immediate import or RSVP. Equivalently from a console: `uxnemu cal.rom cal/inbox/20261215-haulout.ics`.
* **Reminders:** due/scheduled timestamps are producer material for the platform notification contract (`notifications.md` §2). The sidecar graph writes `notify/` entries as dates approach.

### 8.4 E-ink & navigation discipline

* **Partial refresh:** list cursor movement and task checkbox toggles use fast partial e-ink updates. A full waveform clear occurs only on view transitions (for example Month Grid ↔ Agenda) or at the host's partial-refresh limit (HIG §2.2, default `32` per `launcher.md` §1.2, platform detail). Views follow the pagination grammar (`app.md` §4.4): `Space`/`b`/`PageUp`/`PageDown` page the agenda and task lists, and the month grid is a fixed-grid page.
* **Stale index overlay (single-writer compliant):** if a ROM modifies or creates a `.rec`/`.md` locally before a host node regenerates `index.tsv`, the ROM **must not write `index.tsv`** (it is host-materialized, `utility.md` §7.6 rule 2). Instead it appends/patches the row in its own overlay file `<scope>/index.local.tsv` (ROM-owned) and merges overlay + index at render time, so the UI reflects the change immediately without a directory scan. The host folds the overlay into its next atomic rebuild and removes the file.
