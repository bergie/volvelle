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
#include "fs_port_posix.h"
#include "cocoa_bridge.h"
#include "frame_state.h"
#include "context.h"
#include "notify.h"
#include <mach-o/dyld.h>

#define SHELL_W 320
#define SHELL_H 240
#define STATUS_H 16
#define APP_W 320
#define APP_H (SHELL_H - STATUS_H)

static const volvelle_renderer *ren;
static int zoom = 1;
static int hidden_window;
static int restarts_limit = -1, restarts_done;
static int stdin_done;
static int stdin_seen; /* any stdin bytes read this run */
static int args_ended; /* deliver_args ran to its terminating END */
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
static int in_launcher = 1;
static char ctx_id[16];
static int bundle_mode, owns_theme;
static char cur_appearance[8];
static char snarf_path[1024] = ".snarf";

/* --- Console transport fulfillment (launcher.md §1.4) --------------------- */

/* BSD-socket byte streams for `nc <host> <port>` requests. The core
   calls exec; this vtable owns the sockets and the main loop pumps
   readiness + inbound bytes into the console vector. Allowlist: the
   first word must be `nc` — a ROM-supplied string is never passed to
   any shell. */
#define TRANSPORT_STREAMS 4
#define TRANSPORT_PEND_CAP 256
struct TransportStream {
	int fd;
	int connecting;
	Uint8 live, code;
	char pend[TRANSPORT_PEND_CAP];
	int pend_n;
};
static struct TransportStream transport_streams[TRANSPORT_STREAMS] = {
	[0 ... TRANSPORT_STREAMS - 1] = { .fd = -1 }
};

static void
transport_reset(struct TransportStream *s)
{
	if(s->fd >= 0) close(s->fd);
	s->fd = -1;
	s->connecting = 0;
	s->pend_n = 0;
}

static int transport_dbg(void)
{
	static int dbg = -1;
	if(dbg < 0) dbg = getenv("VOLVELLE_TRANSPORT_DEBUG") ? 1 : 0;
	return dbg;
}

static int
transport_connect(void *ud, const char *request)
{
	(void)ud;
	if(transport_dbg()) fprintf(stderr, "[transport] connect '%s'\n", request);
	char verb[16], host[64], port[8];
	/* bounded parse: verb host port — nothing else is allowlisted */
	if(sscanf(request, "%15s %63s %7s", verb, host, port) != 3) {
		if(transport_dbg()) fprintf(stderr, "[transport] parse fail\n");
		return -1;
	}
	if(strcmp(verb, "nc") != 0) {
		if(transport_dbg()) fprintf(stderr, "[transport] verb '%s' rejected\n", verb);
		return -1;
	}
	{
		int i, fd, n;
		struct addrinfo hints, *res = NULL;
		struct TransportStream *s = NULL;
		for(i = 0; i < TRANSPORT_STREAMS; i++)
			if(transport_streams[i].fd < 0) { s = &transport_streams[i]; break; }
		if(!s) return -1; /* table full: no new stream */
		for(n = 0; port[n]; n++) if(port[n] < '0' || port[n] > '9') return -1;
		if(n == 0 || n > 5 || atoi(port) < 1 || atoi(port) > 65535) return -1;
		for(n = 0; host[n]; n++) if(n >= (int)sizeof host - 1) return -1;
		memset(&hints, 0, sizeof hints);
		hints.ai_family = AF_UNSPEC;
		hints.ai_socktype = SOCK_STREAM;
		if(getaddrinfo(host, port, &hints, &res) != 0 || !res) {
			if(transport_dbg())
				fprintf(stderr, "[transport] getaddrinfo fail for '%s' port '%s'\n", host, port);
			return -1;
		}
		fd = socket(res->ai_family, res->ai_socktype, res->ai_protocol);
		if(fd < 0) { freeaddrinfo(res); return -1; }
		{
			int flags = fcntl(fd, F_GETFL, 0);
			fcntl(fd, F_SETFL, flags | O_NONBLOCK);
			{ int one = 1; setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof one); }
		}
		if(connect(fd, res->ai_addr, res->ai_addrlen) != 0 && errno != EINPROGRESS) {
			close(fd);
			freeaddrinfo(res);
			return -1;
		}
		freeaddrinfo(res);
		s->fd = fd;
		s->connecting = 1;
		s->live = 0;
		s->code = 0;
		s->pend_n = 0;
		return i;
	}
}

static int
transport_write(void *ud, int handle, Uint8 byte)
{
	(void)ud;
	struct TransportStream *s;
	if(handle < 0 || handle >= TRANSPORT_STREAMS) return -1;
	s = &transport_streams[handle];
	if(!s->live) {
		if(transport_dbg()) fprintf(stderr, "[transport] write to dead stream %d\n", handle);
		return -1;
	}
	if(s->pend_n >= TRANSPORT_PEND_CAP) return -1; /* backpressure: dropped */
	s->pend[s->pend_n++] = (char)byte;
	return 0;
}

static void
transport_close(void *ud, int handle)
{
	(void)ud;
	struct TransportStream *s;
	if(handle < 0 || handle >= TRANSPORT_STREAMS) return;
	s = &transport_streams[handle];
	if(s->fd >= 0) shutdown(s->fd, SHUT_WR);
	transport_reset(s);
	s->live = 0;
}

static void
transport_poll(void *ud, int handle, Uint8 *live, Uint8 *code)
{
	(void)ud;
	struct TransportStream *s;
	if(handle < 0 || handle >= TRANSPORT_STREAMS) {
		*live = 0;
		*code = 0xff;
		return;
	}
	s = &transport_streams[handle];
	*live = s->live;
	*code = s->code;
}

