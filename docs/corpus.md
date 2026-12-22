# Conformance corpus map

The clause→test map for `SPEC.md` §10. SPEC.md is the normative owner of the host contract; this document is the corpus's self-description: which test exercises which clause, and which clauses have no test yet. The corpus is versioned with the spec; tests never reach reference-host internals (§10's driver interface, SD31).

## Running the corpus

* **ROM-facing conformance** (TAP via the AgentTest device 0xd0, run under `volvelle-run` or `volvelle-host`): `make -C platform/macos test`.
* **Host-service conformance** (black-box, the SD31 process interface): `make -C platform/macos cross` (native fixtures, fbpspec suites, mesh-sync) and `node test/*.mjs` (bundle, core, host, cli, bridge — the last opens real windows and touches the pasteboard, so it runs deliberately).
* A host passes the corpus only with both categories (§10).

## Clause→test map

### §1 The host surface

| Clause | Test |
| --- | --- |
| §1.1 VM semantics, opcode behavior | `opcode.test` (ROM-facing) |
| §1.2 device pages, extension registry, degradation (extension absent → honest states) | `opcode.test`; degradation paths: `hidetest` (host-owned prefixes; see gaps), `core.test.mjs` (vanilla emulator fallback) |
| §1.3 input mapping, modifier bits, platform-conventional additions (SD26), idiomatic modifiers (SD41) | `mouse-map-native` (Mouse/button mapping incl. the Cmd+Click affordance); keyboard chords: the Cmd clipboard chords are covered end-to-end via the bridge test's grant hook, the raw SDL key path is manual |
| §1.4 Console transport (§1.4.1–6, SD4, SD29, SD32) | `transport.test` (seven contract behaviors against a live TCP echo: async dial, one live stream, payload round trip, close semantics, malformed 0xff, resolution 0x01, busy 0x04); policy denial `0x15=0x00, 0x16=0xfe`: `denial.test` |
| §1.6 frame cadence, resize delivery | `resize.test` (Console path); `frame-native` (window-frame persistence); `cli.test.mjs` (SIGWINCH → type 5) |
| §1.7 suspend/halt/restart | `rebooter` + `host.test.mjs` (restart counts, halt exit codes); `host-sd31-term` (SIGTERM/SIGINT clean shutdown, §2.6 flush) |

### §2 Storage contract

| Clause | Test |
| --- | --- |
| §2.1 File device semantics (SD2, SD37 containment) | `file.test` (40 assertions: replace/append/chunked reads, stat fills `!`/`-`/`?`, zero-padded hex, small-buffer rule, sandbox rejections, File1/File2 independence) |
| §2.2 working directories, mount policy, host-owned prefixes (SD8) | `hidetest` (`.kv/` missing semantics, `graphs/` read-only, keyring excluded) |
| §2.2 per-ROM control instances (SD22), global ordering (SD28) | `sd22-native` (private slots, distinct inodes, independent consumption, no cross-talk, instance-scoped `fs/mv`, foreground gating of sensitive verbs) |
| §2.3 `sys/` tree (SD9 grammar) | `host-shell` fixture (consumption + `apps.txt`), `sd22-native`, `denial.test` |
| §2.4 single-writer rules | `mailbox-native` (spool message grammar + sequence), `storage-native` (kv), announce-intake assertion in the `rns-loopback` cross run (`heard.tsv` row on disk) |
| §2.6 flush-before-suspend | `host-sd31-term` (SIGTERM → ordinary flush path, exit 0) |
| §2.7 policy layer (SD15, SD21, SD33) | `sd33-native` (provenance, policy.conf grammar, trust matrix, destination classifier, IPv4 grammar); `denial.test` (ROM-visible denial codes); sys/ isolation of untrusted ROMs (host log + no mount, `host-rns` runs the granted path) |

### §3 Factotum

| Clause | Test |
| --- | --- |
| §3 `factotum/` VFS, protos, keyring (SD5) | `factotum.test` (ROM-facing VFS), `factotum-native` (keyring load/mint, identity, salt, zeroization), `mesh-sync.sh` (provisioned peer, keyring-backed mint mode) |

### §4 FBP runtime

| Clause | Test |
| --- | --- |
| §4 component semantics, graph loading | `fbpspec-cross` (109 cases, shared suites), `fbpspec-volvelle` (13 cases, volvelle-owned groups), `host-graph` fixture (bundle graph boots through GraphLoader, marker in `.kv/`) |

### §5 Comms (RNS/RRCP)

| Clause | Test |
| --- | --- |
| §5 transport ownership, identity persistence | `host-rns` fixture (announce heard over the real loopback, path to the peer); `rns-loopback` (announce received, app data delivered) |
| §5 announce intake, heard table | `rns-loopback` cross run with `VOLVELLE_RNS_ROOT` (row on disk, §2.4 shape) |
| §5 spool store-and-forward, retention | `rrcp-smoke`, `rrcp-native`, `rrcp-sync-native`, `rrcp-provision-native`, `mesh-sync.sh` (bidirectional notes sync over real RNS/RRCP) |

### §6 Lifecycle

