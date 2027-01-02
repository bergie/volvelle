/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * volvelle-host — the Volvelle GUI host for macOS (docs/platform_macos.md).
 *
 * Dual-VM topology (launcher.md §1.1): VM #1 runs sys/roms/status.rom as
 * the resident W×16 chrome strip; VM #2 is the foreground ROM (launcher
 * or an installed app) in W×(H-16). The host composites both framebuffers
 * and presents once. Touch routes to VM #1 when y < 16, VM #2 otherwise
 * (y - 16); keyboard goes to the focused VM; Alt+Space toggles the strip
 * and moves focus. Restart-on-halt applies to VM #2 (single-ROM relaunch
 * semantics); a halted status VM is rebooted defensively.
 *
 * v1 is pure SDL2 behind the renderer vtable; the Cocoa bridge (openURLs,
 * pasteboard, appearance) is stage 3. The M1 status contract applies: the
 * host writes status.txt (ctx:) into the shared working directory.
 *
 * usage: volvelle-host [--renderer sdl|dummy] [--restarts N] [--status path]
 *                      [--dump file] rom.rom [args...]
 *   --renderer dummy  headless: no SDL at all (CI)
 *   --restarts N      exit after N VM#2 restart-on-halt cycles (default: never)
 *   --status none     skip the chrome VM (single full-height foreground)
 *   --dump file       write the composite RGBA buffer on every present (CI)
 */
#define _POSIX_C_SOURCE 200809L
#include <SDL.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <netdb.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <signal.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include "core/uxn2_core.h"
#include <crt_externs.h>
#include "rom_meta.h"

#include "status_vm.h"
#include "renderer.h"
#include "icongen.h"
#include "trampoline.h"
#include "host_graph.h"
#include "rns_host.h"
#include "sys_tree.h"
#include "rns_node.h"
#include "factotum.h"
#include "cocoa_bridge.h"
#include "clipboard.h"
#include "deeplink.h"
#include "frame_state.h"
#include "context.h"
#include "notify.h"
#include "host_core.h"
#include <mach-o/dyld.h>

#define SHELL_W 240
#define SHELL_H 320
#define STATUS_H 16
#define APP_W 240
#define APP_H (SHELL_H - STATUS_H)

static const volvelle_renderer *ren;
static int zoom = 1;
static int hidden_window;
static int restarts_limit = -1, restarts_done;
static int frame_dirty; /* window moved/resized since last save */
static int argstart, g_argc;
static char **g_argv;
static const char *status_path;
static const char *dump_path;
static FILE *dump_file;

/* full-shell mode: launcher.rom in VM#2, app swaps via the `launch`
   contract file (M1 web contract, launcher.md §4.2.1) */
static int shell_mode;
static const char *launcher_path = "build/launcher.rom";
static const char *apps_dir = "build/apps";
static const char *app_rom;
static int bundle_mode, owns_theme;
static char cur_appearance[8];
extern Uint8 *ram; /* the foreground VM's zero page (debug) */

static char snarf_path[1024] = ".snarf";
static char *g_fonts_src; /* the resolved font source dir (captured pre-chdir) */

/* The host clock in ms (the clipboard interval rule's cadence; §8.4). */
static long long
host_now_ms(void)
{
	struct timeval tv;
	gettimeofday(&tv, NULL);
	return (long long)tv.tv_sec * 1000 + tv.tv_usec / 1000;
}

/* The host's VM slots: VM #2 is the foreground app, VM #1 the status
   strip (launcher.md §1). */
#define VM_APP 0
#define VM_STATUS 1

/* The .snarf clipboard-bridge callbacks (§8.4): the grants live in the
   clipboard module (host-recognized chords, expiry); the pasteboard
   access lives in the cocoa bridge. The serving session owns the
   clipboard snapshot for its whole lifetime — one chord, one session. */
static char clip_serve_buf[0x8000];
static size_t clip_serve_len, clip_serve_cursor;

static unsigned int
clip_bridge_serve_open(void *ctx)
{
	(void)ctx;
	if(!clipboard_paste_granted(VM_APP)) return 0;
	clipboard_consume_paste(VM_APP);
	clip_serve_len = cocoa_clipboard_get(clip_serve_buf, sizeof clip_serve_buf);
	clip_serve_cursor = 0;
	return (unsigned int)clip_serve_len;
}

static unsigned int
clip_bridge_serve_read(void *ctx, Uint8 *dest, unsigned int len)
{
	size_t n;
	(void)ctx;
	if(clip_serve_cursor >= clip_serve_len) return 0;
	n = clip_serve_len - clip_serve_cursor;
	if(n > len) n = len;
	memcpy(dest, clip_serve_buf + clip_serve_cursor, n);
	clip_serve_cursor += n;
	return (unsigned int)n;
}

static void
clip_bridge_push(void *ctx, const Uint8 *src, unsigned int len)
{
	(void)ctx;
	if(!clipboard_push_granted(VM_APP)) return;
	clipboard_consume_push(VM_APP);
	cocoa_clipboard_set((const char *)src, len);
}

static const UxnSnarfBridge clip_bridge = {
	NULL, clip_bridge_push, clip_bridge_serve_open, clip_bridge_serve_read
};
static char romdir_buf[1024];

static const char *
glyph_fallback_path(void)
{
	static char path[1100];
	if(romdir_buf[0]) {
		snprintf(path, sizeof path, "%s/volvelle.chr", romdir_buf);
		return path;
	}
	return "volvelle.chr";
}

static const char *data_root_override;
static char *single_rom; /* SD31: §6.1 single-ROM mode */
static volatile sig_atomic_t sig_quit; /* SD31: SIGTERM/SIGINT clean shutdown */

static void
on_quit(int sig)
{
	(void)sig;
	sig_quit = 1;
}
static int rns_port = 42620; /* 0 disables the transport (tests, --no-rns) */
static int rns_peer_port = 0; /* 0: the default pair (rns_port + 1) */
static int pane_clamped = 1; /* shell mode clamps ROM size requests; a
                                standalone ROM owns its window instead */
static int status_explicit; /* --status passed: strip stays in direct runs */
static int volvelle_rom; /* the ROM declares the Volvelle degree (tag 0x57) */
static unsigned char menurom[262144];
static size_t menulen;
static int install_auto;
static int debug_log;
void host_core_dbglog(const char *fmt, ...);
#define dbglog host_core_dbglog
static void apply_icon(void);
static void pump_theme_into(const char *dir);

/* shell layout */
static int shell_w = SHELL_W, shell_h = SHELL_H;
static int status_visible = 1, status_alive, focus_status;
static int st_dirty, app_dirty;
static uint32_t *comp; /* shell_w x shell_h RGBA */


static void layout_vm(int width, int height);
static int app_viewport_height(void);
static void save_frame(void);
static void restore_frame(void);

static int
app_viewport_height(void)
{
	return status_alive && status_visible ? APP_H : SHELL_H;
}

/* The macOS menu bar from the foreground ROM's manifest (hig.md §8.1).
   SDL installs its own default menu when the renderer initializes and
   when the window first activates, so the build is deferred: the ROM
   bytes are cached and the menu is (re)asserted from the event pump
   until SDL has settled. */
