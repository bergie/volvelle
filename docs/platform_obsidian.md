# Volvelle on Obsidian

*How to run the Volvelle collection ROMs and the file-contract projections inside [Obsidian](https://obsidian.md/), as community plugins.*

Obsidian is a Markdown vault application. Desktop builds run on Electron, so plugins have full Node.js (`fs`, `net`, `child_process`). Mobile builds are Capacitor webviews with no Node.js. Obsidian ships no Varvara runtime of its own.

This document calls Obsidian a **projection host**: a host that touches the file contracts of the working root and runs no full shell. A **ROM leaf** is one Obsidian workspace leaf that runs one ROM. This platform has two Volvelle presences:

* **Projection plugins** that touch only the file contracts. They run no VM.
* **ROM leaves** that run the vendored web runtime from `platform_web.md`. Each leaf is a single-ROM host instance (`SPEC.md` §9): one app, no chrome.

The family is the one `reader.md` §1 names for big hosts: the local host-graph watcher and the reticulum-js WebExtension drain the spool directly. Obsidian joins that family. There is no launcher, no status strip, and no system chrome.

## Positioning: what runs where

Obsidian natively reads Markdown and lists notes. Obsidian therefore covers the roles of `read.rom` (`reader.md` §5) and `notes.rom` (§6). Those two never run here. Only the collection surfaces with no Obsidian-native equivalent run as ROMs: `read-later.rom`, `feeds.rom`, and `books.rom` (§6).

The division of labor:

| Surface | Owner | Notes |
| --- | --- | --- |
| Triage: read-later queue, feed stream, book shelf | ROM leaves | HIG-consistent, byte-identical with the T-Deck, one ROM codebase |
| Read and annotate | Obsidian native | Full color, wiki links, backlinks, editor-layer annotations |
| Shared files | The working root | Both surfaces read the same sidecars, `url.tsv`, `.pos`, and spool |

## Storage topology: two modes

The working root follows `utility.md` §7.6. One setting names it. The modes share one contract set: the spool grammar, `url.tsv`, and `.pos` are byte-identical in both modes. The mode only picks the backend.

| Mode | Platform | File-device backend | Gateway path |
| --- | --- | --- | --- |
| Gateway mode | Desktop (Node.js present) | Node `fs` at the configured working root | Jobs land where the gateway drains them directly. The gateway's fetch line drains `spool/out/fetch/` on its own schedule and writes completion records to `spool/in/fetch/` ([volvelle-gateway](https://github.com/bergie/volvelle-gateway)) |
| Vault mode | Desktop and mobile | Vault adapter under the vault root | Jobs travel through vault sync to a gateway, and RRCP custody applies |

Rules:

* Detect Node.js (`require("node:fs")`) at load. When Node is absent, the plugin selects vault mode. The platform degrades, never refuses (`app.md` §7.5).
* Default working root: the vault root. A desktop that runs the gateway on the same machine points the setting at the gateway's root. The vault stays clean.
* In vault mode the Maildir and cache paths appear as vault files. Users lower their search weight with the Obsidian Excluded files setting.

## The ROM runtime plugin

The plugin vendors the web runtime of `platform_web.md`: the uxn5 core, the Volvelle File device, and the `volvelle-app` component. Re-vendoring is a deliberate act (`utility.md` §6.6): `VENDOR.md` pins the upstream commits, and the fork stays behavior-compatible with stock.

* Each ROM runs in a workspace leaf. The leaf hosts `<volvelle-app>` on a canvas. Resize maps to `Screen/resize`. Key capture is leaf-scoped. The host intercept is the leaf close action (the `platform_web.md` `Alt+Esc` analog). Bare `Esc` reaches the ROM (HIG §5.2).
* The File-device backend is the vault adapter or Node `fs`. Both backends must pass the File-device semantic conformance (`SPEC.md` §10, `docs/corpus.md`): sandbox rejections, listing formats, seek, and access modes.
* The plugin does not fulfill the Console transport (`app.md` §7.3). The index ROMs make no `nc` requests, and `sys/ctl` reports the honest absent state.

### Plumb translation

The index ROMs plumb deep links (`app.md` §7.6, `launcher.md` §2.8). The plugin translates targets host-side. The ROMs stay stock:

| Plumb | Obsidian action |
| --- | --- |
| `to: read` with `path:`, `anchor:` | Open the path natively in reading view. `anchor:` scrolls to the heading. The plugin drops `cursor:`, because byte-offset restore is a ROM concern |
| `to: edit` with `path:` | Open the path natively in the editor |
| `to: launcher` | Close the leaf |
| `return:` | The plugin drops `return:`. No round-trip exists, and the index leaf stays open |
| `queued: <url_hash>` | Toast `[ QUEUED VIA SPOOL ]` (`app.md` §7.6) |

This is host-side target translation. It follows the Android pattern: the host resolves `to:` to platform equivalents, and the ROM stays unchanged.

## Plugin inventory

The Obsidian community store maps one repository to one plugin. A monorepo does not work. The rule is one plugin per repository:

| Repository | Plugin id | Status | Role |
| --- | --- | --- | --- |
| `obsidian-volvelle` | `volvelle-annotations` | Available (version 0.4.0) | Editor-layer annotations and agent marginalia (`reader.md` §11). This is the "Obsidian bridge" of `proposals.md` P34 |
| `obsidian-volvelle-progress` | `volvelle-progress` | Planned, unimplemented | Writes `var/cache/pos/<doc_hash>.pos` from native scroll position (`reader.md` §5.3). Feeds the `books.rom` continue-reading slot (§6) and cross-device resume. Restore is a command. It never jumps automatically |
| `obsidian-volvelle-runtime` | `volvelle-runtime` | Planned, unimplemented | The ROM leaves, the File-device backends, and the plumb translation of the previous section |
| `obsidian-volvelle-fetch-url` | `volvelle-fetch-url` | Planned, unimplemented | Queue an arbitrary URL from the editor: `reader.md` §4 normalization, one `spool/out/fetch/<seq>.msg` job (§9.1), one PENDING `url.tsv` row, and a reversible notice (§5.8) |

Rules:

* Each repository vendors the shared code that it needs. A provenance header names the source commit. Shared test vectors guard drift across repositories. No npm coupling exists.
* Without `read.rom`, no ROM path queues article URLs here (§5.8). Only `books.rom` queues, through `opds-acq://` acquisition links (§5.8). The `volvelle-fetch-url` plugin covers the editor case.

## Native reading projection (ledger cards)

Maildir items begin with the RFC-822-style provenance ledger (`reader.md` §3.1). Without the plugin, Obsidian renders that block as body text. The runtime plugin projects it instead:

* Reading view: the plugin elides the ledger block and renders a provenance card in its place. The card lists the recognized fields first. It shows unknown keys verbatim (the degrade-to-plain-text rule, `utility.md` §14).
* Live Preview: the plugin folds the block into a one-line widget. Obsidian shows YAML frontmatter in the same way.

The elision follows `reader.md` §5.2 exactly: any leading `Key: value` block with no `---` fence elides, on every document, in both front-ends. A vault note that opens with `Note: …` elides here exactly as on the T-Deck. Cross-host parity outranks local convenience.

The projection is read-only. Maildir state transitions are renames (`new/` to `cur/…:2,S`, §2, §6), never body edits. The format never changes to fit Obsidian. The platform adds no YAML frontmatter to Maildir items. Obsidian Bases queries frontmatter only, so a Bases view cannot see the body ledger. Bases views stay out of scope.

## Deep links

The plugin registers an `obsidian://` protocol action and accepts `volvelle://` URIs where the OS handler maps them to Obsidian (desktop). The URI follows the open contract (`launcher.md` §2.8). `to: read` opens the path natively through the plumb translation above. A `queued:` key shows the `[ QUEUED VIA SPOOL ]` toast. Unknown slugs dispatch through `sys/plumb`. ROM-internal plumbs never leave the leaf except through that table.

## Identity and convergence

The annotations plugin derives the author part of the work URI and the record `author:` field from its author setting (`reader.md` §11.2). P34 pins the convergence. The bridge materializes `sys/config/identity.txt` from its author setting. Both writers, ROM and plugin, derive identity from that file. The same passage then anchors to one deterministic `h-` id. Status: unimplemented (P34 bridge half).

## Degradation ladder

| Condition | Behavior |
| --- | --- |
| No Node.js (mobile) | Vault mode only. The gateway is remote. Spool jobs wait for vault sync and RRCP custody |
| No spooler (`spool/ctl` absent) | Jobs queue locally, and notices show `[ QUEUED: NO SPOOLER ]` (§5.8, `app.md` §7.5) |
| No gateway | Jobs wait in the spool until custody resolves. `read-later.rom` shows the `[Queued]` badge rows (§6) |
| No runtime plugin | The projection plugins (annotations, progress, fetch-url) work alone over the file contracts |

Obsidian never provides hardware softkeys (`#f1`-`#f3`), the 1-bit viewport, the volume rocker, or byte-offset pagination of the native reader. These capabilities stay absent, and the plugin reports their honest absent state. The ROM leaves carry their own HIG UI inside the canvas. The native reader carries none of it.

## Conformance posture

* The File-device backends pass the File-device semantic corpus (`SPEC.md` §10).
* The ledger parser and the URL normalizer pass the shared vector sets. The gateway ships the URL vectors (`spec/NormalizeUrl.rec`, [volvelle-gateway](https://github.com/bergie/volvelle-gateway)). The ledger vectors land in `docs/corpus.md`.
* The working root is the only gateway interface. The gateway drains spool files and writes store files. It exposes no RPC (remote procedure call). Every plugin behavior degrades to the file contracts alone.

## Testing

The plugin suites run with no network. Each suite covers: the vendored vectors (URL normalization, ledger parsing), the File-device semantics of its backend against the corpus cases, and the plumb translation table. The ROM leaves need no extra coverage. The ROMs carry their own corpus coverage.
