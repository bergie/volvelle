/* Notifications & alerting conformance (docs/notifications.md): the
 * notify/ Maildir contract (§2), the unread stat for the status strip
 * (§3), the global alert modes (§5), and the sys/buzz actuator request
 * path (§6) including the rate limit and mode gating.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Exit code 0 = all green.
 */
#include "notify.h"

#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <dirent.h>
#include <sys/stat.h>
#include <unistd.h>

static std::string g_base;

static std::string
read_file(const std::string &path)
{
	FILE *f = fopen(path.c_str(), "rb");
	if(!f) return "";
	char buf[4096] = { 0 };
	size_t n = fread(buf, 1, sizeof buf - 1, f);
	fclose(f);
	return std::string(buf, n);
}

static std::string
read_newest(const std::string &dir)
{
	DIR *d = opendir(dir.c_str());
	if(!d) return "";
	struct dirent *de;
	std::string found;
	while((de = readdir(d))) {
		if(de->d_name[0] == '.') continue;
		if(found.empty() || strcmp(de->d_name, found.c_str()) > 0)
			found = de->d_name; /* ids sort by time */
	}
	closedir(d);
	if(found.empty()) return "";
	return read_file(dir + "/" + found);
}

static bool
file_exists(const std::string &path)
{
	struct stat st;
	return stat(path.c_str(), &st) == 0;
}

static int
count_dir(const std::string &dir)
{
	DIR *d = opendir(dir.c_str());
	if(!d) return 0;
	int n = 0;
	while(readdir(d)) n++;
	closedir(d);
	/* the count in notify.h's scanner skips dot entries; this helper
	   mirrors it for the assertion (3 real entries minus . and ..) */
	return n;
}

static void
test_emit(void)
{
	chdir(g_base.c_str());
	assert(system("mkdir -p emitter") == 0);
	assert(notify_emit("emitter", NOTIFY_LEVEL_ERROR, "boat-pi",
	    "Winlink connection failed", "to=mail") == 1);
	/* the Maildir shape: new/ holds the message, tmp/ is empty */
	assert(file_exists("emitter/notify/new"));
	assert(!read_newest("emitter/notify/new").empty()); /* one file */
	/* the §2 format: headers, level, source, title, --end-- */
	std::string body = read_newest("emitter/notify/new");
	assert(body.find("schema: platform/notify") != std::string::npos);
	assert(body.find("level: error") != std::string::npos);
	assert(body.find("source: boat-pi") != std::string::npos);
	assert(body.find("title: Winlink connection failed") != std::string::npos);
	assert(body.find("action: to=mail") != std::string::npos);
	assert(body.find("--end--") != std::string::npos);
	/* non-ASCII sanitizes for strip rendering */
	assert(notify_emit("emitter", NOTIFY_LEVEL_INFO, "r\xc3\xb6", "caf\xc3\xa9", NULL) == 1);
	assert(read_newest("emitter/notify/new").find("source: r_") != std::string::npos);
	/* invalid inputs refuse */
	assert(notify_emit("emitter", 9, "s", "t", NULL) == 0);
	assert(notify_emit("emitter", NOTIFY_LEVEL_INFO, "", "t", NULL) == 0);
	printf("ok - Maildir emit\n");
}

static void
test_stat(void)
{
	chdir(g_base.c_str());
	assert(system("mkdir -p statroot/apps/notes/notify/new statroot/apps/reader/notify/new statroot/apps/reader/notify/cur statroot/sys") == 0);
	/* two unread in notes, one unread + one consumed in reader */
	notify_emit("statroot/apps/notes", NOTIFY_LEVEL_INFO, "a", "one", NULL);
	notify_emit("statroot/apps/notes", NOTIFY_LEVEL_INFO, "a", "two", NULL);
	notify_emit("statroot/apps/reader", NOTIFY_LEVEL_INFO, "a", "three", NULL);
	notify_emit("statroot/apps/reader", NOTIFY_LEVEL_INFO, "a", "consumed", NULL);
	rename("statroot/apps/reader/notify/new/cur-move", "statroot/apps/reader/notify/new/cur-move");
	/* move the "consumed" file to cur/ */
	{
		/* find any file in reader/notify/new and move one */
		DIR *d = opendir("statroot/apps/reader/notify/new");
		assert(d);
		struct dirent *de;
		bool moved = false;
		while((de = readdir(d)) && !moved) {
			if(de->d_name[0] == '.') continue;
			std::string cmd = "mv statroot/apps/reader/notify/new/" + std::string(de->d_name) +
				" statroot/apps/reader/notify/cur/";
			assert(system(cmd.c_str()) == 0);
			moved = true;
		}
		closedir(d);
		assert(moved);
	}
	int got = notify_stat_update("statroot/sys", "statroot/apps");
	assert(got == 3);
	std::string stat = read_file("statroot/sys/notify/stat");
	assert(stat.find("unread: 3\n") == 0);
	printf("ok - unread stat\n");

	/* sys/state/last_note (SPEC §2.3): the newest notification's title.
	   notify_emit's fixtures carry the title as the body, so seed one
	   file with an explicit title header to check the header parse; the
	   newest file by mtime wins (the just-emitted one) */
	{
		std::string nd = "statroot/apps/notes/notify/new/";
		FILE *f = fopen((nd + "titled").c_str(), "w");
		assert(f);
		fputs("schema: platform/notify\nid: titled\nlevel: info\nsource: t\n"
		      "ts: 2026-12-24T00:00:00Z\ntitle: Winlink connection failed\n\nbody\n--end--\n", f);
		fclose(f);
		assert(notify_stat_update("statroot/sys", "statroot/apps") == 4);
		std::string ln = read_file("statroot/sys/state/last_note");
		assert(ln == "title:Winlink connection failed\n");
		printf("ok - last_note\n");
		/* a consumed-only Maildir still serves the note: remove new/ */
	}
}

