/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * volvelle-pb — the phase-0 bare-Uxn shell for PocketBook InkView
 * (docs/platform_pocketbook.md, phases 0-1).
 *
 * A plain .app: boots one ROM at 0x0100 on the core, maps InkView events
 * onto the Varvara Controller/Mouse devices, and drives the refresh loop.
 * No status strip, no launcher, no sys/ tree yet: the bare Varvara floor
 * (SPEC.md §0) is the deliverable, and the SD31 flags come with phase 1.
 *
 * ROM resolution (single-ROM mode, SPEC.md §6.4): argv[1], else a
 * volvelle.rom next to the .app on the applications path.
 *
 * Buttons (per the device-facts table): Prev/Next are Controller #0e/#0f
 * (HIG §5.1 page-turn vocabulary), Menu is Controller #f1 (Softkey 1 tap),
 * Home is the host intercept (phase 0: restart-on-halt, like single-ROM).
 * InkView act0/act1 hold slots stay host-side (phase 6: sleep/exit).
 */
#include <inkview.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <libgen.h>

#include "renderer.h"
#include "core/uxn2_core.h"

static const volvelle_renderer *ren = &volvelle_renderer_inkview;

static char rom_path[1024];
static int booted;

/* Phase-0 restart/shutdown: the host services (host_core.c, with the
   context engine, Factotum, and the transport) arrive in phase 1. The
   bare Varvara floor restarts the ROM in place and stops cleanly. */
static void pb_restart(unsigned int soft);
static void pb_shutdown(void);
#define host_core_restart pb_restart
#define host_core_shutdown pb_shutdown

/* InkView delivers pointer coordinates through par1 (x) and par2 (y),
   packed per the SDK: low word x, high word y on this generation. */
#define PTX(par) ((par) & 0xffff)
#define PTY(par) ((((unsigned)(par)) >> 16) & 0xffff)

/* HIG §5.4 touch discrimination: <=6 px move and <400 ms is a primary
   tap; a vertical drag of one pane height is the page-flip swipe. */
#define TAP_RADIUS2 36
#define TAP_MS 400

static int down_x, down_y, down_ms, dragging;
static int last_mx = -1, last_my = -1, last_mstate;

/* CLOCK_BOOTTIME in ms: suspend-inclusive monotonic time (the same clock
   InkView timers run on). The SDK exposes no GetTick on this generation. */
static int
boottime_ms(void)
{
	struct timespec ts;
	clock_gettime(CLOCK_BOOTTIME, &ts);
	return (int)(ts.tv_sec * 1000 + ts.tv_nsec / 1000000);
}

static void
boot(void)
{
	if(booted)
		return;
	/* Fixed hardware screen, E3: pre-size the Screen to the true panel,
	   the ROM lays out from read-back (app.md §3.2). Portrait 1:1. */
	screen_resize(ScreenWidth(), ScreenHeight());
	ren->init(ScreenWidth(), ScreenHeight(), 1, 0);
	core_set_frame_cb(NULL, NULL);
	if(!system_boot(rom_path, 0)) {
		/* Refuse to boot garbage: draw an honest error and stop. */
		ClearScreen();
		SetFont(GetFont(FONT_BOLD, 0), BLACK);
		DrawTextRect(0, ScreenHeight() / 2 - 20, ScreenWidth(), 40,
			"volvelle-pb: no ROM found", ALIGN_CENTER);
		FullUpdate();
		SetWeakTimer("quit", (iv_timerproc)LeaveInkViewMain, 2000);
		return;
	}
	booted = 1;
	uxn_eval(0x100);
}

static void
redraw(void)
{
	/* The core's screen_update() drives the screen vector and repaints
	   its framebuffer; the renderer maps and refreshes the panel. */
	screen_update();
	if(screen_reqdraw || screen_reqsize)
		ren->present((const uint32_t *)screen_pixels, screen_width, screen_height, 1);
}

/* The 20 ms core tick: screen vector, then refresh if dirty. */
static void
tick(void)
{
	if(!booted)
		return;
	redraw();
}

/* --- input translation --------------------------------------------------- */

static void
mouse_move(int x, int y)
{
	if(x == last_mx && y == last_my && last_mstate)
		return;
	last_mx = x, last_my = y, last_mstate = 1;
	mouse_pos((Uint16)x, (Uint16)y);
}

static void
iv_button(int key)
{
	switch(key) {
	case IV_KEY_PREV:
		controller_key(0x0e);
		break;
	case IV_KEY_NEXT:
		controller_key(0x0f);
		break;
	case IV_KEY_MENU:
		controller_key(0xf1);
		break;
	case IV_KEY_HOME:
		/* Host intercept, phase-0 shape: restart-on-halt (single-ROM
		   mode, SPEC.md §6.4). Phase 3 switches to launcher load. */
		host_core_restart(0);
		break;
	default:
		break;
	}
}

static void
pb_restart(unsigned int soft)
{
	booted = 0;
	if(soft) {
		/* soft restart: reboot the same ROM in place */
		booted = system_reboot(soft);
		return;
	}
	boot();
}

static void
pb_shutdown(void)
{
	booted = 0;
}

static int
handler(int type, int par1, int par2)
{
	switch(type) {
	case EVT_INIT:
		boot();
		SetWeakTimer("volvelle-tick", tick, 20);
		break;
	case EVT_SHOW:
		if(booted) {
			ren->present((const uint32_t *)screen_pixels, screen_width, screen_height, 1);
			FullUpdate();
		}
		break;
	case EVT_KEYPRESS:
		iv_button(par1);
		break;
	case EVT_POINTERDOWN:
		down_x = PTX(par1), down_y = PTY(par1), down_ms = boottime_ms();
		dragging = 0;
		last_mstate = 0;
		mouse_down(0x01);
		mouse_move(down_x, down_y);
		break;
	case EVT_POINTERMOVE:
	case EVT_POINTERDRAG: {
		int x = PTX(par1), y = PTY(par1);
		int dx = x - down_x, dy = y - down_y;
		if(dx * dx + dy * dy > TAP_RADIUS2)
			dragging = 1;
		mouse_move(x, y);
		break;
	}
	case EVT_POINTERUP: {
		int x = PTX(par1), y = PTY(par1);
		int held = boottime_ms() - down_ms;
		int dx = x - down_x, dy = y - down_y;
		if(!dragging && dx * dx + dy * dy <= TAP_RADIUS2 && held < TAP_MS) {
			/* primary tap: a single click at the release point */
			mouse_up(0x01);
			mouse_move(x, y);
		} else
			mouse_up(0x01);
		last_mstate = 0;
		mouse_pos((Uint16)x, (Uint16)y);
		break;
	}
	case EVT_EXIT:
		host_core_shutdown();
		break;
	default:
		break;
	}
	return 0;
}

int
main(int argc, char **argv)
{
	/* argv[1] wins; otherwise volvelle.rom sits beside the .app. */
	if(argc > 1) {
		snprintf(rom_path, sizeof rom_path, "%s", argv[1]);
	} else {
		char self[900], dir[880];
		ssize_t n = readlink("/proc/self/exe", self, sizeof self - 1);
		if(n > 0) {
			self[n] = 0;
			snprintf(dir, sizeof dir, "%s", dirname(self));
			snprintf(rom_path, sizeof rom_path, "%s/volvelle.rom", dir);
		} else
			snprintf(rom_path, sizeof rom_path, "volvelle.rom");
	}
	PrepareForLoop(handler);
	ProcessEventLoop();
	return 0;
}