static void
load_menu(const char *rom_path)
{
	FILE *rf;
	if(ren != &volvelle_renderer_sdl2) return;
	rf = fopen(rom_path, "rb");
	if(!rf) return;
	menulen = fread(menurom, 1, sizeof menurom, rf);
	fclose(rf);
	/* the icon renders in the ROM's live palette (lib/theme.tal) */
	{
		unsigned int pal[4];
		for(int i = 0; i < 4; i++) pal[i] = (unsigned int)screen_palette[i];
		cocoa_menu_set_palette(pal);
	}
	cocoa_menu_load(menurom, menulen, host_core_menu_invoke, 0);
}

static void
pump_menu(void)
{
	/* self-healing: re-assert whenever SDL3 has taken the menu bar back */
	cocoa_menu_check();
}

/* When running from an .app bundle, bundled ROMs resolve from
   Contents/Resources/roms. The data root itself resolves in main for
   every launch mode (--root, VOLVELLE_ROOT, bundle default, cwd). */
static void
setup_bundle_mode(void)
{
	static char statusp[1100], launcherp[1100];
	char exe[1024], *cut;
	uint32_t size = sizeof exe;
	if(_NSGetExecutablePath(exe, &size) != 0) return;
	if(!strstr(exe, ".app/Contents/MacOS/")) return;
	bundle_mode = 1;
	cut = strstr(exe, "/Contents/MacOS/");
	if(cut) {
		*cut = 0;
		snprintf(romdir_buf, sizeof romdir_buf, "%s/Contents/Resources/roms", exe);
		if(!status_path) {
			snprintf(statusp, sizeof statusp, "%s/status.rom", romdir_buf);
			status_path = statusp;
		}
		if(!strcmp(launcher_path, "build/launcher.rom")) {
			snprintf(launcherp, sizeof launcherp, "%s/launcher.rom", romdir_buf);
			launcher_path = launcherp;
		}
		apps_dir = "apps";
	}
}

/* --- Cocoa bridge plumbing ----------------------------------------------- */

/* Drains one queued open: a .rom document swaps VM #2 to it (running it
   immediately, per docs/platform_macos.md); a volvelle://<slug>/open?<k>=<v>
   deep link is percent-decoded into `key: value` lines, written atomically
   as the target's `open` file (launcher.md §2.8), then the target boots. */

/* --- window icon (HIG squircle + tag-83 glyph, themed) ------------------- */

#define ICON_SIZE 512
static uint32_t icon_pixels[ICON_SIZE * ICON_SIZE];

/* Theme resolution: the user's ~/.theme when present, else the HIG
   built-ins for the current system appearance (docs/platform_macos.md,
   HIG §3). */
static void
theme_bytes(unsigned char out[6], int *night)
{
	char path[1024];
	if(getenv("HOME")) {
		snprintf(path, sizeof path, "%s/.theme", getenv("HOME"));
		if(icon_theme_file(path, out)) return;
	}
	{
		char a[8];
		cocoa_appearance(a, sizeof a);
		*night = !strcmp(a, "night");
	}
	memcpy(out, *night ? volvelle_theme_night : volvelle_theme_day, 6);
}

static void
apply_icon(void)
{
	unsigned char glyph[144], theme6[6];
	if(!ren) return;
	int have = 0, night = 0, gsize = 0;
	const char *cands[3];
	int i;
	theme_bytes(theme6, &night);
	/* the running ROM's own tag-83 glyph, else the volvelle mark */
	have = core_icon_bytes(glyph);
	if(!have) {
		cands[0] = bundle_mode ? "volvelle.chr" : "build/volvelle.chr";
		cands[1] = "volvelle.chr";
		cands[2] = NULL;
		for(i = 0; cands[i] && !have; i++) {
			FILE *f = fopen(cands[i], "rb");
			if(f && fread(glyph, 1, 144, f) == 144) have = 1;
			if(f) fclose(f);
		}
	}
	(void)gsize;
	icon_app(have ? glyph : NULL, theme6, night, icon_pixels, ICON_SIZE);
	ren->set_icon(icon_pixels, ICON_SIZE);
}


/* First-launch seeding: bundled app ROMs (Contents/Resources/apps/) are
   copied into the data root's app tree (docs layout apps/<id>/<id>.rom)
   when absent, so a fresh install opens onto a working launcher. */
static int
reconcile_night(void)
{
	return cur_appearance[0] && !strcmp(cur_appearance, "night");
}

static void
seed_apps(void)
{
	DIR *d;
	struct dirent *de;
	char dir[1024];
	dbglog("seed_apps bundle_mode=%d romdir=%s", bundle_mode, romdir_buf);
	if(!bundle_mode || !romdir_buf[0]) return;
	snprintf(dir, sizeof dir, "%s/../apps", romdir_buf);
	dbglog("seed_apps scanning %s", dir);
	d = opendir(dir);
	if(!d) {
		dbglog("seed_apps: bundled apps dir missing");
		return;
	}
	while((de = readdir(d))) {
		const char *ext = strrchr(de->d_name, '.');
		char src[1100], dst[1100], resolved[1100];
		FILE *in, *out;
		char buf[4096];
		size_t n;
		if(!ext || strcmp(ext, ".rom")) continue;
		snprintf(src, sizeof src, "%s/%s", dir, de->d_name);
		snprintf(dst, sizeof dst, "%.*s", (int)(ext - de->d_name), de->d_name);
		if(host_core_resolve_app(dst, resolved, sizeof resolved)) continue; /* present */
		mkdir("apps", 0755);
		snprintf(resolved, sizeof resolved, "apps/%s", dst);
		mkdir(resolved, 0755);
		snprintf(resolved, sizeof resolved, "apps/%s/%s.rom", dst, dst);
		in = fopen(src, "rb"), out = fopen(resolved, "wb");
		if(in && out) while((n = fread(buf, 1, sizeof buf, in)) > 0) fwrite(buf, 1, n, out);
		if(in) fclose(in);
		if(out) fclose(out);
	}
	closedir(d);
}


/* Surfaces the user's home theme into the working root (app.md §5.1:
   hosts surface the user's single home theme file into every ROM's
   working directory); without one, the HIG Day/Night fallback follows
   the system appearance. */
static void
pump_theme_into(const char *dir)
{
	char home[1100], dst[1100];
	FILE *in, *out;
	unsigned char b[6];
	struct stat st;
	if(!getenv("HOME")) return;
	snprintf(home, sizeof home, "%s/.theme", getenv("HOME"));
	if(stat(home, &st) != 0 || st.st_size != 6) return;
	snprintf(dst, sizeof dst, "%s/.theme", dir);
	in = fopen(home, "rb");
	if(!in) return;
	out = fopen(dst, "wb");
	if(out && fread(b, 1, 6, in) == 6) {
		fwrite(b, 1, 6, out);
		owns_theme = 0; /* the user owns the theme now */
	}
	if(out) fclose(out);
	fclose(in);
}

static void
pump_theme(void)
{
	pump_theme_into(".");
}

