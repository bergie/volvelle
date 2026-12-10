/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * volvelle-cli — headless/TUI Varvara runner for the Volvelle portable core
 * (docs/platform_macos.md §CLI & TUI Apps).
 *
 * Wires stdin/stdout/stderr to the Console device, runs in raw mode on a
 * terminal (restored on exit), leaves the Screen device uninitialized
 * (Screen/width == 0) so dual-mode ROMs can detect the terminal front-end
 * (app.md §7.8), advertises terminal dimensions on SIGWINCH via the
 * Console resize event (type 0x5, ports 0x13/0x14), and — when launched
 * by installed app id — resolves the dual-artifact ROM form and mounts
 * positional file arguments from the caller's working directory.
 *
 * Multi-call: linked as `volvelle` (Homebrew Cask / Install Command Line
 * Tools) it serves the subcommands `ls`, `install`, `open` against the
 * data root, so scripts over SSH get the same install surface as the GUI
 * host.
 *
 * usage: volvelle-cli [--app <id>] [--apps <dir>] rom.rom [args...]
 *        volvelle ls | install <rom> | open <uri>
 *
 * exit: ROM halt code (System/state & 0x7f), 2 on usage/load errors.
 */
#define _POSIX_C_SOURCE 200809L
#define _DARWIN_C_SOURCE 1 /* SIGWINCH, TIOCGWINSZ */
#include <errno.h>
#include <dirent.h>
#include <mach-o/dyld.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/stat.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>

#include "core/uxn2_core.h"
#include "deeplink.h"
#include "trampoline.h"

static struct termios saved_termios;
static int tty_raw;
static volatile sig_atomic_t resized;

static void
restore_termios(void)
{
	if(tty_raw)
		tcsetattr(0, TCSANOW, &saved_termios);
}

static void
on_sigwinch(int sig)
{
	(void)sig;
	resized = 1; /* delivered from the main loop, never from the handler */
}

static void
deliver_resize(void)
{
	struct winsize ws;
	if(ioctl(0, TIOCGWINSZ, &ws) == 0 && ws.ws_col && ws.ws_row) {
		console_resize(ws.ws_col, ws.ws_row);
		return;
	}
	/* non-tty runs (SSH sessions without a pty, tests) fall back to the
	   COLUMNS/LINES convention so the resize chord stays reachable */
	{
		const char *cols = getenv("COLUMNS"), *rows = getenv("LINES");
		if(cols && rows && atoi(cols) > 0 && atoi(rows) > 0)
			console_resize((unsigned)atoi(cols), (unsigned)atoi(rows));
	}
}

/* ---- installed-app resolution (platform_macos.md §CLI) -------------- */
/* --app <id>: a terminal variant (<id>-cli.rom, cli.rom) wins over the
   graphical <id>.rom; single-binary dual-mode ROMs take the .rom and
   branch on Screen/width at |0100. */

static int
file_exists(const char *path)
{
	struct stat st;
	return stat(path, &st) == 0;
}

static int
resolve_app_rom(const char *apps_dir, const char *id, char *out, size_t cap)
{
	static const char *const variants[] = { "%s/%s/%s-cli.rom", "%s/%s/cli.rom", "%s/%s/%s.rom" };
	size_t i;
	for(i = 0; i < sizeof variants / sizeof *variants; i++) {
		if(i == 1) snprintf(out, cap, variants[i], apps_dir, id);
		else snprintf(out, cap, variants[i], apps_dir, id, id);
		if(file_exists(out)) return 1;
	}
	return 0;
}

/* ---- clipboard parity (platform_macos.md §CLI) ----------------------- */
/* A .snarf written during the run bridges out: pbcopy locally, OSC 52
 * when the session runs over SSH. Inbound paste stays GUI-host work
 * (deviation: the terminal write path only). */

static char g_snarf_root[1200];
static time_t g_snarf_before;

