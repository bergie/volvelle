/* Volvelle platform components — host environment seam.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * The volvelle-owned component groups (storage, clock, mailbox, and
 * later rns) never touch the platform directly: they reach file storage,
 * the clock and (later) the Reticulum transport through this C-compatible
 * vtable, bound once at network boot — the same "the registry binds an
 * adapter at boot" contract as the NoFlo variant's FsPort
 * (platform/web/noflo/lib/fs-port.js, docs/components.md §1, §7).
 *
 * The vtable is deliberately plain C so the same header serves the C++
 * MicroFlo components on desktop and the C-heavy ESP-IDF firmware later;
 * only the adapter implementation is per-platform (POSIX files today,
 * LittleFS/NVS on the T-Deck Max).
 *
 * All paths are relative to the working root; adapters reject escapes.
 * Bounded, synchronous, no allocation inside the vtable: callers own the
 * buffers, adapters never allocate on behalf of a component.
 */
#ifndef VOLVELLE_ENV_H
#define VOLVELLE_ENV_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* One directory entry from list(). Sorted by name, dotfiles skipped,
 * mirroring FsPort.listEntries. */
typedef struct VolvelleFsEntry {
	char name[64];
	int dir; /* 1 when the entry is a directory */
} VolvelleFsEntry;

typedef struct VolvelleFs {
	void *ud;
	/* Fills out[0..cap) with the children of path; returns the entry
	 * count, or -1 when the directory does not exist. */
	long (*list)(void *ud, const char *path, VolvelleFsEntry *out, long cap);
	/* Reads up to cap bytes; returns the byte count read, or -1 when
	 * the file does not exist. */
	long (*read)(void *ud, const char *path, uint8_t *out, long cap);
	/* Writes the bytes, creating parent directories. Returns 0 on
	 * success, non-zero on failure. */
	int (*write)(void *ud, const char *path, const uint8_t *data, long len);
	/* Removes a file (and then empty parent .kv directories when the
	 * adapter supports it). Returns 0 on success, non-zero on failure. */
	int (*remove)(void *ud, const char *path);
	/* 1 when the path exists, 0 otherwise. */
	int (*exists)(void *ud, const char *path);
} VolvelleFs;

/* The environment bound at network boot. Extensible: entropy and
 * transport vtables join here rather than becoming new seams. */
typedef struct VolvelleClock {
	void *ud;
	/* Wall-clock milliseconds since the Unix epoch; negative when the
	 * host has no valid time source (clock/ReadTime then fails with
	 * CLOCK_UNSET per docs/components.md §7). */
	long long (*unixMs)(void *ud);
	/* Formatted wall time, UTC and local. Buffers are caller-owned;
	 * both NUL-terminate and return 0 on success. isoUtc is
	 * "YYYY-MM-DDTHH:MM:SSZ"; local is "YYYY-MM-DD HH:MM" with no zone
	 * specifier (ship time). Adapters own the zone knowledge — the
	 * component stays arithmetic-free. */
	int (*isoUtc)(void *ud, char *out, long cap);
	int (*local)(void *ud, char *out, long cap);
} VolvelleClock;

/* The RNS transport seam (docs/components.md §5): the host owns the
 * Reticulum instance and its interfaces (the single transport owner,
 * docs/platform_macos.md); components only announce and dial through
 * this vtable. Bound when the host boots with Reticulum enabled; NULL
 * means the host booted without RNS and rns/* components degrade. */
typedef struct VolvelleRns {
	void *ud;
	/* Announces the host's 'volvelle.<aspect>' destination (SINGLE,
	 * inbound) with @nodeName as the announce app data. Returns the unix
	 * seconds of the announce, or negative when Reticulum is unavailable
	 * (components map that to an error envelope, never a crash). */
	long long (*announce)(void *ud, const char *aspect, const char *nodeName);
	/* The host identity's hash as 32 lowercase hex chars (NUL-terminated
	 * into out, cap bytes). Returns 0 on success, negative when RNS is
	 * unavailable. The rrcp/* components use it as the envelope src. */
	int (*identityHash)(void *ud, char *out, long cap);
} VolvelleRns;

typedef struct VolvelleEnv {
	const VolvelleFs *fs;
	const VolvelleClock *clock;
	const VolvelleRns *rns;
	/* The native working-root path (NUL-terminated, host-owned): for
	 * libraries that need real filesystems (the RRCP spool's atomic
	 * rename, fsync and mtime semantics exceed the vtable). Hosts
	 * without a native FS leave it NULL. */
	const char *rootPath;
} VolvelleEnv;

/* Binds the process environment before the network starts; passing NULL
 * restores the unbound state (components must then degrade per
 * docs/app.md §7.5 rather than crash). */
void volvelle_set_env(const VolvelleEnv *env);
const VolvelleEnv *volvelle_env(void);

#ifdef __cplusplus
}
#endif

#endif /* VOLVELLE_ENV_H */