static const UxnConsoleTransport host_transport = {
	NULL, transport_connect, transport_write, transport_close, transport_poll
};

/* Main-loop pump: connect completions, inbound bytes into the console
   vector, pending-byte flushes, and hangups (status bytes 0x15/0x16). */
static void
transport_pump(void)
{
	struct pollfd fds[TRANSPORT_STREAMS];
	int i, n = 0, map[TRANSPORT_STREAMS];
	for(i = 0; i < TRANSPORT_STREAMS; i++) {
		struct TransportStream *s = &transport_streams[i];
		if(s->fd < 0) continue;
		map[n] = i;
		fds[n].fd = s->fd;
		fds[n].events = POLLIN | (s->connecting ? POLLOUT : 0) |
		    (s->pend_n > 0 ? POLLOUT : 0);
		fds[n].revents = 0;
		n++;
	}
	if(n > 0) poll(fds, (nfds_t)n, 0);
	for(i = 0; i < n; i++) {
		struct TransportStream *s = &transport_streams[map[i]];
		short re = fds[i].revents;
		if(s->connecting && (re & (POLLOUT | POLLERR | POLLHUP))) {
			int err = 0;
			socklen_t len = sizeof err;
			getsockopt(s->fd, SOL_SOCKET, SO_ERROR, &err, &len);
			if(err == 0) {
				s->connecting = 0;
				s->live = 1;
				s->code = 0;
				if(transport_dbg()) fprintf(stderr, "[transport] connected\n");
				console_stream_event(); /* link-up: ROM reads 0x15 */
			} else {
				s->connecting = 0;
				s->live = 0;
				s->code = 0xff;
				transport_reset(s);
				console_stream_event();
			}
			continue;
		}
		if(re & (POLLIN | POLLHUP)) {
			char buf[256];
			ssize_t k;
			while((k = recv(s->fd, buf, sizeof buf, 0)) > 0) {
				ssize_t b;
				for(b = 0; b < k; b++)
					console_stream_byte((Uint8)buf[b]);
			}
			if(k == 0 || (k < 0 && errno != EAGAIN && errno != EWOULDBLOCK)) {
				/* clean EOF: code 0; error: code 1 (nc exit-code convention) */
				s->live = 0;
				s->code = (k == 0) ? 0 : 1;
				transport_reset(s);
				console_stream_event(); /* link-down: ROM reads 0x15 */
			}
		}
		if(s->live && s->pend_n > 0 && (re & (POLLOUT | POLLIN | POLLHUP))) {
			ssize_t k = send(s->fd, s->pend, (size_t)s->pend_n, 0);
			if(k > 0) {
				memmove(s->pend, s->pend + k, (size_t)(s->pend_n - k));
				s->pend_n -= (int)k;
			} else if(k < 0 && errno != EAGAIN && errno != EWOULDBLOCK) {
				s->live = 0;
				s->code = 1;
				transport_reset(s);
				console_stream_byte(0);
			}
		}
	}
}
static const char *data_root_override;
static int rns_port = 42620; /* 0 disables the transport (tests, --no-rns) */
static int rns_peer_port = 0; /* 0: the default pair (rns_port + 1) */
static int rns_alive;
static int pane_clamped = 1; /* shell mode clamps ROM size requests; a
                                standalone ROM owns its window instead */
static int status_explicit; /* --status passed: strip stays in direct runs */
static int volvelle_rom; /* the ROM declares the Volvelle degree (tag 0x57) */
static unsigned char menurom[262144];
static size_t menulen;
static int menuPending, menuPumps;
static int install_auto;
static int debug_log;
static void dbglog(const char *fmt, ...);
static void apply_icon(void);
static void pump_theme_into(const char *dir);

/* shell layout */
static int shell_w = SHELL_W, shell_h = SHELL_H;
static int status_visible = 1, status_alive, focus_status;
static int st_dirty, app_dirty;
static uint32_t *comp; /* shell_w x shell_h RGBA */

/* --- context engine (docs/context.md) --------------------------------- */

/* First-party bundled utilities: §5 defaults until ROM provenance/signing
   lands (the same recorded deviation as the web host). */
static const char *const g_context_first_party[] = { "launcher", "status", "notes" };
static struct ContextEngine g_context;
static struct CxGrants g_context_grants;
static char g_context_workdir[1100];
static char g_context_workdir[1100];

static int64_t
clock_ms(void)
{
	struct timeval tv;
	gettimeofday(&tv, NULL);
	return (int64_t)tv.tv_sec * 1000 + tv.tv_usec / 1000;
}

static int64_t
context_now(void)
{
	return clock_ms();
}

static int
aead_seal(void *ud, const char *store, const uint8_t *in, size_t n,
    uint8_t **out, size_t *outn)
{
	(void)ud;
	return factotum_aead_seal(".", store, NULL, 0, in, n, out, outn);
}

static int
aead_open(void *ud, const char *store, const uint8_t *in, size_t n,
    uint8_t **out, size_t *outn)
{
	(void)ud;
	return factotum_aead_open(".", store, NULL, 0, in, n, out, outn);
}

static const struct CxAead g_aead = { NULL, aead_seal, aead_open };

/* the File-device choke point (§3.2): the hook fires for every read
   and write; the engine applies exclusion, blacklist, and dwell */
