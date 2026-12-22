/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * renderer_sdl2 — the v1 renderer (renderer_sdl2.c in
 * docs/platform_macos.md): an SDL_Window with a streaming RGB888 texture,
 * nearest-neighbor integer scaling, and the ROM's metadata icon. Native
 * Cocoa/Metal (v2) replaces this without touching the core or the host.
 */
#include <SDL.h>
#include <stdint.h>
#include <stdio.h>

#include "renderer.h"
#include "core/uxn2_core.h"

static SDL_Window *window;

SDL_Window *
volvelle_sdl_window(void)
{
	return window;
}
static SDL_Renderer *renderer;
static SDL_Texture *texture;
static int zoom, cur_w, cur_h;

static void r_resize(int w, int h, int z);

static int
r_init(int w, int h, int z, int hidden)
{
	Uint32 flags = hidden ? SDL_WINDOW_HIDDEN : SDL_WINDOW_SHOWN;
	flags |= SDL_WINDOW_ALLOW_HIGHDPI;
	if(SDL_Init(SDL_INIT_VIDEO | SDL_INIT_AUDIO | SDL_INIT_JOYSTICK) < 0) {
		fprintf(stderr, "sdl: %s\n", SDL_GetError());
		return 0;
	}
	if(core_is_volvelle()) flags |= SDL_WINDOW_RESIZABLE;
	window = SDL_CreateWindow(core_title()[0] ? core_title() : "Volvelle",
		SDL_WINDOWPOS_UNDEFINED, SDL_WINDOWPOS_UNDEFINED, w * z, h * z, flags);
	if(!window) {
		fprintf(stderr, "sdl_window: %s\n", SDL_GetError());
		return 0;
	}
	renderer = SDL_CreateRenderer(window, -1, SDL_RENDERER_ACCELERATED);
	if(!renderer) renderer = SDL_CreateRenderer(window, -1, SDL_RENDERER_SOFTWARE);
	if(!renderer) {
		fprintf(stderr, "sdl_renderer: %s\n", SDL_GetError());
		return 0;
	}
	SDL_RenderSetLogicalSize(renderer, w * z, h * z);
	SDL_SetRenderDrawColor(renderer, 0x00, 0x00, 0x00, 0xff);
	SDL_EventState(SDL_DROPFILE, SDL_ENABLE);
	SDL_RaiseWindow(window);
	if(getenv("VOLVELLE_DEBUG")) {
		int wx = 0, wy = 0, ww = 0, wh = 0;
		SDL_GetWindowPosition(window, &wx, &wy);
		SDL_GetWindowSize(window, &ww, &wh);
		fprintf(stderr, "[sdl] window flags=%08x volvelle=%d id=%u at %d,%d %dx%d\n",
		    (unsigned)SDL_GetWindowFlags(window), core_is_volvelle(),
		    (unsigned)SDL_GetWindowID(window), wx, wy, ww, wh);
	}
	/* the ROM may have resized its Screen during the boot eval, before the
	   window existed: size the texture from the VM's CURRENT dimensions or
	   the first resize (and every present after it) lands on a NULL texture */
	if(screen_width > 0 && screen_height > 0)
		r_resize(screen_width, screen_height, z);
	else
		r_resize(w, h, z);
	cur_w = w, cur_h = h, zoom = z;
	return 1;
}

static void
r_resize(int w, int h, int z)
{
	(void)h;
	if(!window) return;
	if(texture) SDL_DestroyTexture(texture);
	SDL_RenderSetLogicalSize(renderer, w * z, h * z);
	texture = SDL_CreateTexture(renderer, SDL_PIXELFORMAT_RGB888, SDL_TEXTUREACCESS_STATIC, w, h);
	if(!texture || SDL_SetTextureBlendMode(texture, SDL_BLENDMODE_NONE)) {
		fprintf(stderr, "sdl_texture: %s\n", SDL_GetError());
		return;
	}
	/* the window grows for a ROM-driven surface change but never
	   shrinks or snaps: the user and the restored frame own its size
	   (a smaller surface letterboxes) */
	{
		int ww = 0, wh = 0;
		SDL_GetWindowSize(window, &ww, &wh);
		if(w * z > ww || h * z > wh)
			SDL_SetWindowSize(window, w * z, h * z);
	}
	cur_w = w, cur_h = h, zoom = z;
}

static void
r_present(const Uint32 *pixels, int w, int h, int z)
{
	(void)z, (void)h;
	if(!texture) return;
	SDL_UpdateTexture(texture, NULL, pixels, w * sizeof(Uint32));
	SDL_RenderClear(renderer);
	SDL_RenderCopy(renderer, texture, NULL, NULL);
	SDL_RenderPresent(renderer);
}

static int
r_get_frame(int *x, int *y, int *w, int *h)
{
	if(!window) return 0;
	SDL_GetWindowPosition(window, x, y);
	SDL_GetWindowSize(window, w, h);
	return 1;
}

static void
r_set_frame(int x, int y, int w, int h)
{
	if(!window) return;
	SDL_SetWindowPosition(window, x, y);
	SDL_SetWindowSize(window, w, h);
}

static void
r_set_icon(const uint32_t *pixels, int size)
{
	SDL_Surface *icon;
	if(!window || !pixels) return;
	icon = SDL_CreateRGBSurfaceWithFormatFrom((void *)pixels, size, size, 32, size * 4, SDL_PIXELFORMAT_ARGB8888);
	if(!icon) return;
	SDL_SetWindowIcon(window, icon);
	SDL_FreeSurface(icon);
}

static void
r_destroy(void)
{
	SDL_Quit();
}

static void
r_set_resizable(int resizable)
{
	if(window) SDL_SetWindowResizable(window, resizable ? SDL_TRUE : SDL_FALSE);
}

const volvelle_renderer volvelle_renderer_sdl2 = {r_init, r_resize, r_present, r_get_frame, r_set_frame, r_set_icon, r_set_resizable, r_destroy};
