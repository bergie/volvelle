/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * trampoline.c — see trampoline.h. Generates minimal .app bundles
 * (Info.plist + stub executable + tag-83 .icns) and CLI shims for ROMs
 * that ship a terminal variant. The iconset tiles are rendered in-process
 * (icongen); only iconutil is invoked, to pack the PNG tiles.
 */
#include <dirent.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <stdarg.h>
#include <errno.h>
#include <unistd.h>

#include "icongen.h"
#include "rom_meta.h"
#include "trampoline.h"

/* debug logging, same knob as the host */
static void
tr_dbg(const char *fmt, ...)
{
	static FILE *logf;
	char fmt2[512];
	va_list ap;
	if(!getenv("VOLVELLE_DEBUG")) return;
	if(!logf) logf = fopen("volvelle-debug.log", "a");
	if(!logf) return;
	snprintf(fmt2, sizeof fmt2, "[tramp] ");
	va_start(ap, fmt);
	vsnprintf(fmt2 + 8, sizeof fmt2 - 8, fmt, ap);
	va_end(ap);
	fputs(fmt2, logf);
	fputc('\n', logf);
	fflush(logf);
}

#define APPS_HOME "Applications/Volvelle"
#define BIN_HOME ".local/bin"
#define REGISTRY "state/trampolines"
#define SHELL_ID "org.volvelle.Shell"

static char host_app_path[1024];

/* Recursive delete (bundles this host created only) */
static int
rm_rf(const char *path)
{
	DIR *d = opendir(path);
	struct dirent *de;
	char child[2048];
	if(!d) return remove(path) == 0;
	while((de = readdir(d))) {
		if(!strcmp(de->d_name, ".") || !strcmp(de->d_name, "..")) continue;
		snprintf(child, sizeof child, "%s/%s", path, de->d_name);
		rm_rf(child);
	}
	closedir(d);
	return rmdir(path) == 0;
}

const char *
trampoline_host_app(void)
{
	char path[1024];
	FILE *f;
	struct stat st;
	if(host_app_path[0]) return host_app_path;
	if(stat("/Applications/Volvelle.app", &st) == 0 && S_ISDIR(st.st_mode))
		snprintf(host_app_path, sizeof host_app_path, "/Applications/Volvelle.app");
	else if(getenv("HOME")) {
		snprintf(path, sizeof path, "%s/Applications/Volvelle.app", getenv("HOME"));
		if(stat(path, &st) == 0 && S_ISDIR(st.st_mode)) {
			snprintf(host_app_path, sizeof host_app_path, "%s", path);
			return host_app_path;
		}
	}
	if(getenv("HOME")) {
		snprintf(path, sizeof path, "%s/.volvelle/host", getenv("HOME"));
		f = fopen(path, "r");
		if(f) {
			char line[1024];
			if(fgets(line, sizeof line, f)) {
				size_t n = strlen(line);
				while(n && (line[n - 1] == '\n' || line[n - 1] == ' ')) line[--n] = 0;
				if(n) snprintf(host_app_path, sizeof host_app_path, "%s", line);
			}
			fclose(f);
		}
	}
	return host_app_path[0] ? host_app_path : NULL;
}

static void
sanitize_name(const char *in, char *out, size_t cap)
{
	size_t n = 0;
	for(; *in && n < cap - 1; in++)
		if((*in >= 'a' && *in <= 'z') || (*in >= 'A' && *in <= 'Z') ||
			(*in >= '0' && *in <= '9') || *in == ' ' || *in == '-' || *in == '.')
			out[n++] = *in;
	out[n] = 0;
	while(n > 0 && out[n - 1] == ' ') out[--n] = 0;
	if(!n) snprintf(out, cap, "App");
}

/* ROM path for an app id, either layout; 0 when absent */
static int
app_rom(const char *apps_dir, const char *id, char *out, size_t cap)
{
	struct stat st;
	snprintf(out, cap, "%s/%s.rom", apps_dir, id);
	if(stat(out, &st) == 0) return 1;
	snprintf(out, cap, "%s/%s/%s.rom", apps_dir, id, id);
	return stat(out, &st) == 0;
}

/* The tag-83 glyph bytes from a ROM file (icon address resolved through
   rom_meta), or 0. */
static int
glyph_from_rom(const char *rom_path, unsigned char out[144])
{
	FILE *f = fopen(rom_path, "rb");
	unsigned char buf[0x10000];
	RomMeta m;
	size_t n;
	if(!f) return 0;
	n = fread(buf, 1, sizeof buf, f);
	fclose(f);
	if(!rom_meta_parse(buf, n, &m) || !m.icon_addr) return 0;
	if(m.icon_addr < 0x100 || m.icon_addr - 0x100 + 144 > n) return 0;
	memcpy(out, buf + (m.icon_addr - 0x100), 144);
	return 1;
}