static void
capture_cb(void *ud, const char *path, int is_write, long bytes, int existed)
{
	char actor[CX_ACTOR_CAP];
	(void)ud;
	snprintf(actor, sizeof actor, "rom:%s", ctx_id);
	cx_capture_file(&g_context, path, is_write, bytes, existed, actor);
}

/* mount the foreground ROM's session views per its grants (CE10): the
   views are session-scoped and follow the foreground ROM — system ROMs
   mount into the shared tree, app ROMs into their policy-gated per-ROM
   sys view, so an ungranted ROM never sees another's context */
static char g_context_sysdir[1100];
static void
context_mount_for(const char *ctx, const char *workdir)
{
	const char *env[2] = { NULL, NULL };
	char link_profile[24];
	snprintf(link_profile, sizeof link_profile, "link_profile=%s", rns_alive ? "mesh" : "");
	env[0] = rns_alive ? link_profile : NULL;
	/* the previous ROM's views unmount first (CE10: removed at teardown) */
	if(g_context_sysdir[0]) cx_unmount_views(g_context_sysdir);
	g_context_grants = cx_grants_for(ctx, g_context_first_party,
	    (int)(sizeof g_context_first_party / sizeof *g_context_first_party));
	snprintf(g_context_workdir, sizeof g_context_workdir, "%s", ctx);
	snprintf(g_context_sysdir, sizeof g_context_sysdir, "%s/sys", workdir);
	cx_mount_views(&g_context, g_context_sysdir, g_context_grants, env);
}

/* the slow tick: consume plumb leftovers routed to context (none reach
   here normally — sys_plumb_cb handles them), refresh the views, and
   persist the ciphertext store (§4.1) */
static void
context_tick(void)
{
	const char *env[2] = { NULL, NULL };
	char link_profile[24];
	snprintf(link_profile, sizeof link_profile, "link_profile=%s", rns_alive ? "mesh" : "");
	env[0] = rns_alive ? link_profile : NULL;
	cx_mount_views(&g_context, g_context_sysdir, g_context_grants, env); /* refresh */
	cx_persist(&g_context, &g_aead, ".");
}

static void layout_vm(int width, int height);
static int app_viewport_height(void);
static void save_frame(void);
static void restore_frame(void);

/* --- VM lifecycle ------------------------------------------------------ */

static void
deliver_args(int argstart, int argc, char **argv)
{
	int i;
	if(!((dev[0x10] << 8) | dev[0x11])) return;
	/* argv[argstart] is the ROM itself — only the words after it are
	   ROM arguments (same contract as volvelle-run/volvelle-cli) */
	for(i = argstart + 1; i < argc; i++) {
		char *p;
		for(p = argv[i]; *p; p++) console_input(*p, CONSOLE_ARG);
		console_input('\n', i == argc - 1 ? CONSOLE_END : CONSOLE_EOA);
	}
	args_ended = i > argstart + 1;
}

static void
set_ctx(const char *id)
{
	/* M1 contract: the host publishes the foreground context for
	   status.rom's ctx: zone (apps/status/status.tal). */
	snprintf(ctx_id, sizeof ctx_id, "%s", id);
	FILE *f = fopen("status.txt", "w");
	if(!f) return;
	fprintf(f, "ctx:%s\n", ctx_id);
	fclose(f);
}

static void
set_ctx_from_rom(const char *rom)
{
	const char *slash = strrchr(rom, '/');
	const char *base = slash ? slash + 1 : rom;
	const char *dot = strrchr(base, '.');
	size_t n = dot && dot > base ? (size_t)(dot - base) : strlen(base);
	snprintf(ctx_id, sizeof ctx_id, "%.*s", (int)n, base);
	set_ctx(ctx_id);
}

static int
app_viewport_height(void)
{
	return status_alive && status_visible ? APP_H : SHELL_H;
}

/* --- full-shell mode ---------------------------------------------------- */

/* Writes the M1 launcher index (launcher.md §4.2.1): apps.txt holds one
   app id per line, apps.meta holds id TAB display name TAB v|w. Scans
   both layouts: flat apps/<id>.rom and docs-shaped apps/<id>/<id>.rom. */
static void
write_app_index(void)
{
	DIR *d;
	struct dirent *de;
	FILE *txt, *meta;
	char path[1024];
	struct stat st;
	d = opendir(apps_dir);
	if(!d) return;
	txt = fopen("apps.txt", "w");
	meta = fopen("apps.meta", "w");
	if(!txt || !meta) {
		if(txt) fclose(txt);
		if(meta) fclose(meta);
		closedir(d);
		return;
	}
	while((de = readdir(d))) {
		const char *ext;
		RomMeta m;
		size_t base;
		if(de->d_name[0] == '.') continue;
		snprintf(path, sizeof path, "%s/%s", apps_dir, de->d_name);
		if(stat(path, &st) == 0 && S_ISDIR(st.st_mode)) {
			/* docs layout: apps/<id>/<id>.rom */
			char inner[1100];
			snprintf(inner, sizeof inner, "%s/%s.rom", path, de->d_name);
			if(stat(inner, &st) != 0) continue;
			ext = ".";
			if(rom_meta_file(inner, &m))
				fprintf(meta, "%s\t%s\t%c\n", de->d_name,
					m.name[0] ? m.name : de->d_name, m.volvelle ? 'v' : 'w');
			else
				fprintf(meta, "%s\t%s\tw\n", de->d_name, de->d_name);
			fprintf(txt, "%s\n", de->d_name);
			continue;
		}
		ext = strrchr(de->d_name, '.');
		if(!ext || strcmp(ext, ".rom")) continue;
		base = (size_t)(ext - de->d_name);
		if(rom_meta_file(path, &m))
			fprintf(meta, "%.*s\t%s\t%c\n", (int)base, de->d_name,
				m.name[0] ? m.name : de->d_name, m.volvelle ? 'v' : 'w');
		else
			fprintf(meta, "%.*s\t%s\tw\n", (int)base, de->d_name, de->d_name);
		fprintf(txt, "%.*s\n", (int)base, de->d_name);
	}
	fclose(txt), fclose(meta), closedir(d);
}

