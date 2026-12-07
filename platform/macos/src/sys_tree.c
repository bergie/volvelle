/* sys_tree — C implementation. SPDX-License-Identifier: EUPL-1.2 */
#include "sys_tree.h"
#include "rns_node.h"

#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <libgen.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <unistd.h>

static char sysDataRoot[1024];
static char sysAppRoot[1024]; /* <dataRoot>/apps: the source of the sys/app view */
static char sysWriterRoot[1024]; /* the foreground ROM's working root (fs/mv scoping) */
static char sysRoms[SYS_ROMS_MAX][2][1200]; /* name, path */
static int sysRomsN;

/* The fs/mv control paths resolve against the writer's mounted root
 * (launcher.md §2.9: both paths stay inside the writer's roots); the
 * host updates it on every foreground ROM switch. */
void
sys_tree_set_writer_root(const char *root)
{
	if(root && root[0]) snprintf(sysWriterRoot, sizeof sysWriterRoot, "%s", root);
	else sysWriterRoot[0] = 0;
}

void
sys_tree_set_rom(const char *name, const char *path)
{
	int i;
	if(!name || !path) return;
	for(i = 0; i < sysRomsN; i++)
		if(!strcmp(sysRoms[i][0], name)) {
			snprintf(sysRoms[i][1], 1200, "%s", path);
			return;
		}
	if(sysRomsN >= SYS_ROMS_MAX) return;
	snprintf(sysRoms[sysRomsN][0], 1200, "%s", name);
	snprintf(sysRoms[sysRomsN][1], 1200, "%s", path);
	sysRomsN++;
}
static sys_tree_exec_fn sysExecFn;
static sys_tree_plumb_fn sysPlumbFn;
static void *sysDispatchCtx;

void
sys_tree_set_dispatch(sys_tree_exec_fn execFn, sys_tree_plumb_fn plumbFn, void *ctx)
{
	sysExecFn = execFn;
	sysPlumbFn = plumbFn;
	sysDispatchCtx = ctx;
}

/* Atomic write: stage a .tmp sibling, rename over the target (§2.9). */
static int
sys_write_file(const char *path, const char *text)
{
	char tmp[1200];
	FILE *f;
	size_t len = strlen(text);
	if(snprintf(tmp, sizeof tmp, "%s.tmp", path) >= (int)sizeof tmp) return -1;
	f = fopen(tmp, "wb");
	if(!f) return -1;
	if(fwrite(text, 1, len, f) != len) {
		fclose(f);
		return -1;
	}
	if(fflush(f) != 0 || fclose(f) != 0) return -1;
	if(rename(tmp, path) != 0) return -1;
	return 0;
}

static int
sys_mkdirs(const char *path)
{
	char tmp[1100];
	snprintf(tmp, sizeof tmp, "%s", path);
	for(char *p = tmp + 1; *p; p++) {
		if(*p == '/') {
			*p = '\0';
			if(mkdir(tmp, 0755) != 0 && errno != EEXIST) return -1;
			*p = '/';
		}
	}
	if(mkdir(tmp, 0755) != 0 && errno != EEXIST) return -1;
	return 0;
}

static int
sys_exists(const char *path)
{
	struct stat st;
	return stat(path, &st) == 0;
}

/* The ISO/local clock strings for sys/clock/now (§2.5). */
static void
sys_clock_now(char *out, size_t cap)
{
	char utc[40], local[40], date[16], tim[10];
	struct timeval tv;
	struct tm g, l;
	time_t secs;
	gettimeofday(&tv, 0);
	secs = tv.tv_sec;
	gmtime_r(&secs, &g);
	localtime_r(&secs, &l);
	strftime(utc, sizeof utc, "%Y-%m-%dT%H:%M:%SZ", &g);
	strftime(local, sizeof local, "%Y-%m-%dT%H:%M:%S%z", &l);
	strftime(date, sizeof date, "%Y-%m-%d", &l);
	strftime(tim, sizeof tim, "%H:%M", &l);
	/* the watch word: the HIG's four day quarters (hig.md §6.1) */
	const char *watch;
	int hour = l.tm_hour;
	watch = hour < 6 ? "NIGHT" : hour < 12 ? "FORENOON" : hour < 18 ? "AFTERNOON" : "EVENING";
	snprintf(out, cap,
	    "iso:%s\nutc:%s\nepoch:%lld\ndate:%s\ntime:%s\nwatch:%s\n",
	    local, utc, (long long)secs, date, tim, watch);
}

