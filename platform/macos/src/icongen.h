/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * icongen — the shared icon renderer for the macOS platform.
 *
 * Apple guideline geometry (macOS 11+ app icon template, 1024-unit
 * canvas): the squircle body spans 824/1024 of the canvas, corner radius
 * ~185.4/824 (~0.225 of the body), and the glyph floats centered within
 * the body. The squircle edge is 4x supersampled so it reads smoothly at
 * every size; the glyph stays hard-edged nearest-neighbor (HIG §2.4
 * pixel-art discipline — no anti-aliasing on ROM artwork).
 *
 * Colors come from a .theme file when one is available (six raw bytes,
 * big-endian shorts, two 4-bit channels per byte — app.md §5.1), else the
 * HIG Day/Night built-ins from lib/theme.tal.
 */
#ifndef VOLVELLE_ICONGEN_H
#define VOLVELLE_ICONGEN_H

#include <stdint.h>

/* lib/theme.tal HIG palettes: day f0a4 f0a4 f0a4, night 0f5c 0f5c 0f5c */
extern const unsigned char volvelle_theme_day[6];
extern const unsigned char volvelle_theme_night[6];

/* Decodes six big-endian theme bytes into ARGB (0xAARRGGBB). */
void icon_theme_colors(const unsigned char theme6[6], uint32_t out[4]);

/* Reads a six-byte .theme file; returns 0 when missing or short. */
int icon_theme_file(const char *path, unsigned char out[6]);

/* Renders an Apple-guideline app icon: the HIG squircle filled with the
   palette paper (color 0), the 24x24 2bpp glyph (144 bytes, nine 8x8
   tiles; channel 1 = ink bits) centered at ~58% of the body. glyph may
   be NULL (plain squircle). theme6 NULL selects the HIG built-in for
   night (0 = day). out is size*size ARGB, transparent outside the
   squircle. */
void icon_app(const unsigned char *glyph, const unsigned char *theme6, int night, uint32_t *out, int size);

/* Writes an uncompressed 32-bit BMP (bottom-up rows, BGRA). */
int icon_write_bmp(const char *path, const uint32_t *pix, int size);

/* Writes an 8-bit RGBA PNG (system libz) — the squircle needs
   transparency. */
int icon_write_png(const char *path, const uint32_t *pix, int size);

/* Writes a complete .icns: all Apple sizes rendered and packed directly
   (no iconutil). */
int icon_write_icns(const char *path, const unsigned char *glyph,
	const unsigned char *theme6, int night);

#endif
