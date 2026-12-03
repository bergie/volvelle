/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * renderer_dummy — headless renderer: all hooks no-op. Lets volvelle-host
 * run its full restart-on-halt and input-free loop in CI with no SDL.
 */
#include "renderer.h"

static int
d_init(int w, int h, int z, int hidden)
{
	(void)w, (void)h, (void)z, (void)hidden;
	return 1;
}

static void
d_resize(int w, int h, int z)
{
	(void)w, (void)h, (void)z;
}

static void
d_present(const uint32_t *pixels, int w, int h, int z)
{
	(void)pixels, (void)w, (void)h, (void)z;
}

static void
d_destroy(void)
{
}

const volvelle_renderer volvelle_renderer_dummy = {d_init, d_resize, d_present, d_destroy};