/* Swaps VM #2 to a ROM (in-place replacement, launcher.md §1.1). The
   first call allocates the VM; later swaps point the boot path at the
   new ROM and full-reboot (no per-swap reallocation). */
static int vm2_ram;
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

static int resolve_app(const char *id, char *out, size_t cap);
static void boot_vm2(const char *rom_path, const char *ctx);
static void *g_factotum; /* the Factotum service, re-created per boot */

/* sys/ctl + sys/plumb dispatch (launcher.md §2.7, §2.8). The callbacks
   run from sys_tree_poll (the host loop) and resolve destinations
   through the installed app index. */
static void
sys_exec_cb(void *ctx, const char *treePath)
{
	char path[1200], id[64];
	(void)ctx;
	/* a literal tree path (sys/roms/launcher.rom) resolves against the
	   data root directly — the tree is on disk here */
	if(strncmp(treePath, "sys/", 4) == 0 && access(treePath, F_OK) == 0) {
		const char *slash = strrchr(treePath, '/'), *base = slash ? slash + 1 : treePath, *dot = strrchr(base, '.');
		snprintf(id, sizeof id, "%.*s", dot && dot > base ? (int)(dot - base) : (int)strlen(base), base);
		fprintf(stderr, "volvelle-host: sys/ctl exec %s\n", treePath);
		boot_vm2(treePath, id);
		return;
	}
	/* `exec sys/app/<id>/<id>.rom`: the slug is the third path component
	   after sys/app/; a bare id execs from apps_dir (M1 interim) */
	const char *slug = treePath;
	if(!strncmp(treePath, "sys/app/", 8)) {
		slug = treePath + 8;
		const char *slash = strchr(slug, '/');
		if(slash) {
			snprintf(id, sizeof id, "%.*s", (int)(slash - slug), slug);
			slug = id;
		}
	}
	if(resolve_app(slug, path, sizeof path)) {
		fprintf(stderr, "volvelle-host: sys/ctl exec %s\n", path);
		boot_vm2(path, slug);
	} else {
		fprintf(stderr, "volvelle-host: sys/ctl exec target not found: %s\n", treePath);
	}
}

static void
sys_plumb_cb(void *ctx, const char *slug, const char *request)
{
	char path[1200], openPath[1300];
	(void)ctx;
	if(!strcmp(slug, "context")) {
		/* the context engine's plumb channel (§3.3): nudges and
		   admin-gated posture overrides; consumed either way */
		struct CxPlumbResult r;
		cx_consume_plumb(&g_context, request, g_context_grants, &r);
		return;
	}
	if(!resolve_app(slug, path, sizeof path)) {
		/* unresolvable destinations drop with a host log line, never an
		   error to the plumbing ROM (launcher.md §2.8) */
		fprintf(stderr, "volvelle-host: plumb to unresolvable destination %s (dropped)\n", slug);
		return;
	}
	/* the open request lands in the target's working root — the same
	   per-app root boot_vm2 assigns (apps/<slug>) */
	snprintf(openPath, sizeof openPath, "%s/%s/open", apps_dir, slug);
	FILE *f = fopen(openPath, "wb");
	if(!f) return;
	fwrite(request, 1, strlen(request), f);
	fclose(f);
	fprintf(stderr, "volvelle-host: plumb %s -> %s\n", slug, path);
	boot_vm2(path, slug);
}

static void
menu_invoke(void *ctx, unsigned int routine)
{
	(void)ctx;
	/* the foreground ROM's routine address, evaluated on the main
	   thread between frames — the same dispatch the ROM's own
	   manifest/scan performs (lib/manifest.tal) */
	uxn_eval(routine);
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
	cocoa_menu_load(menurom, menulen, menu_invoke, 0);
}

static void
pump_menu(void)
{
	/* self-healing: re-assert whenever SDL3 has taken the menu bar back */
	cocoa_menu_check();
}

