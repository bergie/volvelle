/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * volvelle-host — the Volvelle GUI host for macOS, stage 2 slice
 * (docs/platform_macos.md). v1 is pure SDL2 (the renderer abstraction
 * leaves room for a native Metal/Cocoa replacement later); the Cocoa
 * NSApplication bridge (openURLs, pasteboard, appearance) is stage 3.
 *
 * v1 behavior:
 *   - single-ROM mode: boots one ROM with the core, restarts it on halt
 *     (System/state written) instead of exiting
 *   - Option+Esc is the host intercept: soft-restarts the ROM; bare Esc
 *     reaches the ROM (launcher.md §1.3, HIG §5.2)
 *   - piped stdin is delivered as Console input (type 1); a tty keeps its
 *     keyboard for the ROM via the Controller device
 *
 * usage: volvelle-host [--renderer sdl|dummy] [--restarts N] rom.rom [args...]
 *   --renderer dummy  headless: no SDL at all (CI)
 *   --restarts N      exit after N restart-on-halt cycles (default: never)
 */
#define _POSIX_C_SOURCE 200809L
#include <SDL.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include "core/uxn2_core.h"
#include "renderer.h"

#define WIDTH  (64 * 8)
#define HEIGHT (40 * 8)
#define POLYPHONY 4

static const volvelle_renderer *ren;
static int zoom = 1;
static int restarts_limit = -1, restarts_done;
static int stdin_done;
static int argstart, g_argc;
static char **g_argv;

static void
deliver_args(int argstart, int argc, char **argv)
{
	int i;
	if(!((dev[0x10] << 8) | dev[0x11])) return;
	for(i = argstart; i < argc; i++) {
		char *p;
		for(p = argv[i]; *p; p++) console_input(*p, CONSOLE_ARG);
		console_input('\n', i == argc - 1 ? CONSOLE_END : CONSOLE_EOA);
	}
}

/* Restart-on-halt: resets the VM, reloads the ROM, and re-delivers the
   original argv (Volvelle single-ROM relaunch semantics; upstream's
   emu_restart does not redeliver — documented divergence). */
static void
restart_rom(unsigned int soft)
{
	system_reboot(soft);
	screen_width = screen_height = 0;
	screen_resize(WIDTH, HEIGHT);
	uxn_eval(0x100);
	stdin_done = 0;
	deliver_args(argstart, g_argc, g_argv);
}

/* --- input helpers, ported from upstream uxn2 ------------------------- */

static Uint8
get_button(SDL_Event *event)
{
	switch(event->key.keysym.sym) {
	case SDLK_LCTRL: return 0x01;
	case SDLK_LALT: return 0x02;
	case SDLK_LSHIFT: return 0x04;
	case SDLK_HOME: return 0x08;
	case SDLK_UP: return 0x10;
	case SDLK_DOWN: return 0x20;
	case SDLK_LEFT: return 0x40;
	case SDLK_RIGHT: return 0x80;
	}
	return 0x00;
}

static Uint8
get_mouse_button(Uint8 event)
{
	if(event == 2) return 4;
	if(event == 4) return 2;
	return event;
}

static Uint8
get_key(SDL_Event *event)
{
	int sym = event->key.keysym.sym;
	SDL_Keymod mods = SDL_GetModState();
	if(sym < 0x20 || sym < SDLK_a || sym == SDLK_DELETE)
		return sym;
	if(sym <= SDLK_z)
		return sym - (mods & KMOD_SHIFT) * 0x20;
	return 0x00;
}