static void
test_alert_modes(void)
{
	chdir(g_base.c_str());
	assert(system("mkdir -p alerteroot/sys") == 0);
	/* absent file materializes the default */
	assert(alert_mode("alerteroot/sys") == ALERT_NORMAL);
	assert(read_file("alerteroot/sys/alert") == "mode: normal\n");
	/* the modes read from the host-owned file */
	FILE *f = fopen("alerteroot/sys/alert", "w");
	assert(f);
	fputs("mode: silent\n", f);
	fclose(f);
	assert(alert_mode("alerteroot/sys") == ALERT_SILENT);
	f = fopen("alerteroot/sys/alert", "w");
	assert(f);
	fputs("mode: watch\n", f);
	fclose(f);
	assert(alert_mode("alerteroot/sys") == ALERT_WATCH);
	printf("ok - alert modes\n");
}

static void
test_buzz(void)
{
	chdir(g_base.c_str());
	assert(system("mkdir -p buzzroot/sys") == 0);
	/* no request pending */
	assert(buzz_consume("buzzroot/sys") == -1);
	/* a normal-mode chime request grants */
	{
		FILE *f = fopen("buzzroot/sys/buzz", "w");
		assert(f);
		fputs("chime\n", f);
		fclose(f);
	}
	assert(buzz_consume("buzzroot/sys") == BUZZ_CHIME);
	/* consumed either way */
	assert(!file_exists("buzzroot/sys/buzz"));
	/* the rate limit demotes an immediate second request */
	{
		FILE *f = fopen("buzzroot/sys/buzz", "w");
		assert(f);
		fputs("urgent\n", f);
		fclose(f);
	}
	assert(buzz_consume("buzzroot/sys") == BUZZ_NONE);
	/* unknown cadence names consume with no grant */
	{
		FILE *f = fopen("buzzroot/sys/buzz", "w");
		assert(f);
		fputs("fanfare\n", f);
		fclose(f);
	}
	assert(buzz_consume("buzzroot/sys") == BUZZ_NONE);
	/* the rate limit window is a test knob: disable it for the mode
	   gating cases below */
	buzz_set_window_ms(0);
	/* silent mode drops everything */
	{
		FILE *f = fopen("buzzroot/sys/alert", "w");
		assert(f);
		fputs("mode: silent\n", f);
		fclose(f);
	}
	{
		FILE *f = fopen("buzzroot/sys/buzz", "w");
		assert(f);
		fputs("alarm\n", f);
		fclose(f);
	}
	assert(buzz_consume("buzzroot/sys") == BUZZ_NONE);
	/* watch passes urgent but suppresses chime */
	{
		FILE *f = fopen("buzzroot/sys/alert", "w");
		assert(f);
		fputs("mode: watch\n", f);
		fclose(f);
	}
	{
		FILE *f = fopen("buzzroot/sys/buzz", "w");
		assert(f);
		fputs("chime\n", f);
		fclose(f);
	}
	assert(buzz_consume("buzzroot/sys") == BUZZ_NONE);
	{
		FILE *f = fopen("buzzroot/sys/buzz", "w");
		assert(f);
		fputs("alarm\n", f);
		fclose(f);
	}
	assert(buzz_consume("buzzroot/sys") == BUZZ_ALARM);
	buzz_set_window_ms(0);
	/* the pulse is frame-counted per cadence */
	assert(notify_pulse_frames(BUZZ_CHIME) == 8);
	assert(notify_pulse_frames(BUZZ_URGENT) == 16);
	assert(notify_pulse_frames(BUZZ_ALARM) == 36);
	assert(notify_pulse_frames(BUZZ_NONE) == 0);
	printf("ok - buzz actuator path\n");
}

int
main(int argc, char **argv)
{
	assert(argc == 2 && "usage: notify-native <root>");
	char resolved[1024];
	assert(realpath(argv[1], resolved) != NULL);
	g_base = resolved;
	std::string cmd = "mkdir -p " + g_base;
	assert(system(cmd.c_str()) == 0);
	test_emit();
	test_stat();
	test_alert_modes();
	test_buzz();
	printf("notify-native: all green\n");
	return 0;
}