static void
boot_vm2(const char *rom_path, const char *ctx)
{
	/* app.md §7.4: persist the outgoing app's frame across the swap —
	   the host may suspend or crash, so quit-time save is not enough */
	save_frame();
	/* the Factotum synthetic VFS (factotum-like.md §3): re-created per
	   boot so every ROM's session slots are reclaimed and zeroized */
	core_set_synthetic_fs(factotum_vtable());
	factotum_free(g_factotum);
	g_factotum = factotum_new(".");
	if(!vm2_ram) {
		if(!system_boot((char *)rom_path, 0)) {
			fprintf(stderr, "volvelle-host: could not load %s\n", rom_path);
			return;
		}
		vm2_ram = 1;
	} else {
		core_set_boot_path(rom_path);
		if(!system_reboot(0)) {
			fprintf(stderr, "volvelle-host: could not load %s\n", rom_path);
			return;
		}
	}
	/* per-app working root (app.md §5.1): the launcher stays at the data
	   root (it holds the M1 index contract); installed apps get their own
	   apps/<id>/ root so their state never collides */
	if(!strcmp(ctx, "launcher")) {
		core_set_file_root(NULL);
		sys_tree_set_writer_root(".");
		context_mount_for(ctx, ".");
	}
	else {
		char approot[1100];
		snprintf(approot, sizeof approot, "apps/%s", ctx);
		mkdir("apps", 0755);
		mkdir(approot, 0755);
		core_set_file_root(approot);
		sys_tree_set_writer_root(approot);
		host_graph_boot(approot); /* the app's FBP sidecar, when shipped */
		sys_tree_mount(".", approot, SYS_MOUNT_APP); /* policy-gated sys/ */
		load_menu(rom_path);
		context_mount_for(ctx, approot);
	}
	screen_width = screen_height = 0;
	screen_resize(APP_W, app_viewport_height());
	uxn_eval(0x100);
	if(dev[0x0f]) {
		fprintf(stderr, "volvelle-host: %s halted at boot\n", rom_path);
		return;
	}
	stdin_done = 0;
	stdin_seen = 0;
	args_ended = 0;
	in_launcher = !strcmp(ctx, "launcher");
	set_ctx(ctx);
	/* the lifecycle choke point (§3.4): launch and switch emit focus
	   events feeding the episode learner (reader.rom -> edit.rom) */
	{
		char subj[CX_SUBJECT_CAP];
		snprintf(subj, sizeof subj, "rom:%s", ctx);
		cx_record(&g_context, "sys:context", CX_ACCESS, CX_USER, subj, clock_ms());
	}
	/* the incoming app's last-chosen frame wins over its boot-time
	   size request (§7.4: the host restores placement per app) */
	restore_frame();
	{
		char root[1100];
		snprintf(root, sizeof root, "apps/%s", ctx);
		pump_theme_into(root);
	}
	dbglog("boot_vm2 rom=%s ctx=%s halt=%d", rom_path, ctx, dev[0x0f]);
	apply_icon();
	if(bundle_mode) {
		char icns[1300];
		if(trampoline_icns_for(".", ctx, icns, sizeof icns))
			cocoa_set_dock_icon(icns);
	}
}

static void
back_to_launcher(void)
{
	boot_vm2(launcher_path, "launcher");
}

/* The launch contract: the launcher writes the app id to the `launch`
   file; the host swaps VM #2 and removes the file so the same app can be
   relaunched later. Returns 1 when a swap happened. */
static int
resolve_app(const char *id, char *out, size_t cap)
{
	struct stat st;
	snprintf(out, cap, "%s/%s.rom", apps_dir, id);
	if(stat(out, &st) == 0) return 1;
	/* docs layout: sys/app/<slug>/<slug>.rom (here: apps_dir/<id>/<id>.rom) */
	snprintf(out, cap, "%s/%s/%s.rom", apps_dir, id, id);
	return stat(out, &st) == 0;
}
static int
poll_launch(void)
{
	FILE *f;
	char id[64], path[1024];
	size_t n;
	struct stat st;
	if(!shell_mode || stat("launch", &st) != 0) return 0;
	f = fopen("launch", "rb");
	if(!f) return 0;
	n = fread(id, 1, sizeof id - 1, f);
	fclose(f);
	remove("launch");
	while(n && (id[n - 1] == '\n' || id[n - 1] == '\r' || id[n - 1] == ' ')) n--;
	id[n] = 0;
	if(!n) return 0;
	if(!resolve_app(id, path, sizeof path)) {
		fprintf(stderr, "volvelle-host: launch '%s' not found in %s\n", id, apps_dir);
		return 0;
	}
	boot_vm2(path, id);
	return 1;
}

static void
restart_rom(unsigned int soft)
{
	system_reboot(soft);
	screen_width = screen_height = 0;
	screen_resize(APP_W, app_viewport_height());
	uxn_eval(0x100);
	stdin_done = 0;
	stdin_seen = 0;
	deliver_args(argstart, g_argc, g_argv);
	if(shell_mode) set_ctx(ctx_id); /* launched app keeps its ctx */
	else set_ctx_from_rom(g_argv[argstart]);
}

/* When running from an .app bundle, the ROM working root moves to the
   Volvelle data root (~/Library/Application Support/Volvelle, or the
   VOLVELLE_DATA_ROOT override for tests) and bundled ROMs resolve from
   Contents/Resources/roms. Plain Terminal runs keep the process cwd. */