static void
pump_opens(void)
{
	char rom[1024], uri[1024];
	int dropped_install = 0;
	while(cocoa_pending(rom, sizeof rom, uri, sizeof uri, &dropped_install)) {
		if(rom[0]) {
			const char *slash = strrchr(rom, '/');
			const char *base = slash ? slash + 1 : rom;
			const char *dot = strrchr(base, '.');
			char id[16], resolved[1024];
			snprintf(id, sizeof id, "%.*s", dot && dot > base ? (int)(dot - base) : (int)strlen(base), base);
			/* a ROM already in the app tree just re-opens. An external ROM
			   runs in place — no prompt (docs/platform_macos.md): double-click
			   and icon drops run, a window drop installs (dropped_install).
			   VOLVELLE_INSTALL=auto keeps the scripted install override. */
			if(!host_core_resolve_app(id, resolved, sizeof resolved) || strcmp(resolved, rom)) {
				int install = 0;
				if(install_auto) install = 1;
				else if(dropped_install) install = 1;
				if(install) {
					char dst[1100];
					snprintf(dst, sizeof dst, "%s/%s", apps_dir, id);
					mkdir(dst, 0755);
					snprintf(dst, sizeof dst, "%s/%s/%s.rom", apps_dir, id, id);
					{
						FILE *in = fopen(rom, "rb"), *out = fopen(dst, "wb");
						char buf[4096];
						size_t n;
						if(in && out) while((n = fread(buf, 1, sizeof buf, in)) > 0) fwrite(buf, 1, n, out);
						if(in) fclose(in);
						if(out) fclose(out);
						host_core_write_app_index();
						trampoline_reconcile(".", apps_dir, glyph_fallback_path(), NULL, reconcile_night());
					}
				}
			}
			dbglog("odoc rom=%s id=%s install=%d", rom, id, install_auto);
			host_core_boot_vm2(rom, id);
		} else if(uri[0]) {
			/* volvelle://<slug>/open?<k>=<v>&... — parsed by the pinned
			   hygiene parser (SPEC.md §6.3, SD23): any rule violation
			   rejects the whole URI, nothing is sanitized; an unknown
			   slug queues nothing (dropped with a host-side log) */
			char slug[16], body[DEEPLINK_OPEN_MAX + 1];
			size_t blen;
			int rc = deeplink_parse(uri, slug, sizeof slug, body, sizeof body, &blen);
			if(rc != DEEPLINK_OK) {
				fprintf(stderr, "volvelle-host: rejected deep link (%s): %s\n",
					rc == DEEPLINK_ERR_FRAGMENT ? "fragment" :
					rc == DEEPLINK_ERR_PCT ? "percent-encoding" :
					rc == DEEPLINK_ERR_DUP ? "duplicate key" :
					rc == DEEPLINK_ERR_CONTROL ? "control char" :
					rc == DEEPLINK_ERR_UTF8 ? "invalid utf-8" :
					rc == DEEPLINK_ERR_CAP ? "cap" :
					rc == DEEPLINK_ERR_SLUG ? "slug grammar" :
					rc == DEEPLINK_ERR_FORM ? "form" :
					rc == DEEPLINK_ERR_EMPTYKEY ? "empty key" :
					rc == DEEPLINK_ERR_PAIR ? "pair" : "scheme", uri);
				continue;
			}
			{
				char path[1024], tmppath[1100], openpath[1100], appdir[1100];
				if(!host_core_resolve_app(slug, path, sizeof path)) {
					fprintf(stderr, "volvelle-host: deep link target '%s' not found (dropped)\n", slug);
					continue;
				}
				/* the per-app working root exists for every resolvable app;
				   the open request lands atomically (tmp + rename) */
				snprintf(appdir, sizeof appdir, "apps/%s", slug);
				mkdir(appdir, 0755); /* EEXIST fine */
				snprintf(tmppath, sizeof tmppath, "apps/%s/open.tmp", slug);
				snprintf(openpath, sizeof openpath, "apps/%s/open", slug);
				FILE *tmp = fopen(tmppath, "wb");
				if(!tmp) continue;
				fwrite(body, 1, blen, tmp);
				fclose(tmp);
				if(rename(tmppath, openpath) != 0)
					fprintf(stderr, "volvelle-host: could not publish open request\n");
				dbglog("deeplink slug=%s bytes=%zu", slug, blen);
				host_core_boot_vm2(path, slug);
			}
		}
	}
}

static void
pump_appearance(void)
{
	char a[8];
	cocoa_appearance(a, sizeof a);
	if(strcmp(a, cur_appearance)) {
		snprintf(cur_appearance, sizeof cur_appearance, "%s", a);
		cocoa_write_theme(".", &owns_theme);
		apply_icon(); /* the window icon follows the theme */
	}
}

/* --- compositing -------------------------------------------------------- */

static void
compose(void)
{
	int y, x, aw = screen_width, ah = screen_height, sw = svm_width();
	int pulse = host_core_attention() > 0;
	if(getenv("VOLVELLE_DEBUG") && (app_dirty || st_dirty) && screen_pixels
	    && (aw != shell_w || ah > APP_H || screen_pixels[0] == 0))
		dbglog("compose aw=%d ah=%d sw=%d app[0]=%08x app[%d*100]=%08x st[0]=%08x reqdraw=%d vec=%d",
			aw, ah, sw, screen_pixels[0], APP_W, screen_pixels[APP_W * 100],
			svm_pixels() ? svm_pixels()[0] : 0, screen_reqdraw, screen_vector);
	if(aw > shell_w) shell_w = aw;
	if(ah + (status_visible ? STATUS_H : 0) > shell_h) shell_h = ah + (status_visible ? STATUS_H : 0);
	comp = realloc(comp, (size_t)shell_w * shell_h * sizeof(uint32_t));
	if(status_visible && status_alive) {
		int sh = svm_height() < STATUS_H ? svm_height() : STATUS_H;
		for(y = 0; y < sh; y++) {
			uint32_t *dst = comp + (size_t)y * shell_w;
			const uint32_t *src = svm_pixels() + (size_t)y * sw;
			for(x = 0; x < sw && x < shell_w; x++) dst[x] = pulse ? (src[x] ^ 0x00ffffff) : src[x];
			for(; x < shell_w; x++) dst[x] = 0xffffffff;
		}
	}
	{
		int base = status_visible ? STATUS_H : 0;
		for(y = 0; y < ah && base + y < shell_h; y++) {
			uint32_t *dst = comp + (size_t)(base + y) * shell_w;
			const uint32_t *src = (const uint32_t *)screen_pixels + (size_t)y * aw;
			for(x = 0; x < aw && x < shell_w; x++) dst[x] = src[x];
			for(; x < shell_w; x++) dst[x] = 0xffffffff;
		}
	}
	st_dirty = app_dirty = 0;

}

/* --- frame callbacks (per instance) ------------------------------------- */

static void
app_redraw(void)
{
	app_dirty = 1;
}

/* The pane is host-owned in shell mode (W × H-16 with the strip, per
   launcher.md §1.1): a ROM's size request is clamped back to it and the
   ROM re-reads the size ("request, then trust what we read back",
   app.md §3.2). A standalone ROM owns its window instead: upstream ROMs
   like turye never re-read the size, so the clamp would leave a
   half-honored surface (the width sticks, the height does not) and
   renders displaced. */
static void
app_resize(int width, int height)
{
	if(!pane_clamped) {
		app_dirty = 1;
		return;
	}
	{
		int pw = SHELL_W, ph = app_viewport_height();
		if(width != pw || height != ph) {
			screen_width = screen_height = 0;
			screen_resize(pw, ph);
		}
	}
	app_dirty = 1;
}

static void
st_redraw(void)
{
	st_dirty = 1;
}

static void
st_resize(int width, int height)
{
	(void)width, (void)height;
	st_dirty = 1;
}