int
trampoline_icns_for(const char *root, const char *id, char *out, size_t cap)
{
	/* the registry maps ids to ROM stamps; the bundle dir carries the
	   display name, so scan for the id in each bundle's Info.plist */
	DIR *d;
	struct dirent *de;
	char apps_home[1100];
	(void)root;
	snprintf(apps_home, sizeof apps_home, "%s/Applications/Volvelle",
		getenv("HOME") ? getenv("HOME") : "/tmp");
	d = opendir(apps_home);
	if(!d) return 0;
	while((de = readdir(d))) {
		char plist[1400], line[256];
		FILE *pf;
		if(de->d_name[0] == '.') continue;
		snprintf(plist, sizeof plist, "%s/%s/Contents/Info.plist", apps_home, de->d_name);
		pf = fopen(plist, "r");
		if(!pf) continue;
		{
			int found = 0;
			while(fgets(line, sizeof line, pf))
				if(strstr(line, id) && strstr(line, "org.volvelle.app.")) { found = 1; break; }
			fclose(pf);
			if(found) {
				snprintf(out, cap, "%s/%s/Contents/Resources/app.icns", apps_home, de->d_name);
				closedir(d);
				return 1;
			}
		}
	}
	closedir(d);
	return 0;
}

/* Builds an .icns from a glyph (or a fallback glyph path), rendered and
   packed directly by icongen — no external tools. */
/* Theme resolution mirrors the host: the user's ~/.theme when present,
   else the HIG Day/Night built-ins for the system appearance. */
static int
make_icns(const unsigned char *glyph, const char *fallback_glyph_path,
	const char *theme6_path, int night, const char *icns_path)
{
	unsigned char fb[144], theme6[6], home_theme[6];
	const unsigned char *g = glyph, *theme = NULL;
	if(!g && fallback_glyph_path) {
		FILE *f = fopen(fallback_glyph_path, "rb");
		if(f && fread(fb, 1, 144, f) == 144) g = fb;
		if(f) fclose(f);
	}
	if(theme6_path && icon_theme_file(theme6_path, theme6))
		theme = theme6;
	else if(getenv("HOME")) {
		char home_path[1024];
		snprintf(home_path, sizeof home_path, "%s/.theme", getenv("HOME"));
		if(icon_theme_file(home_path, home_theme)) theme = home_theme;
	}
	return icon_write_icns(icns_path, g, theme, night);
}

static int
write_plist(const char *path, const char *id, const char *name)
{
	FILE *f = fopen(path, "w");
	if(!f) return 0;
	fprintf(f,
		"<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
		"<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n"
		"<plist version=\"1.0\">\n<dict>\n"
		"\t<key>CFBundleIdentifier</key><string>org.volvelle.app.%s</string>\n"
		"\t<key>CFBundleName</key><string>%s</string>\n"
		"\t<key>CFBundleExecutable</key><string>%s</string>\n"
		"\t<key>CFBundlePackageType</key><string>APPL</string>\n"
		"\t<key>CFBundleIconFile</key><string>app</string>\n"
		"\t<key>LSUIElement</key><false/>\n"
		"\t<key>NSHighResolutionCapable</key><true/>\n"
		"</dict>\n</plist>\n", id, name, id);
	fclose(f);
	return 1;
}

/* Stub executable: routes through the running shell via open -b, keeping
   the single-transport-owner invariant (launcher.md §1.1).
   The stub launches the shell with the spec'd sys/app tree path — the
   data root is resolved by the host (post-chdir in bundle mode), so a
   tree that arrives from another Mac self-heals without per-machine
   paths (launcher.md §2.6). Flat ROM files have no sys/app view and
   fall back to the app id. */
static int
write_stub(const char *path, const char *id, const char *rom_path, int dir_layout)
{
	FILE *f = fopen(path, "w");
	if(!f) return 0;
	/* -n: launch a new instance even when the shell is already running —
	   plain `open -b` would just activate it and drop the --app args */
	if(dir_layout)
		fprintf(f, "#!/bin/sh\nexec open -n -b %s --args --app \"sys/app/%s/%s.rom\" \"$@\"\n",
		    SHELL_ID, id, id);
	else
		fprintf(f, "#!/bin/sh\nexec open -n -b %s --args --app \"%s\" \"$@\"\n",
		    SHELL_ID, rom_path);
	fclose(f);
	chmod(path, 0755);
	return 1;
}

/* CLI shim for ROMs that ship a terminal variant (<id>-cli.rom); the
   deterministic resolution mirrors the docs' shim script. */
