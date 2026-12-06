/* POSIX file adapter for the Volvelle host environment (VolvelleFs).
 * SPDX-License-Identifier: EUPL-1.2
 *
 * The per-platform seam: on macOS the working root is a directory on a
 * POSIX filesystem (the per-app working root under apps/<id>/); on the
 * T-Deck Max the same vtable is implemented over LittleFS/NVS. Paths are
 * relative to the bound root and escapes are rejected before the syscalls.
 */
#ifndef VOLVELLE_FS_PORT_POSIX_H
#define VOLVELLE_FS_PORT_POSIX_H

#include "volvelle_env.h"

#ifdef __cplusplus
extern "C" {
#endif

/* Binds @root as the working root; copies the path. The returned adapter
 * is statically owned (one per process — the VolvelleFs vtable has no
 * destructor contract). */
const VolvelleFs *fs_port_posix(const char *root);

/* The context-engine capture hook (context.md §3.2): every File-device
 * read of >0 bytes and every write invokes @fn with the root-relative
 * path. The engine applies the exclusion list, blacklist, and dwell
 * filter — the hook itself fires unconditionally. NULL disables. */
typedef void (*fs_capture_fn)(void *ud, const char *path, int is_write, long bytes, int existed);
void fs_port_set_capture(fs_capture_fn fn, void *ud);

#ifdef __cplusplus
}
#endif

#endif /* VOLVELLE_FS_PORT_POSIX_H */