static int
pump_events(void)
{
	SDL_Event event;
	while(SDL_PollEvent(&event)) {
		if(event.type == SDL_QUIT) return 0;
		else if(event.type == SDL_WINDOWEVENT && event.window.event == SDL_WINDOWEVENT_EXPOSED)
			screen_reqdraw = 1;
		else if(event.type == SDL_WINDOWEVENT && event.window.event == SDL_WINDOWEVENT_SIZE_CHANGED && core_is_volvelle()) {
			int w = event.window.data1 / zoom, h = event.window.data2 / zoom;
			if(w > 0 && h > 0 && (w != screen_width || h != screen_height))
				screen_resize(w, h);
		}
		else if(event.type == SDL_MOUSEMOTION)
			mouse_pos(event.motion.x, event.motion.y);
		else if(event.type == SDL_MOUSEBUTTONUP)
			mouse_up(get_mouse_button(SDL_BUTTON(event.button.button)));
		else if(event.type == SDL_MOUSEBUTTONDOWN)
			mouse_down(get_mouse_button(SDL_BUTTON(event.button.button)));
		else if(event.type == SDL_MOUSEWHEEL)
			mouse_scroll(event.wheel.x, event.wheel.y);
		else if(core_audio_event(event.type) >= 0) {
			Uint8 *port_value = &dev[0x30 + 0x10 * core_audio_event(event.type)];
			Uint16 vector = port_value[0] << 8 | port_value[1];
			if(vector) uxn_eval(vector);
		}
		else if(event.type == SDL_TEXTINPUT) {
			char *c;
			for(c = event.text.text; *c; c++)
				controller_key(*c);
		} else if(event.type == SDL_KEYDOWN) {
			SDL_Keymod mods = SDL_GetModState();
			int key, ksym;
			/* Volvelle host intercept: Option+Esc soft-restarts the ROM
			   (single-ROM mode); bare Esc is delivered to the ROM */
			if((mods & KMOD_ALT) && event.key.keysym.sym == SDLK_ESCAPE) {
				restart_rom(1);
				continue;
			}
			if((key = get_key(&event)) && (key < 0x20 || (mods & (KMOD_ALT | KMOD_CTRL))))
				controller_key(key);
			else if(get_button(&event))
				controller_down(get_button(&event));
			else if(event.key.keysym.sym == SDLK_F1)
				zoom = (zoom % 3) + 1, screen_reqsize = screen_reqdraw = 1;
			else if(event.key.keysym.sym == SDLK_F4)
				restart_rom(0);
			else if(event.key.keysym.sym == SDLK_F5)
				restart_rom(1);
			ksym = event.key.keysym.sym;
			if(SDL_PeepEvents(&event, 1, SDL_PEEKEVENT, SDL_KEYUP, SDL_KEYUP) == 1 && ksym == event.key.keysym.sym)
				return 1;
		} else if(event.type == SDL_KEYUP)
			controller_up(get_button(&event));
		else if(event.type == SDL_JOYAXISMOTION) {
			Uint8 vec = 0;
			if(event.jaxis.value < -3200) vec = 1;
			else if(event.jaxis.value > 3200) vec = 2;
			if(!vec)
				controller_up((3 << (!event.jaxis.axis * 2)) << 4);
			else
				controller_down((1 << ((vec + !event.jaxis.axis * 2) - 1)) << 4);
		} else if(event.type == SDL_JOYBUTTONDOWN)
			controller_down(0x01 << (event.jbutton.button & 0x3));
		else if(event.type == SDL_JOYBUTTONUP)
			controller_up(0x01 << (event.jbutton.button & 0x3));
		else if(event.type == SDL_JOYHATMOTION) {
			switch(event.jhat.value) {
			case SDL_HAT_UP: controller_down(0x10); break;
			case SDL_HAT_DOWN: controller_down(0x20); break;
			case SDL_HAT_LEFT: controller_down(0x40); break;
			case SDL_HAT_RIGHT: controller_down(0x80); break;
			case SDL_HAT_LEFTDOWN: controller_down(0x40 | 0x20); break;
			case SDL_HAT_LEFTUP: controller_down(0x40 | 0x10); break;
			case SDL_HAT_RIGHTDOWN: controller_down(0x80 | 0x20); break;
			case SDL_HAT_RIGHTUP: controller_down(0x80 | 0x10); break;
			case SDL_HAT_CENTERED: controller_up(0x10 | 0x20 | 0x40 | 0x80); break;
			}
		}
	}
	return 1;
}