static void
present(void)
{
	/* the composited surface (strip + app pane) changed size: a user
	   resize re-derived the Screen device, or a zoom step landed. The
	   texture must track the surface or the blit garbles (the texture
	   was only ever sized at init). */
	static int last_w, last_h, last_zoom;
	if(shell_w != last_w || shell_h != last_h || zoom != last_zoom) {
		if(ren->resize) ren->resize(shell_w, shell_h, zoom);
		last_w = shell_w, last_h = shell_h, last_zoom = zoom;
	}
	ren->present(comp, shell_w, shell_h, zoom);
	if(dump_file) {
		dbglog("present shell=%dx%d screen=%dx%d", shell_w, shell_h, screen_width, screen_height);
		/* rewrite in place: the dump is the LATEST composite, not a log */
		rewind(dump_file);
		fwrite(comp, sizeof(uint32_t), (size_t)shell_w * shell_h, dump_file);
		fflush(dump_file);
	}
	st_dirty = app_dirty = 0;
}

/* --- input helpers, ported from upstream uxn2 --------------------------- */

/* Every ROM input delivery expires the VM's outstanding clipboard
   grants (§8.4: expiry at the next delivered input event). The
   granting chords are host-consumed (never delivered), so no guard
   is needed around the grant. */
static void
clip_input_expire(int vm)
{
	clipboard_input(vm);
}

static void
controller_key_vm(int vm, Uint8 key)
{
	clip_input_expire(vm);
	if(vm == VM_STATUS) svm_controller_key(key);
	else controller_key(key);
}

static void
controller_down_vm(int vm, Uint8 mask)
{
	clip_input_expire(vm);
	if(vm == VM_STATUS) svm_controller_down(mask);
	else controller_down(mask);
}

static void
controller_up_vm(int vm, Uint8 mask)
{
	if(vm == VM_STATUS) svm_controller_up(mask);
	else controller_up(mask);
}

static void
mouse_pos_vm(int vm, Uint16 x, Uint16 y)
{
	if(vm == VM_STATUS) svm_mouse_pos(x, y);
	else mouse_pos(x, y);
}

static void
mouse_down_vm(int vm, Uint8 mask)
{
	clip_input_expire(vm);
	if(vm == VM_STATUS) svm_mouse_down(mask);
	else mouse_down(mask);
}

static void
mouse_up_vm(int vm, Uint8 mask)
{
	if(vm == VM_STATUS) svm_mouse_up(mask);
	else mouse_up(mask);
}

static int
focused_vm(void)
{
	return (status_visible && status_alive && focus_status) ? VM_STATUS : VM_APP;
}

static Uint8
get_button(SDL_Event *event)
{
	switch(event->key.keysym.sym) {
	case SDLK_LCTRL: return 0x01;
	case SDLK_LALT: return 0x02;
	case SDLK_LSHIFT: return 0x04;
	case SDLK_HOME: return 0x08;
	case SDLK_UP: return 0x10;
	case SDLK_DOWN: return 0x20;
	case SDLK_LEFT: return 0x40;
	case SDLK_RIGHT: return 0x80;
	}
	return 0x00;
}

/* Varvara Mouse/button bits (varvara.md): primary 0x01, secondary
   (right) 0x02, tertiary (middle) 0x04 — the SDL-to-Varvara mapping
   lives in mouse_map.c (with the Cmd+Click trackpad affordance). */
#include "mouse_map.h"

static Uint8
get_mouse_button(const SDL_Event *event)
{
	return mouse_button_varvara(event->button.button,
	    (SDL_GetModState() & KMOD_GUI) != 0,
	    event->type == SDL_MOUSEBUTTONDOWN);
}

static Uint8
get_key(SDL_Event *event)
{
	int sym = event->key.keysym.sym;
	SDL_Keymod mods = SDL_GetModState();
	if(sym < 0x20 || sym < SDLK_a || sym == SDLK_DELETE)
		return sym;
	if(sym <= SDLK_z)
		return sym - (mods & KMOD_SHIFT) * 0x20;
	return 0x00;
}

/* Alt+Space: cycle system chrome visibility and focus:
   (visible, focus app) -> (visible, focus status) -> (hidden, focus app) */
static void
toggle_chrome(void)
{
	if(!status_alive) return;
	if(focus_status) {
		status_visible = 0, focus_status = 0;
		layout_vm(shell_w, shell_h);
	} else {
		focus_status = 1;
	}
	st_dirty = 1;
}

static void
layout_vm(int width, int height)
{
	int st_h = status_visible ? STATUS_H : 0;
	if(screen_width != width || screen_height != height - st_h) {
		screen_width = screen_height = 0;
		core_host_resize(width, height - st_h);
	}
	if(status_alive && (svm_width() != width || svm_height() != STATUS_H)) {
		svm_resize(width, STATUS_H);
		svm_wake(); /* wake: status.rom re-renders at new W */
	}
	shell_w = width;
	shell_h = height;
}