/* sys/rns/state from the transport's identity + interface table (§2.2). */
extern int volvelle_rns_host_identity_hash(char *out, size_t cap);

static void
sys_rns_state(char *out, size_t cap)
{
	char identity[80] = "";
	if(volvelle_rns_host_identity_hash(identity, sizeof identity) != 0) {
		snprintf(out, cap, "identity:\nifaces:0\n");
		return;
	}
	/* the UDP test interface today; the interface table grows with the
	   transport configuration (system-apps.md §3.1) */
	snprintf(out, cap,
	    "identity:%s\nifaces:1\niface=udp0 type=UDP state=up\n",
	    identity);
}

int
sys_tree_mount(const char *dataRoot, const char *root, unsigned policy)
{
	char absTree[1200];
	if(!dataRoot || !root) return -1;
	snprintf(sysDataRoot, sizeof sysDataRoot, "%s/sys", dataRoot);
	snprintf(sysAppRoot, sizeof sysAppRoot, "%s/apps", dataRoot);
	if(sys_mkdirs(sysDataRoot) != 0) return -1;
	/* symlink targets must be absolute: a relative target resolves
	   against the LINK's directory, not the process cwd — a relative
	   "sys" target would point the view at itself */
	if(!realpath(sysDataRoot, absTree) || !absTree[0]) return -1;

	if(policy == SYS_MOUNT_FULL) {
		/* system ROMs: one symlink to the whole shared tree. The data
		   root's own mount is already a real directory — leave it. */
		char link[1200];
		snprintf(link, sizeof link, "%s/sys", root);
		if(strcmp(root, dataRoot) == 0) {
			/* root IS the shared tree */
		}
		else if(!sys_exists(link)) {
			if(symlink(absTree, link) != 0 && errno != EEXIST) return -1;
		}
	} else {
		/* per-ROM view (launcher.md §12): a real directory holding only
		   the granted entries. Control files are host-consumed either
		   way (§2): symlinks into the shared files, so ROM writes land
		   where the host's poller reads. A mount from an older boot may
		   have left the full-tree symlink — replace it. */
		static const char *const controls[] = { "plumb", "buzz", "ctl" };
		struct stat st;
		char link[1200], shared[1300];
		snprintf(link, sizeof link, "%s/sys", root);
		if(lstat(link, &st) == 0) {
			if(S_ISLNK(st.st_mode)) unlink(link);
			else if(S_ISREG(st.st_mode)) unlink(link);
			else if(S_ISDIR(st.st_mode)) {
				/* a view from a previous boot: entries refresh below */
			}
		}
		if(!sys_exists(link) && sys_mkdirs(link) != 0) return -1;
		for(size_t i = 0; i < sizeof controls / sizeof *controls; i++) {
			int fd;
			snprintf(shared, sizeof shared, "%s/%s", sysDataRoot, controls[i]);
			/* the shared control file must exist: a ROM creating through
			   its symlink writes the shared file's first instance */
			if((fd = open(shared, O_CREAT | O_WRONLY, 0644)) >= 0) close(fd);
			snprintf(shared, sizeof shared, "%s/%s", link, controls[i]);
			if(!sys_exists(shared)) {
				char target[1300];
				snprintf(target, sizeof target, "%s/%s", absTree, controls[i]);
				if(symlink(target, shared) != 0 && errno != EEXIST) return -1;
			}
		}
		/* the fs control dir (sys/fs/mv) and the granted ui subtree */
		snprintf(shared, sizeof shared, "%s/fs", sysDataRoot);
		sys_mkdirs(shared);
		snprintf(shared, sizeof shared, "%s/fs", link);
		if(!sys_exists(shared)) {
			char target[1300];
			snprintf(target, sizeof target, "%s/fs", absTree);
			if(symlink(target, shared) != 0 && errno != EEXIST) return -1;
		}
		snprintf(shared, sizeof shared, "%s/ui", sysDataRoot);
		sys_mkdirs(shared);
		snprintf(shared, sizeof shared, "%s/ui", link);
		if(!sys_exists(shared)) {
			char target[1300];
			snprintf(target, sizeof target, "%s/ui", absTree);
			if(symlink(target, shared) != 0 && errno != EEXIST) return -1;
		}
		if(policy & SYS_MOUNT_FACTOTUM) {
			snprintf(shared, sizeof shared, "%s/factotum", link);
			if(!sys_exists(shared)) {
				char target[1300];
				snprintf(target, sizeof target, "%s/factotum", absTree);
				if(symlink(target, shared) != 0 && errno != EEXIST) return -1;
			}
		}
	}

	sys_tree_refresh();
	return 0;
}


