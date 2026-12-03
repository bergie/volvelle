/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * icongen.c — see icongen.h. Also serves as the iconset CLI:
 *
 *   icongen [--glyph volvelle.chr] [--theme file] [--night]
 *           [--out-dir dir]     writes BMP iconset tiles
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>

#include "icongen.h"

const unsigned char volvelle_theme_day[6] = {0xf0, 0xa4, 0xf0, 0xa4, 0xf0, 0xa4};
const unsigned char volvelle_theme_night[6] = {0x0f, 0x5c, 0x0f, 0x5c, 0x0f, 0x5c};

/* Palette shorts: r = theme6[0..1], g = theme6[2..3], b = theme6[4..5];
   each byte packs two 4-bit channels, high nibble = even color, low = odd
   (lib/theme.tal layout). */
void
icon_theme_colors(const unsigned char theme6[6], uint32_t out[4])
{
	int i;
	for(i = 0; i < 4; i++) {
		unsigned int r, g, b, c;
		c = (i % 2 == 0) ? (theme6[0] >> 4) : (theme6[0] & 0xf);
		r = c * 0x11;
		c = (i % 2 == 0) ? (theme6[2] >> 4) : (theme6[2] & 0xf);
		g = c * 0x11;
		c = (i % 2 == 0) ? (theme6[4] >> 4) : (theme6[4] & 0xf);
		b = c * 0x11;
		out[i] = 0xff000000u | (r << 16) | (g << 8) | b;
	}
}

int
icon_theme_file(const char *path, unsigned char out[6])
{
	FILE *f = fopen(path, "rb");
	size_t n;
	if(!f) return 0;
	n = fread(out, 1, 6, f);
	fclose(f);
	return n == 6;
}

/* signed distance to a rounded square of half-width hw, corner radius r */
static double
squircle_sd(double x, double y, double hw, double r)
{
	double ax = fabs(x) - (hw - r), ay = fabs(y) - (hw - r);
	double mx = ax > 0 ? ax : 0, my = ay > 0 ? ay : 0;
	return sqrt(mx * mx + my * my) + (mx + my > 0 ? 0 : ax > ay ? ax : ay) - r;
}

void
icon_app(const unsigned char *glyph, const unsigned char *theme6, int night, uint32_t *out, int size)
{
	const unsigned char *t = theme6 ? theme6 : (night ? volvelle_theme_night : volvelle_theme_day);
	uint32_t pal[4];
	double body, hw, r, glyph_sz, scale;
	int x, y;
	icon_theme_colors(t, pal);
	body = size * 824.0 / 1024.0;
	hw = body / 2.0;
	r = body * 0.225;
	/* glyph box: 58% of the body, then integer-upscaled 24px art */
	glyph_sz = body * 0.58;
	scale = glyph && glyph_sz >= 24.0 ? (int)(glyph_sz / 24.0) : glyph_sz / 24.0;
	if(scale < 1.0) scale = glyph_sz / 24.0;
	{
		double gs = 24.0 * scale;
		double g0 = (size - gs) / 2.0;
		for(y = 0; y < size; y++) {
			for(x = 0; x < size; x++) {
				/* 4x4 supersampled squircle coverage */
				int cover = 0, sx, sy;
				for(sy = 0; sy < 4; sy++)
					for(sx = 0; sx < 4; sx++) {
						double px = x + (sx + 0.5) / 4.0 - size / 2.0;
						double py = y + (sy + 0.5) / 4.0 - size / 2.0;
						if(squircle_sd(px, py, hw, r) <= 0) cover++;
					}
				if(!cover) {
					out[y * (size_t)size + x] = 0;
					continue;
				}
				{
					uint32_t col = pal[0]; /* paper */
					if(glyph) {
						double gx = (x + 0.5 - g0) / scale, gy = (y + 0.5 - g0) / scale;
						if(gx >= 0 && gy >= 0 && gx < 24 && gy < 24) {
							int tx = (int)gx / 8, ty = (int)gy / 8;
							int row = (int)gy % 8, coln = (int)gx % 8;
							int t16 = (ty * 3 + tx) * 16;
							int ch1 = (glyph[t16 + row] >> (7 - coln)) & 1;
							int ch2 = (glyph[t16 + 8 + row] >> (7 - coln)) & 1;
							int idx = (ch2 << 1) | ch1;
							if(idx) col = pal[idx];
						}
					}
					if(cover < 16) {
						/* edge: blend toward transparent */
						unsigned int a = (unsigned int)((col >> 24) & 0xff) * cover / 16;
						out[y * (size_t)size + x] = (a << 24) | (col & 0xffffff);
					} else
						out[y * (size_t)size + x] = col;
				}
			}
		}
	}
}


/* Uncompressed 32-bit BMP (BI_RGB, bottom-up rows, BGRA) */
int
icon_write_bmp(const char *path, const uint32_t *pix, int size)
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


/* --- PNG output ------------------------------------------------------------ */

/* Minimal PNG encoder: 8-bit RGBA, filter 0, zlib-compressed scanlines.
   Uses the system libz; PNGs keep the alpha the BMP->sips path lost. */
#include <zlib.h>

static void
png_chunk(FILE *f, const char *type, const unsigned char *data, unsigned int len)
{
	unsigned char hdr[8], crc[4];
	unsigned long c;
	/* PNG chunk layout: [len][type][data][crc] */
	hdr[0] = len >> 24 & 0xff, hdr[1] = len >> 16 & 0xff;
	hdr[2] = len >> 8 & 0xff, hdr[3] = len & 0xff;
	hdr[4] = type[0], hdr[5] = type[1], hdr[6] = type[2], hdr[7] = type[3];
	fwrite(hdr, 1, 8, f);
	if(len) fwrite(data, 1, len, f);
	c = crc32(0L, Z_NULL, 0);
	c = crc32(c, (const unsigned char *)type, 4);
	if(len) c = crc32(c, data, len);
	crc[0] = c >> 24 & 0xff, crc[1] = c >> 16 & 0xff, crc[2] = c >> 8 & 0xff, crc[3] = c & 0xff;
	fwrite(crc, 1, 4, f);
}

