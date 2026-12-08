# Vendored uxn5

Vendored from https://git.sr.ht/~rabbits/uxn5
Branch: main
Commit: 4f097f3bd08d1f0f9ad2995128b56522ee019d61 ("Support both url schemes", 2026-11-11) — latest upstream as of vendoring (2026-11-29) and still latest as of 2026-12-08.
License: MIT (see LICENSE)

## Local deltas at vendoring time

- `boot.js` and `emu.js` are dropped: the Volvelle shell (`js/volvelle-emu.js`)
  provides the boot and event loop instead of the upstream dev page.
- `devices/screen.js`: `init(canvas)` takes an injected canvas so the shell can
  drive multiple viewports (upstream looks up a fixed `#display` element).
- The console device is extended host-side with the Console transport request
  contract (`docs/platform_web.md` §1): `0x15`/`0x16` status bytes, no OS
  process.

## Varvara 79K status (2026-12-08)

Upstream uxn5 predates the Varvara 79K core rework and has no 79K sync yet:
its `uxn.js` leaves the stack pointers as a vector left them at BRK, has no
`System/wst`/`rst` port view, and no console argv protocol. It also diverges
from the 79K core on program-counter wrapping: the core fetches across the
16-bit boundary into bank 1 (pre-79K banked-PC behavior) instead of wrapping
in-bank, so the upstream opctest ROM's PC-wrap section halts the run early
(Pc1-wrap onward). The shell wrapper (`js/volvelle-emu.js`) provides the
79K behaviors it can supply on top of the core, for both the JS and WASM
cores:

- vectors run under the stock entry-pointer snapshot/restore discipline;
- `DEI` on `System/wst`/`rst` (0x04/0x05) reports the vector-entry depth (the
  79K port view — never the live in-vector depth);
- a rewind `DEO` to those ports updates only the port view, never the live
  stacks.

The PC-wrap divergence is core-internal and not wrapper-patchable; it is
tracked as a skipped case in `test/conformance.test.mjs`. Re-syncing when
upstream ports the 79K core is a vendoring decision (`docs/utility.md`
§6.6). Until then `src/` is kept byte-identical with upstream — behavioral
adaptation lives in the shell, not in vendored files.
