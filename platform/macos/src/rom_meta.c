/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * rom_meta.c — host-side Varvara ROM metadata parsing (the C twin of
 * platform/web/js/rom-meta.js parseMetadata). Reads the `;meta #06 DEO2`
 * registration at 0x0100 (bytes a0 hb lb 80 06 37), the four strings,
 * and the tagged fields; the Volvelle platform degree (tag 0x57) marks
 * first-class apps for the launcher index.
 */
#include <stdio.h>
#include <string.h>

#include "rom_meta.h"

int
rom_meta_parse(const unsigned char *rom, size_t len, RomMeta *out)
{
	size_t p, addr, meta;
	int i;
	if(len < 8 || rom[0] != 0xa0 || rom[3] != 0x80 || rom[4] != 0x06 || rom[5] != 0x37)
		return 0;
	addr = ((size_t)rom[1] << 8) | rom[2];
	if(addr < 0x100) return 0;
	meta = addr - 0x100;
	if(meta >= len) return 0;
	memset(out, 0, sizeof(RomMeta));
	out->version = rom[meta];
	p = meta + 1;
	for(i = 0; i < 4 && p < len; i++) {
		size_t end = p;
		char *dst = i == 0 ? out->name : i == 1 ? out->author : i == 2 ? out->date : out->description;
		size_t cap = ROM_META_STR - 1, n = 0;
		while(end < len && rom[end] != 0) end++;
		/* Hundred-Rabbits style packs the lines into one 0a-blob; Volvelle
		   ROMs use four NUL-terminated strings */
		if(i == 0) {
			size_t q = p;
			int line = 0, last = 0;
			/* split the packed blob on 
: lines are name, author, date,
			   summary — fill each field from its own line */
			while(q < len && rom[q]) {
				size_t ls = q;
				while(q < len && rom[q] != 0 && rom[q] != '\n') q++;
				dst = line == 0 ? out->name : line == 1 ? out->description
				    : line == 2 ? out->author : out->date;
				cap = ROM_META_STR - 1;
				n = (size_t)(q - ls) < cap ? (size_t)(q - ls) : cap;
				memcpy(dst, rom + ls, n);
				dst[n] = 0;
				line++;
				if(line >= 4) break;
				if(q < len && rom[q] == '\n') q++;
			}
			(void)last;
			/* skip to the blob terminator */
			while(p < len && rom[p]) p++;
			p++;
			break;
		}
		while(p < end && n < cap) dst[n++] = (char)rom[p++];
		dst[n] = 0;
		p = end + 1;
	}
	if(p < len) {
		unsigned int count = rom[p++];
		for(i = 0; i < (int)count && p + 2 < len; i++) {
			unsigned int tag = rom[p++];
			unsigned int value = ((unsigned int)rom[p] << 8) | rom[p + 1];
			p += 2;
			if(tag == 0x57) out->volvelle = 1;
			else if(tag == 0x83) out->icon_addr = value;
			else if(tag == 0xa0) out->manifest_addr = value;
			else if(tag == 0x56) out->varvara_degree = value;
			else if(tag == 0x57) out->volvelle_degree = value;
			else if(tag == 0x58) out->bundle_degree = value;
		}
	}
	return 1;
}

int
rom_meta_file(const char *path, RomMeta *out)
{
	FILE *f = fopen(path, "rb");
	unsigned char buf[0x400];
	size_t n;
	if(!f) return 0;
	n = fread(buf, 1, sizeof buf, f);
	fclose(f);
	return rom_meta_parse(buf, n, out);
}