static size_t
b64_encode(const unsigned char *in, size_t n, char *out, size_t cap)
{
	static const char tab[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
	size_t o = 0, i;
	for(i = 0; i < n && o + 4 < cap; i += 3) {
		unsigned v = (unsigned)in[i] << 16;
		if(i + 1 < n) v |= (unsigned)in[i + 1] << 8;
		if(i + 2 < n) v |= (unsigned)in[i + 2];
		out[o++] = tab[(v >> 18) & 63];
		out[o++] = tab[(v >> 12) & 63];
		out[o++] = i + 1 < n ? tab[(v >> 6) & 63] : '=';
		out[o++] = i + 2 < n ? tab[v & 63] : '=';
	}
	out[o] = 0;
	return o;
}

static void
bridge_snarf(void)
{
	char path[1300];
	struct stat st;
	FILE *f;
	static unsigned char buf[8192];
	size_t n;
	if(!g_snarf_root[0]) return;
	snprintf(path, sizeof path, "%s/.snarf", g_snarf_root);
	if(stat(path, &st) != 0) return;
	if(st.st_mtime == g_snarf_before) return; /* the ROM never wrote it */
	f = fopen(path, "rb");
	if(!f) return;
	n = fread(buf, 1, sizeof buf, f);
	fclose(f);
	if(getenv("SSH_TTY")) {
		/* OSC 52: clipboard set through the terminal itself — survives
		   tmux/SSH where pbcopy cannot reach the user's session */
		static char b64[8192 * 4 / 3 + 8];
		char out[16400];
		b64_encode(buf, n, b64, sizeof b64);
		snprintf(out, sizeof out, "\033]52;c;%s\007", b64);
		fwrite(out, 1, strlen(out), stdout);
		fflush(stdout);
	} else {
		FILE *pc = popen("/usr/bin/pbcopy", "w");
		if(pc) {
			fwrite(buf, 1, n, pc);
			pclose(pc);
		}
	}
	g_snarf_before = st.st_mtime;
}

/* ---- positional file arguments (platform_macos.md §CLI: CWD mounting) */

/* When invoked by installed app id with positional file arguments (e.g.
   `edit README.md`), relative arguments resolve against the caller's
   getcwd() — standard Unix CLI ergonomics. If any positional argument
   is an existing path, the ROM's File sandbox roots at the caller's
   working directory for this run (the target directory is the working
   set); otherwise the per-app state root applies. */
static int
args_have_path(int argc, char **argv, int argstart)
{
	int i;
	struct stat st;
	for(i = argstart; i < argc; i++)
		if(strchr(argv[i], '/') && stat(argv[i], &st) == 0)
			return 1;
	return 0;
}

/* ---- data-root resolution ------------------------------------------- */

/* The bundle-mode root (~/Library/Application Support/Volvelle) when the
   binary runs inside the app bundle, the VOLVELLE_DATA_ROOT override for
   tests, else the process cwd (plain dev runs). */
static int
resolve_data_root(char *out, size_t cap)
{
	const char *env = getenv("VOLVELLE_DATA_ROOT");
	char exe[1024];
	uint32_t size = sizeof exe;
	if(env && env[0]) {
		snprintf(out, cap, "%s", env);
		return 1;
	}
	if(_NSGetExecutablePath(exe, &size) == 0 && strstr(exe, ".app/Contents/MacOS/")) {
		const char *home = getenv("HOME") ? getenv("HOME") : "/tmp";
		snprintf(out, cap, "%s/Library/Application Support/Volvelle", home);
		return 1;
	}
	snprintf(out, cap, ".");
	return 1;
}

/* ---- the volvelle multi-call subcommands ----------------------------- */

static int
sub_ls(const char *root)
{
	char path[1100];
	DIR *d;
	struct dirent *de;
	snprintf(path, sizeof path, "%s/apps", root);
	d = opendir(path);
	if(!d) return 0; /* nothing installed yet */
	while((de = readdir(d))) {
		char rom[1200];
		char id[64];
		if(de->d_name[0] == '.') continue;
		snprintf(id, sizeof id, "%s", de->d_name);
		/* docs layout wins; a bare ROM file also lists */
		if(snprintf(rom, sizeof rom, "%s/apps/%s/%s.rom", root, id, id) > 0 &&
		    !file_exists(rom)) {
			const char *ext = strrchr(de->d_name, '.');
			if(!ext || strcmp(ext, ".rom")) continue;
			snprintf(id, sizeof id, "%.*s", (int)(ext - de->d_name), de->d_name);
			snprintf(rom, sizeof rom, "%s/apps/%s.rom", root, de->d_name);
			if(!file_exists(rom)) continue;
		}
		printf("%s\n", id);
	}
	closedir(d);
	return 0;
}

static int
sub_install(const char *root, const char *rompath)
{
	char dest[1200], id[64], dir[1100];
	const char *base, *ext;
	FILE *in, *out;
	char buf[4096];
	size_t n;
	if(!file_exists(rompath)) {
		fprintf(stderr, "volvelle: no such ROM: %s\n", rompath);
		return 1;
	}
	snprintf(dir, sizeof dir, "%s/apps", root);
	mkdir(root, 0755); /* EEXIST fine */
	mkdir(dir, 0755);
	base = strrchr(rompath, '/');
	base = base ? base + 1 : rompath;
	ext = strrchr(base, '.');
	if(ext && !strcmp(ext, ".rom")) snprintf(id, sizeof id, "%.*s", (int)(ext - base), base);
	else snprintf(id, sizeof id, "%s", base);
	snprintf(dest, sizeof dest, "%s/apps/%s", root, id);
	if(mkdir(dest, 0755) != 0 && errno != EEXIST) {
		fprintf(stderr, "volvelle: cannot create %s\n", dest);
		return 1;
	}
	snprintf(dest, sizeof dest, "%s/apps/%s/%s.rom", root, id, id);
	in = fopen(rompath, "rb");
	out = fopen(dest, "wb");
	if(!in || !out) {
		fprintf(stderr, "volvelle: cannot install %s -> %s\n", rompath, dest);
		if(in) fclose(in);
		if(out) fclose(out);
		return 1;
	}
	while((n = fread(buf, 1, sizeof buf, in)) > 0)
		fwrite(buf, 1, n, out);
	fclose(in);
	fclose(out);
	/* the CLI shim and Spotlight trampoline regenerate on the next
	   reconcile (the host's, or volvelle reconcile when it lands) */
	printf("%s\n", id);
	return 0;
}

static int
sub_open(const char *root, const char *uri)
{
	/* volvelle://<id>[/path] — dispatch through the shared sys/ctl exec
	   contract (launcher.md §2.7), the same path the sys tree uses, so
	   a running GUI host picks it up on its poll cadence */
	char ctl[1200], app[128], appdir[1100], finalpath[1100];
	const char *p = uri, *slash;
	FILE *f;
	if(strncmp(p, "volvelle://", 11) == 0) p += 11;
	else {
		fprintf(stderr, "volvelle: not a volvelle:// URI: %s\n", uri);
		return 2;
	}
	slash = strchr(p, '/');
	snprintf(app, sizeof app, "%.*s", slash ? (int)(slash - p) : (int)strlen(p), p);
	if(!app[0]) {
		fprintf(stderr, "volvelle: empty app id in %s\n", uri);
		return 2;
	}
	/* the slug grammar is pinned (§6.3); a URI that fails it or violates
	   any hygiene rule rejects outright — never sanitize (SD23) */
	if(!deeplink_slug_ok(app, strlen(app))) {
		fprintf(stderr, "volvelle: app id fails the slug grammar: %s\n", app);
		return 2;
	}
	if(slash && strncmp(slash, "/open?", 6) == 0) {
		/* a query URI translates into the target's open request file
		   (§6.3), published atomically ahead of the exec so the request
		   is delivered at boot */
		char slug[16], body[DEEPLINK_OPEN_MAX + 1];
		size_t blen;
		int rc = deeplink_parse(uri, slug, sizeof slug, body, sizeof body, &blen);
		if(rc != DEEPLINK_OK) {
			fprintf(stderr, "volvelle: rejected deep link (%s): %s\n",
				rc == DEEPLINK_ERR_FRAGMENT ? "fragment" :
				rc == DEEPLINK_ERR_PCT ? "percent-encoding" :
				rc == DEEPLINK_ERR_DUP ? "duplicate key" :
				rc == DEEPLINK_ERR_CONTROL ? "control char" :
				rc == DEEPLINK_ERR_UTF8 ? "invalid utf-8" :
				rc == DEEPLINK_ERR_CAP ? "cap" :
				rc == DEEPLINK_ERR_EMPTYKEY ? "empty key" : "pair", uri);
			return 2;
		}
		snprintf(appdir, sizeof appdir, "%s/apps", root);
		mkdir(appdir, 0755);
		snprintf(appdir, sizeof appdir, "%s/apps/%s", root, slug);
		mkdir(appdir, 0755);
		snprintf(appdir, sizeof appdir, "%s/apps/%s/open.tmp", root, slug);
		FILE *tmp = fopen(appdir, "wb");
		if(!tmp) {
			fprintf(stderr, "volvelle: cannot write %s\n", appdir);
			return 1;
		}
		fwrite(body, 1, blen, tmp);
		fclose(tmp);
		snprintf(finalpath, sizeof finalpath, "%s/apps/%s/open", root, slug);
		if(rename(appdir, finalpath) != 0) {
			fprintf(stderr, "volvelle: could not publish open request\n");
			return 1;
		}
	}
	snprintf(ctl, sizeof ctl, "%s/sys", root);
	if(!file_exists(ctl)) {
		/* a fresh root queues the dispatch for the next host boot */
		mkdir(ctl, 0755);
	}
	snprintf(ctl, sizeof ctl, "%s/sys/ctl", root);
	f = fopen(ctl, "a");
	if(!f) {
		fprintf(stderr, "volvelle: cannot write %s/sys/ctl\n", root);
		return 1;
	}
	fprintf(f, "exec sys/app/%s/%s.rom\n", app, app);
	fclose(f);
	printf("%s\n", app);
	return 0;
}

static int
sub_reconcile(const char *root, const char *appsDir)
{
	char apps[1100];
	/* the CLI has no theme engine: HIG built-in colors, light appearance */
	if(appsDir && appsDir[0]) snprintf(apps, sizeof apps, "%s", appsDir);
	else snprintf(apps, sizeof apps, "%s/apps", root);
	mkdir(apps, 0755);
	{
		int changed = trampoline_reconcile(root, apps, "volvelle.chr", NULL, 0);
		printf("reconciled: %d\n", changed);
	}
	return 0;
}

static int
sub_uninstall(const char *root, const char *id)
{
	char appdir[1200], romfile[1200], apps[1100];
	if(strchr(id, '/') || !id[0]) {
		fprintf(stderr, "volvelle: invalid app id %s\n", id);
		return 2;
	}
	snprintf(appdir, sizeof appdir, "%s/apps/%s", root, id);
	snprintf(romfile, sizeof romfile, "%s/apps/%s.rom", root, id);
	if(!file_exists(appdir) && !file_exists(romfile)) {
		fprintf(stderr, "volvelle: %s is not installed\n", id);
		return 1;
	}
	/* the flat-file layout first (install never writes it, but older
	   trees did); then the docs layout tree */
	unlink(romfile);
	{
		char cmd[1400];
		snprintf(cmd, sizeof cmd, "rm -rf '%s'", appdir);
		if(system(cmd) != 0) return 1;
	}
	snprintf(apps, sizeof apps, "%s/apps", root);
	/* the orphan sweep removes the trampoline bundle and the CLI shim */
	trampoline_reconcile(root, apps, "volvelle.chr", NULL, 0);
	printf("removed: %s\n", id);
	return 0;
}

static int
run_subcommands(int argc, char **argv)
{
	char root[1024];
	resolve_data_root(root, sizeof root);
	if(!strcmp(argv[0], "ls")) return sub_ls(root);
	if(!strcmp(argv[0], "install")) {
		if(argc < 2) {
			fprintf(stderr, "usage: volvelle install <rom>\n");
			return 2;
		}
		if(sub_install(root, argv[1]) != 0) return 1;
		/* shims and trampolines regenerate immediately — a headless
		   install never waits for the next GUI boot */
		return sub_reconcile(root, NULL);
	}
	if(!strcmp(argv[0], "uninstall")) {
		if(argc < 2) {
			fprintf(stderr, "usage: volvelle uninstall <id>\n");
			return 2;
		}
		return sub_uninstall(root, argv[1]);
	}
	if(!strcmp(argv[0], "reconcile")) return sub_reconcile(root, NULL);
	if(!strcmp(argv[0], "open")) {
		if(argc < 2) {
			fprintf(stderr, "usage: volvelle open <uri>\n");
			return 2;
		}
		return sub_open(root, argv[1]);
	}
	fprintf(stderr, "volvelle: unknown subcommand %s (known: ls, install, uninstall, reconcile, open)\n", argv[0]);
	return 2;
}

/* ---- the ROM runner -------------------------------------------------- */

int
main(int argc, char **argv)
{
	int i = 0;
	const char *apps_dir = NULL;
	const char *app_id = NULL;
	int argstart;
	/* multi-call dispatch: linked as `volvelle` (the Cask/symlink entry
	   point) or invoked directly — a positional argument that is exactly
	   a subcommand name dispatches (ROM paths end in .rom, no collision) */
	if(argc > 1 && argv[1][0] != '-' &&
	    (!strcmp(argv[1], "ls") || !strcmp(argv[1], "install") || !strcmp(argv[1], "open") ||
	    !strcmp(argv[1], "uninstall") || !strcmp(argv[1], "reconcile"))) {
		return run_subcommands(argc - 1, argv + 1);
	}
	while(++i < argc) {
		if(!strcmp(argv[i], "--app") && argv[i + 1]) app_id = argv[++i];
		else if(!strcmp(argv[i], "--apps") && argv[i + 1]) apps_dir = argv[++i];
		else break;
	}
	argstart = i;
	if(argstart == argc) {
		fprintf(stderr, "usage: %s [--app <id>] [--apps <dir>] rom.rom [args...]\n", argv[0]);
		return 2;
	}
	{
		/* no SA_RESTART: read() must return EINTR on SIGWINCH so the
		   main loop sees the flag and delivers the resize chord */
		struct sigaction sa;
		memset(&sa, 0, sizeof sa);
		sa.sa_handler = on_sigwinch;
		sigaction(SIGWINCH, &sa, NULL);
	}
	if(app_id) {
		char rom[1200];
		char root[1024];
		if(!apps_dir) {
			resolve_data_root(root, sizeof root);
			apps_dir = root;
		}
		if(!resolve_app_rom(apps_dir, app_id, rom, sizeof rom)) {
			fprintf(stderr, "volvelle-cli: no ROM for app %s in %s\n", app_id, apps_dir);
			return 2;
		}
		/* the shim runs from the caller's cwd: positional path arguments
		   mount the caller's directory as the File root (§CLI), while
		   bare invocations run against the per-app state root */
		{
			char approot[1200];
			snprintf(approot, sizeof approot, "%s/%s", apps_dir, app_id);
			if(args_have_path(argc, argv, argstart))
				core_set_file_root(".");
			else {
				mkdir(apps_dir, 0755);
				mkdir(approot, 0755);
				core_set_file_root(approot);
				core_add_grant_root("sys"); /* the mount is a sandbox grant */
			}
			snprintf(g_snarf_root, sizeof g_snarf_root, "%s", args_have_path(argc, argv, argstart) ? "." : approot);
		}
		if(!system_boot(rom, argc > argstart)) {
			fprintf(stderr, "volvelle-cli: could not load %s\n", rom);
			return 2;
		}
	} else {
		snprintf(g_snarf_root, sizeof g_snarf_root, ".");
		if(!system_boot(argv[argstart], argc > argstart + 1)) {
			fprintf(stderr, "volvelle-cli: could not load %s\n", argv[argstart]);
			return 2;
		}
	}
	{
		char snarfpath[1400];
		struct stat st;
		snprintf(snarfpath, sizeof snarfpath, "%s/.snarf", g_snarf_root);
		g_snarf_before = stat(snarfpath, &st) == 0 ? st.st_mtime : 0;
	}
	if(uxn_eval(0x100) && ((dev[0x10] << 8) | dev[0x11])) {
		/* the args span: --app runs deliver the caller's words verbatim;
		   plain runs skip the ROM path itself (the same contract as
		   deliver_args in the host, app.md §7.6) */
		for(i = app_id ? argstart : argstart + 1; i < argc; i++) {
			char *p;
			for(p = argv[i]; *p; p++) console_input(*p, CONSOLE_ARG);
			console_input('\n', i == argc - 1 ? CONSOLE_END : CONSOLE_EOA);
		}
	}
	if(tty_raw) deliver_resize();
	if(tty_raw) {
		struct termios raw;
		tcgetattr(0, &saved_termios);
		raw = saved_termios;
		/* POSIX equivalent of cfmakeraw */
		raw.c_iflag &= ~(unsigned)(IGNBRK|BRKINT|PARMRK|ISTRIP|INLCR|IGNCR|ICRNL|IXON);
		raw.c_oflag &= ~(unsigned)OPOST;
		raw.c_lflag &= ~(unsigned)(ECHO|ECHONL|ICANON|ISIG|IEXTEN);
		raw.c_cflag &= ~(unsigned)(CSIZE|PARENB);
		raw.c_cflag |= CS8;
		tcsetattr(0, TCSANOW, &raw);
	}
	while(!dev[0x0f]) {
		char c;
		ssize_t n;
		if(resized) {
			resized = 0;
			deliver_resize();
		}
		n = read(0, &c, 1);
		if(n < 0) {
			if(errno == EINTR) continue;
			break;
		}
		if(n == 0) {
			/* EOF: the end marker is a line feed with type 4 */
			console_input('\n', CONSOLE_END);
			break;
		}
		console_input(c, CONSOLE_STD);
	}
	restore_termios();
	bridge_snarf();
	return dev[0x0f] & 0x7f;
}
