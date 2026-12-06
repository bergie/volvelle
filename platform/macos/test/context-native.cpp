/* Context engine conformance (docs/context.md): mirrors the web suite
 * (platform/web/test/context.test.mjs, context-views.test.mjs) so the
 * §9 capture conformance holds — the same scripted session produces the
 * same event semantics on every host. Uses the real Factotum aead for
 * the §4.1 at-rest checks.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Exit code 0 = all green.
 */
#include "context.h"
#include "factotum.h"

#include <cassert>
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <ctime>
#include <string>
#include <vector>
#include <sys/stat.h>
#include <unistd.h>

static long long g_now = 1000000;
static int64_t clock_now(void) { return g_now; }
static void advance(long long ms) { g_now += ms; }

static std::string g_base; /* the scratch root this run owns */

static void
chdir_root(const char *name)
{
	std::string p = g_base + "/" + name;
	assert(chdir(p.c_str()) == 0);
}

/* local wall-clock ms for today at hour:minute — the engine buckets by
 * local hour, so the fixture must too */
static int64_t
local_ms(int hour)
{
	time_t s = time(nullptr);
	struct tm tm;
	localtime_r(&s, &tm);
	tm.tm_hour = hour;
	tm.tm_min = 0;
	tm.tm_sec = 0;
	return (int64_t)mktime(&tm) * 1000;
}

static bool
file_exists(const char *path)
{
	struct stat st;
	return stat(path, &st) == 0;
}

static std::string
read_file(const char *path)
{
	FILE *f = fopen(path, "rb");
	if(!f) return "";
	char buf[8192] = { 0 };
	size_t n = fread(buf, 1, sizeof buf - 1, f);
	fclose(f);
	return std::string(buf, n);
}

static int
seal_fn(void *ud, const char *store, const uint8_t *in, size_t n,
    uint8_t **out, size_t *outn)
{
	(void)ud;
	return factotum_aead_seal(".", store, NULL, 0, in, n, out, outn);
}

static int
open_fn(void *ud, const char *store, const uint8_t *in, size_t n,
    uint8_t **out, size_t *outn)
{
	(void)ud;
	return factotum_aead_open(".", store, NULL, 0, in, n, out, outn);
}

static CxAead real_aead = { nullptr, seal_fn, open_fn };

/* ---- capture semantics (context.test.mjs test 1) -------------------- */

static void
test_capture_semantics(void)
{
	ContextEngine e;
	cx_init(&e);
	e.now = clock_now;

	struct CxEvent *ev = cx_capture_file(&e, "notes/log.md", 0, 42, 1, "rom:notes");
	assert(ev && ev->interp == CX_ACCESS && strcmp(ev->actor, "rom:notes") == 0);
	assert(ev->mani == CX_USER);

	advance(3000);
	ev = cx_capture_file(&e, "notes/log.md", 1, 10, 1, "rom:notes");
	assert(ev && ev->interp == CX_MODIFY);

	advance(3000);
	ev = cx_capture_file(&e, "notes/new.md", 1, 4, 0, "rom:notes");
	assert(ev && ev->interp == CX_CREATE);

	/* the dwell filter: a second read inside the window is no event */
	advance(500);
	assert(cx_capture_file(&e, "notes/new.md", 0, 42, 1, "rom:notes") == NULL);

	/* zero-byte reads are never Access */
	advance(3000);
	assert(cx_capture_file(&e, "notes/log.md", 0, 0, 1, "rom:notes") == NULL);

	/* the §3.2 exclusion list: never events */
	const char *excluded[] = {
		"notes/todo.state", "prefs.tsv", "open", ".snarf", ".theme",
		"spool/in/notes/00000001.msg", "blobs/abc", "sys/clock/now",
		"forecast.tsv", "peers"
	};
	for(const char *path : excluded) {
		assert(cx_is_excluded(path));
		assert(cx_capture_file(&e, path, 1, 4, 1, "rom:notes") == NULL);
	}

	/* 3 events total (read + modify + create; the rest filtered) */
	assert(e.ring_n == 3);
	printf("ok - capture semantics\n");
}

/* ---- ring cap, decay, focus (context.test.mjs test 2) ---------------- */

static void
test_ring_decay_focus(void)
{
	ContextEngine e;
	cx_init(&e);
	e.now = clock_now;
	g_now = 0;
	for(int i = 0; i < 600; i++) {
		char path[64];
		snprintf(path, sizeof path, "notes/file%d.md", i % 20);
		advance(3000);
		cx_capture_file(&e, path, 0, 8, 1, "rom:notes");
	}
	assert(e.ring_n == 512);
	assert(strncmp(e.ring[0].subject, "notes/file", 10) == 0); /* oldest dropped */
	assert(e.ctr_n > 0 && e.ctr_n <= 20);
	CxScore focus[3];
	assert(cx_focus(&e, 3, focus) == 3);
	assert(focus[0].score >= focus[1].score);
	/* decay never fully erases recent activity */
	assert(focus[0].score > 0);
	printf("ok - ring cap and decay\n");
}

