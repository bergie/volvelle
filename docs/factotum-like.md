Varvara Factotum & Multi-Principal Capability Specification (factotum-like.md)
 * Degree: 100K ([Kelvin versioning](https://wiki.xxiivv.com/site/kelvin_versioning.html))
 * Status: Working Specification
 * License: CC0 1.0 Universal (Public Domain Dedication)
## 1. Overview & Design Goals
This specification defines factotum/, a Plan 9-inspired (via [factotum(4)](https://9p.io/magic/man2html/4/factotum)) cryptographic agent and capability-enforcement interface for Varvara/Uxn host runtimes (including embedded microcontrollers such as the ESP32-S3, POSIX/desktop hosts, and browser hosts).
Uxn virtual machines provide 64 KiB of main memory and a 16-bit stack architecture. Implementing elliptic-curve cryptography, key derivation, and capability verification inside Uxntal bytecode is slow, memory-intensive, and error-prone. factotum/ removes all private key material and cryptographic primitives from Uxn ROMs by exposing a synthetic filesystem interface over Varvara's standard File device (0xa0).
Core Principles
 * Zero Secret Exposure: Private keys, symmetric secrets, and passwords reside exclusively in isolated host memory (or hardware secure elements) and are never readable by Uxn ROMs.
 * Three-Party Provenance: Every cryptographic operation is evaluated at the intersection of three distinct principals: the User (resource owner), the Device (hardware host), and the Software (identified by ROM bytecode hash and optional cryptographic Author signature).
 * Author-Declared Least Privilege: Signed ROM releases declare the maximum capability envelope required by their design. Effective runtime authority is strictly the intersection of User Policy, Author Manifest, and Device Context.
 * Idiomatic Plan 9 & Varvara I/O: Sessions are allocated via a clone file into per-session ctl (ASCII line-oriented control/status) and data (raw binary payload) pairs. This eliminates hex/Base64 parsing and file-descriptor tracking in 16-bit Uxntal.
 * User Sovereignty: The security system protects the user (from potentially malicious third-party software and from external parties), never the computer from its owner. There is no concept of sideloading: any ROM the user has, however it arrived, can be run. Confirmation flows and policy defaults gate *untrusted provenance*. They inform rather than restrict, and the user can always grant or relax policy for their own software (§5.1).
 * Host-Side Crypto Agility: ROMs and the Uxn VM are frozen artifacts. The cryptographic suite is not. Algorithm evolution (new parameters, post-quantum or hybrid suites) happens inside the host Factotum as *new proto names* in the versioned registry (§4), never by redefining a registered proto. A ROM binary compiled today therefore keeps its security contract for the life of the hardware.
## 2. Multi-Principal Provenance & Trust Model
When a host launcher loads a .rom binary, it establishes a Provenance Record before mounting the synthetic factotum/ directory into the ROM's sandboxed working directory.
### 2.1 Principals
 * User (user): The human operator's root [Ed25519](https://www.rfc-editor.org/rfc/rfc8032)/[X25519](https://www.rfc-editor.org/rfc/rfc7748) Reticulum identity hash (16-byte hash, 32 hex chars).
 * Device (device): The physical or virtual host's Ed25519 identity hash (stored in hardware NVS, TPM, or host keystore).
 * ROM Bytecode (rom_sha256): The SHA-256 digest of the raw .rom image loaded into Uxn main memory (bytes 0x0100 through EOF).
 * Author (author): Optional public key identifying the software publisher, verified via a detached or embedded rngit release manifest. The key's algorithm and byte length are declared by the manifest's sig-algo line (§2.2). sig-algo=ed25519 means a 32-byte key (64 hex chars).
### 2.2 Signed vs. Anonymous ROMs
Signed ROM Releases
A signed ROM release accompanies the .rom binary with an author-signed manifest (for example <name>.rom.sig or an rngit release tag) formatted in Plan 9 [ndb](https://9p.io/magic/man2html/6/ndb) attribute-value syntax:
rom_sha256=4b825dc642cb6eb9a060e54bf8d69288fbee49041234567890abcdef12345678
graphs_sha256=5a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f6a7b8c9de0f1a2b3c4d5
schemas_sha256=6b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6
app=lxmf
version=128K
author=8f3a1c9b2e4d7011aabbccddeeff00112233445566778899aabbccddeeff0011
needs=ed25519:sign?scope=lxmf lxmf-paper:seal lxmf-paper:unseal
sig-algo=ed25519
sig=91e4...<128-hex-char-ed25519-signature>

 * sig-algo is the manifest signature's algorithm ID: it declares the interpretation and byte length of both author= (public key) and sig= (detached signature). Algorithm IDs are the registered proto names of §4 (ed25519 today, post-quantum or hybrid IDs per [proposals.md](proposals.md) P4). It is REQUIRED from day one. A manifest without it cannot be verified.
 * sig is computed over the canonical UTF-8 bytes of all preceding lines in the manifest (sig-algo included).
 * If sig verifies against author and rom_sha256 matches the loaded binary, the host attests both author=<pubkey> and app=<name>, and caps the ROM's maximum possible permissions to the needs list.
 * If signature verification fails (including an unknown or unimplemented sig-algo, which cannot be checked), the host MUST refuse execution or downgrade the ROM to Anonymous with an explicit warning.
Anonymous / Unsigned ROMs
If no valid release signature is present:
 * The host sets author=none, app=unknown, and pins provenance strictly to rom_sha256=<hash>.
 * Anonymous ROMs have no author-declared manifest. Every capability request is evaluated directly against User Policy and defaults to requiring interactive user confirmation (needconfirm) or denial.
### 2.3 Capability Intersection & Dacar Integration
The host binds an attenuated @reticulum/dacar capability token to the ROM's factotum/ mount. For any session request, factotum computes the effective capability set:
 * A ROM may optionally pass a narrower Dacar token via cap=<token> during session setup to attenuate its own privileges further (for example scoping a commit signature to a single repository), but it can never escalate beyond its launcher-bound intersection.
 * When minting or signing tokens destined for remote smart-hosts (such as UUCP/RNCP batch jobs), factotum embeds the three-party provenance chain (user, device, author, rom_sha256) into the Dacar caveats so remote nodes can enforce provenance-aware authorization.
## 3. Virtual Filesystem Namespace (factotum/)
All paths under factotum/ (relative to the ROM's working directory) are synthetic files served by the host runtime via Varvara's File device (0xa0). The mount is optional: hosts without Factotum simply omit the directory, and ROMs MUST treat a failed factotum/ctl read as an empty capability set and degrade accordingly (app.md §7.5).
factotum/
├── ctl              # Read-only ndb listing of public keys & capabilities visible to this ROM
├── clone            # Read-only session allocator. Returns a 2-hex-digit session ID (for example "00\n")
├── 00/              # Dynamically allocated session directory
│   ├── ctl          # ASCII line-oriented commands & status responses
│   └── data         # Raw binary input/output payload buffer
└── 01/
    ├── ctl
    └── data

(Note: Administrative files needkey and confirm are mounted exclusively inside the privileged system ROMs' sys/ namespace and MUST NOT be exposed to unprivileged application ROMs.)
### 3.1 factotum/ctl (Public Key Discovery)
Reading factotum/ctl returns zero or more lines in ndb format describing keys and capabilities available to the calling ROM's provenance. Secret attributes (prefixed with ! internally) are stripped.
proto=ed25519 role=sign user=bergie dest=8f3a1c9b2e4d7011aabbccddeeff0011 scope=lxmf
proto=lxmf-paper role=seal user=bergie
proto=lxmf-paper role=unseal user=bergie
proto=dacar role=cap scope=rngit:notes expires=1798761600

An empty read indicates that the ROM has no cryptographic capabilities granted.
### 3.2 factotum/clone (Session Allocation)
Reading factotum/clone allocates a free session slot (00 through ff, maximum 256 concurrent sessions per ROM) in the INIT state and returns a 3-byte ASCII response consisting of two lowercase hex digits followed by \n (for example 00\n).
 * If no slots are available, reading clone returns err busy\n (or sets File/success to 0x0000).
 * Hosts MUST automatically close and reclaim all session slots belonging to a ROM when that ROM terminates or resets.
### 3.3 factotum/<id>/ctl (Session Control & Status)
ctl accepts ASCII command lines terminated by \n (0x0a) and returns ASCII status lines terminated by \n.
Commands Written to ctl
 * start proto=<name> role=<role> [key=value ...]\n
   Initializes the cryptographic protocol and validates Dacar capabilities. Resets any prior state in the session.
 * reset\n
   Clears internal input/output buffers while preserving the negotiated start parameters and capability check.
 * close\n
   Zeroizes session buffers and frees the <id> slot immediately.
Status Responses Read from ctl
Every status response begins with a deterministic single-character ASCII prefix so Uxntal ROMs can branch on byte 0 without string tokenization:
| Byte 0 | Prefix | Meaning | Example |
|---|---|---|---|
| 0x6f ('o') | ok | Session ready or operation succeeded. Optional key=val metadata follows | ok\n or ok src=4d12e8... sig=valid\n |
| 0x65 ('e') | err | Operation failed or capability denied. Reason code follows | err cap-denied\n or err bad-sig\n |
| 0x6e ('n') | needconfirm / needkey | Blocked awaiting interactive user confirmation or key unlock in system shell | needconfirm\n |
Standard err reason codes:
 * err cap-denied: Requested proto, role, or scope is outside the ROM's effective Dacar capability intersection.
 * err bad-proto: Unknown proto or unsupported role.
 * err bad-param: Missing or malformed key=value attribute.
 * err bad-length: Input written to data did not match expected byte length.
 * err bad-sig: Cryptographic signature or MAC verification failed.
 * err user-denied: User explicitly rejected an interactive confirm prompt.
 * err state: data read/write attempted before start succeeded.
### 3.4 factotum/<id>/data (Raw Binary Payload)
data carries raw, unencoded binary bytes directly between Uxn memory and host cryptographic routines.
 * Write phase: The ROM writes input bytes to factotum/<id>/data using one or more File/write calls. For streaming hash-and-sign operations, consecutive File/write calls append to the internal digest state until data is read.
 * Transition & Read phase: Performing File/read on factotum/<id>/data finalizes the cryptographic operation and streams the raw binary result into Uxn RAM (returning File/success = 0x0000 at EOF).
 * Error handling on data: If finalization fails (for example invalid signature during unseal or verify), File/read on data returns 0 bytes (File/success = 0x0000), and reading ctl yields the exact err <reason>\n line.
## 4. Protocol Modules & Algorithm Registry (proto)
Proto names are Volvelle's algorithm identifiers. Each name in the registry below pins an exact algorithm suite, parameter set, wire format, and byte length. That includes the interpretation and length of every key-bearing start attribute (for example pub=) and data payload. The semantics of a registered name never change. Crypto-agile evolution (post-quantum or hybrid suites, [proposals.md](proposals.md) P4) is additive: new algorithm IDs are registered as new proto names and implemented host-side, so ROMs and the VM stay frozen while the Factotum changes. A start naming an unregistered proto fails with err bad-proto, and a host MUST NOT silently reinterpret a registered name.

All compliant factotum hosts MUST implement the four required protocol modules below for as long as the platform exists. Frozen ROM binaries depend on the first three, and host-owned at-rest stores depend on the fourth (§4.4). Hosts MAY implement additional registered modules. A fifth module, kosync, is deferred pending a native kosync-over-Reticulum design and lives as a proposal ([proposals.md](proposals.md) P3), not a requirement.

| proto | Pinned suite | Roles | Status |
|---|---|---|---|
| ed25519 | [RFC 8032](https://www.rfc-editor.org/rfc/rfc8032) Ed25519 with SHA-256 pre-hash in digest/stream modes | sign, verify | Required |
| dacar | Dacar capability token format (tokens are self-describing, §4.2) | attenuate, verify | Required |
| lxmf-paper | LXMF paper message cryptography (packets are self-describing, §4.3) | seal, unseal | Required |
| aead | Host-store encryption at rest: [AES-256-GCM](https://www.rfc-editor.org/rfc/rfc5116), 96-bit random nonce, self-describing blob (§4.4) | encrypt, decrypt | Required (host stores, ROM-invisible) |
| kosync | Deferred pending a native kosync-over-Reticulum design | auth | Proposal (P3) |
| PQ / hybrid | for example ML-DSA signing, ML-KEM-based sealing, and hybrid classic+PQ composites | none | Proposal (P4) |
### 4.1 proto=ed25519 (Digital Signatures)
Role: sign
 * start attributes: proto=ed25519 role=sign user=<id_or_alias> [scope=<scope>] [mode=digest|stream|raw] [cap=<token>]
   * mode=digest (default): data expects an exact 32-byte SHA-256 digest. The signature is over the digest, that is, over SHA-256(message). Verifiers must hash the message before checking.
   * mode=stream: data accepts arbitrary-length raw bytes streamed across one or more File/write calls. The host computes SHA-256 internally before signing. Semantically identical to mode=digest: the signature is over SHA-256(message), not the message.
   * mode=raw: data is the exact message to sign. The signature is over these bytes directly, with no hashing. This is the mode for verifiers that expect a signature over the message itself (Reticulum, git-style commit signing). Raw mode is bounded by the host streaming buffer: hosts MUST accept at least 4,096 bytes and MAY reject larger inputs with err bad-length rather than silently hashing.
 * data input: 32 bytes (mode=digest), N bytes (mode=stream), or the message bytes up to the host's raw-mode bound (mode=raw).
 * data output: 64-byte raw Ed25519 signature.
 * ctl status after read: ok\n or err <reason>\n.
Role: verify
 * start attributes: proto=ed25519 role=verify pub=<64-hex-pubkey> [mode=digest|stream|raw]
 * data input: 64-byte raw Ed25519 signature followed immediately by the 32-byte SHA-256 digest (mode=digest), N message bytes (mode=stream), or the message bytes themselves (mode=raw, subject to the same raw-mode bound as role=sign).
 * data output: 0 bytes.
 * ctl status after read: ok\n if valid, err bad-sig\n if invalid.
### 4.2 proto=dacar (Capability Delegation & Verification)
Dacar tokens are self-describing: the token carries its own format version and the algorithm IDs of any embedded key material. Hosts MUST reject tokens that declare unrecognized versions or key algorithms (err bad-sig). The proto=dacar identifier itself never changes meaning. Post-quantum or hybrid Dacar key suites arrive as new registry entries, not new interpretations of this proto.
Role: attenuate
Derives a narrower @reticulum/dacar capability token from an existing capability held by the session.
 * start attributes: proto=dacar role=attenuate [cap=<parent_token>] [scope=<subscope>] [expires=<unix_ts>] [audience=<dest_hex>]
 * data input: Optional additional ndb caveat lines (0 or more bytes).
 * data output: Raw binary (MsgPack) attenuated Dacar capability token.
 * ctl status after read: ok\n or err cap-denied\n.
Role: verify
Verifies a received Dacar capability chain against trusted root keys and the current host clock.
 * start attributes: proto=dacar role=verify [scope=<required_scope>]
 * data input: Raw binary Dacar capability token.
 * data output: 0 bytes.
 * ctl status after read: ok issuer=<hex> subject=<hex> scope=<scope>\n or err <reason>\n.
### 4.3 proto=lxmf-paper (LXMF Paper Message Sealing & Unsealing)
Implements [LXMF](https://github.com/markqvist/LXMF) paper message cryptography (single-use ephemeral X25519 ECDH key agreement, [HKDF-SHA256](https://www.rfc-editor.org/rfc/rfc5869) key derivation, and [Fernet](https://github.com/fernet/spec) AES-128-CBC + HMAC-SHA256 authenticated encryption, wrapped with Ed25519 sender signature). The sealed artifact is an upstream LXMF packet: its format version and cryptography are declared inside the packet itself, and proto=lxmf-paper is Volvelle's algorithm ID binding Factotum to that suite. ROMs treat sealed and unsealed bytes as opaque. Lengths come from File/success, never from assumptions about the underlying algorithms. A post-quantum or hybrid paper-message suite will be a new proto (P4), not a reinterpretation of this one.
Role: seal
 * start attributes: proto=lxmf-paper role=seal dest=<32-hex-dest-hash> user=<id_or_alias> [format=uri|raw]
   * format=uri (default): Outputs ASCII lxm://<base64url> string suitable for QR rendering or text export.
   * format=raw: Outputs raw binary encrypted LXMF paper packet bytes.
   * The host resolves dest to its X25519 public encryption key via Reticulum's known-destinations store or the host contacts store (contacts/peers.ndb).
 * data input: Canonical LXMF payload bytes (timestamp + MsgPack [title, content, fields]).
 * data output: Sealed lxm://... ASCII bytes (format=uri) or raw packet bytes (format=raw).
 * ctl status after read: ok dest=<32-hex>\n or err unknown-dest\n.
Role: unseal
 * start attributes: proto=lxmf-paper role=unseal user=<id_or_alias>
 * data input: Either an ASCII lxm://... URI (whitespace trimmed) or raw binary LXMF paper packet bytes (auto-detected by checking for the lxm:// prefix).
 * data output: Decrypted canonical LXMF payload bytes.
 * ctl status after read: ok src=<32-hex-source-hash> sig=valid\n (or sig=unknown if sender's signing key is not cached, or err bad-sig\n / err decrypt-failed\n).

### 4.4 proto=aead (Host Store Encryption at Rest)

Authenticated symmetric encryption for host-owned at-rest stores. The context engine's event ring, learned counter tables, and derived caches (`context.md` §4.1) are its first consumer. Key material derives from the host keystore master (HKDF-SHA256, one derived key per store name) and never crosses a session boundary. ROMs never see this proto, and graphs reach it only through `factotum/*` platform components (`utility.md` §7.14). Blobs are self-describing: a header naming the algorithm suite and store precedes nonce, ciphertext, and tag. At-rest agility therefore follows the registry rule: a future suite registers as a new proto, and old blobs stay readable by their declared suite. Symmetric 256-bit AEAD is Grover-resistant. Post-quantum migration concern applies to asymmetric suites ([proposals.md](proposals.md) P4), not this one.

Role: encrypt
 * start attributes: proto=aead role=encrypt store=<store_name> [context=<hex_ad>]
   * store names the store whose derived key encrypts the blob (for example `context/ring` and `context/counters`). The context attribute is optional associated data bound into the blob header.
 * data input: N bytes of plaintext (streamed in bounded writes).
 * data output: Self-describing blob: algorithm ID, store name, nonce, ciphertext, 128-bit tag.
 * ctl status after read: ok\n or err <reason>\n.
Role: decrypt
 * start attributes: proto=aead role=decrypt store=<store_name>
 * data input: A self-describing blob previously emitted by role=encrypt.
 * data output: The plaintext bytes, or 0 bytes on failure.
 * ctl status after read: ok\n or err decrypt-failed\n (wrong store key, tampered tag, or unrecognized suite).

### 4.5 The Host Keyring

The keyring is the set of key files Factotum owns under the host data root, all mode `0600` and never mounted into any ROM's view. Load-or-mint applies to each: a file that is absent is minted with fresh random material on first use, so every host boots to a working keyring with no interactive setup, and hosts minted from backup restores simply reuse the restored material.

| File | Size | Content |
|---|---|---|
| `sys/rns/identity.key` | 64 | The user's RNS identity private key (X25519 ‖ Ed25519 halves). One writer: Factotum mints it when absent, and the Reticulum transport loads the same file at boot |
| `sys/factotum/master.key` | 32 | The AEAD keystore master (§4.4 derives per-store keys from it with HKDF-SHA256) |
| `sys/factotum/ns.salt` | 32 | The RRCP namespace privacy salt (RRCP SPEC §3.1), provisioned out-of-band to peers that sync the namespace. Hosts not provisioned with a shared salt stay mutually invisible by design |

Provisioning builds on the keyring (the self-anchored default): the Ed25519 signing half of `sys/rns/identity.key` is the owner seed that mints Dacar/RRCP grants, and `ns.salt` scopes the sync namespace. Hosts provisioned by another device replace the seed and salt with provisioned material. The RRCP node daemon fail-closes (receive-only, mints nothing) when neither exists.

## 5. Host Policy & Interactive Confirmation (policy.ndb & confirm)
### 5.1 Host Policy Configuration (policy.ndb)
Hosts configure per-user authorization rules in the Factotum policy file, policy.ndb in the host's own configuration tree, never mounted into any ROM's view. Records are ndb records evaluated top-to-bottom (the first matching rule applies). Policy gates *provenance*, not the owner. Its purpose is protecting the user from third-party software and external parties (§1 User Sovereignty), and the user may always relax or extend it for their own software:
# Self-authored signed ROMs: unattended access to declared manifest needs
author=8f3a1c9b2e4d7011aabbccddeeff00112233445566778899aabbccddeeff0011
	action=allow confirm=no

# Trusted community author: allow reader/editor apps, deny messaging keys
author=3c91f0a4b7d211889900aabbccddeeff11223344556677889900aabbccddeeff
	app=read proto=kosync action=allow confirm=no
	action=deny

# Anonymous / unsigned ROMs: require physical confirmation per session
author=none
	proto=ed25519 role=sign action=allow confirm=yes
	action=deny

### 5.2 Interactive Confirmation Flow
When a rule specifies confirm=yes (or a key carries a confirm attribute):
 * start transitions the session to NEED_CONFIRM and immediately returns needconfirm\n when ctl is read.
 * The host runtime notifies the privileged system shell via the host-internal confirm control file (never mounted inside any ROM's factotum/), rendering a modal prompt displaying:
   * ROM filename and rom_sha256 prefix
   * Author status (Signed: <alias> or UNSIGNED / ANONYMOUS)
   * Requested operation (proto, role, scope)
 * Subsequent reads of factotum/<id>/ctl continue returning needconfirm\n until the user approves (ok\n) or rejects (err user-denied\n) via physical input.
## 6. Uxntal Reference Pattern
The following minimal Uxntal sequence demonstrates allocating a session, signing a 32-byte SHA-256 digest in mode=digest, and checking byte 0 of ctl:
|10 @Console &vector $2 &read $1 &pad $5 &write $1 &error $1
|a0 @File &vector $2 &success $2 &stat $2 &delete $1 &append $1 &name $2 &length $2 &read $2 &write $2

( 1. Allocate session via factotum/clone )
;clone-path .File/name DEO2
#0003 .File/length DEO2
;sid-buf .File/read DEO2          ( sid-buf now holds "00\n" )

( Copy 2-byte session ID into ctl-path and data-path templates )
;sid-buf LDA2 ;ctl-path #0009 ADD2 STA2
;sid-buf LDA2 ;data-path #0009 ADD2 STA2

( 2. Write start command to factotum/<id>/ctl )
;ctl-path .File/name DEO2
;start-cmd-end ;start-cmd SUB2 .File/length DEO2
;start-cmd .File/write DEO2

( 3. Check ctl response byte 0 == 'o' [0x6f] )
#0040 .File/length DEO2
;status-buf .File/read DEO2
;status-buf LDA #6f NEQ ,&denied JCN

( 4. Write 32-byte digest to factotum/<id>/data )
;data-path .File/name DEO2
#0020 .File/length DEO2
;digest-buf .File/write DEO2

( 5. Read 64-byte Ed25519 signature from factotum/<id>/data )
#0040 .File/length DEO2
;sig-buf .File/read DEO2
.File/success DEI2 #0040 NEQ2 ,&denied JCN

( 6. Close session )
;ctl-path .File/name DEO2
#0006 .File/length DEO2
;close-cmd .File/write DEO2
BRK

&denied
	( Handle err / needconfirm in status-buf )
	BRK

@clone-path "factotum/clone $1
@ctl-path   "factotum/00/ctl $1
@data-path  "factotum/00/data $1
@start-cmd  "start 20 "proto=ed25519 20 "role=sign 20 "user=bergie 0a
@start-cmd-end
@close-cmd  "close 0a
@sid-buf    $4
@status-buf $40
@digest-buf $20
@sig-buf    $40

The hard-coded 32- and 64-byte sizes are correct because proto=ed25519 pins them (§4). ROMs never negotiate crypto lengths. That pinning is what keeps a frozen ROM binary working across host-side crypto evolution. Future algorithms are new proto names with their own pinned lengths, not changed meanings of existing ones.
## 7. Security Considerations
 * Path Traversal Prevention: Hosts MUST reject session IDs containing ., /, or characters outside [0-9a-f] and ensure factotum/<id>/ cannot escape the session table.
 * Memory Zeroization: Hosts MUST zeroize data buffers, ephemeral X25519 scalars, and derived symmetric keys immediately upon close, reset, or ROM termination.
 * Replay & Cross-Protocol Confusion: proto=ed25519 keys scoped to lxmf MUST NOT be usable to sign rngit commits or Dacar tokens unless explicitly permitted by both User Policy and the ROM's signed Author Manifest.
 * Embedded Resource Constraints: On microcontroller targets (for example ESP32-S3), hosts MAY cap concurrent sessions per ROM (minimum 4 slots) and maximum streaming data buffer size (minimum 4,096 bytes) while still supporting mode=stream incremental hashing for arbitrarily large files.
 * Algorithm IDs, not magic byte lengths: every Volvelle-defined format that stores or transports key material, signatures, or ciphertexts carries an explicit algorithm ID (the manifest's sig-algo, §2.2, and the registry proto names of §4). A future post-quantum or hybrid suite (P4) is a new ID, never a reinterpretation of stored artifacts. Opaque names (RNS identity and destination hashes) deliberately carry no algorithm ID. The host resolves them, so identity-suite evolution never strands stored contacts, threads, or provenance records.
