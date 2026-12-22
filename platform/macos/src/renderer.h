/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * volvelle_renderer — the renderer abstraction behind volvelle-host
 * (docs/platform_macos.md "Renderer Abstraction": SDL2 now, native
 * Cocoa/Metal later). The core calls the host's frame callbacks; the host
 * forwards them to whichever implementation is wired in.
 */
#ifndef VOLVELLE_RENDERER_H
#define VOLVELLE_RENDERER_H

#include <stdint.h>

typedef struct volvelle_renderer {
	/* Opens the display surface for a screen of width x height at the
	   given integer zoom; hidden=1 (tests) keeps the window offscreen;
	   returns 0 on failure. */
	int (*init)(int width, int height, int zoom, int hidden);
	/* The Screen size changed (ROM request or window resize). */
	void (*resize)(int width, int height, int zoom);
	/* A frame is ready: pixels is w*h RGBA, presented at integer zoom. */
	void (*present)(const uint32_t *pixels, int width, int height, int zoom);
	/* Window frame persistence (app.md §7.4): 1 when the frame is known. */
	int (*get_frame)(int *x, int *y, int *w, int *h);
	void (*set_frame)(int x, int y, int w, int h);
	/* App icon: size*size ARGB, re-renderable on theme change. */
	void (*set_icon)(const uint32_t *pixels, int size);
	/* The user may resize: only Volvelle ROMs (§7.4 "request, then trust
	   what we read back" — bare Varvara ROMs keep a fixed window). */
	void (*set_resizable)(int resizable);
	void (*destroy)(void);
} volvelle_renderer;

extern const volvelle_renderer volvelle_renderer_sdl2;
extern const volvelle_renderer volvelle_renderer_dummy;
extern const volvelle_renderer volvelle_renderer_inkview;

#endif