static int
pump_events(void)
{
	static int url_handler_registered;
	if(!url_handler_registered) {
		url_handler_registered = 1;
		/* SDL3AppDelegate registers its own kAEGetURL handler lazily during
		   the first event pump, replacing our registration from
		   cocoa_install_delegate — re-register AFTER SDL3's to win */
		cocoa_reinstall_url_handler();
	}
	cocoa_pump_apple_events();
	SDL_Event event;
	while(SDL_PollEvent(&event)) {
		if(event.type == SDL_QUIT) return 0;
		else if(event.type == SDL_WINDOWEVENT && event.window.event == SDL_WINDOWEVENT_EXPOSED)
			screen_reqdraw = 1, svm_wake();
		else if(event.type == SDL_DROPFILE && event.drop.file) {
			char dropped[1024];
			snprintf(dropped, sizeof dropped, "%s", event.drop.file);
			SDL_free(event.drop.file);
			/* a drop into the window installs, then runs (docs/platform_macos.md) */
			cocoa_queue_rom_install(dropped);
		}
		else if(event.type == SDL_DROPTEXT && event.drop.file) {
			char dropped[1024];
			snprintf(dropped, sizeof dropped, "%s", event.drop.file);
			SDL_free(event.drop.file);
			fprintf(stderr, "[sdl3] DROPTEXT received: %s\n", dropped);
			cocoa_queue_rom(dropped);
		}
		else if(event.type == SDL_WINDOWEVENT && event.window.event == SDL_WINDOWEVENT_SIZE_CHANGED) {
			int w = event.window.data1 / zoom, h = event.window.data2 / zoom;
			frame_dirty = 1;
			if(w > 0 && h > 0) layout_vm(w, h);
		}
		else if(event.type == SDL_WINDOWEVENT && event.window.event == SDL_WINDOWEVENT_MOVED)
			frame_dirty = 1;
		else if(event.type == SDL_MOUSEMOTION) {
			int vm = (status_visible && status_alive && event.motion.y < STATUS_H * zoom) ? VM_STATUS : VM_APP;
			int y = vm == VM_STATUS ? event.motion.y : event.motion.y - (status_visible ? STATUS_H * zoom : 0);
			mouse_pos_vm(vm, event.motion.x, y);
		}
		else if(event.type == SDL_MOUSEBUTTONUP) {
			int vm = (status_visible && status_alive && event.button.y < STATUS_H * zoom) ? VM_STATUS : VM_APP;
			mouse_up_vm(vm, get_mouse_button(&event));
		}
		else if(event.type == SDL_MOUSEBUTTONDOWN) {
			int vm = (status_visible && status_alive && event.button.y < STATUS_H * zoom) ? VM_STATUS : VM_APP;
			mouse_down_vm(vm, get_mouse_button(&event));
		}
		else if(event.type == SDL_MOUSEWHEEL)
			mouse_scroll(event.wheel.x, event.wheel.y);
		else if(core_audio_event(event.type) >= 0) {
			Uint8 *port_value = &dev[0x30 + 0x10 * core_audio_event(event.type)];
			Uint16 vector = port_value[0] << 8 | port_value[1];
			if(vector) uxn_eval(vector);
		}
		else if(event.type == SDL_TEXTINPUT) {
			char *c;
			for(c = event.text.text; *c; c++)
				controller_key_vm(focused_vm(), *c);
		} else if(event.type == SDL_KEYDOWN) {
			SDL_Keymod mods = SDL_GetModState();
			int key, ksym;
			/* Volvelle host intercepts: the platform-idiomatic modifier is Cmd
			   on macOS (SPEC.md §1.3, SD41); the Alt spellings remain honored
			   synonyms. Cmd/Alt+Esc returns to the launcher in full-shell
			   mode, restarts the ROM in single-ROM mode; Cmd/Alt+Space
			   toggles chrome + focus. Bare Esc reaches the ROM (HIG §5.2). */
			if(((mods & (KMOD_ALT | KMOD_GUI))
			    && (event.key.keysym.sym == SDLK_ESCAPE || event.key.keysym.sym == SDLK_SPACE
			        || event.key.keysym.sym == SDLK_t))) {
				int sym = event.key.keysym.sym;
				if(sym == SDLK_ESCAPE) {
					if(host_core_shell_mode()) host_core_back_to_launcher();
					else host_core_restart(1);
					continue;
				}
				if(sym == SDLK_SPACE) {
					toggle_chrome();
					continue;
				}
				/* fall through to the Alt+T / Cmd+T font-scale chord below */
			}
			if((mods & (KMOD_ALT | KMOD_GUI)) && event.key.keysym.sym == SDLK_t) {
				/* HIG §4.3: the Alt+T host chord cycles the Psion-style zoom
				   step through sys/ui/font-scale; ROMs re-derive on the
				   redraw cadence (ROMs with a single atlas keep working) */
				static const char *const steps[] = { "0", "1", "2" };
				char path[1100], line[32];
				int step = 1;
				FILE *f = fopen("sys/ui/font-scale", "r");
				if(f) {
					if(fgets(line, sizeof line, f)) {
						char *p2 = strchr(line, ':');
						if(p2) step = atoi(p2 + 1);
						else step = atoi(line);
					}
					fclose(f);
				}
				if(step < 0 || step > 2) step = 1;
				f = fopen("sys/ui/font-scale.tmp", "w");
				if(f) {
					fprintf(f, "scale: %s\n", steps[(step + 1) % 3]);
					fclose(f);
					rename("sys/ui/font-scale.tmp", "sys/ui/font-scale");
				}
				screen_reqdraw = 1;
				svm_wake();
				continue;
			}
			/* the clipboard chords (§8.4): the platform-idiomatic modifier
			   is Cmd on macOS (the ROM never sees Cmd as a controller
			   modifier on desktop hosts) — Cmd+C/X/V are the host's copy/
			   cut/paste gestures and grant one push/paste opportunity to
			   the focused VM. They are host-consumed, never ROM input, so
			   the grant is not itself an input event for the expiry rule. */
			if((mods & KMOD_GUI)) {
				int sym = event.key.keysym.sym;
				if(sym == SDLK_c) {
					clipboard_chord(focused_vm(), CLIPBOARD_COPY, host_now_ms());
					continue;
				}
				if(sym == SDLK_x) {
					clipboard_chord(focused_vm(), CLIPBOARD_CUT, host_now_ms());
					continue;
				}
				if(sym == SDLK_v) {
					clipboard_chord(focused_vm(), CLIPBOARD_PASTE, host_now_ms());
					continue;
				}
			}
			if((key = get_key(&event)) && (key < 0x20 || (mods & (KMOD_ALT | KMOD_CTRL))))
				controller_key_vm(focused_vm(), key);
			/* OS auto-repeat: printable keys travel through TEXTINPUT on
			   the first press only — the repeat KEYDOWNs carry the key
			   again, so held motions (Normal hjkl) and held typing repeat */
			else if(event.key.repeat && (key = get_key(&event)) && !(mods & (KMOD_ALT | KMOD_CTRL)))
				controller_key_vm(focused_vm(), key);
			else if(get_button(&event))
				controller_down_vm(focused_vm(), get_button(&event));
			else if(event.key.keysym.sym == SDLK_F1)
				zoom = (zoom % 3) + 1, screen_reqsize = screen_reqdraw = 1, svm_wake();
			else if(event.key.keysym.sym == SDLK_F4)
				host_core_restart(0);
			else if(event.key.keysym.sym == SDLK_F5)
				host_core_restart(1);
			ksym = event.key.keysym.sym;
			if(SDL_PeepEvents(&event, 1, SDL_PEEKEVENT, SDL_KEYUP, SDL_KEYUP) == 1 && ksym == event.key.keysym.sym)
				return 1;
		} else if(event.type == SDL_KEYUP)
			controller_up_vm(focused_vm(), get_button(&event));
		else if(event.type == SDL_JOYAXISMOTION) {
			Uint8 vec = 0;
			if(event.jaxis.value < -3200) vec = 1;
			else if(event.jaxis.value > 3200) vec = 2;
			if(!vec)
				controller_up_vm(focused_vm(), (3 << (!event.jaxis.axis * 2)) << 4);
			else
				controller_down_vm(focused_vm(), (1 << ((vec + !event.jaxis.axis * 2) - 1)) << 4);
		} else if(event.type == SDL_JOYBUTTONDOWN)
			controller_down_vm(focused_vm(), 0x01 << (event.jbutton.button & 0x3));
		else if(event.type == SDL_JOYBUTTONUP)
			controller_up_vm(focused_vm(), 0x01 << (event.jbutton.button & 0x3));
		else if(event.type == SDL_JOYHATMOTION) {
			switch(event.jhat.value) {
			case SDL_HAT_UP: controller_down_vm(focused_vm(), 0x10); break;
			case SDL_HAT_DOWN: controller_down_vm(focused_vm(), 0x20); break;
			case SDL_HAT_LEFT: controller_down_vm(focused_vm(), 0x40); break;
			case SDL_HAT_RIGHT: controller_down_vm(focused_vm(), 0x80); break;
			case SDL_HAT_LEFTDOWN: controller_down_vm(focused_vm(), 0x40 | 0x20); break;
			case SDL_HAT_LEFTUP: controller_down_vm(focused_vm(), 0x40 | 0x10); break;
			case SDL_HAT_RIGHTDOWN: controller_down_vm(focused_vm(), 0x80 | 0x20); break;
			case SDL_HAT_RIGHTUP: controller_down_vm(focused_vm(), 0x80 | 0x10); break;
			case SDL_HAT_CENTERED: controller_up_vm(focused_vm(), 0x10 | 0x20 | 0x40 | 0x80); break;
			}
		}
	}
	return 1;
}
static void
pace_frame(void)
{
	struct timespec now, ts;
	static long next_ns;
	long now_ns;
	if(!screen_vector && !svm_vector()) {
		ts.tv_sec = 0, ts.tv_nsec = 10000000L;
		nanosleep(&ts, NULL);
		return;
	}
	clock_gettime(CLOCK_MONOTONIC, &now);
	now_ns = now.tv_sec * 1000000000L + now.tv_nsec;
	if(next_ns == 0) next_ns = now_ns;
	if(now_ns < next_ns) {
		ts.tv_sec = 0, ts.tv_nsec = next_ns - now_ns;
		nanosleep(&ts, NULL);
	}
	next_ns = (now_ns > next_ns ? now_ns : next_ns) + 16666667L;
}

