/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * trampoline.h — Spotlight/Dock launchers and CLI shims for installed
 * apps (docs/platform_macos.md, launcher.md §2.6). Idempotent: missing
 * bundles are created, stale ones (ROM bytes changed) regenerated, and
 * orphans whose app is gone are removed — so Syncthing/RRCP-synced app
 * trees self-heal on every machine. A registry file in the working root
 * tracks which bundles this host created, so user-owned bundles in the
 * same directory are never touched.
 */
#ifndef VOLVELLE_TRAMPOLINE_H
#define VOLVELLE_TRAMPOLINE_H

#include "icongen.h"

/* Resolves the host bundle path: /Applications/Volvelle.app, then
   ~/Applications/Volvelle.app, then the ~/.volvelle/host dotfile
   override. Returns the .app directory or NULL. */
const char *trampoline_host_app(void);

/* Reconciles ~/Applications/Volvelle/<Name>.app trampolines and
   ~/.local/bin/<id> CLI shims against the app tree:
   root: the Volvelle working root (the registry lives under state/)
   apps_dir: the app ROM directory (flat or <id>/<id>.rom layouts)
   fallback_glyph_path: volvelle.chr for apps without a tag-83 icon
   theme6_path: a .theme file for icon colors (NULL = HIG built-ins)
   Returns the number of bundles created or updated. */
int trampoline_reconcile(const char *root, const char *apps_dir,
	const char *fallback_glyph_path, const char *theme6_path, int night);

/* Finds the reconciled trampoline bundle's .icns for an app id into out
   (returns 0 when none exists yet). */
int trampoline_icns_for(const char *root, const char *id, char *out, size_t cap);

#endif