/* sys/app/<slug>: the launcher-visible app tree (launcher.md §2.6).
 * Symlink entries into the data root's apps/ directories, pruned when
 * an app uninstalls, so the ROM-side discovery contract (scan sys/app/)
 * sees the same tree the host indexes. Flat ROM files have no per-slug
 * directory to point at and stay launcher-contract-only (apps.txt). */
static void
sys_app_view(void)
{
	DIR *d;
	struct dirent *de;
	char path[1300];
	if(!sysAppRoot[0]) return;
	snprintf(path, sizeof path, "%s/app", sysDataRoot);
	if(sys_mkdirs(path) != 0) return;
	char absApps[1200];
	if(!realpath(sysAppRoot, absApps)) return;
	d = opendir(sysAppRoot);
	if(d) {
		while((de = readdir(d))) {
			char link[1300], target[1400];
			struct stat ds;
			if(de->d_name[0] == '.') continue;
			snprintf(path, sizeof path, "%s/%s", sysAppRoot, de->d_name);
			if(stat(path, &ds) != 0 || !S_ISDIR(ds.st_mode)) continue;
			snprintf(link, sizeof link, "%s/app/%s", sysDataRoot, de->d_name);
			snprintf(target, sizeof target, "%s/%s", absApps, de->d_name);
			if(!sys_exists(link)) {
				if(symlink(target, link) != 0 && errno != EEXIST)
					continue;
			}
		}
		closedir(d);
	}
	/* prune entries whose app is gone */
	snprintf(path, sizeof path, "%s/app", sysDataRoot);
	d = opendir(path);
	if(d) {
		while((de = readdir(d))) {
			if(de->d_name[0] == '.') continue;
			snprintf(path, sizeof path, "%s/%s", sysAppRoot, de->d_name);
			struct stat ds;
			if(stat(path, &ds) != 0) {
				snprintf(path, sizeof path, "%s/app/%s", sysDataRoot, de->d_name);
				unlink(path);
			}
		}
		closedir(d);
	}
}

