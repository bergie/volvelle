# SDK-B288 sysroot recipe

The toolchain is never committed. This recipe records the provenance, the fetch, and the verification. A Makefile target consumes it to populate the local cache.

## Provenance

| Field | Value |
| --- | --- |
| SDK | `SDK-B288`, the B288-generation toolchain (clang 7, C++17) |
| Source | PocketBook official GitHub org, `pocketbook/SDK_6.3.0`, branch `6.5` |
| URL | `https://github.com/pocketbook/SDK_6.3.0/archive/refs/heads/6.5.tar.gz` |
| SHA-256 | `8b4b21d30f9740640a7de970cc8f38a7f0d58ec475818c0aaf35551a7d1af508` (636 MB tarball) |
| SDK revision | `a58477e4a5e1 tip` (`hgid` in the extracted tree) |
| Target SoC | Allwinner B288 (Verse Pro PB6302 and the B288 device family) |
| Compiler | clang 7 (`clang++`), Apache-2.0 with the LLVM exception |
| Sysroot | Debian-derived userland, glibc, `libinkview.so` under `usr/local/lib/` |

## Fetch and extract

```sh
curl -L -o /tmp/sdk-65.tar.gz https://github.com/pocketbook/SDK_6.3.0/archive/refs/heads/6.5.tar.gz
shasum -a 256 /tmp/sdk-65.tar.gz   # must match the SHA-256 above
mkdir -p sysroots/sdk-b288
tar xzf /tmp/sdk-65.tar.gz -C sysroots/sdk-b288 --strip-components=2
# archive layout: SDK_6.3.0-6.5/SDK-B288/<tree> -> lands directly in sdk-b288/
```

Verified layout after extraction:

```sh
bin/ usr/bin/clang            # host compiler driver, x86_64 Linux ELF
usr/arm-obreey-linux-gnueabi/bin/clang      # target wrapper
usr/arm-obreey-linux-gnueabi/sysroot/usr/local/include/inkview.h
usr/arm-obreey-linux-gnueabi/sysroot/usr/local/lib/libinkview.so
config.cmake  share/cmake/modules/FindInkview.cmake
```

The compiler binaries are x86_64 Linux ELF: they run on macOS only inside a Linux VM (Lima, with Rosetta translating x86_64 user space on Apple Silicon). The repo directory is mounted into the VM, so the Makefile targets run unchanged.

`git status` must always show only this file under `sysroots/`; the cache directory is gitignored.

The cache directory `sysroots/sdk-b288/` is gitignored. Only this recipe file is committed.

## License conditions (assessment 2026-12, see the bring-up plan)

1. No SDK blob, sysroot copy, or `libinkview.so` is committed or redistributed.
2. The `.app` ships the Volvelle binary and ROMs only; InkView stays the device's runtime library.
3. Build-time link checks run against a locally cached `libinkview.so` stub (the KOReader bincheck pattern); the stub lives in the gitignored cache.
4. If PocketBook ever objects, the fallback is their application-distribution process, never an InkView modification.
