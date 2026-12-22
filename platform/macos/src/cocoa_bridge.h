/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * cocoa_bridge.h — the C surface volvelle-host calls into the Cocoa layer
 * (docs/platform_macos.md stage 3). The bridge:
 *   - registers Apple-event handlers for .rom document opens and
 *     volvelle:// deep links (kAEOpenDocuments / kAEGetURL), queued for
 *     the host loop to drain — it does not touch NSApp.delegate, which
 *     SDL owns
 *   - bridges .snarf (app.md §4.3) to NSPasteboard, using the pasteboard
 *     changeCount as the direction arbiter
 *   - maps the system Light/Dark appearance onto the HIG Day/Night theme
 *     by writing .theme when the user does not own one
 *   - resolves the Volvelle data root (env override for tests)
 */
#ifndef VOLVELLE_COCOA_BRIDGE_H
#define VOLVELLE_COCOA_BRIDGE_H

#include <stddef.h>

/* Queue setup; call before anything else. */
int cocoa_init(void);

/* Chains the open-handling delegate onto SDL's; call after SDL_Init. */
void cocoa_install_delegate(void);

/* Re-registers the kAEGetURL handler after SDL3AppDelegate's lazy
   registration replaces ours — call from the first pump_events. */
void cocoa_reinstall_url_handler(void);

/* Drains the Apple event queue through the NSApplication run loop —
   SDL3's event pump doesn't dispatch Apple events. */
void cocoa_pump_apple_events(void);

/* Test-mode: with the window hidden, also keep the app out of the
   foreground (no Dock icon steal, no focus grab). Real launches stay
   foregrounded. Call right after cocoa_init. */
void cocoa_set_hidden(int hidden);

/* Queues a ROM open from C (the SDL_DROPFILE path mirrors the Apple-event
   handler's queue). Install variant: a ROM dropped into the window
   installs into the app tree before running (docs/platform_macos.md). */
void cocoa_queue_rom(const char *rom_path);
void cocoa_queue_rom_install(const char *rom_path);

/* Queued opens: drains one item per call. A ROM open returns 1 with
   path filled (absolute or as delivered) and install set (run the
   install-into-app-tree step first); a deep link returns 2 with the
   percent-decoded slug and the translated `open` request text. */
int cocoa_pending(char *out, size_t cap, char *out2, size_t cap2, int *install);

/* System appearance: "day" or "night". */
void cocoa_appearance(char *out, size_t cap);

/* Writes/refreshes the HIG theme file (6 raw bytes) for the current
   appearance, unless the user owns .theme. owns flag: set by the host to
   1 after the bridge wrote one, so later appearance changes rewrite it. */
void cocoa_write_theme(const char *cwd, int *owns);

/* .snarf bridge (SPEC.md §8.4, gesture-gated): the host never writes
   clipboard content into ROM-visible files and never pushes on file
   change alone — the clipboard module's chord grants decide, and the
   core bridge callbacks carry the content. cocoa_clipboard_get/set are
   the pasteboard surface the callbacks use; cocoa_snarf_pull only
   samples the changeCount (the bridge's own awareness), writing
   nothing. cocoa_snarf_push remains for the CLI's OSC 52 flow.
   VOLVELLE_PASTEBOARD_NAME selects a custom pasteboard for tests. */
int cocoa_snarf_push(const char *path);
int cocoa_snarf_pull(const char *path);
size_t cocoa_clipboard_get(char *out, size_t cap);
void cocoa_clipboard_set(const char *buf, size_t len);

/* Volvelle data root: $VOLVELLE_ROOT, else
   ~/Library/Application Support/Volvelle. */
int cocoa_data_root(char *out, size_t cap);

/* (the install prompt is gone: double-click runs in place, a window
   drop installs — see cocoa_queue_rom_install) */

/* Updates the Dock icon from an .icns path (bundle mode: the shell's own
   icns, or the foreground app's trampoline). Ignored without a bundle. */
void cocoa_set_dock_icon(const char *icns_path);

/* The macOS menu bar, built from the foreground ROM's manifest table
   (docs/hig.md §8.1): the app menu (About <title> from the metadata
   block) plus one submenu per manifest category; entries carry their
   (modifier, key) shortcut and invoke the ROM's routine on selection.
   Rebuild per app swap; ignored when not safe to touch the menu. */
typedef void (*cocoa_menu_invoke_fn)(void *ctx, unsigned int routine);
void cocoa_menu_load(const unsigned char *rom, size_t len,
                     cocoa_menu_invoke_fn invoke, void *ctx);

/* Rebuilds the menu from the cached ROM when SDL3 has replaced it;
   call every pump (cheap). */
void cocoa_menu_check(void);

/* The ROM's 4-color screen palette (0xffRRGGBB) for the icon render. */
void cocoa_menu_set_palette(const unsigned int *colors);

#endif
