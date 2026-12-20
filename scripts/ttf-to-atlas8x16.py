#!/usr/bin/env python3
# SPDX-License-Identifier: EUPL-1.2
"""Convert a TTF/OTF into an 8x16 1bpp glyph atlas for lib/ui.tal.

Format expected by lib/ui.tal @draw/text-clip:
  - 16 bytes per glyph (one byte per row, bit 7 = leftmost pixel)
  - glyphs indexed from code 0x20 (atlas[ (code - 0x20) * 16 ])
  - fixed 8px advance, so glyphs wider than 8px are clipped
  - no width table

Usage: ttf-to-atlas8x16.py <font.ttf> <out.atlas> [em] [threshold]
"""
import sys
from PIL import Image, ImageDraw, ImageFont

FIRST_CODE = 0x20
LAST_CODE = 0x7E

# A solid 8x16 tile appended after the glyphs, used by lib/ui.tal's
# draw/fill-cell to paint rects via batched sprites (glyph index 95).
SOLID_TILE = bytes([0xff] * 16)


def write_tal(data: bytes, out_path: str, comment: str) -> None:
    """Emit raw bytes as a .tal hex-data include (for assemblers like
    drifblim that cannot include binary files via ~)."""
    lines = ["( SPDX-License-Identifier: EUPL-1.2 )",
             f"( {comment} - do not edit; regenerate with scripts/ttf-to-atlas8x16.py )", ""]
    for i in range(0, len(data), 16):
        lines.append(" " + " ".join(f"{b:02x}" for b in data[i:i+16]))
    open(out_path, "w").write("\n".join(lines) + "\n")
    print(f"Wrote {out_path} ({len(data)} bytes as hex)")


def ttf_to_atlas(ttf_path: str, out_path: str, em: int = 12, threshold: int = 128) -> None:
    font = ImageFont.truetype(ttf_path, em)
    ascent, descent = font.getmetrics()
    total = ascent + descent
    if total > 16:
        raise SystemExit(f"line height {total} exceeds 16 rows; lower --em")
    if total < 16:
        print(f"warning: line height {total} leaves {16 - total} blank rows below baseline area")

    count = LAST_CODE - FIRST_CODE + 1
    atlas = bytearray(count * 16) + SOLID_TILE

    for code in range(FIRST_CODE, LAST_CODE + 1):
        canvas = Image.new("L", (8, 16), 0)
        if code != 0x20:
            ImageDraw.Draw(canvas).text((0, 0), chr(code), font=font, fill=255)
        px = canvas.load()
        base = (code - FIRST_CODE) * 16
        for row in range(16):
            byte = 0
            for col in range(8):
                if px[col, row] >= threshold:
                    byte |= 1 << (7 - col)
            atlas[base + row] = byte

    with open(out_path, "wb") as f:
        f.write(atlas)

    print(f"Wrote {out_path}: {count} glyphs + solid tile = {len(atlas)} bytes (em={em}, baseline row={ascent}, threshold={threshold})")
    if out_path.endswith(".uf2"):
        tal_path = out_path[:-4] + ".tal"
        write_tal(atlas, tal_path, "Atkinson Hyperlegible 8x16 1bpp glyph atlas")


def preview(atlas_path: str, chars: str) -> None:
    data = open(atlas_path, "rb").read()
    for ch in chars:
        code = ord(ch)
        if not FIRST_CODE <= code <= LAST_CODE:
            print(f"  {ch!r}: out of atlas range")
            continue
        print(f"  {ch!r}:")
        base = (code - FIRST_CODE) * 16
        for row in range(16):
            b = data[base + row]
            print("    " + "".join("#" if b & (1 << (7 - col)) else "." for col in range(8)))


if __name__ == "__main__":
    src = sys.argv[1] if len(sys.argv) > 1 else "font.ttf"
    dst = sys.argv[2] if len(sys.argv) > 2 else "atlas-8x16.uf2"
    em = int(sys.argv[3]) if len(sys.argv) > 3 else 12
    threshold = int(sys.argv[4]) if len(sys.argv) > 4 else 128
    ttf_to_atlas(src, dst, em, threshold)
