# Volvelle Reader, Index & Deferred Fetch Pipeline Specification (`100K`)

* **Version:** `100K` (Kelvin versioning, counting down toward `0K`)
* **License:** CC0-1.0
* **Profile:** Volvelle utility bundle per `utility.md` (`100K`): Uxn/Varvara ROMs (UI), FBP host graphs (runtime per platform, ingest + adapters), RRCP spool jobs (deferred fetch), and JSON Schemas (`schemas/`)
* **Supported Hosts:** LilyGO T-Deck Max (`240×320` portrait 1-bit e-ink), Android (single-ROM APK / full shell, `platform_android.md`), Linux desktop (`platform_flatpack.md`), macOS desktop (`platform_macos.md`), browser PWA (`platform_web.md`), Obsidian (projection host, collection-ROM leaves, `platform_obsidian.md`), bare `uxnemu`/`uxn11` (standalone, `app.md` §7.5), and the terminal session (`uxncli`, §5.9, the `$PAGER` / `less` front-end)

## 1. Architectural Overview

Volvelle separates document presentation, collection triage, format adaptation, and network/archive fetching across four composable layers:

```text
┌──────────────────────────────────────────────────────────────────────┐
│ 1. COLLECTION INDEX ROMs (notes, read-later, feeds, books)           │
│    Fast filterable lists (~3-6 KB each) · triage & plumb launchers   │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ sys/plumb → open request
                                │ (to: read · path: · cursor: · …)
                                ▼
┌──────────────────────────────────────────────────────────────────────┐
│ 2. UNIFIED PAGINATED READER (read.rom) + MODAL EDITOR (edit.rom)   │
│    Byte-offset dynamic pagination (app.md §4.4) · softkey bar        │
│    Relative & URL link resolution · on-demand 1-bit image overlay    │
└───┬──────────────────┬───────────────────────┬───────────────────┬───┘
    │                  │                       │                   │
    ▼                  ▼                       ▼                   ▼
┌──────────┐   ┌────────────────┐   ┌─────────────────────┐   ┌────────────────┐
│ notes/   │   │ sys/url/       │   │ sys/book/, sys/zim/ │   │ sys/nomad/     │
│ Maildirs │   │ url.tsv        │   │ sys/opds/, sys/doc/ │   │ Direct RNS +   │
│          │   │ prefixes.tsv   │   │ streaming adapters  │   │ link.identify  │
└──────────┘   └───────┬────────┘   └─────────────────────┘   └───────┬────────┘
                       │ MISS (uncached https:// or gemini://)        │ OFFLINE
                       ▼                                              ▼
┌──────────────────────────────────────────────────────────────────────┐
│ 3. RRCP SPOOL (spool/out/fetch/<seq>.msg)                            │
│    Custody-tracked bundles across T-Deck Max ⇄ boat node ⇄ phone/Mac │
└───────────────────────────────┬──────────────────────────────────────┘
                                │
                                ▼
┌──────────────────────────────────────────────────────────────────────┐
│ 4. MULTI-STAGE FETCH & INGEST PIPELINE (host graph + WebExtension)  │
│    TLS-impersonated HTTP → browser DOM extension → Wayback CDX       │
│    Produces Maildir Markdown, updates var/cache/url.tsv, runs GC     │
└──────────────────────────────────────────────────────────────────────┘
```

### Core design principles