/* Frame callbacks: forward core redraw/resize into the renderer vtable. */
static void
host_redraw(void)
{
	ren->present(screen_width, screen_height, zoom);
}

static void
host_resize(int width, int height)
{
	ren->resize(width, height, zoom);
}

/* Piped stdin is pumped between frames; a tty keeps its keys for the ROM
   via the Controller device, so it is never polled here. */
static void
pump_stdin(void)
{
	struct pollfd p;
	char buf[256];
	ssize_t n;
	if(stdin_done) return;
	p.fd = 0, p.events = POLLIN;
	if(poll(&p, 1, 0) <= 0) return;
	n = read(0, buf, sizeof buf);
	if(n <= 0) {
		console_input('\n', CONSOLE_END);
		stdin_done = 1;
		return;
	}
	for(ssize_t i = 0; i < n; i++) console_input(buf[i], CONSOLE_STD);
}

static void
pace_frame(void)
{
	struct timespec now, ts;
	static long next_ns;
	long now_ns;
	if(!screen_vector) {
		ts.tv_sec = 0, ts.tv_nsec = 10000000L;
		nanosleep(&ts, NULL);
		return;
	}
	clock_gettime(CLOCK_MONOTONIC, &now);
	now_ns = now.tv_sec * 1000000000L + now.tv_nsec;
	if(next_ns == 0) next_ns = now_ns;
	if(now_ns < next_ns) {
		ts.tv_sec = 0, ts.tv_nsec = next_ns - now_ns;
		nanosleep(&ts, NULL);
	}
	next_ns = (now_ns > next_ns ? now_ns : next_ns) + 16666667L;
}

int
main(int argc, char **argv)
{
	int i = 0;
	const char *renderer_name = "sdl";
	while(argv[++i]) {
		if(!strcmp(argv[i], "-2")) zoom = 2;
		else if(!strcmp(argv[i], "--renderer") && argv[i + 1]) renderer_name = argv[++i];
		else if(!strcmp(argv[i], "--restarts") && argv[i + 1]) restarts_limit = atoi(argv[++i]);
		else break;
	}
	argstart = i;
	if(argstart == argc) {
		fprintf(stderr, "usage: %s [--renderer sdl|dummy] [--restarts N] rom.rom [args...]\n", argv[0]);
		return 2;
	}
	if(!strcmp(renderer_name, "dummy")) ren = &volvelle_renderer_dummy;
	else if(!strcmp(renderer_name, "sdl")) ren = &volvelle_renderer_sdl2;
	else {
		fprintf(stderr, "volvelle-host: unknown renderer %s\n", renderer_name);
		return 2;
	}
	if(!system_boot(argv[argstart], argc > argstart + 1)) {
		fprintf(stderr, "volvelle-host: could not load %s\n", argv[argstart]);
		return 2;
	}
	screen_resize(WIDTH, HEIGHT);
	if(uxn_eval(0x100)) deliver_args(argstart, argc, argv);
	/* a ROM that halts immediately never shows a window (upstream) */
	if(dev[0x0f]) return dev[0x0f] & 0x7f;
	system_meta_parse();
	if(!ren->init(screen_width, screen_height, zoom)) return 2;
	g_argc = argc, g_argv = argv;
#ifndef VOLVELLE_NO_AUDIO
	if(ren == &volvelle_renderer_sdl2) core_audio_init();
#endif
	core_set_frame_cb(host_redraw, host_resize);
	for(;;) {
		if(ren == &volvelle_renderer_sdl2 && !pump_events()) {
			ren->destroy();
			return 0;
		}
		pump_stdin();
		screen_update();
		if(dev[0x0f]) {
			if(restarts_limit >= 0 && restarts_done >= restarts_limit) {
				int code = dev[0x0f] & 0x7f;
				ren->destroy();
				return code;
			}
			restarts_done++;
			restart_rom(1);
			continue;
		}
		pace_frame();
	}
}