/* --- window frame persistence (app.md 7.4) -------------------------------- */

/* state/<ctx>.json in the data root via frame_state; saved on every
   mutation (window move/resize, app switch), never only on quit */
static void
save_frame(void)
{
	int x, y, w, h;
	if(!host_core_ctx()[0] || !ren->get_frame(&x, &y, &w, &h)) return;
	frame_state_save(".", host_core_ctx(), x, y, w, h);
}

static void
restore_frame(void)
{
	int x, y, w, h;
	if(!host_core_ctx()[0]) return;
	if(!frame_state_load(".", host_core_ctx(), &x, &y, &w, &h)) return;
	ren->set_frame(x, y, w, h);
	if(getenv("VOLVELLE_DEBUG"))
		fprintf(stderr, "[frame] %d %d %d %d\n", x, y, w, h);
}

static void
quit_host(int code)
{
	save_frame();
	host_core_shutdown();
	ren->destroy();
	exit(code);
}


void
host_core_dbglog(const char *fmt, ...)
{
	static FILE *logf;
	va_list ap;
	if(!debug_log && !getenv("VOLVELLE_DEBUG")) return;
	if(!logf) logf = fopen("volvelle-debug.log", "a");
	if(!logf) return;
	va_start(ap, fmt);
	vfprintf(logf, fmt, ap);
	fputc('\n', logf);
	fflush(logf);
	va_end(ap);
}

/* macOS derives the app menu title from the process name for unbundled
   binaries; a self-exec under the ROM's own metadata title renames the
   whole app (installed trampolines get the same effect natively from
   their bundle names). Runs before any initialization. */
static void
rename_for_rom(int argc, char **argv)
{
	const char *rom = 0, *title;
	char path[4096], **nargv;
	RomMeta mm;
	int i;
	uint32_t plen = (uint32_t)sizeof path;
	if(getenv("VOLVELLE_RENAMED")) return;
	for(i = 1; i < argc; i++) {
		if(argv[i][0] != '-' || !argv[i][1]) { rom = argv[i]; break; }
		if(argv[i + 1] && (!strcmp(argv[i], "--root") || !strcmp(argv[i], "--rns-port")
		                  || !strcmp(argv[i], "--renderer") || !strcmp(argv[i], "--restarts")
		                  || !strcmp(argv[i], "--status") || !strcmp(argv[i], "--dump")
		                  || !strcmp(argv[i], "--launcher") || !strcmp(argv[i], "--apps")
		                  || !strcmp(argv[i], "--app"))) i++;
	}
	title = "Volvelle";
	if(rom && rom_meta_file(rom, &mm) && mm.name[0]) title = mm.name;
	{
		const char *slash = strrchr(argv[0], '/');
		if(!strcmp(title, slash ? slash + 1 : argv[0])) return;
	}
	if(_NSGetExecutablePath(path, &plen) != 0) return;
	setenv("VOLVELLE_RENAMED", "1", 1);
	nargv = calloc((size_t)argc + 1, sizeof(char *));
	if(!nargv) return;
	nargv[0] = (char *)title;
	for(i = 1; i < argc; i++) nargv[i] = argv[i];
	execv(path, nargv);
	/* exec failed: fall through with the original name */
}

/* --- host_core platform hooks (pixel/OS seams) ------------------------- */

static int hc_viewport_height(void) { return app_viewport_height(); }
static void hc_viewport_reset(void) { screen_width = screen_height = 0; core_host_resize(APP_W, app_viewport_height()); }
static void hc_save(void) { save_frame(); }
static void hc_restore(void) { restore_frame(); }
static void hc_load_menu(const char *rom_path) { load_menu(rom_path); }
static void hc_set_resizable(int resizable)
{
	if(ren->set_resizable) ren->set_resizable(resizable);
}

static void hc_boot_chrome(const char *ctx)
{
	{
		char root[1100];
		snprintf(root, sizeof root, "apps/%s", ctx);
		pump_theme_into(root);
	}
	apply_icon();
	if(bundle_mode) {
		char icns[1300];
		if(trampoline_icns_for(".", ctx, icns, sizeof icns))
			cocoa_set_dock_icon(icns);
	}
}

static const struct HostCorePlatform hc_platform = {
	hc_viewport_height, hc_viewport_reset, hc_save, hc_restore,
	hc_load_menu, hc_boot_chrome, hc_set_resizable
};