static void
setup_bundle_mode(int argc, char **argv)
{
	static char statusp[1100], launcherp[1100];
	char exe[1024], root[1024], *cut;
	uint32_t size = sizeof exe;
	if(_NSGetExecutablePath(exe, &size) != 0) return;
	if(!strstr(exe, ".app/Contents/MacOS/")) return;
	bundle_mode = 1;
	/* --data-root arrives as a launch argument; scan for it here, before
	   the working root matters */
	for(int i = 1; i < argc; i++)
		if(!strcmp(argv[i], "--data-root") && argv[i + 1])
			data_root_override = argv[i + 1];
	if(data_root_override) snprintf(root, sizeof root, "%s", data_root_override);
	else if(!cocoa_data_root(root, sizeof root)) return;
	mkdir(root, 0755); /* EEXIST fine */
	if(chdir(root) != 0) return;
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
		if(resolve_app(dst, resolved, sizeof resolved)) continue; /* present */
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
			if(!resolve_app(id, resolved, sizeof resolved) || strcmp(resolved, rom)) {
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
						write_app_index();
						trampoline_reconcile(".", apps_dir, glyph_fallback_path(), NULL, reconcile_night());
					}
				}
			}
			dbglog("odoc rom=%s id=%s install=%d", rom, id, install_auto);
			boot_vm2(rom, id);
		} else if(uri[0]) {
			/* volvelle://<slug>/open?<k>=<v>&... */
			const char *scheme = "volvelle://";
			char slug[16], query[1024];
			const char *p, *slash, *slash2;
			FILE *tmp;
			if(strncmp(uri, scheme, strlen(scheme))) continue;
			p = uri + strlen(scheme);
			slash = strchr(p, '/');
			if(!slash || strncmp(slash, "/open?", 6)) continue;
			snprintf(slug, sizeof slug, "%.*s", (int)(slash - p), p);
			slash2 = strchr(slash + 6, '/');
			snprintf(query, sizeof query, "%s", slash + 6);
			if(slash2) query[slash2 - slash - 6] = 0;
			char openpath[1100], appdir[1100];
			snprintf(appdir, sizeof appdir, "apps/%s", slug);
			mkdir(appdir, 0755); /* EEXIST fine: the deep link can arrive
			    before the target app has ever run — its per-app working
			    root must exist for the open request to land */
			snprintf(openpath, sizeof openpath, "apps/%s/open.tmp", slug);
			tmp = fopen(openpath, "w");
			if(!tmp) continue;
			{
				char *tok, *q = query, *save = NULL;
				for(tok = strtok_r(q, "&", &save); tok; tok = strtok_r(NULL, "&", &save)) {
					char *eq = strchr(tok, '=');
					if(!eq) continue;
					*eq = 0;
					fprintf(tmp, "%s: ", tok);
					for(char *v = eq + 1; *v; v++) {
						if(v[0] == '%' && v[1] && v[2]) {
							int hi = v[1] <= '9' ? v[1] - '0' : (v[1] | 32) - 'a' + 10;
							int lo = v[2] <= '9' ? v[2] - '0' : (v[2] | 32) - 'a' + 10;
							fputc(hi * 16 + lo, tmp);
							v += 2;
						} else if(v[0] == '+')
							fputc(' ', tmp);
						else
							fputc(v[0], tmp);
					}
					fputc('\n', tmp);
				}
			}
			fclose(tmp);
			{
				char finalpath[1100];
				snprintf(finalpath, sizeof finalpath, "apps/%s/open", slug);
				if(rename(openpath, finalpath) != 0)
					fprintf(stderr, "volvelle-host: could not publish open request\n");
			}
			{
				char path[1024];
				if(resolve_app(slug, path, sizeof path))
					boot_vm2(path, slug);
				else
					fprintf(stderr, "volvelle-host: deep link target '%s' not found\n", slug);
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

/* the attention pulse (notifications.md §6): the strip inverts for a
   few frames when a buzz request fulfills */
static int attention_frames;

static void
compose(void)
{
	int y, x, aw = screen_width, ah = screen_height, sw = svm_width();
	int pulse = attention_frames > 0;
	if(getenv("VOLVELLE_DEBUG") && (app_dirty || st_dirty) && (aw != shell_w || ah > 240 || screen_pixels[0] == 0))
		dbglog("compose aw=%d ah=%d sw=%d app[0]=%08x app[320*100]=%08x st[0]=%08x reqdraw=%d vec=%d",
			aw, ah, sw, screen_pixels[0], screen_pixels[320 * 100], svm_pixels()[0], screen_reqdraw, screen_vector);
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
	if(pulse) attention_frames--;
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
	ren->present(comp, shell_w, shell_h, zoom);
	if(dump_file) {
		dbglog("present shell=%dx%d screen=%dx%d", shell_w, shell_h, screen_width, screen_height);
		fwrite(comp, sizeof(uint32_t), (size_t)shell_w * shell_h, dump_file);
		fflush(dump_file);
	}
	st_dirty = app_dirty = 0;
}

/* --- input helpers, ported from upstream uxn2 --------------------------- */

#define VM_APP 0
#define VM_STATUS 1

static void
controller_key_vm(int vm, Uint8 key)
{
	if(vm == VM_STATUS) svm_controller_key(key);
	else controller_key(key);
}

static void
controller_down_vm(int vm, Uint8 mask)
{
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
		screen_resize(width, height - st_h);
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
		else if(event.type == SDL_WINDOWEVENT && event.window.event == SDL_WINDOWEVENT_FOCUS_GAINED)
			cocoa_snarf_pull(snarf_path);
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
			/* Volvelle host intercepts: Option+Esc returns to the launcher in
			   full-shell mode, restarts the ROM in single-ROM mode; Alt+Space
			   toggles chrome + focus. Bare Esc reaches the ROM (HIG §5.2). */
			if((mods & KMOD_ALT) && event.key.keysym.sym == SDLK_ESCAPE) {
				if(shell_mode) back_to_launcher();
				else restart_rom(1);
				continue;
			}
			if((mods & KMOD_ALT) && event.key.keysym.sym == SDLK_SPACE) {
				toggle_chrome();
				continue;
			}
			if((mods & KMOD_ALT) && event.key.keysym.sym == SDLK_t) {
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
				restart_rom(0);
			else if(event.key.keysym.sym == SDLK_F5)
				restart_rom(1);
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

/* Piped stdin goes to VM #2; a tty keeps its keys for the ROM via the
   Controller device, so it is never polled here. */
static void
pump_stdin(void)
{
	struct pollfd p;
	char buf[256];
	ssize_t n;
	if(stdin_done) return;
	p.fd = 0, p.events = POLLIN;
	if(poll(&p, 1, 0) <= 0) return;
	n = read(0, buf, sizeof buf);
	if(n <= 0) {
		/* EOF is the END of a piped stream — but with launch args the
		   delivery already ended in CONSOLE_END, and an empty stdin
		   must not fire a second one (ROMs exec on END) */
		if(!args_ended || stdin_seen) console_input('\n', CONSOLE_END);
		stdin_done = 1;
		return;
	}
	stdin_seen = 1;
	for(ssize_t i = 0; i < n; i++) console_input(buf[i], CONSOLE_STD);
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
	if(!ctx_id[0] || !ren->get_frame(&x, &y, &w, &h)) return;
	frame_state_save(".", ctx_id, x, y, w, h);
}

static void
restore_frame(void)
{
	int x, y, w, h;
	if(!ctx_id[0]) return;
	if(!frame_state_load(".", ctx_id, &x, &y, &w, &h)) return;
	ren->set_frame(x, y, w, h);
	if(getenv("VOLVELLE_DEBUG"))
		fprintf(stderr, "[frame] %d %d %d %d\n", x, y, w, h);
}

static void
quit_host(int code)
{
	save_frame();
	/* the context store persists as ciphertext on the way out (§4.1);
	   the session views unmount per CE10 */
	cx_persist(&g_context, &g_aead, ".");
	if(g_context_sysdir[0]) cx_unmount_views(g_context_sysdir);
	ren->destroy();
	exit(code);
}


static void
dbglog(const char *fmt, ...)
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
		if(argv[i + 1] && (!strcmp(argv[i], "--data-root") || !strcmp(argv[i], "--rns-port")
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

int
main(int argc, char **argv)
{
	int i = 0;
	const char *renderer_name = "sdl";
	core_set_console_transport(&host_transport);
	rename_for_rom(argc, argv);
	setup_bundle_mode(argc, argv);
	while(argv[++i]) {
		if(!strcmp(argv[i], "-2")) zoom = 2;
		else if(!strcmp(argv[i], "--hidden")) hidden_window = 1;
		else if(!strcmp(argv[i], "--install-auto")) install_auto = 1;
		else if(!strcmp(argv[i], "--debug")) debug_log = setenv("VOLVELLE_DEBUG", "1", 1) == 0;
		else if(!strcmp(argv[i], "--renderer") && argv[i + 1]) renderer_name = argv[++i];
		else if(!strcmp(argv[i], "--restarts") && argv[i + 1]) restarts_limit = atoi(argv[++i]);
		else if(!strcmp(argv[i], "--status") && argv[i + 1]) { status_path = argv[++i]; status_explicit = 1; }
		else if(!strcmp(argv[i], "--dump") && argv[i + 1]) dump_path = argv[++i];
		else if(!strcmp(argv[i], "--shell")) shell_mode = 1;
		else if(!strcmp(argv[i], "--data-root") && argv[i + 1]) data_root_override = argv[++i];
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
	if(argstart == argc && !shell_mode) {
		/* a Finder double-click has no ROM argument: the shell is what the
		   user launched; plain Terminal runs still need a ROM */
		if(bundle_mode) shell_mode = 1;
		else {
			fprintf(stderr, "usage: %s [--renderer sdl|dummy] [--restarts N] [--status path|none] [--dump file] [--hidden] [--app rom.rom] [--shell [--launcher rom] [--apps dir]] rom.rom [args...]\n", argv[0]);
			return 2;
		}
	}
	/* the context engine: load the privacy blacklist and restore the
	   ciphertext store before any VM boots, so capture covers the first
	   session from the start (context.md §4, §4.1) */
	cx_init(&g_context);
	g_context.now = context_now;
	cx_load_ignore(&g_context, "sys");
	cx_restore(&g_context, &g_aead, ".");
	fs_port_set_capture(capture_cb, NULL);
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
		volvelle_rom = !shell_mode && argstart < argc
		    && rom_meta_file(argv[argstart], &bootMeta) && bootMeta.volvelle;
	}
	/* the transport (single owner per data root, docs/platform_macos.md):
	   boots with the node identity under sys/rns; failure degrades to a
	   standalone host (the ROM-side feature ladder, docs/app.md 7.5) */
	if(rns_port > 0 && (shell_mode || volvelle_rom)
	   && volvelle_rns_host_start(rns_port,
	       rns_peer_port > 0 ? rns_peer_port : rns_port + 1, "sys/rns") == 0) {
		rns_alive = 1;
		/* the RRCP node daemon (one share, docs/utility.md §7.6):
		   provisioning falls back to the Factotum keyring in the data
		   root — self-anchored mint mode with the transport identity's
		   signing half, namespace salt from sys/factotum/ns.salt */
		RrcpNodeOptions nopts = { 0 };
		nopts.share = "notes";
		nopts.nodeName = "volvelle-node";
		rrcp_node_start(".", &nopts);
	} else {
		rns_alive = 0;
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
		write_app_index();
		trampoline_reconcile(".", apps_dir, glyph_fallback_path(), NULL, reconcile_night());
		/* a --app or positional ROM boots straight into the app (status bar
		   above) */
		if(app_rom || argstart < argc) {
			char id[64];
			const char *rom = app_rom ? app_rom : argv[argstart];
			const char *slash = strrchr(rom, '/'), *base = slash ? slash + 1 : rom, *dot = strrchr(base, '.');
			snprintf(id, sizeof id, "%.*s", dot && dot > base ? (int)(dot - base) : (int)strlen(base), base);
			boot_vm2(rom, id);
			if(dev[0x0f]) return dev[0x0f] & 0x7f;
		} else {
			boot_vm2(launcher_path, "launcher");
			if(dev[0x0f]) return 2; /* launcher halted at boot */
		}
	} else {
		pane_clamped = 0;
		/* a direct Volvelle-ROM run works in its own bundle directory:
		   the graph, spool/ and .kv/ live next to the ROM (the same
		   folder is the standalone bundle), and the transport is up */
		char romdir[1024];
		snprintf(romdir, sizeof romdir, ".");
		if(volvelle_rom) {
			const char *slash = strrchr(argv[argstart], '/');
			if(slash)
				snprintf(romdir, sizeof romdir, "%.*s", (int)(slash - argv[argstart]), argv[argstart]);
			core_set_file_root(romdir);
			host_graph_boot(romdir);
		}
		if(!system_boot(argv[argstart], argc > argstart + 1)) {
			fprintf(stderr, "volvelle-host: could not load %s\n", argv[argstart]);
			return 2;
		}
		screen_resize(APP_W, status_alive ? APP_H : SHELL_H);
		{
			unsigned int halted = uxn_eval(0x100);
			if(getenv("VOLVELLE_DEBUG"))
				fprintf(stderr, "[args] halted=%u console_vector=%04x argstart=%d\n",
				    halted, (dev[0x10] << 8) | dev[0x11], argstart);
			if(halted) deliver_args(argstart, argc, argv);
		}
		load_menu(argv[argstart]);
		/* a ROM that halts immediately never shows a window (upstream) */
		if(dev[0x0f]) return dev[0x0f] & 0x7f;
		system_meta_parse();
		set_ctx_from_rom(argv[argstart]);
		context_mount_for(ctx_id, romdir);
		/* the standalone path emits the same lifecycle event (§3.4) */
		{
			char subj[CX_SUBJECT_CAP];
			snprintf(subj, sizeof subj, "rom:%s", ctx_id);
			cx_record(&g_context, "sys:context", CX_ACCESS, CX_USER, subj, clock_ms());
		}
	}
	in_launcher = shell_mode;
	comp = realloc(NULL, (size_t)SHELL_W * SHELL_H * sizeof(uint32_t));
	if(!ren->init(shell_w, shell_h, zoom, hidden_window)) return 2;
	restore_frame();
#ifndef VOLVELLE_NO_AUDIO
	if(ren == &volvelle_renderer_sdl2) core_audio_init();
#endif
	dump_file = dump_path ? fopen(dump_path, "wb") : NULL;
	/* the getURL Apple-event handler must register before any runloop
	   pumping so launch-time deep links are caught too */
	cocoa_init();
	if(ren == &volvelle_renderer_sdl2) {
		cocoa_set_hidden(hidden_window);
		cocoa_install_delegate();
		cocoa_snarf_pull(snarf_path); /* the clipboard arrives with the host */
	}
	/* the shared sys/ tree: the launcher sees it all (full policy) */
	/* the chrome ROMs addressable by sys tree path (launcher.md §12) */
	sys_tree_set_rom("launcher.rom", launcher_path);
	if(status_path) sys_tree_set_rom("status.rom", status_path);
	sys_tree_mount(".", ".", SYS_MOUNT_FULL);
	sys_tree_set_dispatch(sys_exec_cb, sys_plumb_cb, 0);
	for(;;) {
		if(ren == &volvelle_renderer_sdl2 && !pump_events()) {
			quit_host(0);
		}
		pump_menu();
		pump_stdin();
		screen_update();
		if(status_alive) svm_update();
		poll_launch();
		if(sys_tree_poll()) continue; /* a ctl/plumb dispatch booted a ROM */
		if(frame_dirty) {
			frame_dirty = 0;
			save_frame();
		}
		host_graph_tick();
		transport_pump();
		if(rns_alive) {
			volvelle_rns_host_loop();
			rrcp_node_tick();
		}
		/* bridge work happens after the ROM's frame and before halt
		   handling, so a draw-and-halt frame still syncs */
		if(ren == &volvelle_renderer_sdl2) {
			pump_opens();
			pump_appearance();
			cocoa_snarf_push(snarf_path);
		}
		{
			static time_t lastRefresh;
			const time_t now = time(0);
			if(now - lastRefresh >= 5) {
				lastRefresh = now;
				sys_tree_refresh();
			}
		}
		{
			static time_t lastContext;
			const time_t now = time(0);
			if(now - lastContext >= 60) {
				lastContext = now;
				context_tick();
			}
		}
		{
			static time_t lastNotify;
			const time_t now = time(0);
			if(now - lastNotify >= 5) {
				lastNotify = now;
				notify_stat_update("sys", apps_dir);
				{
					/* the attention actuator (notifications.md §6): a ROM's
					   sys/buzz request fulfills per the global mode; the
					   macOS actuator is the status-strip visual pulse */
					int cadence = buzz_consume("sys");
					if(cadence > 0) attention_frames = notify_pulse_frames(cadence);
				}
			}
		}
		if(st_dirty || app_dirty) {
			compose();
			present();
		}
		if(dev[0x0f]) {
			if(restarts_limit >= 0 && restarts_done >= restarts_limit) {
				quit_host(dev[0x0f] & 0x7f);
			}
			restarts_done++;
			restart_rom(1);
			continue;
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
