# Volvelle Personal Information Manager Specification (`100K`)

* **Version:** `100K` (Kelvin versioning, counting down toward `0K`)
* **License:** CC0-1.0 (Specification) / EUPL-1.2 (Reference Implementations)
* **Profile:** Volvelle utility bundle per `utility.md` (`100K`): Uxn/Varvara ROMs (`contacts`, `cal`, `tasks`), NoFlo/MicroFlo sidecar graphs, JSON Schemas
* **Target Systems:** LilyGO T-Deck Max (ESP32-S3, `320×240` e-ink, pure hardware keyboard — no trackball, HIG), desktop/mobile hosts (PWAs, `platform_*.md`), POSIX host nodes (boat/laptop/phone running the sidecar graphs)

## 1. Overview & Design Principles

Volvelle manages the classic PDA triad — Contacts, Calendars, and Tasks — as plain-text, human-inspectable files in directory hierarchies synchronized across nodes via RRCP and governed by Factotum identities and Dacar capability tokens.

### Architectural tenets

* **Standard wire formats at rest** (`utility.md` §7.15): contacts use [RFC 6350](https://www.rfc-editor.org/rfc/rfc6350) vCard (`.vcf`) and calendars use [RFC 5545](https://www.rfc-editor.org/rfc/rfc5545) iCalendar (`.ics`) natively on disk. Both share a single line-oriented `KEY[;PARAM]:VALUE` grammar that parses cleanly in a zero-allocation streaming state machine inside a 64 KB Uxn VM while remaining natively readable by external tools, email clients, and CalDAV/CardDAV servers. Tasks use frontmatter Markdown, directly editable in `edit.rom` and Obsidian.
* **Directory-as-trust-boundary:** access control and replication scopes operate at the directory level, never via per-line ACLs inside monolithic files. Private records never share a folder with shared records.
* **One-file-per-entity + derived fast indices:** each contact, calendar event (or recurring series), and active task lives in its own file (`<uid>.vcf`, `<uid>.ics`, `<id>.md`) to prevent offline merge collisions over delay-tolerant LoRa/HF links. Host nodes maintain flat `index.tsv` caches inside each folder so constrained Uxn ROMs render list views in a single sequential file read.
* **Edge normalization & projection:** resource-intensive tasks — VTIMEZONE resolution, complex RRULE expansion, free/busy redaction, Obsidian Tasks extraction, CalDAV/CardDAV HTTP serving — run as deterministic NoFlo/MicroFlo sidecar graphs on capable host nodes (phone, laptop, boat server), keeping the Uxn ROMs small, fast, and deterministic.
* **Delay-tolerant sync** (`utility.md` §7.6): replication happens on RRCP schedules — right away, tonight's internet hour, or the next HF window — and deliveries are graded, not atomic. All flows stay correct under partial delivery and `.sync-conflict-*` pairs (§7).

## 2. Filesystem Layout & Trust Scopes

All PIM data lives in the bundle's working root (relative paths, `utility.md` §7.6). Host-local, never-synced metadata is dot-prefixed so it falls under the RRCP default ignore set:

```text
contacts/
  personal/                 # Private address book (own fleet only)
    index.tsv               # Host-maintained fast lookup index
    <uid>.vcf               # Canonical vCard 4.0 file
  shared/<group>/           # Shared address book (e.g., boat, crew, family)
    index.tsv
    <uid>.vcf

cal/
  personal/                 # Private events (own fleet only)
    index.tsv
    <uid>.ics               # Canonical iCalendar VEVENT file
  shared/<group>/           # Shared read/write calendar (e.g., boat, passage)
    index.tsv
    <uid>.ics
  freebusy/                 # Derived, redacted availability (read-only to external peers)
    freebusy.ics            # Rolling 90-day merged opaque VFREEBUSY window
  inbox/                    # Incoming external iTIP invites / proposals awaiting RSVP
    <uid>.ics

tasks/
  personal/                 # Private tasks (own fleet only)
    index.tsv
    <id>.md                 # Materialized Markdown task file
    archive/YYYY-MM.tsv     # Archived completed tasks (> 7 days old)
  shared/<group>/           # Shared read/write task lists (e.g., boat-refit)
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
| `contacts/personal/`, `cal/personal/`, `tasks/personal/` | User's own devices only | read, write (single principal) | Timestamp LWW (`REV` / `LAST-MODIFIED` / `updated`) |
| `*/shared/<group>/` | Authorized group principals | read, write (multi-principal) | Preserve `.sync-conflict-*`, merge by §7 rules |
| `cal/freebusy/` | External scheduling contacts / groups | read (published by owner) | Single-writer overwrite from the owner's projector graph |
| `cal/inbox/` | Local device / own fleet | read, write (populated by local intake spool) | Pending user triage (accept moves into `cal/personal/` or `cal/shared/<group>/`) |

## 3. Contacts Specification (`contacts/<scope>/`)

### 3.1 Canonical vCard format (`<uid>.vcf`)

Files follow RFC 6350 (vCard 4.0) with UTF-8 encoding, LF or CRLF line endings, and unfolded lines on disk (no mandatory 75-octet wrapping, though parsers must support RFC folding).

Volvelle extends standard vCard properties with `X-RNS-*` and IMPP fields to unify classical telephony/email with mesh and off-grid transports (`comms.md` §2):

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

### 3.2 Supported vCard properties

* **Required:** `BEGIN:VCARD`, `VERSION:4.0`, `UID`, `FN`, `END:VCARD`.
* **Identity & routing:**
  * `X-RNS-IDENTITY:<32-hex>`: primary Reticulum destination/identity hash (used for Factotum/Dacar resolution, RRCP peer lookup, and free/busy ACLs).
  * `IMPP;TYPE=<proto>:<uri>`: multi-protocol messaging handles (`lxmf:<hash>`, `meshtastic:!id`, `matrix:@user:server`, `xmpp:user@domain`, `ap:@user@instance`, `irc:nick@server`); routes may carry `PREF` (preference order, 1 = first choice) and an `X-LABEL` endpoint name (`handheld`, `boat-node`), which the comms routing projection reads (`comms.md` §2.1–§2.2).
  * `X-VOLVELLE-ALERT:vip|trigger|mute` (default `trigger`): per-contact attention policy, consumed by the comms stack and the notifications urgency normalization (`comms.md` §2.1, `notifications.md` §4–§5).
  * `X-WINLINK:<callsign>`: amateur radio Winlink callsign (distinct from standard `EMAIL` so `mail.rom` routes via Vara HF / Winlink telnet only, `comms.md` §3).
* **Standard PIM fields:** `N`, `NICKNAME`, `ORG`, `TITLE`, `TEL`, `EMAIL`, `ADR`, `TZ`, `GEO`, `BDAY`, `CATEGORIES`, `NOTE`, `REV`.
* **Unknown properties:** preserved verbatim when edited by external CardDAV clients; ignored by `contacts.rom`.

### 3.3 Derived index (`contacts/<scope>/index.tsv`)

Tab-separated, sorted lexicographically by `fn` (case-insensitive):

```text
uid	fn	primary_handle	rns_hash	categories
7f3b9c12-4a10-4e8b-9d21-0c8e5a112233	Mark Qvist	lxmf:8a4f9c2b1e0d7a6c5b4a3f2e1d0c9b8a	3b7a1c9d0e2f4a6b8c0d2e4f6a8b0c2d	reticulum,dev
```

## 4. Calendars Specification (`cal/<scope>/`)

### 4.1 Canonical iCalendar format (`<uid>.ics`)

Each file in `cal/personal/` and `cal/shared/<group>/` is a valid RFC 5545 VCALENDAR containing one VEVENT (which may define a recurring series via RRULE).

To allow deterministic parsing on a 64 KB Uxn VM without an embedded Olson timezone database:

* Timestamps are normalized to UTC (`YYYYMMDDTHHMMSSZ`) or floating local date (`VALUE=DATE:YYYYMMDD`) for all-day events.
* Embedded VTIMEZONE components are stripped at ingestion by the host bridge; the original Olson zone name is preserved in `X-TZID` for UI display on host devices.
* Explicit `DTEND` or `DURATION`: all timed events include an explicit UTC `DTEND`.

```text
BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Volvelle//PIM 100K//EN
BEGIN:VEVENT
UID:20261215T090000Z-haulout@lille-oe.de
DTSTAMP:20261201T090000Z
LAST-MODIFIED:20261201T090000Z
DTSTART:20261214T200000Z
DTEND:20261214T230000Z
X-TZID:Pacific/Auckland
SUMMARY:Lille Oe Haul-out at Port Whangarei
LOCATION:Port Whangarei Marine Centre, Slip 4
STATUS:CONFIRMED
TRANSP:OPAQUE
CATEGORIES:boat-refit,haulout
ORGANIZER;CN="Bergie":urn:rns:1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d
ATTENDEE;CN="Partner";PARTSTAT=ACCEPTED:urn:rns:9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c
DESCRIPTION:Confirm cradle dimensions and hull anodes before lift.
END:VEVENT
END:VCALENDAR
```

### 4.2 Supported RRULE subset (Uxn-safe)

`cal.rom` evaluates recurring events natively using integer date math for the following canonical RRULE subset:

* `FREQ=DAILY | WEEKLY | MONTHLY | YEARLY`
* `INTERVAL=<positive-int>` (default 1)
* `COUNT=<positive-int>` or `UNTIL=<YYYYMMDDTHHMMSSZ>`
* `BYDAY=MO,TU,WE,TH,FR,SA,SU` (for `FREQ=WEEKLY`)
* `EXDATE:<YYYYMMDDTHHMMSSZ>[,...]` (comma-separated exception timestamps)

If an external calendar invite arrives with complex rules (e.g. `BYSETPOS=-1`, `BYYEARDAY`, `FREQ=SECONDLY`), the host intake graph expands occurrences within a 2-year rolling window into explicit RDATE entries (or individual linked VEVENTs with RECURRENCE-ID) so `cal.rom` renders them accurately without complex rule logic.

### 4.3 Derived index (`cal/<scope>/index.tsv`)

Sorted by `dtstart_utc` ascending (recurring events use their first occurrence and carry the `rrule` in column 6 so `cal.rom` knows to evaluate recurrence):

```text
uid	dtstart_utc	dtend_utc	transp	status	rrule	summary
20261215T090000Z-haulout@lille-oe.de	20261214T200000Z	20261214T230000Z	OPAQUE	CONFIRMED		Lille Oe Haul-out at Port Whangarei
```

### 4.4 Free/busy projection (`cal/freebusy/freebusy.ics`)

A host-side projection graph watches `cal/personal/` and any configured `cal/shared/<group>/` folders and emits a single compact, sanitized `cal/freebusy/freebusy.ics` whenever a source event changes:

* **Filter:** include only events where `STATUS` is CONFIRMED (or unset) and `TRANSP` is OPAQUE (or unset); exclude `TRANSP:TRANSPARENT` and `STATUS:CANCELLED`.
* **Horizon expansion:** expand all matching single and recurring (RRULE/RDATE minus EXDATE) events over the rolling window `[now − 24h, now + 90d]` in UTC.
* **Interval coalescing:** sort all `[start, end)` intervals by start and merge overlapping or immediately adjacent intervals — merging adjacent intervals prevents observers from inferring the number or duration of individual meetings.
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

Because `freebusy.ics` is typically under 2 KB, it replicates effortlessly over low-bandwidth LoRa/Reticulum links to external peers holding a Dacar read token on `cal/freebusy/` — subject to the usual spool delivery semantics (immediate to days later, `utility.md` §7.6).

### 4.5 External scheduling & [iTIP](https://www.rfc-editor.org/rfc/rfc5546) intake (`cal/inbox/`)

* **Inbound:** when an `.ics` attachment arrives via IMAP, Winlink (`comms.md` §3), or an RRCP/LXMF message with `METHOD:REQUEST`, the host intake graph normalizes timestamps to UTC, strips VTIMEZONE, and writes `cal/inbox/<uid>.ics`.
* **Triage in `cal.rom`:** `cal.rom` badges pending items in `cal/inbox/`. Pressing Accept, Tentative, or Decline:
  * Updates the user's `ATTENDEE;PARTSTAT=ACCEPTED|TENTATIVE|DECLINED` parameter.
  * Moves the file from `cal/inbox/<uid>.ics` into `cal/personal/` (or the chosen `cal/shared/<group>/`) if accepted/tentative, or deletes it if declined.
  * Queues an outbound `cal/itip` spool job (`spool/out/cal/itip/<seq>.msg`) carrying the `METHOD:REPLY` response, addressed per the ORGANIZER URI (`urn:rns:…` → LXMF over the mesh, `mailto:…` → the originating email/Winlink account). Delivery follows the standard spool semantics — it reaches the organizer whenever a link and schedule allow (`utility.md` §7.6).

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

### 5.3 Bi-directional Obsidian Tasks sync (NoFlo/MicroFlo bridge)

On host nodes that hold the user's `notes/` tree, two event-driven NoFlo pipelines keep inline [Obsidian Tasks](https://github.com/obsidian-tasks-group/obsidian-tasks) (`- [ ] ...`) synchronized with `tasks/<scope>/` without ever exposing `notes/` to shared task peers.

**Scope precedence (notes → `tasks/<scope>/`)**

* Explicit scope tag on the task line matching `.pim/scopes.conf` (e.g. `#boat-refit` → `tasks/boat-refit/`).
* `task_scope: <scope>` in the containing note's frontmatter.
* Path prefix rule in `.pim/scopes.conf` (e.g. `notes/boat-refit/**` → `tasks/boat-refit/`).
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

* **Trigger:** RRCP commit or local write to `tasks/<scope>/<id>.md` (e.g. toggled in `tasks.rom` on the T-Deck Max, edited by a shared peer, or updated via CalDAV).
* **Lookup:** check `.pim/backlinks.tsv` for `<id>`:
  * **Case 1 — backlink exists (Obsidian-originated task):**
    * Acquire the transient 2-second echo-suppression guard on `note_relpath`.
    * Locate the target line (checking `line_num` first, scanning ±20 lines by title/hash if lines shifted).
    * Patch the checkbox (`[ ]` ↔ `[x]` / `[-]`), append/remove `✅ YYYY-MM-DD`, and update title or `📅 YYYY-MM-DD` if changed.
    * **Recurrence:** if status transitioned `open → done` and `recurrence` is non-empty, compute the next due date and insert a new open `- [ ] <title> 🔁 <recurrence> 📅 <next_due>` line immediately above the completed line in the note (which Pipeline A then projects as a new `<id>.md`).
  * **Case 2 — no backlink (peer- or `tasks.rom`-created task):**
    * Format `- [ ] <title> 📅 <due> #<scope>` and append it to the scope's designated inbox note (configured in `.pim/scopes.conf`, e.g. `notes/boat-refit/inbox.md` or `notes/inbox.md`), then record the new entry in `backlinks.tsv`.

### 5.4 Archival hygiene

Once per day, a host janitor scans `tasks/<scope>/` for files with `status: done` or `status: cancelled` whose `updated` timestamp is older than 7 days:

* Appends a compact tab-separated record (`id ⇥ completed_date ⇥ updated_by ⇥ title`) to `tasks/<scope>/archive/YYYY-MM.tsv`.
* Removes `tasks/<scope>/<id>.md` so LittleFS flash usage and RRCP directory manifests stay lean over multi-year operation.

## 6. [CalDAV](https://www.rfc-editor.org/rfc/rfc4791) & [CardDAV](https://www.rfc-editor.org/rfc/rfc6352) Bridge (`volvelle-dav`)

Any POSIX host node (e.g. boat Raspberry Pi on LAN, or `127.0.0.1` on a laptop/phone) can run `volvelle-dav`, a stateless WebDAV/CalDAV/CardDAV HTTP adapter backed directly by `contacts/`, `cal/`, and `tasks/`.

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
  * **Contacts & calendars:** served and accepted verbatim as `.vcf` and `.ics` (inbound PUT runs the §4.1 UTC/VTIMEZONE normalizer before writing to disk).
  * **Tasks:** translated on-the-fly between `<id>.md` frontmatter and RFC 5545 VTODO (`UID`, `SUMMARY`, `STATUS:NEEDS-ACTION|COMPLETED|CANCELLED`, `DUE;VALUE=DATE`, `PRIORITY:1|3|5|9`, `RRULE`, `DESCRIPTION`).

## 7. Offline Conflict Resolution & RRCP Integration

When two disconnected nodes mutate the same file concurrently, RRCP materializes the Syncthing-compatible conflict name `<stem>.sync-conflict-<YYYYMMDD>-<HHMMSS>-<node><ext>` (RRCP `SPEC.md` §6.2) alongside `<stem>.<ext>`. Host nodes resolve conflicts automatically on RRCP commit — without user prompts — whenever deterministic rules apply:

* **Contacts (`<uid>.vcf`):** field-level union merge. Multi-valued properties (`EMAIL`, `TEL`, `IMPP`, `CATEGORIES`) are unioned by value; single-valued properties (`FN`, `N`, `ORG`, `NOTE`) take the version with the newer `REV` timestamp.
* **Calendars (`<uid>.ics`):** higher `LAST-MODIFIED` (or `DTSTAMP`) wins for `DTSTART`, `DTEND`, `SUMMARY`, `LOCATION`, and `STATUS`, while ATTENDEE PARTSTAT updates merge per attendee URI so two invitees replying offline never overwrite each other's RSVP.
* **Tasks (`<id>.md`):** completion is monotonic (`done > cancelled > open` unless explicitly reopened with a newer `updated` timestamp); title, due, and priority take the newer `updated` timestamp.
* **Index rebuild:** after any conflict resolution or RRCP directory commit, the host node atomically regenerates `index.tsv` (folding in any ROM overlay, §8.4) and re-triggers the `cal/freebusy/freebusy.ics` projection if a source calendar changed.

## 8. Uxn ROM Contracts (`contacts.rom`, `cal.rom`, `tasks.rom`)

All three ROMs target the Volvelle Varvara profile (`app.md`): `320×240` e-ink with the HIG §3 palette, pure hardware keyboard, no trackball, standard devices only, working-directory file access, and the §7.5 capability ladder (standalone: full local browsing and editing; sidecar features — free/busy projection, Obsidian sync, DAV — appear when a host graph runs).

### 8.1 Shared parser library (`lib/dirtext.tal`)

A shared Uxntal module (< 1 KB assembled) provides streaming, zero-heap parsing over Varvara's File device:

* **Line unfolding:** transparently joins CRLF/LF followed by `0x20` (SPACE) or `0x09` (TAB).
* **Escape decoding:** unescapes `\n`/`\N`, `\,`, `\;`, and `\\` in-place into caller-provided fixed buffers.
* **Property tokenizer:** splits `NAME[;PARAM1=VAL1;...]:VALUE` into name, parameter slice, and value pointers.

### 8.2 ROM responsibilities & flash/RAM budgets

| ROM | Primary view | Files read | Local write actions |
|---|---|---|---|
| `contacts.rom` | Incremental search list (`index.tsv`) + detail card (`<uid>.vcf`) | `contacts/*/index.tsv`, `contacts/*/<uid>.vcf` | Create/edit `<uid>.vcf` (updates `REV`); plumb handle to a comms ROM |
| `cal.rom` | Month grid + day agenda + event detail + `cal/inbox/` badge | `cal/*/index.tsv`, `cal/*/<uid>.ics`, `cal/inbox/*.ics` | Create/edit `<uid>.ics` (UTC); RSVP to `cal/inbox/<uid>.ics` (§4.5); write overlay rows (§8.4) |
| `tasks.rom` | Scope tabs + filtered open/done list (`index.tsv`) + detail view | `tasks/*/index.tsv`, `tasks/*/<id>.md` | Toggle `status: open/done`, quick-add new `<id>.md` (updates `updated` & `updated_by`) |

### 8.3 Inter-ROM deep links (`sys/plumb`, `open`, argv)

PIM ROMs integrate with the rest of Volvelle via the platform deep-link contract (`app.md` §7.6, `launcher.md` §2.8) — `sys/plumb` messages, host-written `open` files, or argv:

* **Contact → comms:** selecting an IMPP, EMAIL, X-WINLINK, or TEL row in `contacts.rom` plumbs `to: chat` (or `to: mail` for EMAIL/X-WINLINK per `comms.md` §6.1) with the handle as body, to compose immediately.
* **Event / task → editor:** pressing `E` on an event or task plumbs `to: edit` with `path: <file>` and `return: <pim-slug>` — the editor returns to the PIM list via its exit plumb.
* **Comms / reader → PIM:** opening a received `.vcf` or `.ics` attachment plumbs `to: contacts` (or `to: cal`) with `path: cal/inbox/<uid>.ics` for immediate import or RSVP. Equivalently from a console: `uxnemu cal.rom cal/inbox/20261215-haulout.ics`.
* **Reminders:** due/scheduled timestamps are producer material for the platform notification contract (`notifications.md` §2) — the sidecar graph writes `notify/` entries as dates approach.

### 8.4 E-ink & navigation discipline

* **Partial refresh:** list cursor movement and task checkbox toggles use fast partial e-ink updates; a full waveform clear occurs only on view transitions (e.g. Month Grid ↔ Agenda) or at the host's partial-refresh limit (HIG §2.2, default `32` per `launcher.md` §1.2 — platform detail). Views follow the pagination grammar (`app.md` §4.4): `Space`/`b`/`PageUp`/`PageDown` page the agenda and task lists; the month grid is a fixed-grid page.
* **Stale index overlay (single-writer compliant):** if a ROM modifies or creates a `.vcf`/`.ics`/`.md` locally before a host node regenerates `index.tsv`, the ROM **must not write `index.tsv`** (it is host-materialized, `utility.md` §7.6 rule 2). Instead it appends/patches the row in its own overlay file `<scope>/index.local.tsv` (ROM-owned) and merges overlay + index at render time, so the UI reflects the change immediately without a directory scan. The host folds the overlay into its next atomic rebuild and removes the file.
