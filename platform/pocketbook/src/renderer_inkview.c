/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * renderer_inkview — the phase-0 renderer: a volvelle_renderer vtable over
 * InkView (docs/platform_pocketbook.md "Display and e-ink refresh").
 *
 * E3 fixed hardware screen: the panel is exposed 1:1, portrait 1072x1448,
 * no integer zoom (zoom parameter ignored), and ROM resize requests are
 * accepted by the VM but the panel does not follow; the ROM reads the
 * true size back per app.md §3.2.
 *
 * Palette: the core's screen_palette holds 4 ARGB colors; the InkView
 * canvas is 4-gray-level. Each source pixel maps to the canvas depth via
 * a precomputed 256-entry lookup built from the luminance of the 4
 * palette entries. Two-tone legibility stays ROM-visible (HIG §3); the
 * mapping is a platform delta, never ROM-visible.
 *
 * Refresh: soft partial updates per present; the shell's counter policy
 * (full refresh after N partials, full at lock entry) is phase-6 work.
 */
#include <inkview.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include "renderer.h"
#include "core/uxn2_core.h"

static int cur_w, cur_h;
static uint8_t *fb;          /* the mapped 4-gray framebuffer, 1 byte/px */
static int fb_dirty;
static uint8_t palmap[256];  /* screen_palette index -> canvas gray level */

/* Luminance of one ARGB palette entry, 0..255. */
static unsigned int
lum(uint32_t argb)
{
	unsigned int r = (argb >> 16) & 0xff, g = (argb >> 8) & 0xff, b = argb & 0xff;
	return (unsigned)((r * 299 + g * 587 + b * 114) / 1000);
}

static void
rebuild_palmap(void)
{
	/* InkView canvas depth 4: level 0 is darkest. Map by luminance rank. */
	unsigned int l[4];
	int i, j;
	for(i = 0; i < 4; i++)
		l[i] = lum((uint32_t)screen_palette[i]);
	for(i = 0; i < 4; i++) {
		int rank = 0;
		for(j = 0; j < 4; j++)
			if(l[j] < l[i])
				rank++;
		/* fill both the direct and the zoom-expanded index ranges */
		palmap[i] = (uint8_t)rank;
	}
	palmap[0x0f] = palmap[0];
	palmap[0xf0] = palmap[0];
	palmap[0xff] = palmap[0];
}

static int
r_init(int w, int h, int z, int hidden)
{
	(void)z, (void)hidden;
	cur_w = w, cur_h = h;
	fb = malloc((size_t)w * h);
	if(!fb)
		return 0;
	memset(fb, 0, (size_t)w * h);
	rebuild_palmap();
	fb_dirty = 0;
	return 1;
}

static void
r_resize(int w, int h, int z)
{
	(void)z;
	/* E3: the panel is fixed. A ROM resize request is refused; the ROM
	   reads the true size back. Keep the buffer for the booted size. */
	if(w == cur_w && h == cur_h)
		return;
}

static void
blit(const uint32_t *pixels, int w, int h)
{
	icanvas *c;
	int x, y;
	if(w != cur_w || h != cur_h)
		return;
	c = GetCanvas();
	if(!c || !c->addr)
		return;
	for(y = 0; y < h; y++) {
		const uint32_t *src = pixels + (size_t)y * w;
		uint8_t *dst = c->addr + (size_t)y * c->scanline;
		for(x = 0; x < w; x++) {
			uint32_t argb = src[x];
			int idx = (int)((argb >> 28) & 0xf) |
			    (((argb >> 24) & 0xf) << 4);
			dst[x] = palmap[idx];
		}
	}
}

static void
r_present(const uint32_t *pixels, int w, int h, int z)
{
	(void)z;
	if(!fb || w != cur_w || h != cur_h)
		return;
	blit(pixels, w, h);
	/* Partial refresh for page-turn-sized redraws; the counter and lock
	   cadence are phase-6. SoftUpdate is the safe phase-0 default. */
	SoftUpdate();
	fb_dirty = 0;
}

static int
r_get_frame(int *x, int *y, int *w, int *h)
{
	/* No window system: the panel is the frame. */
	*x = 0, *y = 0, *w = cur_w, *h = cur_h;
	return 1;
}

static void
r_set_frame(int x, int y, int w, int h)
{
	(void)x, (void)y, (void)w, (void)h;
}

static void
r_set_icon(const uint32_t *pixels, int size)
{
	(void)pixels, (void)size;
	/* Phase 3 (shelf icon via the metadata block). */
}

static void
r_destroy(void)
{
	free(fb);
	fb = NULL;
}

static void
r_set_resizable(int resizable)
{
	(void)resizable; /* the e-ink window is device-fixed */
}

const volvelle_renderer volvelle_renderer_inkview = {r_init, r_resize, r_present, r_get_frame, r_set_frame, r_set_icon, r_set_resizable, r_destroy};
