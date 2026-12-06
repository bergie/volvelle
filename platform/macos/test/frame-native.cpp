/* Window frame persistence conformance (app.md §7.4): the host restores
 * window placement/size per app from the data root. Exercises the
 * frame_state module the volvelle-host save/restore paths call.
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Exit code 0 = all green.
 */
#include "frame_state.h"

#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

static void
expect_file(const std::string &root, const char *ctx, const char *body)
{
	char path[512];
	snprintf(path, sizeof path, "%s/state/%s.json", root.c_str(), ctx);
	FILE *f = fopen(path, "rb");
	assert(f && "state file written");
	char buf[256] = {0};
	size_t n = fread(buf, 1, sizeof buf - 1, f);
	fclose(f);
	assert(n == strlen(body) && memcmp(buf, body, n) == 0);
}

int
main(int argc, char **argv)
{
	assert(argc == 2 && "usage: frame-native <root>");
	const std::string root = argv[1];

	/* round trip */
	assert(frame_state_save(root.c_str(), "notes", 12, 34, 640, 400));
	expect_file(root, "notes", "{\"x\":12,\"y\":34,\"w\":640,\"h\":400}\n");
	int x = 0, y = 0, w = 0, h = 0;
	assert(frame_state_load(root.c_str(), "notes", &x, &y, &w, &h));
	assert(x == 12 && y == 34 && w == 640 && h == 400);

	/* contexts are independent */
	assert(frame_state_save(root.c_str(), "launcher", -8, 0, 512, 384));
	assert(frame_state_load(root.c_str(), "launcher", &x, &y, &w, &h));
	assert(x == -8 && w == 512);
	assert(frame_state_load(root.c_str(), "notes", &x, &y, &w, &h));
	assert(x == 12 && w == 640);

	/* a fresh context has no frame */
	assert(!frame_state_load(root.c_str(), "reader", &x, &y, &w, &h));

	/* corrupt JSON is rejected, not applied */
	assert(frame_state_save(root.c_str(), "broken", 1, 2, 300, 200));
	{
		char path[512];
		snprintf(path, sizeof path, "%s/state/broken.json", root.c_str());
		FILE *f = fopen(path, "w");
		assert(f);
		fputs("{not json at all", f);
		fclose(f);
	}
	assert(!frame_state_load(root.c_str(), "broken", &x, &y, &w, &h));

	/* out-of-range sizes are rejected on both paths */
	assert(!frame_state_save(root.c_str(), "badw", 0, 0, 0, 100));
	assert(!frame_state_save(root.c_str(), "badh", 0, 0, 100, 100000));
	assert(!frame_state_load(root.c_str(), "badw", &x, &y, &w, &h));
	{
		char path[512];
		snprintf(path, sizeof path, "%s/state/huge.json", root.c_str());
		FILE *f = fopen(path, "w");
		assert(f);
		fputs("{\"x\":0,\"y\":0,\"w\":99999,\"h\":400}\n", f);
		fclose(f);
	}
	assert(!frame_state_load(root.c_str(), "huge", &x, &y, &w, &h));

	/* traversal attempts fail closed */
	assert(!frame_state_save(root.c_str(), "../escape", 0, 0, 300, 200));
	assert(!frame_state_load(root.c_str(), "../escape", &x, &y, &w, &h));
	assert(!frame_state_load(root.c_str(), "", &x, &y, &w, &h));
	{
		char path[512];
		snprintf(path, sizeof path, "%s/escape.json", root.c_str());
		FILE *f = fopen(path, "rb");
		assert(!f && "no file outside state/");
	}

	/* saves are atomic: a stale .tmp leftover never lands as state */
	assert(frame_state_save(root.c_str(), "atomic", 5, 5, 320, 240));
	{
		char path[512];
		snprintf(path, sizeof path, "%s/state/atomic.json.tmp", root.c_str());
		FILE *f = fopen(path, "rb");
		assert(!f && "tmp file renamed away");
	}

	printf("frame-native: all green\n");
	return 0;
}