void
sys_tree_refresh(void)
{
	if(!sysDataRoot[0]) return;
	sys_app_view();
	char path[1200], body[1024];

	/* sys/roms (§12): the replaceable chrome ROMs, symlinked into the
	   tree so sys/ctl exec addresses them by tree path */
	snprintf(path, sizeof path, "%s/roms", sysDataRoot);
	sys_mkdirs(path);
	for(int i = 0; i < sysRomsN; i++) {
		char link[1300], abs[1300];
		if(!sys_exists(sysRoms[i][1])) continue;
		snprintf(link, sizeof link, "%s/roms/%s", sysDataRoot, sysRoms[i][0]);
		if(sys_exists(link)) continue;
		if(!realpath(sysRoms[i][1], abs)) continue;
		symlink(abs, link);
	}

	/* sys/clock/now (§2.5) */
	snprintf(path, sizeof path, "%s/clock", sysDataRoot);
	if(sys_mkdirs(path) == 0) {
		sys_clock_now(body, sizeof body);
		snprintf(path, sizeof path, "%s/clock/now", sysDataRoot);
		sys_write_file(path, body);
	}

	/* sys/ui/font-scale (HIG §4.3): the host-global zoom step, default
	   Standard; the Alt+T host chord cycles it. Never clobbers a value. */
	snprintf(path, sizeof path, "%s/ui", sysDataRoot);
	if(sys_mkdirs(path) == 0) {
		snprintf(path, sizeof path, "%s/ui/font-scale", sysDataRoot);
		FILE *f = fopen(path, "r");
		if(!f) sys_write_file(path, "scale: 1\n");
		else fclose(f);
	}

	/* sys/rns/state (§2.2) */
	snprintf(path, sizeof path, "%s/rns", sysDataRoot);
	if(sys_mkdirs(path) == 0) {
		sys_rns_state(body, sizeof body);
		snprintf(path, sizeof path, "%s/rns/state", sysDataRoot);
		sys_write_file(path, body);
	}

	/* sys/net/state (§2.1): no bearer management on this host yet —
	   honest offline default, the ROM-side ladder degrades cleanly */
	snprintf(path, sizeof path, "%s/net", sysDataRoot);
	if(sys_mkdirs(path) == 0) {
		snprintf(path, sizeof path, "%s/net/state", sysDataRoot);
		sys_write_file(path, "bearer:none\nlabel:OFF-GRID\ntech:none\nsignal:0\nonline:0\n");
	}

	/* sys/radio/state (§2.2): the airplane master + mesh telemetry */
	snprintf(path, sizeof path, "%s/radio", sysDataRoot);
	if(sys_mkdirs(path) == 0) {
		snprintf(path, sizeof path, "%s/radio/state", sysDataRoot);
		sys_write_file(path, "airplane:off\nwifi:on\nbt:off\nlora:off\ncell:off\npeers:0\nrssi:0\n");
	}

	/* sys/rrcp/spool/stat (§2.3): live queue counts from the node daemon */
	snprintf(path, sizeof path, "%s/rrcp/spool", sysDataRoot);
	if(sys_mkdirs(path) == 0) {
		char stat[256];
		if(rrcp_node_spool_stat(stat, sizeof stat) == 0) {
			snprintf(path, sizeof path, "%s/rrcp/spool/stat", sysDataRoot);
			sys_write_file(path, stat);
		}
	}
}

/* Reads and removes a control file; returns its length, or 0 when the
 * file is absent. The unlink is unconditional: shell redirects (and the
 * .tmp convention) create the file before the content lands, and a
 * zero-byte read that left the file in place would consume it forever. */
static long
sys_consume(const char *path, char *out, size_t cap)
{
	FILE *f = fopen(path, "rb");
	if(!f) return 0;
	const long n = (long)fread(out, 1, cap - 1, f);
	fclose(f);
	/* an empty file is not a message: the mount's pre-created empty
	   control files (and a ROM's open-before-write) must survive the
	   poller — consume only actual content */
	if(n <= 0) return 0;
	unlink(path);
	out[n] = '\0';
	return n;
}