/* ---- related / why / buckets (context-views tests) ------------------- */

static void
test_related_why(void)
{
	ContextEngine e;
	cx_init(&e);
	e.now = clock_now;
	/* a reading session: book chapters co-occur with the logbook */
	const char *subjects[] = { "books/polar.md", "notes/log.md", "books/polar.md" };
	for(const char *s : subjects) {
		advance(60000);
		cx_capture_file(&e, s, 0, 8, 1, "rom:reader");
	}
	CxScore rel[5];
	int n = cx_related(&e, 5, rel);
	assert(n > 0);
	bool found = false;
	for(int i = 0; i < n; i++)
		if(strcmp(rel[i].name, "books/polar.md") == 0 || strcmp(rel[i].name, "notes/log.md") == 0)
			found = true;
	assert(found);

	char buf[2048];
	cx_render_view(&e, "why", nullptr, buf, sizeof buf);
	assert(strstr(buf, "current: ") == buf);
	printf("ok - related and why\n");
}

static void
test_buckets(void)
{
	/* timeBucket/seaWatch derive from the local hour (the web
	 * reference reads local hours) */
	assert(strcmp(cx_time_bucket(local_ms(3)), "night") == 0);
	assert(strcmp(cx_time_bucket(local_ms(9)), "morning") == 0);
	assert(strcmp(cx_time_bucket(local_ms(20)), "evening") == 0);
	assert(strcmp(cx_sea_watch(local_ms(2)), "middle") == 0);
	assert(strcmp(cx_sea_watch(local_ms(9)), "forenoon") == 0);
	printf("ok - buckets\n");
}

/* ---- grants, views, teardown (context-views.test.mjs) ---------------- */

static void
test_views(void)
{
	const char *first_party[] = { "notes", "launcher", "status" };
	struct CxGrants g = cx_grants_for("notes", first_party, 3);
	assert(g.env && g.space && g.activity && !g.admin);
	struct CxGrants third = cx_grants_for("sideload", first_party, 3);
	assert(!third.env && !third.space && !third.activity && !third.admin);

	chdir_root("viewsroot"); /* cwd for the shared sys tree */
	ContextEngine e;
	cx_init(&e);
	e.now = clock_now;
	cx_capture_file(&e, "notes/log.md", 0, 10, 1, "rom:notes");

	cx_mount_views(&e, "sys", g, nullptr);
	assert(file_exists("sys/plumb"));
	assert(file_exists("sys/context/posture"));
	assert(file_exists("sys/context/focus"));
	assert(file_exists("sys/context/related"));
	assert(file_exists("sys/context/why"));
	std::string space = read_file("sys/context/space");
	assert(space.empty()); /* no space adapters on this host: unknown */

	std::string posture = read_file("sys/context/posture");
	assert(posture.find("time_bucket: ") == 0);
	assert(posture.find("watch: ") != std::string::npos);

	std::string focus = read_file("sys/context/focus");
	assert(focus.find("kind\tsubject\tscore\n") == 0);
	assert(focus.find("subject\tnotes/log.md\t") != std::string::npos);

	/* teardown removes the whole session view (CE10), never the
	   host-owned ignore list nor the plumb channel */
	cx_unmount_views("sys");
	assert(!file_exists("sys/context/focus"));
	assert(file_exists("sys/plumb"));
}

static void
test_unsigned_and_override(void)
{
	chdir_root("viewsroot");
	ContextEngine e;
	cx_init(&e);
	e.now = clock_now;
	const char *first_party[] = { "notes" };
	struct CxGrants sideload = cx_grants_for("sideload", first_party, 1);
	cx_mount_views(&e, "sys", sideload, nullptr);
	assert(!file_exists("sys/context/posture"));

	/* a non-admin ROM's posture override is denied and dropped (CE4);
	   the host removes the plumb file before dispatch — the engine only
	   sees the message text */
	struct CxGrants admin = cx_grants_for("notes", first_party, 1);
	CxPlumbResult r;
	cx_consume_plumb(&e, "posture_override: anchored\n", admin, &r);
	assert(r.denied);
	assert(!r.override || r.override[0] == 0);
	assert(!e.override_motion[0]);
}

static void
test_nudge(void)
{
	ContextEngine e;
	cx_init(&e);
	e.now = clock_now;
	const char *first_party[] = { "notes" };
	struct CxGrants g = cx_grants_for("notes", first_party, 1);
	CxPlumbResult r;
	cx_consume_plumb(&e, "to: context\nnudge: notes/log.md\n", g, &r);
	cx_consume_plumb(&e, "nudge: notes/log.md\n", g, &r);
	assert(r.nudged);
	assert(e.ring[e.ring_n - 1].interp == CX_NUDGE);
	CxScore top[1];
	assert(cx_focus(&e, 1, top) == 1);
	assert(strcmp(top[0].name, "notes/log.md") == 0);
	assert(top[0].score >= 5);
	printf("ok - plumb nudge\n");
}

