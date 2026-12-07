This repository contains the Volvelle platform:
- Specifications and documentation (in Markdown)
- Platform implementation for mobile and desktop (WASM, NoFlo, reticulum-js)
- Platform implementation for T-Deck Max (Platform.io, MicroFlo, MicroReticulum)
- Core applications like the app launcher
- Shared libraries that can be vendored to individual volvelle apps (fonts, widgets, etc)

Each implementation should be written in a way that is idiomatic to that language.

We should generally avoid 3rd party dependencies. Any dependencies used here must be vendored into the repository. Network installations should only be needed for updating/adding dependencies.

In this repository coding agents _are_ allowed to make commits. Each commit must be atomic, keep the build green, and the commit message must be a short clear single-liner.

## Specifications & documentation governance

- `SPEC.md` (repo root) is the **normative owner of the host contract**: the VM contract, storage/File-device semantics, the synthetic `sys/` tree, Factotum host obligations, the host-graph (FBP) contract, transports, lifecycle/wake/power, and the host services. `docs/proposals.md` P13 records its provenance.
- Ownership map — each domain has exactly one normative owner; other documents may summarize and cross-reference, but MUST NOT restate normative formats:
  - Host contract (VM, storage, `sys/` tree, HAL, lifecycle, conformance): `SPEC.md`
  - ROM-side behavior (UI, metadata, degradation ladder, deep-link handling): `docs/app.md`
  - Bundle profile (working directory, spool message grammar, capability profiles): `docs/utility.md`
  - `factotum/` VFS and proto registry: `docs/factotum-like.md`
  - Platform component set: `docs/components.md`
  - System ROMs (`status`/`launcher`/`lock`): `docs/launcher.md`
  - Platform deltas: `docs/platform_*.md`
- `SPEC.md` is **technology-agnostic and durable**: it tells how a Volvelle host must *work*, never how it is made. Implementation detail — libraries, renderers, storage backends, packaging, OS integration — does not enter `SPEC.md` at all; it belongs in `docs/platform_*.md` and the reference sources. The test for any SPEC.md clause: would it still be true and implementable on a computer system that does not exist yet? If not, it belongs to a platform document or is a platform-detail decision (SPEC.md §9 host classes, §12 decisions).
- Kelvin degrees are stamped at first release; until the stamp the layer is in flux and `SPEC.md` says so in its header. Do not write new normative clauses that presume an already-stamped freeze: interim mechanisms must be marked interim (SD7 pattern) and scheduled for removal before the stamp.
- When a proposal is accepted: update the owning spec(s) and the corresponding `SPEC.md` clauses in the **same atomic commit**; if the accepted behavior is testable, add or adjust the conformance-corpus mapping (SPEC.md §10) in the same commit. Clauses accepted but not yet implemented are marked inline in `SPEC.md` (e.g. `Status: unimplemented (P#)`), never left as silent drift.
- Cross-references are load-bearing: section numbers in `docs/*.md` and source comments (e.g. `launcher.md §2.8`, `utility.md §7.6`) are referenced widely — never renumber an already-referenced section; when moving normative text, leave the old section as a pointer to the new owner.
- When duplicated normative text must change, change the owner first; update summaries in the same or a following commit, never let them diverge.