int
icon_png_mem(const uint32_t *pix, int size, unsigned char **out, size_t *out_len)
{
	unsigned char ihdr[13], *raw, *comp;
	size_t raw_len = (size_t)size * (size * 4 + 1);
	uLongf comp_out;
	int x, y;
	static const unsigned char sig[8] = {137, 80, 78, 71, 13, 10, 26, 10};
	*out = NULL, *out_len = 0;
	ihdr[0] = size >> 24 & 0xff, ihdr[1] = size >> 16 & 0xff;
	ihdr[2] = size >> 8 & 0xff, ihdr[3] = size & 0xff;
	ihdr[4] = size >> 24 & 0xff, ihdr[5] = size >> 16 & 0xff;
	ihdr[6] = size >> 8 & 0xff, ihdr[7] = size & 0xff;
	ihdr[8] = 8;  /* bit depth */
	ihdr[9] = 6;  /* color type RGBA */
	ihdr[10] = 0, ihdr[11] = 0, ihdr[12] = 0;
	raw = malloc(raw_len);
	comp = malloc(raw_len + 64);
	*out = malloc(8 + 25 + raw_len + 64 + 12 + 12);
	if(!raw || !comp || !*out) { free(raw); free(comp); return 0; }
	for(y = 0; y < size; y++) {
		raw[(size_t)y * (size * 4 + 1)] = 0; /* filter: none */
		for(x = 0; x < size; x++) {
			uint32_t c = pix[(size_t)y * size + x];
			unsigned char *px = raw + (size_t)y * (size * 4 + 1) + 1 + x * 4;
			px[0] = c >> 16 & 0xff; /* R */
			px[1] = c >> 8 & 0xff;  /* G */
			px[2] = c & 0xff;       /* B */
			px[3] = c >> 24 & 0xff; /* A */
		}
	}
	comp_out = raw_len + 64;
	compress2(comp, &comp_out, raw, raw_len, 6);
	{
		FILE *f = open_memstream((char **)out, out_len);
		if(!f) { free(raw); free(comp); free(*out); *out = NULL; return 0; }
		fwrite(sig, 1, 8, f);
		png_chunk(f, "IHDR", ihdr, 13);
		png_chunk(f, "IDAT", comp, (unsigned int)comp_out);
		png_chunk(f, "IEND", NULL, 0);
		fclose(f);
	}
	free(raw), free(comp);
	return 1;
}

int
icon_write_png(const char *path, const uint32_t *pix, int size)
{
	unsigned char *png;
	size_t len;
	FILE *f;
	int ok;
	if(!icon_png_mem(pix, size, &png, &len)) return 0;
	f = fopen(path, "wb");
	ok = f && fwrite(png, 1, len, f) == len;
	if(f) fclose(f);
	free(png);
	return ok;
}

/* Apple icns writer: the PNG-based entry types take our PNGs directly,
   removing the iconutil dependency (whose packing corrupted the tiles).
   Entry lengths include their 8-byte headers, per the icns spec. */
int
icon_write_icns(const char *path, const unsigned char *glyph,
	const unsigned char *theme6, int night)
{
	/* the large PNG entries only: the small icp/ic11/ic14 entries broke
	   some readers' parse of the whole file, and macOS scales the small
	   sizes from the largest available representation anyway */
	static const struct { const char *type; int size; } entries[] = {
		{"ic07", 128}, {"ic08", 256}, {"ic09", 512}, {"ic10", 1024},
	};
	FILE *f = fopen(path, "wb");
	unsigned char sig[8] = {'i', 'c', 'n', 's', 0, 0, 0, 0};
	unsigned char *pngs[8];
	size_t lens[8];
	int n = sizeof entries / sizeof entries[0], i;
	unsigned int total = 8;
	int ok = 1;
	if(!f) return 0;
	for(i = 0; i < n; i++) {
		pngs[i] = NULL, lens[i] = 0;
	}
	for(i = 0; i < n && ok; i++) {
		uint32_t *pix = malloc((size_t)entries[i].size * entries[i].size * 4);
		if(!pix) { ok = 0; break; }
		icon_app(glyph, theme6, night, pix, entries[i].size);
		ok = icon_png_mem(pix, entries[i].size, &pngs[i], &lens[i]);
		free(pix);
		total += 8 + (unsigned int)lens[i];
	}
	if(ok) {
		sig[4] = total >> 24 & 0xff, sig[5] = total >> 16 & 0xff;
		sig[6] = total >> 8 & 0xff, sig[7] = total & 0xff;
		fwrite(sig, 1, 8, f);
		for(i = 0; i < n && ok; i++) {
			unsigned char hdr[8];
			hdr[0] = entries[i].type[0], hdr[1] = entries[i].type[1];
			hdr[2] = entries[i].type[2], hdr[3] = entries[i].type[3];
			/* the icns entry length INCLUDES its 8-byte header */
			unsigned int elen = (unsigned int)lens[i] + 8;
			hdr[4] = elen >> 24 & 0xff, hdr[5] = elen >> 16 & 0xff;
			hdr[6] = elen >> 8 & 0xff, hdr[7] = elen & 0xff;
			fwrite(hdr, 1, 8, f);
			fwrite(pngs[i], 1, lens[i], f);
		}
	}
	for(i = 0; i < n; i++) free(pngs[i]);
	fclose(f);
	return ok;
}