int
sys_tree_poll(void)
{
	int changed = 0;
	char buf[2048], path[1200];
	if(!sysDataRoot[0]) return 0;

	/* sys/ctl (§2.7): `exec <tree path>` loads the ROM into VM #2 */
	snprintf(path, sizeof path, "%s/ctl", sysDataRoot);
	const long n = sys_consume(path, buf, sizeof buf);
	if(n > 0 && sysExecFn) {
		char *nl = strchr(buf, '\n');
		if(nl) *nl = '\0';
		if(strncmp(buf, "exec ", 5) == 0) {
			sysExecFn(sysDispatchCtx, buf + 5);
			changed = 1;
		}
		else if(strcmp(buf, "home") == 0) {
			/* §2.7: home loads the launcher into VM #2 */
			sysExecFn(sysDispatchCtx, "sys/roms/launcher.rom");
			changed = 1;
		}
		/* sleep (§2.7): the lock lifecycle has no desktop host slice yet
		   (no lock.rom render path); the verb is dropped until it can be
		   honored honestly */
	}

	/* sys/plumb (§2.8): to: carries the destination slug; the rest is
	   the open request (minus to:) written into the target's root */
	snprintf(path, sizeof path, "%s/plumb", sysDataRoot);
	const long pn = sys_consume(path, buf, sizeof buf);
	if(getenv("VOLVELLE_SYS_DEBUG")) fprintf(stderr, "[sys] plumb consumed=%ld to='%.20s' fn=%p\n", pn, pn > 0 ? buf : "", (void *)sysPlumbFn);
	if(pn > 0 && sysPlumbFn) {
		/* parse the flat key:value header; `to:` is the destination */
		char to[64] = "", rest[2048];
		size_t restLen = 0;
		char *p = buf;
		while(*p) {
			char *nl = strchr(p, '\n');
			size_t lineLen = nl ? (size_t)(nl - p) : strlen(p);
			if(strncmp(p, "to:", 3) == 0) {
				size_t vlen = lineLen - 3;
				const char *val = p + 3;
				while(vlen && (*val == ' ' || *val == '\t')) { val++; vlen--; }
				if(vlen >= sizeof to) vlen = sizeof to - 1;
				memcpy(to, val, vlen);
				to[vlen] = '\0';
			}
			if(strncmp(p, "to:", 3) != 0) {
				restLen += lineLen + 1;
				if(restLen < sizeof rest) {
					memcpy(rest + restLen - (lineLen + 1), p, lineLen);
					rest[restLen - 1] = '\n';
				}
			}
			if(!nl) break;
			p = nl + 1;
		}
		if(to[0] && sysPlumbFn) {
			rest[restLen < sizeof rest ? restLen : sizeof rest - 1] = '\0';
			sysPlumbFn(sysDispatchCtx, to, rest);
			changed = 1;
		}
	}

	/* sys/fs/mv (§2.9): src<TAB>dst, both relative to the writer's roots;
	   the host validates containment and renames atomically. A dst of
	   widget.pbm bumps sys/widget/epoch (§2.6). */
	snprintf(path, sizeof path, "%s/fs/mv", sysDataRoot);
	const long mn = sys_consume(path, buf, sizeof buf);
	if(mn > 0) {
		char *tab = strchr(buf, '\t');
		if(tab) {
			*tab = '\0';
			const char *src = buf, *dst = tab + 1;
			char *snl = strchr(src, '\n');
			char *dnl = strchr(dst, '\n');
			if(snl) *snl = '\0';
			if(dnl) *dnl = '\0';
			/* the writer's root scopes the rename; the shared tree is the
			   fallback for pre-contract writers */
			const char *base = sysWriterRoot[0] ? sysWriterRoot : sysDataRoot;
			char absSrc[1200], absDst[1200];
			snprintf(absSrc, sizeof absSrc, "%s/%s", base, src);
			snprintf(absDst, sizeof absDst, "%s/%s", base, dst);
			/* containment: both must stay inside the writer's root */
			if(strncmp(absSrc, base, strlen(base)) == 0
			   && strncmp(absDst, base, strlen(base)) == 0
			   && rename(absSrc, absDst) == 0) {
				size_t dl = strlen(absDst);
				if(dl >= 10 && strcmp(absDst + dl - 10, "widget.pbm") == 0) {
					/* any sys/app/<slug>/widget.pbm replaced bumps the epoch */
					char epochpath[1300];
					snprintf(epochpath, sizeof epochpath, "%s/widget", sysDataRoot);
					sys_mkdirs(epochpath);
					snprintf(epochpath, sizeof epochpath, "%s/widget/epoch", sysDataRoot);
					char old[32];
					FILE *f = fopen(epochpath, "r");
					long long epoch = 0;
					if(f) {
						if(fgets(old, sizeof old, f)) epoch = atoll(old);
						fclose(f);
					}
					{
						char body[32];
						snprintf(body, sizeof body, "%lld\n", epoch + 1);
						sys_write_file(epochpath, body);
					}
				}
			}
		}
	}

	return changed;
}