* **Markdown as the universal interchange format:** `read.rom` renders strictly UTF-8 [CommonMark](https://commonmark.org/)-subset Markdown. All external formats ([EPUB](https://www.w3.org/TR/epub-33/), PDF, Kiwix [ZIM](https://wiki.openzim.org/wiki/ZIM_file_format), [OPDS](https://opds.io/) catalogs, HTML web pages, RSS/Atom, Gemtext, NomadNet Micron) are converted into clean UTF-8 Markdown by `sys/` streaming adapters or ingest workers before reaching Uxn.
* **Byte-offset pagination everywhere** (`app.md` §4.4): all hosts page through documents anchored at a UTF-8 byte offset in the source file. Page breaks are computed dynamically from the `Screen/width`/`Screen/height` read-back, which guarantees zero position drift when syncing progress across heterogeneous screen sizes.
* **Clear separation of streams vs. libraries:** chronological feeds (`notes/feeds.opml` into `feed/`) push unread items into Maildirs, whereas OPDS book catalogs (`notes/catalogs.opml` into `sys/opds/`) act as on-demand searchable directories that download selected books permanently into `books/`.
* **Host-agnostic spool contract** (`utility.md` §7.6): writing a fetch job or reading Maildir state uses the exact same working-root paths and schemas on the ESP32-S3, Android, and desktop. On big hosts, a local host-graph watcher and the reticulum-js WebExtension drain the spool directly. On the T-Deck Max, RRCP transfers custody over Reticulum.
* **Proactive gateway, reactive device (RRCP Content Sync profile):** all external internet polling (feed polls, article fetches, Wayback fallbacks, weather/tide refreshes) happens **proactively on the content gateway** (the shore node, boat Pi, or a host-side background daemon when this device is its own gateway), per the RRCP Content Sync profile ([`profiles/content-sync.md`](https://github.com/bergie/rrcp) §1). The gateway lands every result in its canonical content store (`/sys/spool/content/`) *before* any device asks, so a device's sync is a spool fetch at link speed, never a live HTTP session. ROMs are strictly passive. They read the materialized views below and enqueue *requests* (`spool/out/fetch/`, §9.1) that gateways fulfill asynchronously. They never perform network I/O themselves.
* **Standalone-first** (`app.md` §7.5): with no host present, the reader and all index ROMs work fully over working-directory files (reading, triage, highlights, and linking). Only fetching and remote archives degrade, visibly (`[ QUEUED: NO SPOOLER ]`).
* **Repos follow usefulness, not the bundle:** `edit` and `read` (the paginated reader, slug `read`, not `reader`) are useful without Volvelle at all. Both present the same core as a Console front-end under `uxncli`, filling the ordinary `$PAGER`/`$VISUAL` roles on desktop hosts (§5.9 and the `edit` specification §9), and their entire Volvelle surface is mostly just the plumb contract (§10). Each therefore lives in its own repository (the `edit` repository already exists, and `read` follows the same shape), developed as a standalone utility that also publishes a Volvelle bundle. The collection index ROMs (§6: `notes`, `read-later`, `feeds`, `books`) are the inverse: thin launchers over host machinery (`sys/` trees, spool, caches) that make little sense without it. They stay in the Volvelle platform repository (`apps/<slug>/`, the `app.md` source-tree rule).

## 2. Storage Layout & Retention Classes

The reader bundle's working root (all paths relative to it, per `utility.md` §7.6, since the File device cannot reach outside):

```text
notes/                          # Class A: Obsidian vault (bidirectional RRCP sync)
  clippings/<slug>.md           # Clipped articles/chapters with provenance frontmatter
  journal/YYYY-MM-DD.md         # Daily note (the pim.md §2 convention, P21)
  drafts/<slug>.md              # Reply/comment drafts (reader-to-reply, comms.md §5.1)
  feeds.opml                    # Canonical OPML 2.0 RSS/Atom subscription list
  catalogs.opml                 # Canonical OPML 2.0 OPDS book catalog directory
read-later/                     # Class B: Maildir for fetched web/PDF/Gemini/Wayback items
  new/<ts>.<rand>.<node>        # Unread fetched items
  cur/<ts>.<rand>.<node>:2,S    # Read / archived items (30-day GC grace)
  cur/<ts>.<rand>.<node>:2,FS   # Starred / flagged items (exempt from GC)
feed/[<category>/]<sub-slug>/   # Class C: Maildir per RSS/Atom subscription
  new/<ts>.<rand>.<node>        # Unread feed items (21-day GC TTL)
  cur/<ts>.<rand>.<node>:2,S    # Read feed items (5-day GC TTL)
books/<slug>.epub               # Class A: Permanent EPUB library (manual + OPDS downloads)
zim/<archive>.zim               # Class A: Local Kiwix ZIM archives
var/cache/
  url.tsv                       # Sorted 16-hex-hash URL-to-Markdown lookup table
  feeds.tsv                     # Flat TSV projection of notes/feeds.opml
  catalogs.tsv                  # Flat TSV projection of notes/catalogs.opml
  pos/<doc_hash>.pos            # Reading progress (byte_offset, total_bytes, mtime)
  works.tsv                     # Sorted work_uri⇥vfs_path⇥title⇥author binding table (§11.2, host-materialized)
  doc/<hash>.md                 # LRU cache of converted EPUB/ZIM/PDF Markdown (32 MB cap)
  opds/<hash>.md                # LRU cache of rendered OPDS catalog/search pages
  toc/<host_hash>.opml          # Cached /.well-known/toc.opml outlines (BonBon sites, §3.3)
  site/<host_hash>.json         # Cached /.well-known/bonbon.json site descriptors (§3.3)
  img/<hash>.pbm                # Pre-dithered 1-bit images (Netpbm P4, §8.2)
  nomad/<dest_hash>/...         # Cached Micron-to-Markdown pages
spool/
  out/fetch/<seq>.msg           # Outbound fetch requests awaiting custody/resolution
  out/doc-convert/<seq>.msg     # Heavy PDF/OCR conversion jobs offloaded from T-Deck Max
  out/reanchor/<seq>.msg        # Sidecar offset-refresh & relocation maintenance jobs (§11.6)
  in/fetch/                     # Inbound completions / tombstones (host-written)
  ctl                           # Read-only route & link status (utility.md §7.6)
sys/
  plumb                         # Deep-link dispatch (launcher.md §2.8)
  url/prefixes.tsv              # Prefix-to-virtual-path rules (for example ZIM base URLs)
  book/<slug>/...               # Virtual EPUB filesystem (host adapter)
  opds/<slug>/...               # Virtual OPDS catalog & search filesystem
  zim/<archive>/...             # Virtual ZIM filesystem (libzim adapter)
  doc/<path>.md                 # Virtual PDF/text reflow filesystem
  nomad/<dest_hash>/page/...    # Direct on-device Reticulum/Micron filesystem
  annotations/<tree>/<path>.rec # User annotation sidecars, read.rom-writable (§11)
  annotations/shared/<handle>/… # Shared marginalia imported per source handle (§11.1, read-only)
  margin/<tree>/<path>.rec      # Agent marginalia sidecars, host-written and read-only to ROMs (§11.1)
```

### Retention classes: the gateway store & device projections (`100K` / RRCP Content Sync profile)

Every externally-fetched object in the reader bundle is classified by the RRCP Content Sync profile's retention classes ([`profiles/content-sync.md`](https://github.com/bergie/rrcp) §2, [RRCP](https://github.com/bergie/rrcp) `SPEC.md` §2.3). The classes keep devices offline-or-off for days from accumulating stale backlogs:

| Class | Reader-bundle objects | Gateway-side canonical store | Sync after downtime |
|---|---|---|---|
| **`replace`** (latest-wins) | `var/cache/feeds.tsv`, `var/cache/catalogs.tsv`, `var/cache/toc/`, `var/cache/site/`, `var/cache/img/`, `var/cache/doc/` | `/sys/spool/content/slots/<name>.ndb` (weather, tides, per-feed indices (`feed-<slug>`)), and pool objects `/sys/spool/content/web/<url_hash>/` | Only the single latest revision (`rev=` counter) downloads. A device off for 30 days gets one snapshot, never 30. Nobody syncs yesterday's weather. |
| **`ttl`** (time-bounded events) | hazard/meteo warnings surfaced through `notify/` (§ notifications contract) | `/sys/spool/content/events/<event-id>.ndb`: GDACS and meteorological alerts keyed by canonical event ID with `expires_at` | Only currently-valid events transport. Expired/downgraded records are pruned (or tombstoned) on the gateway before sync. |
| **`append`** (cursor-deduplicated log) | `feed/**/new/`, `feed/**/cur/*:2,S` Maildirs | `/sys/spool/content/items/<slot>/`, deduplicated on the gateway by normalized item GUID/link hash | Past items remain valid. A reconnecting device resumes at its per-slot cursor, capped by the profile's catch-up cap (default 50 items), deduplicated. A story carried by two feeds for three days is one item, not six. Retention is a **per-slot policy** (profile §2.1): `read` (default, keep until the item is marked read, then the 5-day grace below) or `latest` (`keep=N`, a rolling window of the freshest items. Yesterday's headlines are pruned gateway-side before they ever sync). |

The **gateway** (shore node, boat Pi, or a host-side background daemon when this device is its own gateway) owns the canonical store. It fetches proactively on its own schedule, applies deduplication and conditional-fetch rules (ETag/Last-Modified, §9.4), and lands results there *before* any device connects. The **device** holds only the materialized plain-text projections above (Maildirs, TSV tables, cached images), written by its host graph from delivered `content-sync` records. The ROM-facing paths never change, and the ROM never learns the store exists.

### Retention & garbage collection rules

Garbage collection runs event-driven inside the ingest pipeline immediately after any RRCP bundle arrival (and as an emergency sweep if free storage drops below 128 MB):

| Class | Paths | Retention policy |
|---|---|---|
| Permanent | `notes/`, `books/`, `zim/`, `read-later/cur/*:2,FS` | Never purged automatically |
| Curated | `read-later/new/`, `read-later/cur/*:2,S` | Unread (`new/`) kept indefinitely. Seen (`:2,S`) purged 30 days after the status rename's mtime unless flagged (`F`) |
| Ephemeral | `feed/**/new/`, `feed/**/cur/*:2,S`, `var/cache/doc/`, `var/cache/opds/`, `var/cache/img/` | Unread RSS purged at 21 days, seen RSS at 5 days, and `var/cache/{doc,opds,img}/` trimmed by LRU above 32 MB |

Whenever GC deletes a file, it compacts `var/cache/url.tsv` in a single sequential pass, pruning rows whose target path no longer exists, while preserving `TOMBSTONE:` rows for 90 days.

**Pooled-article GC (refcounted):** article bodies fetched from multiple feeds or reappearing across multi-day feed windows are stored once in the gateway's content-addressed pool (`/sys/spool/content/web/<url_hash>/`, §3.1 of the profile) and referenced by every index row that points at the canonical URL. The device's host graph keeps per-object refcounts from the `refs=` manifests of every `content-sync` batch (profile §4.1). A pooled article unreferenced by any active feed index and unpinned (user bookmarks, `content-pin` in the profile, §4.4) is pruned from both gateway and device after the profile's grace window. Starred items (`:2,FS`, above) pin their articles exactly like a user bookmark, so a starred story never evaporates mid-read.

**Annotation sidecars (§11):** user sidecars under `sys/annotations/` are permanent (Class A), and a user-layer annotation pins its bound document exactly like the `:2,FS` star and a `content-pin`. GC skips a feed item or pooled article carrying one until the annotation is deleted. `sys/margin/` and `sys/annotations/shared/` sidecars are projections, not user data. They follow their bound document's retention and are pruned when the document is.

## 3. Provenance Headers & Subscription Lists

### 3.1 Maildir + Markdown provenance schema

Every item in `read-later/` and `feed/` begins with an RFC-822-style provenance ledger terminated by a blank line. When clipped to `notes/clippings/<slug>.md`, these keys map 1:1 to frontmatter:

```text
Title: Yanmar 3GM30F Cooling System Overhaul
Source-URL: https://example.com/marine/yanmar-cooling?utm_source=hn
Canonical-URL: https://example.com/marine/yanmar-cooling
Fetched-URL: https://web.archive.org/web/20210514081200id_/https://example.com/marine/yanmar-cooling
Archive-Date: 2021-05-14
Feed-URL: https://example.com/feed.xml
Feed-Title: Example Marine Blog
OPDS-URL:
Fetched-By: lille-oe-server (curl-impersonate -> wayback-cdx)
Fetched-At: 2026-11-30T09:15:00Z
Content-SHA256: e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
Reading-Time: 6m

# Yanmar 3GM30F Cooling System Overhaul

Proper raw-water flow depends on impeller condition and heat-exchanger cleanliness...
```

* **Source-URL vs. Canonical-URL vs. Fetched-URL:** Source-URL preserves the original tapped link. Canonical-URL is the normalized primary key in `url.tsv`. Fetched-URL records the actual retrieval source when different (such as a Wayback `id_` snapshot or Gemini mirror).
* **Feed-URL & OPDS-URL:** populated automatically by the ingest worker from `<link rel="alternate">` tags in `<head>` (or from the feed/catalog MIME type itself), enabling 1-key subscription in `read.rom`.
* **[Source namespace](https://source.scripting.com/) elements (feed items, §9.4):** when the RSS poller encounters item-level `<source:markdown>`, it uses it as the item body verbatim (Markdown in, Markdown out, no HTML flattening) and records `Item-Source: markdown`. `<source:linkFull>` overrides the item URL before normalization/hashing when `<link>` is shortened. Channel-level `<source:self>` deduplicates feeds reached under multiple URLs. BonBon front matter (§3.1) is synthesized from the feed context: `title` from `<title>`, `pubDate` from `<pubDate>`, `author`/`description` from the item or channel, and `link` from the item permalink.
* **[BonBon](https://github.com/scripting/BonBon/blob/main/docs/readme.md) front-matter compatibility (§3.3):** when a fetched Markdown page carries BonBon front matter, the ingest worker maps its fields into the provenance ledger 1:1 and preserves unknown BonBon keys verbatim (degrade-to-plain-text rule, `utility.md` §14): `title` becomes `Title:`, `description` becomes `Description:`, `author` becomes `Author:`, `pubDate` (RFC 822) becomes `Published-At:`, `link` becomes `Canonical-URL:`, `image` becomes `Image-URL:`, and `urlPrev`/`urlNext` are retained for document-level prev/next navigation (§5.4). Markdown clipped to `notes/clippings/` keeps the original front matter block, so BonBon and Obsidian both read it unchanged.
* **Work-URI (§11.2):** sources with a canonical work identity (ISBN, DOI, RFC number, or the canonical URL itself) record `Work-URI: <work-uri>` in the ledger, and the ingest worker derives it from ISBN/DOI/RFC metadata when present. Annotation sidecars and external highlight imports bind documents through it (§11.2), and the host graph maintains the binding index `var/cache/works.tsv`.

### 3.2 Canonical [OPML](http://opml.org/spec2.opml) lists (`notes/feeds.opml` & `notes/catalogs.opml`)

* `notes/feeds.opml` (RSS/Atom): nested `<outline text="Category">` folders map to `feed/<category>/<slug>/`, and top-level `<outline type="rss" xmlUrl="..." htmlUrl="..." />` items map to `feed/<slug>/`. Projected to `var/cache/feeds.tsv` (`<slug>⇥<category>⇥<title>⇥<xmlUrl>⇥<htmlUrl>`). Per-feed retention rides the `volvelle:` extension namespace (§5.2, `comms.md`): `volvelle:retention="read"` (default, keep items until marked read) or `volvelle:retention="latest" volvelle:keep="N"` (rolling window of the freshest N unreads, with the gateway pruning older records before sync, profile §2.1), alongside the `volvelle:media`/`volvelle:priority` attributes that govern image handling and delivery grade.
* `notes/catalogs.opml` (OPDS book catalogs): stores `<outline type="opds" text="Project Gutenberg" xmlUrl="https://m.gutenberg.org/ebooks.opds/" />` entries separately, so the background RSS poller never floods Maildirs with tens of thousands of catalog entries. Projected to `var/cache/catalogs.tsv` (`<slug>⇥<title>⇥<xmlUrl>`).
* BonBon site outlines (`toc.opml`, §3.3) are **never** written into `notes/`. They are server-owned navigation metadata, cached read-only under `var/cache/toc/<host_hash>.opml`.

### 3.3 BonBon-native Markdown web support

The reader treats [BonBon](https://github.com/scripting/BonBon/blob/main/docs/readme.md)-style Markdown sites as first-class citizens from the start. When a server publishes Markdown directly, the ingest pipeline bypasses HTML flattening entirely and stores the page losslessly. All BonBon interactions are **fetch-pipeline and link-resolution concerns**. `read.rom` itself only ever sees plain Markdown and the provenance ledger, so no Uxn-side HTTP/OPML parsers are added.

* **Content negotiation (fetch Stage 1, §9.3):** every `https://`/`http://` fetch sends `Accept: text/markdown, text/x-opml` alongside the browser-fingerprint headers. A response of `text/markdown; charset=utf-8` is stored verbatim into `read-later/new/` (skipping Readability), with provenance keys derived from BonBon front matter per §3.1. A response of `text/x-opml` is treated as a site outline and cached to `var/cache/toc/<host_hash>.opml`.
* **Alternate Markdown copies (all HTML fetches, §9.3):** every HTML response, whatever stage fetched it, is scanned for `<link rel="alternate" type="text/markdown" href="...">`. When present, the Markdown copy is fetched (the `href` resolved against the page URL) and stored verbatim, and the HTML-to-Markdown conversion (§8.2) never runs. The original HTML URL remains the `Source-URL`/`url.tsv` key, and the Markdown copy's URL becomes `Fetched-URL:`. Because `bon://` links normalize to their `https://` twin before fetching (below), HTML arrived at through either scheme follows this same rule.
* **`bon://` scheme (§5.8):** links of the form `bon://<host>/<path>` are normalized by replacing the scheme with `https://` before the canonical normalization and `<url_hash>` computation (§4), so a `bon://` link and its `https://` twin share one `url.tsv` row. On hosts that also run BonBon, a `bon://` link may alternatively be plumbed to the native app via the host open contract. The spool queue remains the fallback path.
* **`/.well-known/toc.opml` (document-level prev/next):** the first time any page from a host is fetched, Stage 1 requests `https://<host>/.well-known/toc.opml` once (the way a browser asks for `favicon.ico`) and caches it to `var/cache/toc/<host_hash>.opml`. *Include* nodes are resolved recursively at cache-fill time (bounded depth 4), so the flattened outline covers the whole domain. When the current page's URL (or its `Content-Location`, for folder URLs ending in `/`) appears in the outline, `[` / `]` navigate to the previous/next entry, and this also supplies a site TOC view for the Links drawer (`l`). The reader's own page-turn model (§5.3) is untouched: `[`/`]` move between *documents*, and `Space`/`b` still turn *pages*.
* **`/.well-known/bonbon.json`:** cached alongside the outline at `var/cache/site/<host_hash>.json`. `urlSearch` is offered as a search entry in the Links drawer (query appended as `?q=`, result page fetched like any article). `urlMirrorOf` registers a reverse prefix in `sys/url/prefixes.tsv`, so a link to the HTML site resolves to the cached Markdown mirror when present. `urlUpdateSocket` is out of scope for the mesh-first reader (live push assumes an always-on socket). Offline freshness is the existing fetch/refetch workflow (§5.6).
* **Markdown image extensions (§5.2):** the two BonBon layout conventions (a paragraph consisting of a single picture rendering as a centered image with its caption, and a picture at the head of a paragraph floating beside the text) are part of the supported subset. On the 1-bit `240×320` e-ink viewport the floating variant degrades to the standard `[IMG: alt]` placeholder flow followed by the paragraph text. On larger viewports the reader honors the float when the glyph-width layout allows it.

## 4. Unified URL Normalization & Resolution (`var/cache/url.tsv`)

### Canonical URL normalization

Both `read.rom` (in Uxntal) and all ingest workers normalize URLs identically before hashing:

* Lowercase scheme and host (for example `HTTPS://Example.COM/Path/` normalizes to `https://example.com/Path/`).
* Strip `#fragment` (retained separately in `read.rom` RAM for post-open heading jump).
* Strip known tracking query parameters (`utm_*`, `fbclid`, `gclid`, `mc_cid`, `mc_eid`).
* Remove trailing `/` unless path is `/`.
* Compute 64-bit FNV-1a hash formatted as 16 lowercase hex characters (`<url_hash>`).

The `<url_hash>` is the single canonical identity for an article everywhere it is stored. The gateway's content-addressed pool keys objects by it (`/sys/spool/content/web/<url_hash>/`, RRCP Content Sync profile §3.2), so every normalization rule above runs identically on both sides. A device-queued fetch of an already-pooled URL is a revision bump, never a second copy.

### Index file format (`var/cache/url.tsv`)

Sorted lexicographically by `<url_hash>`, so `read.rom` performs binary search via Varvara `File/seek` with O(log N) sector reads and zero heap table allocation:

```text
<16-hex-hash>⇥<prio>⇥<target_or_status>⏎
```

| Priority (`<prio>`) | Meaning | Example `<target_or_status>` |
|---|---|---|
| 1 | User Obsidian note | `notes/clippings/yanmar-cooling.md` |
| 2 | Saved read-later article | `read-later/cur/1732981200.M412.tdeck:2,S` |
| 3 | Cached RSS feed item | `feed/hackernews/new/1732990105.M881.tdeck` |
| 4 | Local archive / book / cache | `sys/book/the-odyssey/index.md` or `sys/zim/wikimed/A/Diesel_engine.md` |
| 8 | Outbound spool pending | `PENDING:19b4e02a77c1d804` |
| 9 | Dead / dismissed link | `TOMBSTONE:404+no-wayback` |

### Prefix rules (`sys/url/prefixes.tsv`)

Mounted ZIM archives register base URL prefixes so millions of encyclopedia articles resolve without bloating `url.tsv`:

```text
https://en.wikipedia.org/wiki/		sys/zim/wikipedia_en_mini/A/
https://www.ifixit.com/Guide/		sys/zim/ifixit_en/A/
```

## 5. Unified Paginated Reader Specification (`read.rom`)

The slug follows HIG §1.1 function naming (`read`, like `edit`, `notes`). Human title: "Reader".

### 5.1 Uxn memory map (64 KB)

| Address range | Size | Allocation |
|---|---|---|
| `0x0000-0x00ff` | 256 B | Zero-page variables (viewport dims, cursor state, active context mode, byte offsets) |
| `0x0100-0x2fff` | ~11.7 KB | `read.rom` code + `lib/ui/` + `lib/docview.tal` |
| `0x3000-0x37ff` | 2 KB | Page history ring buffer (512 × 32-bit page-start byte offsets) |
| `0x3800-0x3bff` | 1 KB | Document navigation stack (32 entries: path_hash + byte_offset) |
| `0x3c00-0x47ff` | 3 KB | Current-page link & image hitbox table (64 interactive targets per page) |
| `0x4800-0x4fff` | 2 KB | Current-page span overlay table (64 × [start_byte, end_byte]). Saved highlights & annotation spans (§5.7, §11.7) and search matches (§5.4) share one mechanism |
| `0x5000-0x5fff` | 4 KB | Glyph width table (Atkinson Hyperlegible width tables, `fonts.md`) + scratch I/O, including the 64 B search pattern buffer and the 1 KB regex node arena (the editor's shared vendored regex module, §5.4) |
| `0x6000-0xffff` | 40 KB | Sliding UTF-8 document stream window (4 KB lookbehind + 36 KB lookahead) |

### 5.2 Supported Markdown subset & visual cues

* **Provenance ledger elision (§3.1):** a document that begins with the RFC-822-style provenance block (`Key: value` lines terminated by the first blank line, no `---` fence) never renders it as body. The `Title:` value fills the transient header (§5.3), and the remaining fields surface only through the `i` overlay (§5.6). Body layout starts after the blank line. BonBon front matter (§3.3) shares this exact shape and elides identically, as do clipped notes that keep their front-matter block (§3.1).
* **Block elements:** ATX headings (`#`-`####`), paragraphs, bullet/numbered lists (`*`, `-`, `1.`), blockquotes (`>`), fenced code blocks (```` ``` ````), horizontal rules (`---`), and simple pipe tables (`| a | b |`, collapsed to stacked key-value blocks when viewport width is less than 50 columns).
* **Inline elements:** `**bold**`, `*italic*`, `` `code` ``, `[label](target)`, `![alt](target)`.
* **BonBon image layout extensions (§3.3):** a paragraph containing only `![alt](target)` renders as a centered image with `alt` as caption. `![alt](target)` at the head of a paragraph floats beside the text (degrading to placeholder-then-text on the 1-bit e-ink viewport).
* **Visual link cues:**
  * Solid underline: local relative link or external URL already cached (prio 1-4 in `url.tsv` or prefix match).
  * Dotted underline + `↗`: uncached external URL (`https://`, `gemini://`, or `opds-acq://`).
  * `✓` suffix: URL currently in PENDING state.
  * `✕` strikethrough: URL in TOMBSTONE state.
  * Bordered `[IMG: alt text]` box: on-demand image placeholder (`✓` if the `.pbm` is cached locally).
* All cues are glyph/two-tone legible (HIG §3), never color alone.

### 5.3 Dynamic byte-offset pagination & reflow

* **Viewport geometry:** on load or resize, `read.rom` reads `Screen/width` and `Screen/height` (never the requested values, `app.md` §3.2) and lays out inside the full-screen content region. The document title/provenance line renders as the transient inverted header (`ui-header`, `app.md` §5.3, toast position, never a persistent row). A document with no `Title:` ledger key (§3.1) headers with its path's basename (EPOC's unnamed-document convention, adapted: the file's own name is the honest title). The bottom row belongs to the menubar/softkey strip (HIG §7.8) carrying the page indicator `p. 3/14 · 21%` per `app.md` §4.4. When the current section is known (a heading in the lookbehind window or a previously scanned ToC), the indicator carries it, truncated to fit (`p. 3/14 · 21% · Cooling Loop`). Palm put the record name in every form title, and with HIG §2.2 forbidding persistent title bars the indicator row is where orientation lives. Text column width clamps to `min(Screen/width − 16px, 68 × avg_glyph_width)`, centered horizontally.
* **Forward layout:** starting at `page_start_byte`, `read.rom` streams UTF-8 tokens from the 40 KB sliding buffer, word-wraps against exact glyph width tables, records hitboxes (x, y, w, h, target_offset, target_len) for links/images, and stops when `cursor_y + line_height` exceeds the content bottom. The stopping byte offset becomes `next_page_byte`. A page flip redraws exactly the content region once (HIG §2.2 paginate-don't-scroll).
* **Backward navigation:** `b`/`PageUp` pops the previous `page_start_byte` from the ring buffer. If the buffer is empty (for example after jumping mid-file via an anchor or synced `.pos` offset), `read.rom` seeks backward 4 KB to the nearest paragraph break (`\n\n`) and lays out forward to align cleanly with the target offset.
* **Jump origins ride the ring:** every in-document jump (a fragment anchor (§5.8), a ToC entry (§5.4), a search hit (§5.4), a go-to-page seek (§5.4)) pushes the pre-jump `page_start_byte` onto the same ring, so `b`/`PageUp` immediately after any jump is the undo: it returns to the exact page the jump left. The document navigation stack (§5.1) stays reserved for cross-document origins (`Backspace` pops it).
* **Progress persistence** (`app.md` §7.4): on page turn (debounced by 2 s) or exit, `read.rom` writes `<byte_offset>⇥<total_bytes>⇥<mtime>` to `var/cache/pos/<doc_hash>.pos`. This is persist-on-mutation, so suspend/terminate at any point resumes at the same page.

### 5.4 Hardware & input mapping

Canonical keys per `app.md` §4.4 and HIG §5.1/§5.3. The volume rocker is synthesized by hosts as `Controller/key` `#0e`/`#0f` (PageUp/PageDown):

| Action | T-Deck Max | Android | Desktop / PWA |
|---|---|---|---|
| Next page | `Space`, `PageDown`, rocker/side buttons (`#0f`) | Rocker (`#0f`, host intercept), tap right 65% of screen | `Space`, `PageDown`, trackpad scroll (accumulates into page turns) |
| Previous page | `b`, `PageUp`, rocker/side buttons (`#0e`) | Rocker (`#0e`), tap left 35% of screen | `b`, `PageUp` |
| Focus next/prev link | `Tab` / `Shift+Tab`, `Down` / `Up` | Tap link directly, or `Tab` | `Tab` / `Shift+Tab`, `Down` / `Up` |
| Activate link / image | `Enter` | Tap link / placeholder | `Enter` or click |
| Link & action drawer | `l` (numbered 1-9 quick-select overlay) | `l` or softkey | `l` |
| Provenance & feed info | `i` (shows Canonical/Fetched URLs + [Subscribe]) | `i` | `i` |
| Highlight mode | `h` or Softkey 2 (`#f2`) | Long-press word, or Softkey 2 | `h` or `#f2` |
| Document back / quit | `Backspace` (pop doc history), `q` (return to index) | `q` / back gesture | `Backspace`, `q` |
| Toggle status strip | `Alt+Space` (HIG §5.2, never `Esc`) | `Alt+Space` | `Alt+Space` |
| Previous / next document | `[` / `]` (via `urlPrev`/`urlNext` or cached `toc.opml`, §3.3) | `[` / `]` | `[` / `]` |
| Back / dismiss (HIG §5.2) | `Esc`. Closes overlay, image, drawer, highlight mode | `Esc` | `Esc` |
| Search line | `/` | `/` (or on-screen keyboard) | `/`, `Ctrl+F` |
| Next / previous match | `n` / `N` | `n` / `N` | `n` / `N` |
| ToC drawer | `c` | `c` | `c` |
| Go to page | `g` | `g` | `g` |
| Daily note | `d` | `d` | `d` |
| Margin mode cycle (on / off / flyleaf, §11.8) | `m` | `m` | `m` |
| Annotations index | `a` | `a` | `a` |
| Command help overlay | `?` | `?` | `?` |

Printable keys other than `/`, `c`, `g`, and `?` type nothing in the reader (it is a read-only paginated view, and there is no filter to feed, `app.md` §4.4). `/` opens the search line, `c` the ToC drawer, `g` the page prompt, and `?` the command help overlay (HIG §5.3), an overlay rendering the active view's manifest table (tag `0xa0`, HIG §8.1): categories, verbs, and binding letters, the EPOC Help key's analog. Link activation without a pointing device: `Tab`/`Down` walk the page's hitbox table, and the focused target renders in video inversion (the emphasis budget's one focus mechanism, `design-rules.md` §2), and `Enter` activates it. The `l` drawer is the direct route, its entries numbered `1`-`9` so pressing the number jumps straight to that link. Every single-key command in the table above is also declared in the ROM's manifest table (tag `0xa0`, HIG §8.1) as a categorized entry, Palm's rule that a command must be visible in a menu, not merely reachable by a hidden key. The menubar renders the active view's category (HIG §7.8), and launcher/PWA introspection (HIG §8.1) lists the whole vocabulary without running the ROM. The `?` overlay renders that same table in-ROM.

**In-document search** (`/`, the editor's method from `edit`: the `/pattern` ex-line search over the vendored regex module, whose SPEC text lands with that slice): this is the one printable key the reader consumes. `/` summons the bottom prompt bar as a search line (the editor's ex-line pattern). `Enter` compiles the pattern with the same vendored regex module the editor links (`compile` then `rx-search`, line-oriented semantics, the recoverable-error patch included: an invalid pattern toasts the error in the prompt bar and keeps the line open, never halting the ROM). It then walks the document stream forward from the current page's first byte in ≤511-byte staging chunks through the IO buffer (the editor's line-walk pattern. A match is found within a chunk, and a pattern straddling a chunk boundary is found on the next walk, a documented limitation). The walk can span a whole large book, so it displays its progress in the prompt bar (`cooling · 34%`), and `Esc` aborts it mid-walk. The view stays put and the search line stays open. The first hit seeks the view to the match's page via the §5.3 layout machinery (backward navigation applies when the hit precedes the page) and places the span in the span overlay table rendered in inverted video, the same mechanism and rendering saved highlights use (§5.7), matching the editor's selection inversion. No hit toasts `Pattern not found` (the editor's wording), and the view stays put. `n` / `N` repeat forward/backward from the current match (backward resumes from the match start). The last pattern persists for the session, and a bare `Enter` on an empty search line reuses it (the editor's register semantics). Search matches are ephemeral. Only highlight mode (§5.7) persists spans, as annotation records (§11.6), and `Esc` clears the search line and the match spans.

**ToC drawer (`c`):** streams the document from byte 0 with the same ≤511-byte chunk walk as search, collecting only ATX heading lines (`#`-`####`). The drawer renders one page of up to 9 entries at a time (indentation by heading level, text truncated to drawer width, the heading containing the current `page_start_byte` rendered inverted), and `Space`/`b` page the drawer (re-streaming as they go, since the full heading list is never buffered). The initial scan can take a while on a large document. It shows `scanning NN%` in the drawer, and `Esc` aborts a mid-scan pass. On books, softkey 1's `sys/book/<slug>/index.md` route (§5.5) is the cheap path, with the `c` drawer remaining for single-file documents. Pressing `1`-`9` or `Enter` on the cursor jumps to that heading's byte offset. The origin pushes onto the page history ring (§5.3), so `b` returns to where the drawer was opened. `Esc` closes. The console front-end (§5.9) presents the same numbered list.

**Go to page (`g`):** opens the bottom prompt bar in page mode. The user enters an absolute page ordinal (`N`, 1-based from the document start) or a percentage (`N%`, matching the `p. 3/14 · 21%` indicator, §5.3), and `Enter` seeks there. A percentage seeks the byte offset directly (the target lands within 1% of `total_bytes`), while an ordinal lays out forward from byte 0 counting pages until the Nth page-start, the same machinery progress persistence uses, so `pN` argv (§10) and `g` produce identical positions. An ordinal walk over a large book shows `counting page NN…` in the prompt bar, and `Esc` aborts it back to the current page. Percentage targets seek the byte offset directly and never walk. The origin pushes onto the page history ring (§5.3), and `Esc` cancels.

**Daily note (`d`):** opens today's journal entry, the `pim.md` §2 daily-note convention `notes/journal/YYYY-MM-DD.md`, with the date read from the Varvara `Datetime` device (host-local). The key writes the standard capture plumb (pim.md §2): `to: edit` with `path: notes/journal/<today>.md`, `cursor: end`, `return: read`. A day with no note yet opens an empty editor buffer (created on first save), an existing one opens at its append position, and the editor's exit plumb restores the reader at its persisted position (§5.3).

### 5.5 Contextual 3-softkey bar (`#f1` / `#f2` / `#f3`)

`read.rom` infers its context mode from the opened path prefix (overridable via the `mode:` key of an open request, `app.md` §7.6). Softkeys 1-3 arrive as `Controller/key` `#f1`-`#f3` (HIG §5.2) and dispatch positionally through `lib/menubar.tal`:

| Context (path prefix) | Softkey 1 | Softkey 2 | Softkey 3 |
|---|---|---|---|
| [Obsidian](https://obsidian.md/) (`notes/`) | Edit. Plumbs `to: edit` with `path:` + `line:` + `return: read` | Highlight. Enters selection mode | Links. Opens the numbered link & info drawer |
| Read-later (`read-later/`) | Mark Read. Renames `new/` to `cur/…:2,S` and returns to `read-later` | Highlight. Enters selection mode (§5.7) | Star. Toggles the `:2,FS` GC exemption |
| RSS (`feed/`) | Mark Read. Renames `new/` to `cur/…:2,S` and advances/returns | Save. Copies to `read-later/new/` | Links. Opens the numbered link & info drawer |
| Books & ZIM (`sys/book/`, `sys/zim/`) | TOC. Opens book/archive index | Highlight. Enters selection mode (§5.7, `section:` page label) | Clip. Saves the current chapter/article to `notes/clippings/` |
| OPDS catalog (`sys/opds/`) | Search. Prompts query and opens `sys/opds/<slug>/search?q=…` | Shelves. Jumps to catalog root `index.md` | Links. Opens the numbered link drawer |
| NomadNet (`sys/nomad/`) | Refresh. Bypasses cache and re-fetches over RNS | Highlight. Enters selection mode (§5.7) | Clip. Saves the Micron page to `notes/clippings/` |
| Highlight mode (modal) | Save. Writes the pure highlight record (§5.7) and returns to reading | Menu. Opens the Snarf / Plumb / Annotate selection menu (§11.8) | Cancel. Exits highlight mode |
| Generic file (no collection prefix, argv/pager sessions, §5.9) | Links. Opens the numbered link & info drawer | Info. Opens the provenance overlay (§5.6) | Quit. Exits to the launcher |

### 5.6 Provenance info & feed/catalog discovery (`i` key)

Pressing `i` (or selecting Info from the Links drawer) opens a modal provenance overlay displaying all header fields (Source-URL, Canonical-URL, Fetched-URL, Archive-Date, Fetched-By, Fetched-At, Content-SHA256) alongside context-sensitive actions:

* If `Feed-URL:` is present and not in `var/cache/feeds.tsv`: **[Subscribe RSS]** appends `<outline type="rss" .../>` to `notes/feeds.opml` and updates `var/cache/feeds.tsv`.
* If `OPDS-URL:` is present and not in `var/cache/catalogs.tsv`: **[Add Book Catalog]** appends `<outline type="opds" .../>` to `notes/catalogs.opml` and updates `var/cache/catalogs.tsv`.
* **[Re-fetch Live]:** enqueues a fresh fetch job overriding the cached or Wayback snapshot.

### 5.7 Highlight & annotation capture workflow

* Entering highlight mode (`h` or Softkey 2) highlights the first word on the current page in inverted video ([start_byte, end_byte]), the same span overlay table and inverted-video rendering that in-document search matches use (§5.4, the editor's selection inversion).
* `Left`/`Right` adjusts end_byte by word. `Shift+Left`/`Shift+Right` adjusts start_byte. `Up`/`Down` expands by line.
* Activating **Save** (Softkey 1 or `Enter`) writes a pure `kind: highlight` record (§11.4) to `sys/annotations/<path>.rec` (anchor, prefix/suffix, offset, doc_hash, and deterministic id captured per §11.3) and returns to reading.
* Activating **Menu** (Softkey 2) opens the unified selection menu (§11.8). Snarf copies the normalized selection to `.snarf` (`app.md` §4.3). Plumb sends the raw selection to `sys/plumb` (HIG §5.3). Annotate opens the annotation composer (a glyph selector across the §11.5 kinds plus an inline body field), whose edit action escalates to `edit.rom` with return navigation (§11.8).
* Persisted spans render through the records' own `offset:`/`doc_hash:` fields. The record is the span cache (§11.6). Search matches stay ephemeral (§5.4), and `Esc` still clears selection mode without saving.

### 5.8 Link & image resolution state machine

When the user activates `[label](target)` or `![alt](target)`:

* **Fragment-only (`#section`):** push current byte_offset onto the page history ring. Scan forward in the current file for the matching heading slug, and jump to the offset.
* **Relative path (`folder/note.md` or `../other.md#sec`):**
  * Decode `%XX` hex escapes, and resolve relative to `dirname(current_path)`.
  * Check `File/stat`:
    * Exists (size > 0): push (current_path, byte_offset) onto the document stack, open the resolved path, and jump to `#sec` if present.
    * Missing (size = 0) and under `notes/`: plumb `to: edit` with `path: <resolved>` to create the note.
* **NomadNet URL (`nomad://<dest>/page/...` or `<32-hex>:/page/...`):** map directly to `sys/nomad/<dest>/page/<path>.md` (stripping `.mu` or appending `.md`) and open via the streaming adapter.
* **BonBon URL (`bon://<host>/<path>`):** normalize the scheme to `https://` (§3.3) and fall through to the external-URL path below. If the host's `bonbon.json` (`var/cache/site/<host_hash>.json`) is present, prefer its `urlMirrorOf` mapping when the page is already mirrored locally.
* **OPDS acquisition link (`opds-acq://<url>`):** normalize and compute `<url_hash>`. If already in `url.tsv` (prio 4), open `sys/book/<slug>/index.md`. Otherwise show the confirmation `Download EPUB to books/? [Esc] Cancel [B] Queue Book`. A `books/` download is permanent Class A storage, one of the few prompts that survives HIG §7.3's zero-modal rule. The safe action is the single-key default, and `B` writes a fetch job (§9.1) with `kind: book`.
* **External URL (`https://`, `http://`, `gemini://`):**
  * Normalize the URL and compute `<url_hash>`.
  * Binary-search `var/cache/url.tsv`:
    * prio 1-4: open `<target_path>` directly (seek `#fragment`).
    * prio 8 (PENDING): toast `Already queued for fetch`.
    * prio 9 (TOMBSTONE:`<reason>`): prompt `Dead link (<reason>). [Enter] Dismiss [R] Retry anyway`. The safe action is the single-key default (HIG §7.3), and `R` re-enqueues the fetch (§9.1).
  * If not in `url.tsv`, check `sys/url/prefixes.tsv` (for example mounted ZIM). If matched and `File/stat` succeeds, open the virtual `.md` path.
  * Otherwise queue immediately. Queueing is reversible, so per HIG §7.3 it never asks: write a fetch job (§9.1), insert `<url_hash>⇥8⇥PENDING:<url_hash>` into `url.tsv`, and toast `Queued via spool`. The view stays on the current page, with reading state untouched (§5.10). While the toast is visible, `Esc` cancels: the spool job is deleted and the PENDING row removed. After the toast expires, cancellation lives in `read-later.rom`'s Softkey 3 on `[Queued]` rows (§6). With no spooler present (`spool/ctl` absent), the job still queues locally and the toast reads `[ QUEUED: NO SPOOLER ]` (`app.md` §7.5, `utility.md` §7.6).
* **Image placeholder (`![alt](target)`):**
  * Compute `<img_hash>` from the resolved local path or normalized URL.
  * Check `var/cache/img/<img_hash>.pbm` (or `sys/zim/.../I/...`, `sys/book/...`):
    * Present locally: full-screen 1-bit image overlay (fit-to-viewport). `Esc`, `Space`, or `q` dismisses back to the exact reading page.
    * Remote HTTP/Gemini image, uncached: queue a fetch job with `kind: image` immediately and toast `Queued via spool`. `Esc` cancels while the toast is visible, as above, and the `[IMG: alt]` placeholder keeps rendering meanwhile.

### 5.9 Terminal Console front-end (`$PAGER` / `less` replacement)

`read.rom` ships one binary with two presentation front-ends over one shared core (the pagination engine, link/hitbox tables, provenance ledger, and deep-link contracts, `app.md` §7.8, where the `edit` repository specification §9 is the reference pattern). The `Screen` front-end (§5.1-§5.8) is primary. The `Console` front-end presents the same core as an ANSI/VT100 text UI for hosts that provide no `Screen` device (`uxncli` over SSH, serial consoles, and, crucially, the ordinary Unix pager role). Because the reader is a read-only paginated view, its console front-end is precisely a `$PAGER`, able to stand in for `less` in `git log`, `man`, and shell pipelines on the desktop hosts.

* **Mode detection:** on reset, before any vector registration, the ROM reads `Screen/width`. `0x0000` selects the Console front-end. Only the `Console` vector is registered, and the `Screen`, `Controller`, and `Mouse` devices are never written (the `edit` §9.1 pattern).
* **Terminal setup & sizing:** alternate screen, hidden cursor, SGR mouse tracking, and the `ESC[6n` size probe (default 80×24), with `Ctrl+L` re-probing. Layout mirrors the `Screen` front-end at cell granularity with the probed `con/cols`/`con/rows` in place of `Screen/width`/`Screen/height` (§5.3): the transient inverted header row, the wrapped body viewport, and the bottom `p. 3/14 · 21%` indicator row. Raw-mode input is a host-wrapper concern, non-normative (`edit` §9.2).
* **Rendering:** the supported Markdown subset (§5.2) renders as plain text, and visual cues map to SGR styling (headings bold (`ESC[1m`), links underlined, code spans faint (`ESC[2m`), highlight spans reverse video (`ESC[7m`), and `↗`/`✓`/`✕` cues emitted as glyphs), satisfying the two-tone discipline (HIG §3) literally. `[IMG: alt]` placeholders render as bordered text boxes. A cached `.pbm` never renders in console mode (the terminal has no pixel surface), so the placeholder carries only the `✓` presence cue.
* **Input:** the console decoder (`edit` §9.3) emits the same Controller-shaped events, so the §5.4 key model is shared unchanged: `Space`/`b`, `Tab` link focus, `Enter` activation, `l`, `i`, `h`, `[`/`]`, `Esc`, `q`/`Backspace`, `/` search, `c` ToC drawer, `g` page prompt, `?` help overlay, `d` daily note, `m` margin mode cycle, and `a` annotations index (`n`/`N` repeats, the search line renders on the bottom prompt row, and match spans ride the same §5.4 overlay mechanism, printed reverse-video `ESC[7m` like saved highlights). The rocker and tap targets have no console equivalent, and their actions stay keyboard-reachable.
* **Pager contract:** invoked as `uxncli read.rom <path> [+N|pN]` (§10), the reader behaves like `less`: `q` exits, and the page keys page. Exit carries the `System/state` byte as the process exit code (`launcher.md` §2.7): `#80` (status 0) after a normal `q`, and `#01` (status 1) when the document failed to load, making it composable in scripts. Piped stdin follows the `$VISUAL` pattern: hosts materialize the stream into a temp file and pass its path as host data. Temporary-file sessions skip progress persistence. Paths under `/tmp/`, `/var/tmp/`, or `/dev/shm/` never write `var/cache/pos/` (§5.3), so paging `git log` output leaves no reading-progress residue.
* **Context degradation:** without a host graph there is no plumb daemon. Transitions that would launch another ROM (§5.8 link resolution, §5.5 softkeys) degrade per `app.md` §7.5: Edit/Clip/Save render as a one-line toast (`EDIT: NO HOST`) instead of failing silently. Links that resolve inside the working root (cached URLs, relative notes, ZIM/article pages) remain fully functional, since they are `File`-device operations.

### 5.10 Deferred fetch UX: spool-and-stay, completion hint

Plumbing a resource to read (an in-page link, an index-ROM selection, the editor's `gf` (§7), an OS share, a notification action) meets one of three cases, and only the first changes the view:

* **Local hit: open right away.** The target resolves in `url.tsv` (prio 1-4), a prefix mount (`sys/url/prefixes.tsv`), or the working directory. The reader opens it immediately at the requested cursor/anchor, wherever the request came from. Local availability is always checked before anything queues.
* **Already queued: confirm in place.** The `<url_hash>` is prio 8 (PENDING): toast `Already queued for fetch` (§5.8) and change nothing else.
* **Miss: queue and stay put.** Fetch-and-convert latency spans seconds (fast direct fetch, §9.3 Stage 1) to days (custody across mesh bearers, `NEEDS_BROWSER` escalation waiting for a browser-equipped host, §9.2). An open request for a non-local target must therefore never strand the user mid-transition. The reader enqueues automatically (§5.8: queueing is reversible, so it never prompts, and an accidental in-reader activation cancels through the toast window) and then keeps the user exactly where they were:
  * *In-reader activation, or a wake-delivered open request (`app.md` §7.6) with a document open:* toast `Queued via spool` and stop. The current page, page-history ring, highlight mode, and reading position are untouched. The queued document is reached later through the completion hint below or the collection index.
  * *Cold-boot request (no document open):* the reader enqueues, then immediately plumbs back `to: <return>` carrying the ROM-declared `queued:` key (§10). It never renders an empty document view. Without a `return:` key it plumbs `to: launcher`. The receiving ROM renders the standard `[ QUEUED VIA SPOOL ]` toast and continues in its own restored state, and handlers that do not know the key ignore it (`app.md` §7.6).
  * With no spooler the job still queues locally and the toast reads `[ QUEUED: NO SPOOLER ]` (§5.8). A console session (§5.9) renders the same notices as one-line status text.
* **Completion: prompt, never interrupt.** When a queued job resolves (seconds or days later), the content lands through the ordinary content-sync path (`read-later/new/`, `books/`, `var/cache/`, §9.5) and the `url.tsv` PENDING row flips to its real target. The host graph then writes exactly one notification record (`notify/`, `notifications.md` §2) per resolved device-enqueued job: `level: info` with `action: to=read path=<target>` on `DONE`, and `level: warn` carrying the reason on `TOMBSTONE`. Gateway-proactive arrivals (feed polls, weather, pool revisions) never produce one. They surface as ordinary unread counts, per the notifications contract's silent-success rule. The notification is the offer, wherever the user is:
  * *Reader in foreground:* an `info`-level arrival renders as a **passive hint in the indicator row** (§5.3): `1 fetched · enter opens`, Palm Attention Manager style. It never claims the prompt bar or interrupts a page turn. Pressing `Enter` while the hint is up opens the newest fetched document. The current position pushes onto the document stack so `Backspace` returns, images open their overlay, and books their `index.md`. `Esc` or the next page turn dismisses the hint, and the item simply waits unread in its collection. Multiple arrivals count up (`3 fetched · enter opens`) and are consumed oldest-first. `warn`-level outcomes (tombstones) are the one exception. They claim the bottom prompt bar (`Fetch failed: <reason>. [Enter] Dismiss`), since a failed fetch is a genuine attention event (HIG §7.3).
  * *Reader not foreground:* the notification itself is the offer (launcher badge row, status-strip count, lock bulletin, `notifications.md` §3). Activating it executes the `action` deep link, and the reader opens the document.
  * *Device off during resolution:* the record syncs with its content-sync batch like any `notify/` file, so the prompt is waiting at next boot.
  * Opening the fetched path by any route consumes matching completion notifications silently (matched on `path:`), so answering one offer never leaves a stale twin behind. Dismissal consumes a tombstone record.

The queue and its resolution are one state seen from three surfaces: a `read-later.rom` `[Queued]` badge row (§6), a PENDING `✓` link cue (§5.2), and the completion hint above.

## 6. Collection Index ROMs (~3-6 KB each)

All four index ROMs reuse `lib/ui/` and open `read.rom` via the deep-link contract (`app.md` §7.6, `launcher.md` §2.8): a plumb message `to: read` with `path:`, `cursor:`/`anchor:`, `mode:`, and the ROM-declared `return:` key carrying the index slug (so `q` comes back).

* **`notes.rom`** (`notes/`): lists recent and starred Markdown notes with instant type-to-filter path/title matching. Softkey 1 New prompts for a filename and plumbs `to: edit` with `path: notes/<name>.md`.
* **`read-later.rom`** (`read-later/` + PENDING jobs): displays NEEDS_BROWSER / PENDING items at top with `[Browser]` / `[Queued]` badges, followed by unread `new/` items showing title, domain, and estimated reading time (size / 1200 min). Softkey 1 Read opens in `read.rom`. Softkey 2 Archive renames `new/` to `cur/…:2,S` on unread items, and on already-read items the same key becomes **Mark Unread** (`cur/…:2,S` to `new/`). Every record transition has its reverse, Palm's forgiveness rule. Softkey 3 Tombstone cancels a pending job or archives an item.
* **`feeds.rom`** (`feed/` + `var/cache/feeds.tsv`): two-pane or toggleable feed-list / unified unread stream (`Feed · Title`). Softkey 1 Read opens in `read.rom`. Softkey 2 Save copies the item to `read-later/new/`. Softkey 3 Sweep marks all items in the selected feed `:2,S` behind the HIG §7.3 bulk-operation confirmation, with `Esc` as the safe default. `a` appends a new `<outline type="rss">` entry to `notes/feeds.opml`.
* **`books.rom`** (`books/`, `zim/`, `var/cache/catalogs.tsv`):
  * Shelf view: lists local EPUB books with percentage progress from `var/cache/pos/` alongside mounted Kiwix ZIM archives.
    * **Continue-reading slot (`sys/context/focus` present):** the first shelf row is the *now reading* slot: the in-progress book ranked top for the current time bucket (the commute novel on the morning watch, the engine manual in the evening, `context.md` §2), with other in-progress books directly below. Without context the slot keeps the last-value rule: the most recently read book. `var/cache/pos/` stays the authoritative progress record. Context reorders presentation only, never pagination or byte offsets (§5.3).
  * ZIM search (Softkey 2 Search): prompts for a query and plumbs `to: read` with `path: sys/zim/<archive>/search?q=<term>`.
  * OPDS catalogs (Softkey 3 Catalogs): lists configured catalogs from `var/cache/catalogs.tsv` (for example Project Gutenberg and Standard Ebooks). Selecting a catalog prompts for a search query (or opens its root shelves `index.md`) and plumbs `to: read` with `path: sys/opds/<slug>/search?q=<term>`.

## 7. Editor Link Integration (`edit.rom`)

`edit.rom` remains a minimal modal text editor with zero HTML, ZIM, or network parsers, reusing the same flat index tables for fast hypertext authoring (its full editing model is specified separately):

* **Link autocomplete (`Ctrl-K` or typing `[[`):** opens a 6-line prefix-filter popup reading `notes/` listings, `var/cache/url.tsv`, `sys/book/*/index.md`, and `sys/zim/*/search?q=...`:
  * Default `/` `@`: searches `notes/` (Obsidian vault) and recent `read-later/` titles.
  * `z:<query>`: queries ZIM title indexes and inserts the portable canonical URL (`[Diesel Engine](https://en.wikipedia.org/wiki/Diesel_engine)`) via `sys/url/prefixes.tsv` reverse lookup.
  * `b:<query>`: searches `sys/book/*/index.md` chapter headings and inserts `[Chapter Title](sys/book/<slug>/chNN.md)`.
* **Follow link under cursor (`Ctrl-Enter` or `gf`):** saves the active buffer. If `[label](target)` points to an uncreated note under `notes/`, it opens/creates it directly in `edit.rom`. Otherwise it plumbs `to: read` with `path: <target>` and `return: edit` (the reader's `q` then comes back to the editor, whose own state restores the exact cursor).
* **Queue uncached URL (Softkey 3 Queue URL):** writes a fetch job (§9.1) directly to `spool/out/fetch/`, with no plumb round-trip and no leaving the editor.

## 8. Streaming Format Adapters & Index Reuse

All virtual filesystems under `sys/` stream converted UTF-8 Markdown on demand using bounded buffers (≤ 128 KB PSRAM on ESP32-S3) so Uxn never holds raw containers or HTML DOMs:

| Mount point | Source format | Streaming implementation |
|---|---|---|
| `sys/book/<slug>/...` | EPUB (`.epub`) | Seeks the ZIP central directory (EOCD), parses OPF spine order, inflates the requested `.xhtml` entry via miniz (32 KB sliding window) into a SAX HTML-to-Markdown emitter. Exposes `index.md` (TOC) and `chNN.md` with `[Prev]`/`[Next]` footer links. |
| `sys/opds/<slug>/...` | OPDS 1.2 (Atom) & 2.0 (JSON) | Translates OPDS navigation feeds, OpenSearch/templated search results (`search?q=<term>`), and publication entries into paginated Markdown pages (15 entries per page with `[Next Page]` links) and `opds-acq://` links. On T-Deck Max offline, searches local GUTINDEX / ZIM fallbacks if installed, or queues a `kind: catalog-search` spool job. |
| `sys/zim/<archive>/...` | Kiwix ZIM (`.zim`) | Reuses Kiwix's built-in ZIM indexes directly without external index duplication (§8.1). Decompresses a single Zstd/XZ cluster as a stream (libzstd), extracts the blob slice [blob_start, blob_end], and converts HTML to Markdown, rewriting internal `<a href>` links to relative `.md` paths. |
| `sys/doc/<path>.md` | PDF & hard-wrapped text | Per page, per §8.3: pages passing the text-quality gate stream FlateDecode text operators (Tj/TJ) into Markdown paragraphs under `--- *Page N* ---` anchors. Pages failing the gate fall back to rasterized 1-bit figures. On T-Deck Max, fallback pages emit `[IMG: Page N]` placeholders and queue a `spool/out/doc-convert/<seq>.msg` job. Big hosts run PyMuPDF (+ OCR) into `var/cache/doc/<hash>.md`. |
| `sys/nomad/<dest>/page/...` | NomadNet Micron (`.mu`) | Executed directly on-device over Reticulum: checks `var/cache/nomad/<dest>/` TTL. If stale/missing and an RNS path exists, it opens an RNS Link, invokes `link.identify(factotum_id)` when permitted by Factotum's per-node policy, requests the `.mu` page, and streams Micron-to-Markdown (`>H1`, `!bold`!, `[label`target`). Static `[Input: field]` placeholders render for form fields. It falls back to the spool only if the destination is unreachable. |

*Experiment (proposals.md P25, non-normative): reading EPUB as EPUB, in-ROM.* The storage half is already settled. `books/` keeps `.epub` (and ZIM archives stay `.zim`) as ecosystem-native, read-only containers that travel as-is to non-Volvelle readers (Calibre, KOReader, Kiwix) and outlive the platform. The consumption half is the experiment: a vendored pure-Uxntal EPUB library (upstream feasibility: [nxu's `epub.tal`](https://git.phial.org/d6/nxu/src/branch/main/epub.tal), MIT per the author's written confirmation. The [whole nxu library set](https://git.phial.org/d6/nxu) is acceptable to vendor, and the upstream license file is pending publication) parsing XHTML in-ROM and feeding this ROM's Markdown emitter, with the ZIP/DEFLATE container layer as the piece to build. The host adapters in this table remain the normative path until P25's graduation criteria pass.

### 8.1 Dual-tier Kiwix ZIM index reuse

Every `.zim` archive embeds uncompressed native indexes that `sys/zim/` queries in-place according to host capability:

* **Zero-RAM binary pointer search (T-Deck Max & direct mounts):**
  * Path resolution: uses the ZIM header's 64-bit `pathPtrPos` offset to binary-search the sorted array of 8-byte directory entry pointers via `fseek` in O(log N) reads (~20 seeks for all of Wikipedia) with zero heap index allocation, following ZIM redirect entries (mimetype `0xffff`) automatically.
  * Title prefix search (`search?q=<prefix>`): binary-searches the sorted 4-byte entry index table at `X/listing/titleOrdered/v0` (falling back to the header `titlePtrPos` on older ZIMs) to return matching article titles and paths instantaneously.
* **Embedded Xapian full-text upgrade (boat Linux node, macOS, Android):** when `sys/zim/` runs on a big host (or is mounted by the T-Deck Max over Reticulum from the boat node), `search?q=<terms>` opens the archive's embedded `X/fulltext/xapian` and `X/title/xapian` blobs in-place via libzim, returning ranked full-text results as standard `[Title](path.md)` links to `read.rom`.

### 8.2 HTML-to-Markdown & alt-text normalization rules

* Strip `<script>`, `<style>`, `<nav>`, `<aside>`, cookie/paywall modals, and tracking pixels (width ≤ 2 or height ≤ 2).
* Synthesize `![alt](src)` labels using the fallback order: `img[alt]`, then parent `<figcaption>`, then `img[title]`/`aria-label`, then the cleaned filename stem (dropping generic `img_001` / UUID strings).
* Render images on demand via `var/cache/img/<hash>.pbm`: converts source PNG/JPEG/WebP into an Atkinson-dithered 1-bit **Netpbm `P4` bitmap** (`240×320` max for T-Deck Max, viewport-matched for desktop/phone).
* **Cached raster format (normative):** Netpbm `P4`. The header (`P4`, `width height`) is followed by row-packed bitmap with each row padded to a byte boundary. The self-describing header carries the intrinsic dimensions `read.rom` needs to size `[IMG]` boxes and fit-to-viewport overlays before drawing anything. Hosts blit the file directly (HIG §7.7, the same path as `widget.pbm`), and `read.rom` rasterizes it row by row with no sprite-format conversion (a once-per-page-flip pass over `240×320` is trivial). The [chr format](https://wiki.xxiivv.com/site/chr_format.html) family stays reserved for what needs it: `2bpp` transparency and blending in sprites and app icons (metadata `0x83`), and headerless `.icn` tile streams for static assets compiled into ROMs (`app.md` §8), not for cached content images, which must remain individually inspectable, dimension-carrying files. (The netpbm family leaves room for grayscale panels via `P5` should a future panel warrant it. Until then `P4` is the only cached form.)

### 8.3 PDF page strategy: the text-quality gate

A PDF is processed **page by page**, identically for on-device streaming and host-side conversion, and each page independently passes a text-quality gate deciding between extracted text and a rasterized image. The gate tests whether extraction is *broken*, never whether the page is *short*: a chapter opener with three real words is a text page.

A page **fails** the gate when any of:

* it has no text operators at all (a scanned or image-only page).
* a significant fraction of extracted glyphs (≥ 10%) are unresolved CID/`.notdef` replacements, or the extracted "words" are mostly non-word symbols (broken encoding, reversed glyph maps).
* extracted prose is under a small floor (≈ 40 words) **and** image/drawing operators cover most of the page (a scanned figure with a caption).

Otherwise the page **passes**:

* **Text page (default):** prose streams to Markdown under the existing `--- *Page N* ---` anchors (§8 table), so byte-offset pagination and `.pos` progress anchors (§5.3) stay exact across both representations.
* **Figure page:** the page is rasterized at e-ink-appropriate DPI and pushed through the standard image pipeline (§8.2): Atkinson-dithered 1-bit Netpbm `P4` under `var/cache/doc/<hash>/pNNN.pbm`, referenced as a BonBon image block `![Page N](…)`. On big hosts PyMuPDF rasterizes and OCR runs *first*. High-confidence OCR text joins the `.md` stream and the raster is dropped unless figures remain. On T-Deck Max (no on-device PDF rasterizer) the page emits a bordered `[IMG: Page N, needs host raster]` placeholder (§5.2) and queues a `doc-convert` spool job for that page range. The placeholder is replaced when custody resolves (§9.2).
* **Mixed pages** keep both: extracted text plus figure rasters for image operators above an area threshold. Header/footer furniture and decorative rules are dropped by the same delete-and-test data-ink test `design-rules.md` §3 prescribes for screens.

## 9. RRCP Spool & Multi-Stage Fetch Pipeline

### 9.1 Spool job schema (`spool/out/fetch/<seq>.msg`)

Fetch jobs are **requests, not fetches**: the ROM never opens a connection. It enqueues a job describing *what* to retrieve, and the content gateway (the user's shore node, boat Pi, or the local host-side daemon) fulfills it asynchronously through the RRCP Content Sync profile's `content-fetch` verb ([`profiles/content-sync.md`](https://github.com/bergie/rrcp) §4.3). The result syncs back through ordinary `content-sync` delivery like every other gateway-fetched article. The exception is the reactive, not the rule: scheduled feed polls, weather, and hazard fetches all run proactively gateway-side.

Jobs follow the standard spool message format (`utility.md` §7.6, `components.md` §4): eight-digit sequence filename, `key: value` headers, blank line, flat body, final `--end--`, under 2048 bytes:

```text
schema: reader/fetch
id: 19b4e02a77c1d804

url: https://example.com/deep/article
kind: article
state: NEW
created_at: 2026-11-30T09:10:00Z
from_doc: notes/projects/volvelle.md
from_date: 2026-11-28
origin_node: tdeck-max
--end--
```

Supported `kind` values: `article` (HTML/PDF/Gemini into `read-later/new/`), `book` (EPUB/PDF into `books/<slug>.epub`), `image` (PNG/JPEG/WebP into `var/cache/img/<hash>.pbm`), and `catalog-search` (OPDS query into `var/cache/opds/<hash>.md`). Custody, grading, and TTL are RRCP envelope concerns (`components.md` §6 `rrcp/Enqueue`), not job-file keys. Host graphs consume and produce these jobs through `mailbox/Watch` / `mailbox/Publish`.

### 9.2 RRCP custody lifecycle

* **Origin enqueue (`state: NEW`):** T-Deck Max writes the fetch job and hands the bundle to the RRCP stack.
* **Relay / boat node acceptance (`CUSTODY_ACCEPTED`):** when the boat Linux node (or relay) verifies the bundle over Reticulum, it emits RRCP CUSTODY_ACCEPTED. The T-Deck Max clears its active radio retransmission queue while keeping `PENDING:<url_hash>` in `url.tsv`.
* **Escalation (`state: NEEDS_BROWSER`):** if the boat node's automated worker hits a bot challenge or paywall, it updates `state: NEEDS_BROWSER` and holds custody until a browser-equipped host (MacBook Air or Galaxy-class phone running the reticulum-js WebExtension) accepts custody of the NEEDS_BROWSER job, over any bearer, including a sneakernet stick from the T-Deck's media slot to a broadband laptop (`utility.md` §7.6).
* **Terminal resolution (`DONE` or `TOMBSTONE`):** custody is released only when the resolved Maildir Markdown bundle, `books/` file, or signed tombstone bundle is accepted back toward `origin_node`. Resolution of a device-enqueued job also emits the one-time completion notification of §5.10 (host-written `notify/` record, `info` on `DONE`, and `warn` with the reason on `TOMBSTONE`). Gateway-proactive arrivals never do. If TTL expires before resolution, RRCP TTL_EXPIRED transitions `PENDING:<url_hash>` to `TOMBSTONE:ttl-expired`.

### 9.3 Escalating web-to-md fetch pipeline

The fetch pipeline is **gateway-side**: only internet-connected hosts (shore node, boat Pi, desktop/phone running the WebExtension) execute these stages, and a device never does. Workers draining `fetch` jobs (scheduled feed polls, `content-fetch` requests, and refetches alike) execute four stages in order, and every fetch is **conditional first**: stored `ETag`/`Last-Modified` values (Content Sync profile §3.2) are replayed before any request goes out. An upstream `304 Not Modified` re-verifies the pooled article without transferring a byte.

* **Stage 1: fast direct / fingerprint-matched fetch:**
  * `gemini://` URLs: direct TLS request on port 1965, converting `20 text/gemini` responses with Gemtext-to-Markdown.
  * `https://` / `http://` URLs: curl_cffi / curl-impersonate (matching current browser TLS JA4 + HTTP/2 settings), sending `Accept: text/markdown, text/x-opml` for BonBon content negotiation (§3.3). `text/markdown` is stored losslessly (front matter becomes the provenance ledger), `text/x-opml` is cached as a site outline, and a folder URL ending in `/` honors the `Content-Location` header when matching itself against `toc.opml`. An HTML response is scanned for an alternate Markdown copy (§3.3): `<link rel="alternate" type="text/markdown" href="...">`. When present, the `href` is resolved against the requested URL and the Markdown copy is fetched and stored verbatim, and the §8.2 conversion never runs. Otherwise dispatch by `kind` and Content-Type (`application/epub+zip` goes to `books/`, `application/pdf` to PDF-to-Markdown, and `image/*` to the `.pbm` ditherer).
  * On first contact with a host, opportunistically requests `/.well-known/toc.opml` and `/.well-known/bonbon.json` and caches them (§3.3).
  * Direct-fetch results pass the quality gate of §9.3.1 before storage. A gated response escalates to `state: NEEDS_BROWSER` (§9.2) instead of ever being written to `read-later/new/`.
* **Stage 2: browser WebExtension (reticulum-js):**
  * Runs in Firefox/Chrome on macOS and Firefox on Android, connected via WebSocket to the local Reticulum/RRCP node.
  * Background worker: opens NEEDS_BROWSER (or local NEW) URLs in a dedicated background tab, waits for `status === 'complete'` + 2.5 s JS/Anubis settle window, extracts `<head>` feed/OPDS discovery links **and the alternate Markdown copy (the §3.3 all-HTML rule: when `<link rel="alternate" type="text/markdown">` is present, the Markdown copy is fetched and Readability never runs)**, and runs [Readability](https://github.com/mozilla/readability) + DOM capture using the user's real browser session and cookies. If still gated by login/CAPTCHA, it pins the tab and increments the extension's Pending Saves badge for manual 1-click capture or tombstone.
  * Manual toolbar capture: clicking the extension icon on any open tab captures the live DOM immediately and injects it into `spool/in/fetch/`.
* **Stage 3: Wayback CDX API fallback:** triggered automatically on 404, 410, DNS/connection failure, or soft-404 redirect: `GET https://web.archive.org/cdx/search/cdx?url=<encoded_url>&output=json&filter=statuscode:200&fl=timestamp,original&limit=1&closest=<from_date>&sort=closest`. The stage fetches raw unrewritten HTML via `https://web.archive.org/web/{timestamp}id_/{original}` (60 s timeout). It scans the snapshot's `<head>` for an alternate Markdown copy (§3.3) and fetches it live when reachable, otherwise it extracts via Readability/HTML-flatten. It records `Fetched-URL:` and `Archive-Date:` in the provenance header while indexing `<url_hash>` under the Canonical-URL.
* **Stage 4: tombstone generation:** if all stages fail (or the user clicks tombstone in the WebExtension / `read-later.rom`), the worker emits a signed tombstone record updating `var/cache/url.tsv` to `<url_hash>⇥9⇥TOMBSTONE:<reason>` and deletes the job file, closing RRCP custody cleanly.

### 9.4 RSS/Atom poller ingest (lossless Markdown path)

The gateway's background RSS poller drains `notes/feeds.opml` on its own schedule (default 2 h per feed, per-feed override in the OPML, and never while a metered bearer is active unless the feed's grade demands it). It is the canonical instance of the profile's dual-class feed shape. Each poll **first** sends a conditional GET (the stored `ETag`/`Last-Modified` of the feed, gateway-local in the slot's store state, since `var/cache/feeds.tsv` on the device is only the materialized projection), so an unchanged feed transfers nothing. **Then** it deduplicates every item by its normalized identity (the item's `<guid>`, falling back to the canonicalized link hash, then `<source:linkFull>`-normalized URL) against the gateway's per-slot dedup set (`/sys/spool/content/state/dedup/<slot>.ndb`, Content Sync profile §1), and writes the surviving items into `feed/<slug>/new/` Maildirs with the §3.1 provenance ledger. The feed's per-slot *index* is a `replace`-class slot (`feed-<slug>`, rev-bumped every poll), while the entries themselves are `append`-class: after a device's long absence the device pulls its per-slot cursor forward under the profile's catch-up cap, deduplicated, instead of re-fetching the feed's full history. Each feed's `volvelle:retention` attribute (§3.2) sets the slot's per-slot retention policy (profile §2.1). The default `read` keeps every item across the catch-up horizon until the device marks it read. `latest keep=N` prunes the gateway's retained log to the freshest N items **before enqueueing**, so a headline stream never floods a rejoining device with a week of stale news. The profile's `window_start` cursor tells the device where the window began. The poller short-circuits the whole §9.3 conversion pipeline when the feed speaks Markdown:

* **`<source:markdown>` (item-level, [Source namespace](https://source.scripting.com/)):** when present, it is the Markdown source of the item's `<description>`, and the poller **must** use it verbatim as the Maildir item body (Markdown in, Markdown out, no HTML flattening, no Readability) and records `Item-Source: markdown` in the ledger. HTML `<description>` is used only as the fallback (then it runs the §8.2 HTML-to-Markdown rules). Live reference implementation: [bergie.iki.fi/blog/rss.xml](https://bergie.iki.fi/blog/rss.xml) (all items carry Markdown, with the namespace declared as `xmlns:source="https://source.scripting.com/"`). WordLand and micro.blog hosted feeds emit it as well.
* **`<source:linkFull>` (item-level):** the unshortened item URL. It is used in place of `<link>` before URL normalization/hashing (§4) whenever `<link>` is a shortener, and before the GUID-fallback identity hash, so shortener links never fragment an item's dedup identity.
* **`<source:self>` (channel-level):** the canonical feed URL. Feeds reached under multiple URLs (redirects, mirror hosts) deduplicate to one `feeds.tsv` row and one slot.
* **BonBon front-matter synthesis (§3.1):** the poller emits `title` from `<title>`, `pubDate` from `<pubDate>`, `author`/`description` from the item (falling back to channel), and `link` from the item permalink, so feed items, fetched articles, and BonBon pages share one provenance shape. Channel-level `<source:account>` (for example `service="mastodon"`) maps to `Author:` when the item has no byline.
* **Scope:** the Source namespace is an RSS 2.0 extension. Atom and JSON Feed entries always take the fallback path. Channel-level `source:archive` (calendar-structured feed archives) is a natural later fit for backfilling a feed's history, but is out of scope for the initial poller.

### 9.3.1 Direct-fetch quality gate: walls, challenges, broken results

Stage 1 (and Stage 3 archive extracts) must never store a **broken result** (a challenge page, a paywall stub, or a login shell rendered as if it were the article). Every candidate result passes this gate before it may be written to `read-later/new/`. Failure updates the job to `state: NEEDS_BROWSER` with a machine-readable reason (`reason: challenge|paywall|login|rate-limit`) and holds custody (§9.2). The WebExtension (Stage 2) refetches with the user's real session, cheap and idempotent, so **the gate is biased toward escalation**: escalating a readable page costs one redundant fetch, while storing junk costs the user's trust.

Checked in order, and the first match wins:

1. **Transport signals:** HTTP 401/403/429, rate-limit bodies with `Retry-After`, or an HTML body arriving when content negotiation promised `text/markdown` (§9.3 Stage 1).
2. **Challenge fingerprints (matched on raw bytes, before parsing):** Cloudflare interstitials (`Just a moment…`, `challenges.cloudflare.com`, `cf-chl-` markers), Anubis proof-of-work shells, and bot-manager/captcha bootstrap markers (`PerimeterX`, `DataDome`, `kasada`, `Geetest`, `hCaptcha`/`reCAPTCHA` script hosts).
3. **Login/paywall shells (post-extract):** Readability output under the prose floor (< 250 words) while the raw DOM carries meter-wall markers (`paywall`, `data-paywall`, `amp-access`, `metered`, "subscribe to continue", "create a free account to keep reading").
4. **Content sanity (no DOM assumptions):** prose under 250 words while `<script>` bytes dominate. High non-word symbol density in the extracted text (minified JS or base64 leakage). Text ending mid-sentence at a length well under what the page's own `<meta name="description">` or JSON-LD headline promises.
5. **Consent-only shells:** body text under the prose floor while the only substantial containers are cookie/consent scaffolding (`gdpr`, `consent`, `onetrust`).

* **Partial paywall results are still failures:** an article extracted up to a metered cut and then "subscribe to continue" is *worse* than nothing. It reads as complete and lies by truncation. The stub MAY be kept in `var/cache/` for later diffing against the browser-fetched full text, but it is never surfaced as unread content.
* `read-later.rom` renders the reason beside the existing `[Browser]` badge (§6): `[Browser: paywall]`, `[Browser: login]`. The user knows why an item waits before committing a browser roundtrip.

### 9.5 Content Sync lifecycle over RRCP: revisions, refcounts & grades

Delivery of fetched content to devices is the RRCP Content Sync profile's job ([`profiles/content-sync.md`](https://github.com/bergie/rrcp), §4.1), never a bespoke reader mechanism. The mapping onto this bundle's working root:

| Profile record | Class | Device-side materialization | Grade |
|---|---|---|---|
| `slot=` (feed index, weather, tides, rev-counted) | `replace` | `var/cache/feeds.tsv` / `catalogs.tsv` / `toc/` / `site/` rebuilt atomically. The device host graph applies the latest revision only (older `rev` ignored) | `G` (normal). Syncs whenever a link allows. A device offline for a month still receives exactly one revision |
| `article=` (pool object, rev-counted) | `replace` | `read-later/` Maildir Markdown + `var/cache/img/<hash>.pbm`. Overwrite in place on `rev` bump, with multi-feed appearances converging on one object | `G`, and `W` (bulk, custody) above the profile's 64 KiB threshold. It waits for an unmetered window like every other deferred payload |
| `item=` (feed entry row, GUID-deduped) | `append` | `feed/<slug>/new/<ts>.<rand>.<node>` Maildir files | `G` (normal), batched. The profile's catch-up cap (default 50) bounds post-downtime backlog on every bearer |
| `event=` (hazard/meteo, `expires_at`) | `ttl` | `notify/new/<seq>.msg` via the platform notification contract (`notifications.md` §2) | `0` (flash) on high severity for immediate priority push over any bearer, and `A` otherwise |

* **Link-aware ordering:** flash/priority classes never queue behind bulk. The `rrcp/Drain` component's grade ladder (§ components.md) already orders this: a GDACS Red alert rides the next LoRa window while webcomic images wait for broadband. Device-side enqueue always reflects user intent (`content-fetch` requests at grade `A`, §9.1), and gateway-side pushes reflect event severity (§5 of the profile).
* **Refcounted GC on both ends:** every `content-sync` batch ends with a `refs=` manifest enumerating retained pool references (profile §4.1). The device's host graph reconciles local refcounts against it and prunes pooled articles that no active index references and that the user has not pinned (the reader's `:2,FS` star pins exactly like a `content-pin`, profile §4.4). The gateway prunes with the same rule after every batch, so `/sys/spool/content/web/` never grows unbounded and a device never carries orphaned payloads its indices no longer name.
* **Revision discipline, no history:** `replace` objects carry only the newest revision, so the device's 30-day-old weather slot updates to one snapshot. `append` slots keep history but stay deduplicated: the gateway's dedup set collapses repeated GUIDs/links across days and feeds, and the catch-up cap keeps a long-absent device's first sync from drowning the link (the client learns the skipped window from the reply's `window_start` cursor, profile §4.2). Per-slot retention policies (§3.2, §9.4) then narrow the window per feed: a `read` feed's effective catch-up window is the smaller of the profile cap and its 21-day unread retention (an item that both windows still cover is one the user could still read), while a `latest keep=N` feed's window is the rolling window itself, so a rejoining device receives the freshest N unreads and nothing older.
* **Requests never bypass the store:** even a user-initiated `content-fetch` resolves through the pool. If the canonical URL is already stored, fulfillment is a revision check (§3.2 of the profile), so tapping the same link on two devices, or across two feed appearances, fetches the article once.

## 10. Deep-Link Contract (`sys/plumb`, `open`, argv)

All inter-ROM transitions use the platform deep-link contract (`app.md` §7.6, `launcher.md` §2.8): one open request, four transports (`sys/plumb`, host-written `open` file, stock-emulator argv, and `volvelle://` URIs). The reader-specific keys:

| Key | Meaning | Example |
|---|---|---|
| `to:` | Destination slug (`read`, `edit`, `notes`, `read-later`, `feeds`, `books`) | `to: read` |
| `path` | Document path, relative to the target ROM's working root | `notes/clippings/yanmar-cooling.md` |
| `cursor` | Byte offset into the document. `end` means the append position | `cursor: 1037` |
| `anchor` | Heading slug to jump to after open (overrides `cursor` when both present) | `anchor: cooling-loop` |
| `mode` | Context override for the softkey bar (§5.5). Defaults to path-prefix inference | `mode: rss` |
| `return` | Slug to plumb back to on `q`/exit (ROM-declared key) | `return: read-later` |
| `queued` | ROM-declared key the reader puts on its return plumb after enqueueing a non-local target instead of opening it (§5.10): the `<url_hash>` of the new PENDING row. Receiving ROMs toast `[ QUEUED VIA SPOOL ]`, and others ignore it (`app.md` §7.6) | `queued: 19b4e02a77c1d804` |

Equivalently on the command line (bare Varvara, no host needed): `uxnemu read.rom notes/clippings/yanmar-cooling.md +1037`, `uxnemu read.rom books/odyssey.txt p3`, `uxnemu edit.rom notes/journal/2026-11-30.md cursor=end`.

Under `uxncli` the same argv is the `$PAGER` invocation (§5.9). `PAGER="uxncli read.rom"` makes the reader the pager for `git log`, `man`, and every shell pipeline, with the process exit code taken from the `System/state` byte (`#80` normal exit, `#01` load failure).

Index ROMs launch the reader as `to: read` + `path:` + `return: <index-slug>`. The reader's `q` plumbs `to: <return>` (defaulting to `launcher` when opened without a `return` key). `edit.rom`'s exit plumb follows the same rule, so cross-ROM round trips restore position through each ROM's own persisted state (§5.3) rather than explicit offset ping-pong.

## 11. Annotations & Marginalia (`sys/annotations/`, `sys/margin/`)

`read.rom` treats every document it can open (`notes/`, `read-later/`, `feed/`, `books/` via `sys/book/`, `sys/zim/`, `sys/opds/`, `sys/doc/`, `sys/nomad/`) as an immutable text stream, and annotating never modifies the source. All highlights, margin notes, cross-references, and agent annotations live in decoupled Volvelle recfile sidecars (`file_formats.md` §4.2: one field per physical line, blank-line record separators, `#` comments) and merge at load time. The [W3C Web Annotation](https://www.w3.org/TR/annotation-model/) data model supplies the vocabulary: TextQuote + position selectors, bodies, and `oa:Motivation` kinds.

### 11.1 Layer model & permissions

| Layer | Path | Writers | Rendering |
|---|---|---|---|
| User annotations | `sys/annotations/<tree>/<relative-path>.rec` | `read.rom` (composer, §11.8), plus host maintenance & import (§11.6, §11.9) | Always (margin mode On, §11.8) |
| Agent marginalia | `sys/margin/<tree>/<relative-path>.rec` | Host graph on behalf of background agents & companion sessions only | Dotted underline, mono face (§11.7) |
| Shared marginalia | `sys/annotations/shared/<handle>/<work>.rec` | Ingest of received exports (mail/chat attachments, rngit) | Body face, attributed to `<handle>` |

* One writer per file: the user layer is the only sidecar a ROM writes. The reanchor job (§11.6) is its one sanctioned host-side rewrite, atomic temp + rename (`utility.md` §7.6). `sys/margin/` and `sys/annotations/shared/` are read-only to ROMs, always, including reanchor.
* `author:` carries authorship (the local user handle, `agent`, or the sharing handle) and drives typography (§11.7) and the index filters (§11.8). Agent records carry `run_id:`, a provenance token naming the producing agent run (host-assigned).
* Merge is idempotent by `id:` (§11.3): when the same id appears in several layers the user record takes precedence and the duplicate renders once.

### 11.2 Work URIs & sidecar resolution

* **Fast path:** for an open document at `<tree>/<relative-path>`, the reader checks the mirrored sidecars `sys/annotations/<tree>/<relative-path>.rec` and `sys/margin/<tree>/<relative-path>.rec` first.
* **Portable identity** is the format-independent work URI, so sidecars survive renames, moves, and cross-device format differences. Published works use `urn:isbn:<isbn13>`, `urn:ietf:rfc:<number>`, `doi:<doi>`, or a canonical `https://` URL. Unpublished notes use `work:<author-slug>/<title-slug>`, derived host-side from the vault path/title when the document carries no identity.
* The active document's work URI comes from the provenance ledger `Work-URI:` key (§3.1, elided from rendering like the rest of the ledger) or, failing that, the host-materialized binding table `var/cache/works.tsv` (sorted by work URI: `work_uri⇥vfs_path⇥title⇥author`).
* **Fallback binding:** when a mirrored path misses (after a rename or reorganization) or when scanning `sys/annotations/shared/`, the reader binds any sidecar whose header `work:` equals the open document's work URI. A user-layer sidecar matched through the fallback emits a `reason: relocate` reanchor job (§11.6), so the mirrored path and the `works.tsv` row converge asynchronously. The reading session never stalls on it.

### 11.3 Text normalization & FNV-1a identifiers

Anchors and ids are computed over normalized plain text, so the same passage anchors identically across Markdown, HTML, and Zim editions without any cryptographic machinery inside the 64 KiB ROM:

* `normalize(text)`: strip inline markup delimiters keeping the visible text. Markdown: emphasis markers (`*`, `_`), backticks, leading `#` heading markers, `>` blockquote markers, and `[label](target)` reduced to `label`. HTML: tags and basic character entities. Zim wiki: `//`, `**`, `__`, and `[[target|label]]` reduced to `label`. Then map curly single/double quotes to ASCII `'`/`"` and en/em dashes to `-`, collapse every whitespace run to a single space, and trim. The in-ROM pipeline implements the Markdown subset (§5.2 is all a ROM ever sees), and host importers (§11.9) run the HTML/Zim variants over their sources so every edition normalizes to the same plain-text stream.
* **64-bit FNV-1a (`fnv1a64`):** offset basis `0xcbf29ce484222325`, prime `0x100000001b3`, rendered as 16 lowercase hex characters, the same hash family as the `url.tsv` keys (§4) and `doc_hash` (`var/cache/pos/`, §5.3).
* `doc_hash = fnv1a64(raw file bytes)` detects whether the local source has changed since cached byte offsets were recorded.
* Annotation id: `id = "h-" + fnv1a64(work_uri + "\0" + normalize(anchor))`. For whole-document unanchored notes, the ISO-8601 `created:` timestamp substitutes for `normalize(anchor)`. Two readers highlighting the same passage in different file editions derive the exact same id, so `reply_to:` threads merge cleanly and imports are idempotent.
* Agent records use `m-` ids: `m-<YYYYMMDD>-<seq>` (run-local sequence) or `m-<16-hex>` (content hash), never colliding with the `h-` user space.

### 11.4 Sidecar record schema

Sidecars are Volvelle recfiles (`file_formats.md` §4.2): single-line fields only (continuations are forbidden, so long commentary stays one inline-Markdown line, with §11.8's editor escalation as the long-form path), an optional `%rec: Annotation` descriptor, one header record, then one record per annotation:

```text
%rec: Annotation

work: urn:ietf:rfc:4838
doc_title: Delay-Tolerant Networking Architecture
doc_author: V. Cerf et al.
author: bergie

id: h-4c81e02a91f03b12
author: bergie
created: 2026-12-09T22:41:00+13:00
section: 3.2 Custody Transfer
doc_hash: a4f1c9082b77e104
offset: 14820,16
prefix: models such as
anchor: custody transfer
suffix: in delay-tolerant networks
kind: contra
target2: work:bergie/rrcp-spec#"ephemeral relay nodes drop unacked bundles"
scope: volvelle
body: Direct tension with ephemeral relays in [RRCP Spool Design](notes/rrcp-spool.md) that cannot guarantee persistent storage across hops.
```

| Field | Req | Meaning |
|---|---|---|
| `id` | ✓ | Deterministic id (§11.3) |
| `author` | none | Per-record override of the header author (agent and shared records always carry it) |
| `run_id` | none | Agent provenance token (§11.1) |
| `created` | ✓ | ISO-8601 timestamp with local offset or `Z` |
| `section` | none | Human-readable heading, chapter, or page label captured at save time |
| `doc_hash` | none | `fnv1a64` of the local file when `offset` was computed (§11.3) |
| `offset` | none | `start,length` UTF-8 byte range in the local source file, the O(1) fast-path cache (§11.6) |
| `prefix` / `suffix` | none | 16-24 characters of normalized plain text before/after the anchor (TextQuoteSelector context for disambiguating short or repeated phrases) |
| `anchor` | none | Exact quoted target text. Omitted means a document-level flyleaf note (§11.8) |
| `kind` | ✓ | Epistemic kind token (§11.5) |
| `reply_to` | none | `id` of another record on the same work for threaded margin dialogues |
| `target2` | none | Secondary cross-reference `<work-uri-or-vfs-path>#"<anchor>"` for symmetric two-way links. The marker renders on both documents (§11.8) |
| `scope` | none | Project/context filter tag (for example `refit`, `volvelle`) |
| `body` | none | Single-line inline Markdown commentary. Empty for pure highlight records |

### 11.5 kind taxonomy & gutter glyphs

| kind | W3C motivation | Gutter glyph | Semantic role |
|---|---|---|---|
| `highlight` | highlighting | ▌ | Pure passage highlight (empty body) |
| `comment` | commenting | ✎ | General margin note or reflection |
| `gloss` | describing | ≝ | Short inline definition or acronym expansion |
| `claim` | identifying | ☞ | Core thesis, key assertion, primary takeaway |
| `contra` | assessing | ≠ | Counter-argument, contradiction, caveat |
| `question` | questioning | ? | Open question or verification prompt |
| `link` | linking | ⇄ | Cross-reference via `target2`/`reply_to` |
| `reply` | replying | ↳ | Threaded reply attached via `reply_to` |

Glyphs come from a 64-byte 8-tile `.icn` sheet compiled into the ROM (`app.md` §8 static asset), never font codepoints, and render in the 1-column gutter and the annotations index (§11.8).

### 11.6 Anchor resolution & reanchor maintenance

* **Load-time resolution:** the reader computes `current_doc_hash = fnv1a64(file_bytes)` once on open. Fast path: a record whose `doc_hash` matches and carries `offset` is verified by slicing the byte range and comparing `normalize(slice)` to `normalize(anchor)` (O(1)). The record is the span cache. Fallback: the reader searches the normalized document stream for `normalize(anchor)`, scoring candidates against `normalize(prefix)`/`normalize(suffix)` (the §5.4 chunk-walk pattern, ≤511-byte staging). Records whose anchor matches nothing render flagged `[unanchored]` in the index and flyleaf, retained and never dropped.
* The reader never stalls UI rendering to rewrite sidecars, and never writes `sys/margin/` or `sys/annotations/shared/` files. Stale offsets encountered in the user layer enqueue one maintenance job per open document (coalesced):

```text
schema: reader/reanchor
id: 5f2a19b4e02a77c1

work: urn:ietf:rfc:4838
path: sys/book/dtn-rfc/4838.md
reason: stale-offset
--end--
```

* The host graph drains the queue debounced (default 10 s), recomputes `offset`/`doc_hash`, and rewrites the user sidecar atomically (temp + rename, `utility.md` §7.6). `reason: relocate` moves the sidecar to the renamed document's mirrored path and updates the `works.tsv` row (§11.2). ROMs never drain reanchor jobs.

### 11.7 Rendering & viewport adaptation

* Authorship is legible without color (HIG §3). Human and shared marginalia render in the body face with a solid underline (or subtle inverted selection bar), and agent marginalia render in the mono cut (`fonts.md`, the `atkinson-mono` companions) with a dotted underline. Where the ROM budget and viewport allow a second proportional face, human marginalia MAY take the companion face (`ceva`, `fonts.md`). The underline styles remain the mandatory carrier of the distinction on 1-bit screens.
* Overlapping spans stack their underlines without collision. The gutter column shows the primary kind's glyph sprite (§11.5).
* **Wide viewport (≥ 80 columns):** the reading column clamps to 65-72 characters (§5.3), and the remaining right-hand space renders a live margin rail: annotation cards aligned to their anchor's line, with colliding cards pushed downward by thin leader lines. `kind: gloss` entries may render inline/interlinearly.
* **Compact viewport (< 80 columns, the T-Deck's 30):** prose spans the full viewport width minus the 1-column gutter. Activating an annotated span (pointer tap, or keyboard cursor + `Enter`) opens a floating pop-up card anchored adjacent to the line.
* The Console front-end (§5.9) presents the same layer at cell granularity: gutter glyphs as leading characters, margin cards as indented blocks under their paragraph, the index as a numbered list.

### 11.8 Interaction: selection menu, composer, index & flyleaf

* **Unified selection menu** (opened from highlight mode, §5.7): Snarf copies the normalized selection to `.snarf` (`app.md` §4.3). Plumb sends the raw selection to `sys/plumb` (HIG §5.3). Annotate opens the composer.
* **Annotation composer:** a pop-up showing the captured anchor snippet with `prefix`/`suffix`/`offset`/`doc_hash`/`id` pre-computed (§11.3), a single-key glyph selector across the §11.5 kinds, and an inline body field. Confirming with an empty field saves a pure highlight record immediately. With a body it saves the record in place, with no editor round-trip required.
* **Edit in editor:** the composer's edit action (and the same action on any existing user annotation card) writes the record if new, then plumbs `to: edit` with `path: sys/annotations/<path>.rec`, `line: <record line>`, and `return: read` (the §5.5 pattern). The editor's exit plumb restores the reader at its persisted position (§5.3, `app.md` §7.4) and the sidecar re-merges (§11.6).
* **Body links:** `[label](target)` inside any margin card or composer body activates like page links. A `path` or `work:` target with `#"<anchor>"` follows the §5.8 resolution state machine: push the current position on the document stack, open the target, resolve the anchor with the §11.6 machinery (a bare `#slug` uses the §5.8 heading jump), scroll, and flash the passage, then `Backspace` returns. A bare URL runs the §5.8 cache/queue path. `fetch:<url>` writes a §9.1 fetch job directly, and `lxmf:<hash>` plumbs `to: chat` pre-addressed. Anything else dispatches to `sys/plumb` verbatim (`launcher.md` §2.8, where a `<name>.rom` target launches the application).
* **Inbound `target2` markers:** when a document opens, its margin rail and flyleaf also render markers for records in other works' sidecars whose `target2` binds this document's work URI, discovered by a bounded header-first scan of the sidecar trees.
* **Margin mode cycle (`m`):** On (underlines, gutter glyphs, margin rail/pop-ups), then Off (distraction-free reading, all annotation markers hidden), then Flyleaf, which renders a virtual frontispiece: whole-document unanchored notes, section-by-section annotation counts, and the symmetric `target2` cross-reference list. The mode persists like other view state (§5.3, `app.md` §7.4).
* **Annotations index (`a`):** a document-order overlay of all merged records, with rows `<glyph> <percent>% <section> <snippet>` in the author's face and `[unanchored]` records grouped last. The sidecars re-stream sequentially on scroll (the §5.4 chunk-walk, with no whole-file buffering, so only the current page's resolved spans occupy the §5.1 overlay table). Inside the overlay: `Tab` cycles the layer filter (All, then Mine, then Agent, then Shared), `k` cycles the kind filter, rows number 1-9 for direct jump (the §5.4 drawer pattern), `Enter` jumps to the passage (pushing the pre-jump position onto the page history ring, §5.3) and opens its card, `b` pops the ring back, and `Esc` closes.

### 11.9 Sharing & external importers

* **Export filter:** before a sidecar leaves the device (mail/chat attachment or rngit share), an export pass strips private local links (`sys/notes/…`, `fetch:`) down to their Markdown link labels while preserving the `work:` header, the deterministic `id:` hashes, `reply_to:` threads, and public URIs. Received sidecars land in `sys/annotations/shared/<handle>/` (with `<handle>` resolved through contacts, `pim.md` §3) and merge read-only (§11.1).
* **External highlight importers** (Kindle / KOReader exports): a host ingest converts Markdown highlight exports into user sidecars. `normalize(quote)` snaps the anchor/prefix/suffix against the local library text, `works.tsv` / the `Work-URI:` ledger key (§11.2) resolves the work URI, and the §11.3 id derivation makes repeated imports idempotent while preserving any attached `sys/margin/` threads or `reply_to:` chains.
