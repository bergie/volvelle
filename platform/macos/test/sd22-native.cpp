/* §2.2 / SD22: per-ROM synthesized control instances.
 *
 * Each mounted ROM view carries its OWN private message slots
 * (sys/ctl, sys/plumb, sys/fs/mv, sys/buzz) — two ROMs never compete
 * for one message slot, never lose each other's commands. The host
 * consumes each instance independently (mount order, SD28); the
 * shared tree stays the chrome slot (CLI `volvelle open` etc).
 *
 * A rejection-focused fixture: real files, distinct inodes, isolated
 * consumption, shared slot untouched by per-ROM writes. */

#include <cassert>
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <string>
#include <sys/stat.h>
#include <unistd.h>

extern "C" {
#include "sys_tree.h"
#include "notify.h"
}

/* stubs for the pieces a fixture host does not carry */
extern "C" int volvelle_rns_host_identity_hash(char *out, size_t cap)
{
	if(cap > 0) out[0] = '\0';
	return -1;
}
extern "C" int volvelle_rns_host_pubkey(char *out, size_t cap)
{
	if(cap > 0) out[0] = '\0';
	return -1;
}
extern "C" int rrcp_node_spool_stat(char *out, size_t cap)
{
	if(cap > 0) out[0] = '\0';
	return -1;
}

static int execN;
static std::string execArg;
static std::string plumbTo, plumbRest;
static int plumbN;

static void
exec_dispatch(void *ctx, const char *arg)
{
	(void)ctx;
	execN++;
	execArg = arg;
}

static void
plumb_dispatch(void *ctx, const char *to, const char *rest)
{
	(void)ctx;
	plumbN++;
	plumbTo = to;
	plumbRest = rest;
}

static std::string
read_file(const std::string &path)
{
	FILE *f = fopen(path.c_str(), "rb");
	if(!f) return "<absent>";
	std::string out;
	int c;
	while((c = fgetc(f)) != EOF) out += (char)c;
	fclose(f);
	return out;
}

static bool
is_real_file(const std::string &path)
{
	struct stat st;
	if(lstat(path.c_str(), &st) != 0) return false;
	return S_ISREG(st.st_mode) && !S_ISLNK(st.st_mode);
}

int
main(void)
{
	/* fresh fixture root; the chrome session owns the shared slot files
	   (the CLI and system ROMs write here) */
	system("rm -rf /tmp/sd22-root && mkdir -p /tmp/sd22-root/sys/fs");
	assert(system("touch /tmp/sd22-root/sys/ctl /tmp/sd22-root/sys/plumb "
	    "/tmp/sd22-root/sys/buzz /tmp/sd22-root/sys/fs/mv") == 0);

	/* mount two ROM views on the same data root */
	const char *data = "/tmp/sd22-root";
	assert(sys_tree_mount(data, "/tmp/sd22-root/w1", SYS_MOUNT_APP) == 0);
	assert(sys_tree_mount(data, "/tmp/sd22-root/w2", SYS_MOUNT_APP) == 0);

	/* each view carries its own private slots — real files, distinct
	   inodes, never symlinks into one shared endpoint */
	for(const char *slot : { "ctl", "plumb" }) {
		std::string a = std::string("/tmp/sd22-root/w1/sys/") + slot;
		std::string b = std::string("/tmp/sd22-root/w2/sys/") + slot;
		assert(is_real_file(a) && "private slot is a real file");
		assert(is_real_file(b));
		struct stat sa, sb;
		assert(stat(a.c_str(), &sa) == 0 && stat(b.c_str(), &sb) == 0);
		assert(sa.st_ino != sb.st_ino && "distinct message slots");
	}
	{
		struct stat sa, sb;
		assert(is_real_file("/tmp/sd22-root/w1/sys/fs/mv"));
		assert(is_real_file("/tmp/sd22-root/w2/sys/fs/mv"));
		assert(stat("/tmp/sd22-root/w1/sys/fs/mv", &sa) == 0
		    && stat("/tmp/sd22-root/w2/sys/fs/mv", &sb) == 0);
		assert(sa.st_ino != sb.st_ino);
	}
	assert(is_real_file("/tmp/sd22-root/w1/sys/buzz"));

	/* the shared tree is untouched by per-ROM mount creation */
	assert(read_file("/tmp/sd22-root/sys/ctl") == "");

	/* wire dispatch; writer A's root is the foreground (SD33: sensitive
	   verbs flow from the foreground instance only) */
	sys_tree_set_dispatch(exec_dispatch, plumb_dispatch, nullptr);
	sys_tree_set_writer_root("/tmp/sd22-root/w1");

	/* writer A: an exec, writer B: a plumb — both land, no lost slot */
	FILE *f = fopen("/tmp/sd22-root/w1/sys/ctl", "w");
	assert(f);
	fputs("exec sys/app/hello.rom\n", f);
	fclose(f);
	f = fopen("/tmp/sd22-root/w2/sys/ctl", "w");
	assert(f);
	fputs("exec sys/app/other.rom\n", f);
	fclose(f);
	assert(sys_tree_poll() == 1);
	/* the foreground writer's exec is honored... */
	assert(execN == 1 && execArg == "sys/app/hello.rom");
	/* ...and the background writer's exec is dropped with a log (SD33):
	   the message slot was consumed, the command not applied */
	assert(read_file("/tmp/sd22-root/w2/sys/ctl") != "exec sys/app/other.rom\n");

	/* the shared chrome slot was not involved */
	assert(read_file("/tmp/sd22-root/sys/ctl") == "");

	/* a plumb into writer B's instance reaches its dispatch target */
	f = fopen("/tmp/sd22-root/w2/sys/plumb", "w");
	assert(f);
	fputs("to: notes\nbody: hi\n", f);
	fclose(f);
	assert(sys_tree_poll() == 0);
	assert(plumbN == 1 && plumbTo == "notes" && plumbRest == "body: hi\n");

	/* fs/mv: scoped to the writing instance's root, not a shared guess */
	system("touch /tmp/sd22-root/w2/scratch.txt");
	f = fopen("/tmp/sd22-root/w2/sys/fs/mv", "w");
	assert(f);
	fputs("scratch.txt\trenamed.txt\n", f);
	fclose(f);
	sys_tree_poll();
	assert(read_file("/tmp/sd22-root/w2/renamed.txt") != "<absent>");
	assert(read_file("/tmp/sd22-root/w2/scratch.txt") == "<absent>");

	/* per-ROM buzz: writer A chimes, writer B silent — consumed once */
	f = fopen("/tmp/sd22-root/w1/sys/buzz", "w");
	assert(f);
	fputs("chime\n", f);
	fclose(f);
	buzz_set_window_ms(0);
	assert(sys_tree_buzz_poll() > 0 && "writer A's chime granted");
	assert(read_file("/tmp/sd22-root/w1/sys/buzz") != "chime\n"
	    && "request consumed");
	assert(sys_tree_buzz_poll() == -1 && "writer B had no request");

	/* the chrome slot still flows: CLI-side exec lands on the shared file */
	f = fopen("/tmp/sd22-root/sys/ctl", "w");
	assert(f);
	fputs("home\n", f);
	fclose(f);
	assert(sys_tree_poll() == 1);
	assert(read_file("/tmp/sd22-root/sys/ctl") != "home\n");

	system("rm -rf /tmp/sd22-root");
	puts("PASS sd22-native");
	return 0;
}
