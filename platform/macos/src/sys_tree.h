/* sys_tree — the shared `sys/` virtual filesystem (launcher.md §2).
 * SPDX-License-Identifier: EUPL-1.2
 *
 * The host synthesizes flat UTF-8 `key:value` state files under `sys/`,
 * consumes control files written by ROMs, and routes plumb messages —
 * the platform-as-intermediary layer between ROMs and host services.
 *
 * The tree lives ONCE at the host's data root (the transport owner's
 * home, docs/platform_macos.md) and is mounted into each ROM's working
 * directory as a `sys` symlink — a host detail, invisible to ROM code
 * (launcher.md §1). All synthetic updates stage through `.tmp` siblings
 * and rename atomically (§2.9), so readers never observe a partial file.
 *
 * Mount policy (§1): system ROMs see the full tree; foreground app ROMs
 * receive only the subtrees their provenance grants — `sys/plumb` and
 * `sys/ui/font-scale` today, `sys/factotum` when Factotum is granted.
 * Control files are host-consumed either way; they are not app state.
 */
#ifndef VOLVELLE_SYS_TREE_H
#define VOLVELLE_SYS_TREE_H

#include <stddef.h>

/* Mount policy bits for a ROM's working root. */
#define SYS_MOUNT_FULL 0xffff  /* system ROMs: the whole tree */
#define SYS_MOUNT_APP 0x0001   /* apps: sys/plumb + sys/ui only */
#define SYS_MOUNT_FACTOTUM 0x0002 /* apps: + sys/factotum when granted */

/* Creates <dataRoot>/sys/ (the shared tree) and its state files, and
 * mounts the tree into @root (a symlink on symlink-capable hosts, a
 * materialized copy of the granted subtrees otherwise). Idempotent.
 * Returns 0 on success. */
int sys_tree_mount(const char *dataRoot, const char *root, unsigned policy);

/* Refreshes the host-state files (clock, rns, rrccp spool stats) from
 * live host state. Cheap; call from the host loop on a slow cadence. */
void sys_tree_refresh(void);

/* Consumes control files written by ROMs: `sys/ctl` (exec), `sys/plumb`
 * (dispatch), `sys/fs/mv` (atomic rename), `sys/radio/ctl` (state
 * machine — stored, applied on the radio side). Call from the host loop.
 * Returns 1 when a ctl/plumb dispatch changed the foreground ROM. */
int sys_tree_poll(void);

/* The dispatch callback the host registers: exec a ROM by system-tree
 * path (sys/ctl) or deliver a plumb `open` request to a resolved app
 * (sys/plumb). The host owns VM #2 and app resolution. */
typedef void (*sys_tree_exec_fn)(void *ctx, const char *treePath);
typedef void (*sys_tree_plumb_fn)(void *ctx, const char *slug, const char *request);
void sys_tree_set_dispatch(sys_tree_exec_fn execFn, sys_tree_plumb_fn plumbFn, void *ctx);

/* Scopes sys/fs/mv renames to the foreground ROM's working root
 * (launcher.md §2.9); pass NULL to fall back to the shared tree. */
void sys_tree_set_writer_root(const char *root);

/* Registers a system ROM (launcher.md §12: sys/roms/ holds the three
 * replaceable chrome ROMs). Materialized as sys/roms/<name> symlinks
 * so sys/ctl exec and any ROM can address them by tree path. */
#define SYS_ROMS_MAX 8
void sys_tree_set_rom(const char *name, const char *path);

#endif
