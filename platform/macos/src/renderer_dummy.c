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

static int
d_get_frame(int *x, int *y, int *w, int *h)
{
	(void)x, (void)y, (void)w, (void)h;
	return 0;
}

static void
d_set_frame(int x, int y, int w, int h)
{
	(void)x, (void)y, (void)w, (void)h;
}

static void
d_set_icon(const uint32_t *pixels, int size)
{
	(void)pixels, (void)size;
}

static void
d_destroy(void)
{
}

static void
d_set_resizable(int resizable)
{
	(void)resizable;
}

const volvelle_renderer volvelle_renderer_dummy = {d_init, d_resize, d_present, d_get_frame, d_set_frame, d_set_icon, d_set_resizable, d_destroy};
