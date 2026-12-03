/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * icongen_cli.c — the iconset tool: renders Apple-guideline tiles (BMP,
 * converted to PNG by sips, packed by iconutil) from a 24x24 2bpp glyph
 * and the user theme. See icongen.h for the shared renderer.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

#include "icongen.h"
#include "cocoa_bridge.h"

/* Uncompressed 32-bit BMP (BI_RGB, bottom-up rows, BGRA) */
static int
write_bmp(const char *path, const uint32_t *pix, int size)
{
	unsigned char fh[14] = {'B', 'M'}, ih[40] = {40, 0, 0, 0};
	unsigned int data_size = (unsigned int)size * 4 * size, file_size = 14 + 40 + data_size;
	FILE *f = fopen(path, "wb");
	int x, y;
	if(!f) return 0;
	*(unsigned int *)(fh + 2) = file_size;
	*(unsigned int *)(fh + 10) = 54;
	*(unsigned int *)(ih + 4) = (unsigned int)size;
	*(unsigned int *)(ih + 8) = (unsigned int)size;
	*(unsigned short *)(ih + 12) = 1;
	*(unsigned short *)(ih + 14) = 32;
	*(unsigned int *)(ih + 20) = data_size;
	fwrite(fh, 1, 14, f);
	fwrite(ih, 1, 40, f);
	for(y = size - 1; y >= 0; y--)
		for(x = 0; x < size; x++) {
			uint32_t c = pix[(size_t)y * size + x];
			unsigned char bgra[4] = {(unsigned char)(c & 0xff), (unsigned char)(c >> 8 & 0xff),
				(unsigned char)(c >> 16 & 0xff), (unsigned char)(c >> 24 & 0xff)};
			fwrite(bgra, 1, 4, f);
		}
	fclose(f);
	return 1;
}

static const int iconset_sizes[] = {16, 32, 128, 256, 512};

int
main(int argc, char **argv)
{
	const char *glyph_path = NULL, *theme_path = NULL, *out_dir = "build/iconset";
	int i, night = -1, have_glyph = 0;
	unsigned char glyph[144], theme6[6];
	const unsigned char *theme = NULL;
	uint32_t *pix;
	char path[1024];

	for(i = 1; i < argc; i++) {
		if(!strcmp(argv[i], "--glyph") && argv[i + 1]) glyph_path = argv[++i];
		else if(!strcmp(argv[i], "--theme") && argv[i + 1]) theme_path = argv[++i];
		else if(!strcmp(argv[i], "--night")) night = 1;
		else if(!strcmp(argv[i], "--day")) night = 0;
		else if(!strcmp(argv[i], "--out-dir") && argv[i + 1]) out_dir = argv[++i];
		else {
			fprintf(stderr, "usage: %s [--glyph file] [--theme file] [--night|--day] [--out-dir dir]\n", argv[0]);
			return 2;
		}
	}
	if(glyph_path) {
		FILE *f = fopen(glyph_path, "rb");
		if(!f || fread(glyph, 1, 144, f) != 144) {
			fprintf(stderr, "icongen: no glyph in %s\n", glyph_path);
			if(f) fclose(f);
			return 2;
		}
		fclose(f);
		have_glyph = 1;
	}
	if(theme_path) {
		if(!icon_theme_file(theme_path, theme6)) {
			fprintf(stderr, "icongen: no theme in %s\n", theme_path);
			return 2;
		}
		theme = theme6;
	} else if(icon_theme_file(getenv("HOME") ? strcat(strcpy(path, getenv("HOME")), "/.theme") : "/dev/null", theme6))
		theme = theme6;
	/* without a theme: HIG built-in; night comes from the appearance when
	   not forced (cocoa_appearance comes from the Cocoa bridge) */
	if(!theme) {
		char app[8];
		extern void cocoa_appearance(char *out, size_t cap);
		if(night < 0) {
			cocoa_appearance(app, sizeof app);
			night = !strcmp(app, "night");
		}
		theme = night ? volvelle_theme_night : volvelle_theme_day;
	}
	mkdir(out_dir, 0755);
	for(i = 0; i < (int)(sizeof iconset_sizes / sizeof *iconset_sizes); i++) {
		int s = iconset_sizes[i], z;
		pix = malloc((size_t)s * s * 4);
		if(!pix) return 1;
		icon_app(have_glyph ? glyph : NULL, theme, 0, pix, s);
		for(z = 0; z < 2; z++) {
			char name[1100];
			int sz = z ? s * 2 : s;
			uint32_t *pp = pix;
			if(z) {
				pp = malloc((size_t)sz * sz * 4);
				if(!pp) return 1;
				icon_app(have_glyph ? glyph : NULL, theme, 0, pp, sz);
			}
			snprintf(name, sizeof name, "%s/icon_%dx%d%s.png", out_dir, s, s, z ? "@2x" : "");
			/* iconset tiles are PNGs; sips converts from BMP after this run */
			snprintf(name, sizeof name, "%s/icon_%dx%d%s.bmp", out_dir, s, s, z ? "@2x" : "");
			if(!write_bmp(name, pp, sz)) {
				fprintf(stderr, "icongen: could not write %s\n", name);
				return 1;
			}
			if(z) free(pp);
		}
		free(pix);
	}
	return 0;
}
