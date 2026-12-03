/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * volvelle-cli — headless/TUI Varvara runner for the Volvelle portable core
 * (macOS platform stage 1, docs/platform_macos.md).
 *
 * Wires stdin/stdout/stderr to the Console device, runs in raw mode on a
 * terminal (restored on exit), and leaves the Screen device uninitialized
 * (Screen/width == 0) so dual-mode ROMs can detect the terminal front-end
 * and take their Console path (app.md §7.8).
 *
 * usage: volvelle-cli rom.rom [args...]
 *
 * exit: ROM halt code (System/state & 0x7f), 2 on usage/load errors.
 */
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <termios.h>
#include <unistd.h>

#include "core/uxn2_core.h"

static struct termios saved_termios;
static int tty_raw;

static void
restore_termios(void)
{
	if(tty_raw)
		tcsetattr(0, TCSANOW, &saved_termios);
}

int
main(int argc, char **argv)
{
	int i = 0;
	if(argc < 2 || (argv[1][0] == '-' && argv[1][1] && !argv[1][2])) {
		fprintf(stderr, "usage: %s rom.rom [args...]\n", argv[0]);
		return 2;
	}
	if(!system_boot(argv[1], argc > 2)) {
		fprintf(stderr, "volvelle-cli: could not load %s\n", argv[1]);
		return 2;
	}
	if(uxn_eval(0x100) && ((dev[0x10] << 8) | dev[0x11]))
		for(i = 2; i < argc; i++) {
			char *p;
			for(p = argv[i]; *p; p++) console_input(*p, CONSOLE_ARG);
			console_input('\n', i == argc - 1 ? CONSOLE_END : CONSOLE_EOA);
		}
	tty_raw = isatty(0);
	if(tty_raw) {
		struct termios raw;
		tcgetattr(0, &saved_termios);
		raw = saved_termios;
		/* POSIX equivalent of cfmakeraw */
		raw.c_iflag &= ~(unsigned)(IGNBRK|BRKINT|PARMRK|ISTRIP|INLCR|IGNCR|ICRNL|IXON);
		raw.c_oflag &= ~(unsigned)OPOST;
		raw.c_lflag &= ~(unsigned)(ECHO|ECHONL|ICANON|ISIG|IEXTEN);
		raw.c_cflag &= ~(unsigned)(CSIZE|PARENB);
		raw.c_cflag |= CS8;
		tcsetattr(0, TCSANOW, &raw);
	}
	while(!dev[0x0f]) {
		char c;
		ssize_t n = read(0, &c, 1);
		if(n < 0) {
			if(errno == EINTR) continue;
			break;
		}
		if(n == 0) {
			/* EOF: the end marker is a line feed with type 4 */
			console_input('\n', CONSOLE_END);
			break;
		}
		console_input(c, CONSOLE_STD);
	}
	restore_termios();
	return dev[0x0f] & 0x7f;
}