static int
write_shim(const char *path, const char *cli_rom_path)
{
	FILE *f = fopen(path, "w");
	if(!f) return 0;
	fprintf(f,
		"#!/bin/sh\n"
		"APP_BIN=\"/Applications/Volvelle.app/Contents/MacOS/volvelle-cli\"\n"
		"if [ ! -x \"$APP_BIN\" ] && [ -x \"$HOME/Applications/Volvelle.app/Contents/MacOS/volvelle-cli\" ]; then\n"
		"\tAPP_BIN=\"$HOME/Applications/Volvelle.app/Contents/MacOS/volvelle-cli\"\n"
		"fi\n"
		"if [ -f \"$HOME/.volvelle/host\" ]; then\n"
		"\tAPP_BIN=\"$(head -n 1 \"$HOME/.volvelle/host\")\"\n"
		"fi\n"
		"exec \"$APP_BIN\" \"%s\" \"$@\"\n", cli_rom_path);
	fclose(f);
	chmod(path, 0755);
	return 1;
}

int
trampoline_reconcile(const char *root, const char *apps_dir,
	const char *fallback_glyph_path, const char *theme6_path, int night)
{
	DIR *d;
	struct dirent *de;
	char regpath[1100], apps_home[1100], bin_home[1100];
	char oldreg[64][1100];
	char seen[128][64];
	int nseen = 0;
	int nold = 0, changed = 0;
	FILE *reg;
	const char *h = getenv("HOME") ? getenv("HOME") : "/tmp";

	tr_dbg("reconcile root=%s apps=%s", root, apps_dir);
	/* load the old registry before rewriting */
	snprintf(regpath, sizeof regpath, "%s/%s", root, REGISTRY);
	mkdir(root, 0755);
	{
		char statedir[1100];
		snprintf(statedir, sizeof statedir, "%s/state", root);
		mkdir(statedir, 0755); /* EEXIST fine */
	}
	reg = fopen(regpath, "r");
	if(reg) {
		while(nold < 64 && fgets(oldreg[nold], sizeof oldreg[0], reg)) nold++;
		fclose(reg);
	}
	snprintf(apps_home, sizeof apps_home, "%s/%s", h, APPS_HOME);
	snprintf(bin_home, sizeof bin_home, "%s/%s", h, BIN_HOME);
	{
		char parent[1100], local[1100];
		snprintf(parent, sizeof parent, "%s/Applications", h);
		snprintf(local, sizeof local, "%s/.local", h);
		mkdir(parent, 0755);
		mkdir(apps_home, 0755);
		mkdir(local, 0755);
		mkdir(bin_home, 0755);
	}

	/* never reconcile — and never rewrite the registry — against an
	   apps dir that doesn't exist in this root: a plain-mode run from a
	   foreign cwd (dev binary, tests, wrong directory) would otherwise
	   orphan-sweep every trampoline the real data root owns */
	d = opendir(apps_dir);
	if(!d) {
		tr_dbg("apps dir missing, leaving trampolines alone: %s", apps_dir);
		return 0;
	}
	reg = fopen(regpath, "w");
	if(!reg) {
		tr_dbg("registry write failed: %s", regpath);
		closedir(d);
		return 0;
	}
	if(d) {
		while((de = readdir(d))) {
			char id[64], name[64], rom[1100], cli[1100], bundle[1200], stub[1300], plist[1300], icns[1300], want[1100];
			RomMeta m;
			struct stat st;
			int found = 0, i;
			char full[1200];
			struct stat ds;
			if(de->d_name[0] == '.') continue;
			snprintf(full, sizeof full, "%s/%s", apps_dir, de->d_name);
			int dir_layout = 0;
			if(stat(full, &ds) == 0 && S_ISDIR(ds.st_mode)) {
				/* docs layout: <id>/<id>.rom */
				snprintf(id, sizeof id, "%s", de->d_name);
				if(!app_rom(apps_dir, id, rom, sizeof rom)) continue;
				snprintf(name, sizeof name, "%s", id);
				dir_layout = 1;
			} else {
				const char *ext = strrchr(de->d_name, '.');
				if(!ext || strcmp(ext, ".rom")) continue;
				snprintf(id, sizeof id, "%.*s", (int)(ext - de->d_name), de->d_name);
				snprintf(name, sizeof name, "%.*s", (int)(ext - de->d_name), de->d_name);
				if(!app_rom(apps_dir, id, rom, sizeof rom)) continue;
			}
			if(stat(rom, &st) != 0) continue;
			if(strlen(id) > 10) continue; /* slug rule (HIG §1.1) */
			if(rom_meta_file(rom, &m) && m.name[0]) sanitize_name(m.name, name, sizeof name);
			snprintf(bundle, sizeof bundle, "%s/%s.app", apps_home, name);
			snprintf(plist, sizeof plist, "%s/Contents/Info.plist", bundle);
			snprintf(stub, sizeof stub, "%s/Contents/MacOS/%s", bundle, id);
			snprintf(icns, sizeof icns, "%s/Contents/Resources/app.icns", bundle);
			snprintf(want, sizeof want, "%s %ld %ld\n", id, (long)st.st_mtime, (long)st.st_size);
			for(i = 0; i < nold; i++)
				if(!strcmp(oldreg[i], want)) { found = 1; break; }
			if(!found || access(bundle, F_OK) != 0 || access(stub, F_OK) != 0) {
				char sub[1300];
				if(mkdir(apps_home, 0755) != 0 && errno != EEXIST)
					tr_dbg("mkdir apps_home failed: %s", apps_home);
				if(mkdir(bundle, 0755) != 0 && errno != EEXIST)
					tr_dbg("mkdir bundle failed: %s", bundle);
				snprintf(sub, sizeof sub, "%s/Contents", bundle), mkdir(sub, 0755);
				snprintf(sub, sizeof sub, "%s/Contents/MacOS", bundle), mkdir(sub, 0755);
				snprintf(sub, sizeof sub, "%s/Contents/Resources", bundle), mkdir(sub, 0755);
				write_plist(plist, id, name);
				write_stub(stub, id, rom, dir_layout);
				{
					unsigned char glyph[144];
					int have = glyph_from_rom(rom, glyph);
					make_icns(have ? glyph : NULL, have ? NULL : fallback_glyph_path, theme6_path, night, icns);
				}
				changed++;
				tr_dbg("generated %s -> %s (plist=%d stub=%d)", id, bundle, access(plist, F_OK) == 0, access(stub, F_OK) == 0);
			}
			/* terminal variant: CLI shim — the shim runs from whatever cwd
			   the user invoked it in, so the ROM path must be anchored to
			   this root on disk (reconcile's root may be relative) */
			snprintf(cli, sizeof cli, "%s/%s/%s-cli.rom", apps_dir, id, id);
			if(access(cli, F_OK) == 0) {
				char abscli[1400], shim[1200];
				if(root[0] == '/') {
					snprintf(abscli, sizeof abscli, "%s/%s", root, cli);
				} else {
					char resolved[1100];
					if(realpath(root, resolved)) {
						snprintf(abscli, sizeof abscli, "%s/%s", resolved, cli);
					} else {
						snprintf(abscli, sizeof abscli, "%s", cli);
					}
				}
				snprintf(shim, sizeof shim, "%s/%s", bin_home, id);
				write_shim(shim, abscli);
			}
			/* skip if the id was already indexed this pass */
			{
				int dup = 0, si;
				for(si = 0; si < nseen; si++)
					if(!strcmp(seen[si], id)) { dup = 1; break; }
				if(dup) continue;
				if(nseen < 128) snprintf(seen[nseen++], 64, "%s", id);
			}
			fprintf(reg, "%s %ld %ld\n", id, (long)st.st_mtime, (long)st.st_size);
		}
		closedir(d);
	}
	fclose(reg);
	/* orphans: registry-tracked bundles whose app is gone */
	{
		int i;
		for(i = 0; i < nold; i++) {
			char id[64], rompath[1100];
			int live;
			if(sscanf(oldreg[i], "%63s", id) != 1) continue;
			live = app_rom(apps_dir, id, rompath, sizeof rompath);
			if(!live) {
				/* find the bundle dir for this id by scanning apps_home */
				DIR *bd = opendir(apps_home);
				if(bd) {
					while((de = readdir(bd))) {
						char plist[1400], bid[64];
						FILE *pf;
						if(de->d_name[0] == '.') continue;
						snprintf(plist, sizeof plist, "%s/%s/Contents/Info.plist", apps_home, de->d_name);
						pf = fopen(plist, "r");
						if(!pf) continue;
						{
							char line[256];
							bid[0] = 0;
							while(fgets(line, sizeof line, pf)) {
								const char *pfx = "org.volvelle.app.";
								const char *p = strstr(line, pfx);
								if(p) {
									const char *rest = p + strlen(pfx);
									const char *end = strchr(rest, '<');
									snprintf(bid, sizeof bid, "%.*s",
										(int)(end ? end - rest : (long)strlen(rest)), rest);
									break;
								}
							}
						}
						fclose(pf);
						if(!strcmp(bid, id)) {
							char victim[1400];
							snprintf(victim, sizeof victim, "%s/%s", apps_home, de->d_name);
							rm_rf(victim);
							changed++;
						}
					}
					closedir(bd);
				}
				/* the CLI shim goes with the app: an uninstalled ROM must
				   not leave a dead command on the PATH */
				{
					char shim[1200];
					snprintf(shim, sizeof shim, "%s/%s", bin_home, id);
					if(unlink(shim) == 0) {
						tr_dbg("removed orphan shim %s", shim);
						changed++;
					}
				}
			}
		}
	}
	return changed;
}
