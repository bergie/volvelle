/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * volvelle-run — headless Varvara runner for the Volvelle portable core.
 *
 * Slice-1 tool of the macOS platform bring-up: runs a ROM against the core
 * (Console-driven, no GUI) and implements the AgentTest device (0xd0) used
 * by the repository lib test corpus, printing TAP results.
 *
 * usage: volvelle-run [-q] [-v] rom.rom [console-args...]
 *   -q  suppress TAP output (exit status still reflects failures)
 *   -v  vanilla mode: do not install the AgentTest device, so lib/tap.tal
 *       falls back to plain TAP lines on Console (with got/expected detail
 *       on failures) — useful to compare against a stock emulator
 *
 * exit: 0 pass, 1 assertion/plan failure or ROM halt code, 2 runner error,
 *       124 watchdog timeout.
 */
#define _POSIX_C_SOURCE 200809L
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "core/uxn2_core.h"
#include "factotum.h"

#define WIDTH  (64 * 8)
#define HEIGHT (40 * 8)
#define WATCHDOG_SECONDS 120

static int quiet, vanilla, planned, count, fails, done;
static Sint8 marked_wst;
static Uint8 marked_rst;
static void *factotum;

static void
on_alarm(int sig)
{
	(void)sig;
	fprintf(stderr, "volvelle-run: watchdog timeout after %ds\n", WATCHDOG_SECONDS);
	_exit(124);
}

static void
tap_msg(char *dst, Uint16 addr)
{
	int i;
	for(i = 0; i < 120; i++) {
		Uint8 c = addr + i < 0x10000 ? ram[addr + i] : 0;
		if(c == 0) break;
		dst[i] = c >= 0x20 && c <= 0x7e ? (char)c : '.';
	}
	dst[i] = 0;
}

static void
tap_assert(int pass, const char *msg)
{
	char buf[121];
	count++;
	if(!pass) fails++;
	if(quiet) return;
	tap_msg(buf, (Uint16)((dev[0xd6] << 8) | dev[0xd7]));
	printf("%s %d - %s\n", pass ? "ok" : "not ok", count, buf[0] ? buf : msg);
	fflush(stdout);
}

/* AgentTest device (lib/tap.tal protocol):
   0xd1 DEI probe -> 0xd0; 0xd0/0xd1 DEO2 plan; 0xd2 DEO assert flag
   (message short in 0xd6/0xd7); 0xd3 DEO stack mark; 0xd4 DEO signed
   stack check; 0xd8-0xdb snap/len unused here; 0xdf DEO done. */
static Uint8
agent_dei(Uint8 port)
{
	if(port == 0xd1) return 0xd0;
	return dev[port];
}

static void
agent_deo(Uint8 port, Uint8 value)
{
	if(port == 0xd1 && !done) {
		planned = (dev[0xd0] << 8) | dev[0xd1];
		if(planned > 0 && !quiet) printf("1..%d\n", planned), fflush(stdout);
	} else if(port == 0xd2) {
		tap_assert(value != 0, "");
	} else if(port == 0xd3) {
		marked_wst = (Sint8)core_wst(), marked_rst = core_rst();
	} else if(port == 0xd4) {
		Sint8 delta = (Sint8)value;
		int pass = (Sint8)core_wst() == (Sint8)(marked_wst + delta) && core_rst() == marked_rst;
		tap_assert(pass, "stack check");
	} else if(port == 0xdf && !done) {
		done = 1;
		if(planned == 0 && !quiet) printf("1..%d\n", count), fflush(stdout);
	}
}

int
main(int argc, char **argv)
{
	int i = 0;
	signal(SIGALRM, on_alarm);
	alarm(WATCHDOG_SECONDS);
	while(argv[++i] && argv[i][0] == '-' && argv[i][1] && !argv[i][2])
		if(argv[i][1] == 'q') quiet = 1;
		else if(argv[i][1] == 'v') vanilla = 1;
	if(argc == 1) {
		fprintf(stderr, "usage: %s [-q] rom.rom [console-args...]\n", argv[0]);
		return 2;
	}
	/* the Factotum synthetic VFS (factotum-like.md): a Volvelle host
	   service — bare foreign emulators degrade standalone-first */
	factotum = factotum_new(".");
	core_set_synthetic_fs(factotum_vtable());
	if(!system_boot(argv[i], argc > i + 1)) {
		fprintf(stderr, "volvelle-run: could not load %s\n", argv[i]);
		return 2;
	}
	if(!vanilla) core_set_extensions(agent_dei, agent_deo);
	screen_resize(WIDTH, HEIGHT);
	if(uxn_eval(0x100) && ((dev[0x10] << 8) | dev[0x11]))
		for(++i; i < argc; i++) {
			char *p;
			for(p = argv[i]; *p; p++) console_input(*p, CONSOLE_ARG);
			console_input('\n', i == argc - 1 ? CONSOLE_END : CONSOLE_EOA);
		}
	if(fails > 0) return 1;
	if(planned > 0 && count != planned) {
		fprintf(stderr, "volvelle-run: plan mismatch: planned %d, ran %d\n", planned, count);
		return 1;
	}
	return dev[0x0f] & 0x7f;
}