static void
test_ignore(void)
{
	ContextEngine e;
	cx_init(&e);
	e.now = clock_now;
	cx_load_ignore(&e, (g_base + "/ignoreroot").c_str());
	assert(e.ignore_n == 2); /* # host-owned comment skipped */
	assert(cx_glob_match("notes/private*", "notes/private/drafts.md"));
	assert(!cx_glob_match("notes/private*", "notes/public/x.md"));
	cx_capture_file(&e, "notes/log.md", 0, 4, 1, "rom:notes");
	cx_capture_file(&e, "notes/private/drafts.md", 0, 4, 1, "rom:notes");
	cx_capture_file(&e, "medical/record.txt", 0, 4, 1, "rom:notes");
	assert(e.ring_n == 1);
	assert(strcmp(e.ring[0].subject, "notes/log.md") == 0);
	printf("ok - privacy blacklist\n");
}

/* ---- at-rest ciphertext round trip (context.test.mjs test 3) --------- */

static void
test_at_rest(void)
{
	chdir_root("restoreroot");
	ContextEngine e;
	cx_init(&e);
	e.now = clock_now;
	/* the aead primitive itself: seal → ciphertext → open → plaintext */
	{
		const char *msg = "at-rest-check";
		uint8_t *blob = nullptr;
		size_t bn = 0, pn = 0;
		uint8_t *pt = nullptr;
		assert(factotum_aead_seal(".", "context/probe", NULL, 0,
		    (const uint8_t *)msg, strlen(msg), &blob, &bn) == 1);
		assert(factotum_aead_open(".", "context/probe", NULL, 0,
		    blob, bn, &pt, &pn) == 1);
		assert(pn == strlen(msg) && memcmp(pt, msg, pn) == 0);
		free(blob);
		free(pt);
	}
	cx_restore(&e, &real_aead, ".");
	advance(3000);
	cx_capture_file(&e, "notes/log.md", 0, 10, 1, "rom:notes");
	cx_persist(&e, &real_aead, ".");

	/* the durable store is ciphertext, never plaintext */
	std::string raw = read_file(".context/ring");
	assert(!raw.empty());
	assert(raw.find("notes/log.md") == std::string::npos);
	assert(raw.size() > 34 && raw.compare(0, 4, "VLT1") == 0);

	/* a fresh engine with the same keystore restores the working set */
	ContextEngine e2;
	cx_init(&e2);
	e2.now = clock_now;
	cx_restore(&e2, &real_aead, ".");
	assert(e2.ring_n == 1);
	assert(strcmp(e2.ring[0].subject, "notes/log.md") == 0);
	CxScore top[1];
	assert(cx_focus(&e2, 1, top) == 1 && strcmp(top[0].name, "notes/log.md") == 0);

	/* CE6: the engine writes only host dotfiles; nothing under spool/ */
	assert(!file_exists("spool"));

	/* a foreign keystore cannot read the store: silent empty restore */
	assert(mkdir("foreign", 0755) == 0);
	assert(mkdir("foreign/.context", 0755) == 0);
	{
		FILE *f = fopen("foreign/.context/ring", "wb");
		assert(f);
		fwrite(raw.data(), 1, raw.size(), f);
		fclose(f);
	}
	ContextEngine e3;
	cx_init(&e3);
	e3.now = clock_now;
	/* chdir into the foreign root so its (fresh) master key derives
	   a different store key: the blob is unreadable there */
	char cwd[512];
	assert(getcwd(cwd, sizeof cwd));
	assert(chdir("foreign") == 0);
	cx_restore(&e3, &real_aead, ".");
	assert(chdir(cwd) == 0);
	assert(e3.ring_n == 0);
	assert(e3.ctr_n == 0);

	/* the settings-app reset wipes ring, counters, and the store */
	cx_reset(&e2, &real_aead, ".");
	assert(e2.ring_n == 0 && e2.ctr_n == 0);
	assert(!file_exists(".context/ring"));
	printf("ok - at-rest ciphertext round trip\n");
}

int
main(int argc, char **argv)
{
	assert(argc == 2 && "usage: context-native <root>");
	{
		char resolved[1024];
		assert(realpath(argv[1], resolved));
		g_base = resolved; /* chdir_root must stay valid after any chdir */
	}
	/* prepare the scratch layout: <root>/viewsroot, restoreroot */
	std::string base = argv[1];
	std::string cmd = "rm -rf " + base + " && mkdir -p " + base + "/viewsroot " + base + "/restoreroot";
	assert(system(cmd.c_str()) == 0);
	/* the ignore fixture the blacklist test reads */
	std::string ign = base + "/ignoreroot";
	cmd = "mkdir -p " + ign + "/context";
	assert(system(cmd.c_str()) == 0);
	{
		FILE *f = fopen((ign + "/context/ignore").c_str(), "w");
		assert(f);
		fputs("# host-owned\nnotes/private*\nmedical/\n", f);
		fclose(f);
	}

	test_capture_semantics();
	test_ring_decay_focus();
	test_related_why();
	test_buckets();
	test_views();
	test_unsigned_and_override();
	test_nudge();
	test_ignore();
	test_at_rest();
	printf("context-native: all green\n");
	return 0;
}