| Clause | Test |
| --- | --- |
| §6.1 launch modes (full shell, single-ROM, console) | `host.test.mjs` (dummy/sdl modes, restarts, halt codes), `host-sd31-root`, `sd31-term`, `rebooter`; console mode: `cli.test.mjs`, `core.test.mjs` |
| §6.2 launch contract (`launch` file, SD7 interim) | `host-shell` fixture |
| §6.3 deep links, URI hygiene (SD10/SD23) | `deeplink-native` (41 assertions: every pinned rejection class, UTF-8 validation, caps); Launch Services E2E: `bridge.test.mjs` (environmentally flaky when an installed Volvelle owns the `volvelle://` scheme — see gaps) |
| §6.4 CLI install/uninstall/reconcile | `cli.test.mjs`, `bundle.test.mjs` (shims, `volvelle open` via `sys/ctl exec`) |

### §7 Power

| Clause | Test |
| --- | --- |
| §7 wake sources, durability bounds | **gap** (no macOS fixtures; the desktop host does not yet implement the wake/suspend arcs) |

### §8 Services

| Clause | Test |
| --- | --- |
| §8.1 notifications (Maildir, levels) | `notify-native` (levels, gating, rate limit); remote-origin signature verification: **gap** |
| §8.2 context engine (capture semantics, CE4/CE6/CE10, at-rest ciphertext) | `context-native` (78 assertions: capture event semantics, exclusion-before-ring, ring bounds, grants/views/teardown, ignore list, `VLT1` ciphertext, foreign-keystore silent empty restore, settings reset); `context.test` (ROM side: view loading, line indexing, absent-file fallback, the plumb nudge); stale views are cleaned at next boot (`cx_mount_views` unmounts first) — capture conformance across hosts is the same fixture set the web host runs (`context.test.mjs`, `context-views.test.mjs`, `context-tal.test.mjs`) |
| §8.3 theme | `theme.test` (ROM-facing ladder), `bridge.test.mjs` (appearance → `.theme` seeding) |
| §8.4 clipboard (SD27, SD35, SD41) | `clipboard-native` (grant lifecycle, expiry by input event and interval, VM scoping, focus change); `bridge.test.mjs` snarf section (ungated write stays local, gated write reaches the pasteboard, gated read serves one session, ungated read serves the ROM's own file) |

### §9 Host classes

| Clause | Test |
| --- | --- |
| §9 packaging, CLI linkage (no AppKit/SDL in `volvelle-cli`) | `bundle.test.mjs` (Info.plist, UTI, URL scheme, linkage checks), `bundle` fixture (ad-hoc signing, icns) |

### §12 Decisions (SD#)

| Decision | Test |
| --- | --- |
| SD2, SD37 | `file.test` |
| SD3 | `sd22-native`, `mailbox-native` |
| SD4, SD29, SD32 | `transport.test`, `denial.test` |
| SD5, SD39 | `factotum-native`, `hidetest` |
| SD6 | `mailbox-native` (grammar; the pinned `status=` spelling is a corpus TODO) |
| SD7 | `host-shell` (the interim contract is tested where it exists) |
| SD8 | `hidetest` |
| SD9 | `host-shell`, `sd22-native` |
| SD10/SD23 | `deeplink-native` |
| SD15, SD21, SD33 | `sd33-native`, `denial.test` |
| SD18 | `args.test` |
| SD22, SD28 | `sd22-native` |
| SD26, SD41 | `mouse-map-native`, `clipboard-native` (modifier rule is host-UX; corpus tests the grants, not the modifier) |
| SD27, SD35 | `clipboard-native`, `bridge.test.mjs` |
| SD29/SD31 driver interface | `host-sd31-root`, `host-sd31-term` |
| SD36+ graph/loader | `fbpspec-cross`, `host-graph` |

## Gaps (clauses without a test yet)

1. **§7 power/wake, durability bounds.** No macOS fixtures; blocked behind the platform's wake/suspend arcs.
2. **§8.1 remote-origin notification signature verification.** `notify-native` covers levels and gating only.
3. **§1.3 keyboard chord delivery (the raw SDL path).** The Cmd chords are covered through the grant hook; a scripted-SDL driver would close it.
4. **§2.6 crash-recovery (mid-write kill).** The flush path is covered on clean shutdown; a kill -9 mid-write recovery fixture is open.
5. **§6.3 Launch Services E2E stability.** The deep-link sections of `bridge.test.mjs` fail when an installed Volvelle owns the `volvelle://` scheme (LS routing is machine state, not host behavior). The test needs an LS-isolation strategy (a dedicated scheme or a registration reset) before it can gate.
6. **§6.5/§3 lock lifecycle** (`sys/ctl sleep/hibernate`, `sys/factotum/ctl lock`, `lock.rom`): deferred behind the lock arc (SPEC records the verbs as unimplemented).
7. **§2.3 remaining sys-tree files** (`sys/fonts/`, `sys/clock/ctl` wake arming): deferred behind their owning arcs.

The gaps are tracked in the host-conformance program's work document; each becomes a fixture as its arc lands.