int
main(int argc, char **argv)
{
	int i = 0;
	const char *renderer_name = "sdl";
	rename_for_rom(argc, argv);
	setup_bundle_mode();
	while(argv[++i]) {
		if(!strcmp(argv[i], "-2")) zoom = 2;
		else if(!strcmp(argv[i], "--hidden")) hidden_window = 1;
		else if(!strcmp(argv[i], "--install-auto")) install_auto = 1;
		else if(!strcmp(argv[i], "--debug")) debug_log = setenv("VOLVELLE_DEBUG", "1", 1) == 0;
		else if(!strcmp(argv[i], "--renderer") && argv[i + 1]) renderer_name = argv[++i];
		else if(!strcmp(argv[i], "--headless")) renderer_name = "dummy"; /* SD31: no UI */
		else if(!strcmp(argv[i], "--single-rom") && argv[i + 1]) {
			/* SD31: §6.1 single-ROM mode — full-screen, no chrome,
			   restart-on-halt, the launch app-switch contract ignored */
			single_rom = argv[++i];
			shell_mode = 0;
		}
		else if(!strcmp(argv[i], "--restarts") && argv[i + 1]) restarts_limit = atoi(argv[++i]);
		else if(!strcmp(argv[i], "--status") && argv[i + 1]) { status_path = argv[++i]; status_explicit = 1; }
		else if(!strcmp(argv[i], "--dump") && argv[i + 1]) dump_path = argv[++i];
		else if(!strcmp(argv[i], "--shell")) shell_mode = 1;
		else if(!strcmp(argv[i], "--root") && argv[i + 1]) data_root_override = argv[++i];
	else if(!strcmp(argv[i], "--rns-port") && argv[i + 1]) rns_port = atoi(argv[++i]);
	else if(!strcmp(argv[i], "--rns-peer-port") && argv[i + 1]) rns_peer_port = atoi(argv[++i]);
	else if(!strcmp(argv[i], "--no-rns")) rns_port = 0;
		else if(!strcmp(argv[i], "--launcher") && argv[i + 1]) launcher_path = argv[++i];
		else if(!strcmp(argv[i], "--apps") && argv[i + 1]) apps_dir = argv[++i];
		else if(!strcmp(argv[i], "--app") && argv[i + 1]) {
			/* trampoline launch (trampoline.c): boot the shell chrome
			   straight into a single app ROM (platform_macos.md §159);
			   behaves like a positional ROM after --shell */
			app_rom = argv[++i];
			shell_mode = 1;
		}
		else break;
	}
	argstart = i;
	/* the canonical fonts (§2.3): the source resolved here — BEFORE the
	   chdir to the data root — the repo checkout runs from platform/macos,
	   the bundle ships its own Resources/fonts */
	{
		static char fonts_src[1100];
		if(bundle_mode && romdir_buf[0])
			snprintf(fonts_src, sizeof fonts_src, "%s/../fonts", romdir_buf);
		else if(access("../../fonts/atkinson.uf1", F_OK) == 0)
			snprintf(fonts_src, sizeof fonts_src, "../../fonts");
		else if(access("fonts/atkinson.uf1", F_OK) == 0)
			snprintf(fonts_src, sizeof fonts_src, "fonts");
		{
			char abs[1200];
			if(fonts_src[0] && realpath(fonts_src, abs))
				snprintf(fonts_src, sizeof fonts_src, "%s", abs);
			else
				fonts_src[0] = 0;
		}
		g_fonts_src = fonts_src[0] ? fonts_src : NULL;
	}
	/* the data root (§2, SD31): --root wins; a bundle run falls back to
	   the Application Support default (or VOLVELLE_ROOT); a plain run
	   keeps the process cwd as before. Every launch mode anchors here
	   before anything else touches the filesystem. */
	{
		char root[1024];
		if(data_root_override)
			snprintf(root, sizeof root, "%s", data_root_override);
		else if(bundle_mode && !cocoa_data_root(root, sizeof root))
			snprintf(root, sizeof root, ".");
		else if(!bundle_mode)
			snprintf(root, sizeof root, ".");
		if(mkdir(root, 0755) != 0 && errno != EEXIST) {
			fprintf(stderr, "volvelle-host: cannot create data root %s\n", root);
			return 2;
		}
		if(chdir(root) != 0) {
			fprintf(stderr, "volvelle-host: cannot chdir to data root %s\n", root);
			return 2;
		}
	}
	if(argstart == argc && !shell_mode && !single_rom) {
		/* a Finder double-click has no ROM argument: the shell is what the
		   user launched; plain Terminal runs still need a ROM */
		if(bundle_mode) shell_mode = 1;
		else {
			fprintf(stderr, "usage: %s [--root dir] [--headless] [--single-rom rom.rom] [--renderer sdl|dummy] [--restarts N] [--status path|none] [--dump file] [--hidden] [--app rom.rom] [--shell [--launcher rom] [--apps dir]] rom.rom [args...]\n", argv[0]);
			return 2;
		}
	}
	/* the platform-neutral services (transport, context engine, VM
	   lifecycle) with this shell's pixel/OS hooks */
	host_core_set_platform(&hc_platform);
	host_core_configure(launcher_path, apps_dir, shell_mode);
	host_core_set_restarts(restarts_limit);
	host_core_init();
	if(!strcmp(renderer_name, "dummy")) ren = &volvelle_renderer_dummy;
	else if(!strcmp(renderer_name, "sdl")) ren = &volvelle_renderer_sdl2;
	else {
		fprintf(stderr, "volvelle-host: unknown renderer %s\n", renderer_name);
		return 2;
	}
	g_argc = argc, g_argv = argv;

	/* the theme must be in place before the ROMs read it at reset */
	cocoa_init();
	pump_theme();
	pump_appearance();
	/* the launch scenario (app.md §5): the launcher boot runs the full
	   Volvelle system (status strip + launcher + transport); a direct
	   Volvelle-ROM run boots the system minus the strip; a bare Varvara
	   ROM runs alone — no transport, no graphs, no spool/factotum */
	{
		RomMeta bootMeta;
		const char *probe_rom = single_rom ? single_rom : argv[argstart];
		volvelle_rom = !shell_mode && probe_rom
		    && rom_meta_file(probe_rom, &bootMeta) && bootMeta.volvelle;
	}
	/* the transport (single owner per data root, docs/platform_macos.md):
	   boots with the node identity under sys/rns; failure degrades to a
	   standalone host (the ROM-side feature ladder, docs/app.md 7.5) */
	if(rns_port > 0 && (shell_mode || volvelle_rom)
	   && volvelle_rns_host_start(rns_port,
	       rns_peer_port > 0 ? rns_peer_port : rns_port + 1, "state/rns",
	       "state/keyring") == 0) {
		host_core_set_rns_alive(1);
		/* the RRCP node daemon (one share, docs/utility.md §7.6):
		   provisioning falls back to the Factotum keyring in the data
		   root — self-anchored mint mode with the transport identity's
		   signing half, namespace salt from the keyring (state/keyring —
	   host-internal, SPEC.md §3) */
		RrcpNodeOptions nopts = { 0 };
		nopts.share = "notes";
		nopts.nodeName = "volvelle-node";
		rrcp_node_start(".", &nopts);
	} else {
		host_core_set_rns_alive(0);
	}
	/* frame callbacks wire BEFORE any VM boots, so a ROM's boot-time size
	   request is clamped to the pane (app.md §3.2) */
	core_set_frame_cb(app_redraw, app_resize);
	/* VM #1: status chrome — launcher scenario only, unless --status was
	   passed explicitly (tests) */
	if(shell_mode ? (status_path && strcmp(status_path, "none")) : (status_explicit && status_path && strcmp(status_path, "none"))) {
		if(svm_boot(status_path)) {
			svm_resize(SHELL_W, STATUS_H);
			svm_eval_reset();
			if(svm_halted()) {
				fprintf(stderr, "volvelle-host: status.rom halted at boot; disabling strip\n");
				status_alive = 0;
			} else {
				status_alive = 1;
				svm_set_frame_cb(st_redraw, st_resize);
			}
		} else {
			fprintf(stderr, "volvelle-host: could not load %s; disabling strip\n", status_path);
			status_alive = 0;
		}
	}

	/* VM #2: foreground ROM (launcher in shell mode) */
	if(shell_mode) {
		seed_apps();
		host_core_write_app_index();
		trampoline_reconcile(".", apps_dir, glyph_fallback_path(), NULL, reconcile_night());
		/* a --app or positional ROM boots straight into the app (status bar
		   above) */
		if(app_rom || argstart < argc) {
			char id[64];
			const char *rom = app_rom ? app_rom : argv[argstart];
			const char *slash = strrchr(rom, '/'), *base = slash ? slash + 1 : rom, *dot = strrchr(base, '.');
			snprintf(id, sizeof id, "%.*s", dot && dot > base ? (int)(dot - base) : (int)strlen(base), base);
			host_core_boot_vm2(rom, id);
			if(dev[0x0f]) return dev[0x0f] & 0x7f;
		} else {
			host_core_boot_vm2(launcher_path, "launcher");
			if(dev[0x0f]) return 2; /* launcher halted at boot */
		}
	} else {
		char *boot_rom = single_rom ? single_rom : argv[argstart];
		pane_clamped = 0;
		/* a direct Volvelle-ROM run works in its own bundle directory:
		   the graph, spool/ and .kv/ live next to the ROM (the same
		   folder is the standalone bundle), and the transport is up */
		char romdir[1024];
		snprintf(romdir, sizeof romdir, ".");
		if(volvelle_rom) {
			const char *slash = strrchr(boot_rom, '/');
			if(slash)
				snprintf(romdir, sizeof romdir, "%.*s", (int)(slash - boot_rom), boot_rom);
			core_set_file_root(romdir);
			host_graph_boot(romdir);
		}
		/* the policy gate must hold before the ROM boots: the boot vector
		   and argv delivery may exec the transport (§2.7, SD33) */
		host_core_policy_for(boot_rom, NULL, 0);
		if(!system_boot(boot_rom, single_rom ? 0 : argc > argstart + 1)) {
			fprintf(stderr, "volvelle-host: could not load %s\n", boot_rom);
			return 2;
		}
		screen_resize(APP_W, status_alive ? APP_H : SHELL_H);
		{
			unsigned int halted = uxn_eval(0x100);
			if(getenv("VOLVELLE_DEBUG") && !single_rom)
				fprintf(stderr, "[args] halted=%u console_vector=%04x argstart=%d\n",
				    halted, (dev[0x10] << 8) | dev[0x11], argstart);
			if(!single_rom) {
				host_core_set_args(argstart, argc, argv);
				if(halted) host_core_deliver_args();
			}
		}
		load_menu(boot_rom);
		/* a ROM that halts immediately never shows a window (upstream) */
		if(dev[0x0f]) return dev[0x0f] & 0x7f;
		system_meta_parse();
		host_core_standalone_ctx(boot_rom, romdir);
	}

	comp = realloc(NULL, (size_t)SHELL_W * SHELL_H * sizeof(uint32_t));
	if(!ren->init(shell_w, shell_h, zoom, hidden_window)) return 2;
	restore_frame();
#ifndef VOLVELLE_NO_AUDIO
	if(ren == &volvelle_renderer_sdl2) core_audio_init();
#endif
	dump_file = dump_path ? fopen(dump_path, "wb") : NULL;
	/* the .snarf clipboard bridge (§8.4): the grants live in the
	   clipboard module; the core calls back at the File-device seams */
	clipboard_init();
	core_set_snarf_bridge(&clip_bridge);
	/* the test hook: a headless host cannot receive real Cmd chords, so
	   the fixture grants one at boot (the same grant a delivered chord
	   creates; the expiry rules apply unchanged) */
	{
		const char *clip = getenv("VOLVELLE_TEST_CLIPBOARD");
		if(clip) {
			if(!strcmp(clip, "copy")) clipboard_chord(VM_APP, CLIPBOARD_COPY, host_now_ms());
			else if(!strcmp(clip, "cut")) clipboard_chord(VM_APP, CLIPBOARD_CUT, host_now_ms());
			else if(!strcmp(clip, "paste")) clipboard_chord(VM_APP, CLIPBOARD_PASTE, host_now_ms());
		}
	}
	/* the getURL Apple-event handler must register before any runloop
	   pumping so launch-time deep links are caught too */
	cocoa_init();
	if(ren == &volvelle_renderer_sdl2) {
		cocoa_set_hidden(hidden_window);
		cocoa_install_delegate();
	}
	/* the shared sys/ tree: the launcher sees it all (full policy) */
	/* the chrome ROMs addressable by sys tree path (launcher.md §12) */
	sys_tree_set_rom("launcher.rom", launcher_path);
	if(status_path) sys_tree_set_rom("status.rom", status_path);
	sys_tree_mount(".", ".", SYS_MOUNT_FULL);
	/* the canonical fonts (§2.3): the source captured before the chdir */
	if(g_fonts_src) {
		int copied = sys_tree_fonts(g_fonts_src);
		if(getenv("VOLVELLE_DEBUG"))
			fprintf(stderr, "[fonts] source=%s copied=%d\n", g_fonts_src, copied);
	}
	/* SD31: the corpus runner kills with SIGTERM/SIGINT; the flag is
	   observed by the main loop (never acted on inside the handler), so
	   the shutdown runs the ordinary flush path — pending File writes
	   flush (§2.6) and the exit is clean, not signal termination */
	{
		struct sigaction sa;
		memset(&sa, 0, sizeof sa);
		sa.sa_handler = on_quit;
		sigaction(SIGTERM, &sa, NULL);
		sigaction(SIGINT, &sa, NULL);
	}
	for(;;) {
		/* the foreground ROM switched: the outgoing VM's clipboard grants
		   expire (its next input event never comes from this host; §8.4).
		   The first observed ctx is the boot, not a switch. */
		{
			static char last_ctx[64];
			const char *ctx = host_core_ctx();
			if(ctx && strcmp(ctx, last_ctx) != 0) {
				if(last_ctx[0]) clipboard_focus_change(VM_APP, VM_APP);
				snprintf(last_ctx, sizeof last_ctx, "%s", ctx);
			}
		}
		/* the test hook (runtime env VOLVELLE_TEST_RESIZE=WxH): a
		   synthetic window resize 120 loops in — the same event path a
		   user drag takes */
		{
			const char *tr = getenv("VOLVELLE_TEST_RESIZE");
			if(tr && ren == &volvelle_renderer_sdl2) {
				static int loops2;
				++loops2; if(loops2 > 120 && loops2 % 12 == 0) {
					/* stepwise: 320x240 -> the target over 8 steps,
					   the same event cadence a user drag produces */
					int rw = 0, rh = 0, tw = 0, th = 0;
					sscanf(tr, "%dx%d", &tw, &th);
					{
						int step = (loops2 - 120) / 12;
						int denom = 8;
						int done = 0;
						(void)denom; (void)done;
						if(step >= 8) { rw = tw; rh = th; }
						else {
							rw = SHELL_W + (tw - SHELL_W) * step / 8;
							rh = SHELL_H + (th - SHELL_H) * step / 8;
						}
						extern SDL_Window *volvelle_sdl_window(void);
						SDL_Window *win = volvelle_sdl_window();
						if(win) SDL_SetWindowSize(win, rw, rh);
						fprintf(stderr, "[test] resized to %dx%d screen=%dx%d count=%d cap=%d\n",
						    rw, rh, screen_width, screen_height, ram[0x03], ram[0x24]);
					}
				}
			}
		}
		if(ren == &volvelle_renderer_sdl2 && !pump_events()) {
			quit_host(0);
		}

		if(sig_quit) quit_host(0);
		pump_menu();
		if(host_core_tick()) continue; /* a ctl/plumb dispatch booted a ROM */
		screen_update();
		if(status_alive) svm_update();
		if(frame_dirty) {
			frame_dirty = 0;
			save_frame();
		}
		/* the clipboard grant expiry runs on the host cadence (§8.4: the
		   interval rule); pushes happen at the core bridge on gated
		   writes, never on a polling pass */
		clipboard_tick(host_now_ms());
		if(st_dirty || app_dirty) {
			compose();
			present();
		}
		{
			int code;
			int step = host_core_halt_step(&code);
			if(step == 2) quit_host(code);
			if(step == 1) continue;
		}
		if(status_alive && svm_halted()) {
			fprintf(stderr, "volvelle-host: status.rom halted; rebooting strip\n");
			svm_reboot(1);
			svm_resize(shell_w, STATUS_H);
			svm_eval_reset();
			continue;
		}
		pace_frame();
	}
}
