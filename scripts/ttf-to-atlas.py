#!/usr/bin/env python3
# SPDX-License-Identifier: EUPL-1.2
"""Convert a TTF/OTF into a fixed-cell 1bpp glyph atlas for lib/ui.tal.

Generalized version of ttf-to-atlas8x16.py: any cell size, fixed advance =
cell width, glyphs clipped to the cell. Output layout is (cell_w / 8) bytes
per glyph row, rows top to bottom; glyphs indexed from code 0x20
(atlas[ (code - 0x20) * stride ]), bit 7 = leftmost pixel of each byte,
plus one solid cell tile appended after the glyphs (used by lib/ui.tal's
draw/fill-cell to paint rects via batched sprites).

Canonical Volvelle font metrics (docs/hig.md §4.2):
  8x8   Compact   em 6   (atkinson-*-8x8)
  8x16  Standard  em 12  (atkinson-*-8x16)
  16x24 Large     em 18  (atkinson-*-16x24, two bytes per row)

Usage: ttf-to-atlas.py <font.ttf> <out.tal> <W>x<H> [em] [threshold]
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

FIRST_CODE = 0x20
LAST_CODE = 0x7E


def emit_tal(data: bytes, out_path: Path, comment: str) -> None:
    """Emit raw bytes as a .tal hex-data include (for assemblers like
    drifblim that cannot include binary files via ~)."""
    lines = [f"( {comment} - do not edit; regenerate with scripts/ttf-to-atlas.py )", ""]
    for i in range(0, len(data), 16):
        lines.append(" " + " ".join(f"{b:02x}" for b in data[i:i + 16]))
    out_path.write_text("\n".join(lines) + "\n")
    print(f"Wrote {out_path} ({len(data)} bytes as hex)")


def ttf_to_atlas(ttf_path: str, cell_w: int, cell_h: int, em: int, threshold: int = 128) -> bytes:
    if cell_w % 8 != 0 or cell_w < 8 or cell_w > 16:
        raise SystemExit("cell width must be 8 or 16")
    font = ImageFont.truetype(ttf_path, em)
    ascent, descent = font.getmetrics()
    total = ascent + descent
    if total > cell_h:
        raise SystemExit(f"line height {total} exceeds {cell_h} rows; lower em")
    stride = cell_w // 8
    count = LAST_CODE - FIRST_CODE + 1
    atlas = bytearray(count * cell_h * stride) + bytes([0xff]) * (cell_h * stride)

    for code in range(FIRST_CODE, LAST_CODE + 1):
        canvas = Image.new("L", (cell_w, cell_h), 0)
        if code != 0x20:
            # center the glyph in the cell: natural advance is narrower
            # than the fixed cell pitch at every scale step
            adv = round(font.getlength(chr(code)))
            x_off = max(0, (cell_w - adv) // 2)
            ImageDraw.Draw(canvas).text((x_off, 0), chr(code), font=font, fill=255)
        px = canvas.load()
        base = (code - FIRST_CODE) * cell_h * stride
        if stride == 1:
            # one byte column: rows top to bottom, which is exactly the
            # Varvara sprite column layout (auto-y batches read straight)
            for row in range(cell_h):
                byte = 0
                for col in range(8):
                    if px[col, row] >= threshold:
                        byte |= 1 << (7 - col)
                atlas[base + row] = byte
        else:
            # half-major layout: the left 8px column block (cell_h rows),
            # then the right block. Varvara sprites blit 8 CONSECUTIVE
            # bytes per tile, so interleaved L/R rows cannot be batched;
            # half-major lets lib/ui.tal draw each half with one
            # column-mode sprite run (docs/hig.md §4.2).
            for half in range(stride):
                for row in range(cell_h):
                    byte = 0
                    for col in range(8):
                        if px[half * 8 + col, row] >= threshold:
                            byte |= 1 << (7 - col)
                    atlas[base + half * cell_h + row] = byte
    return atlas


def preview(data: bytes, cell_w: int, cell_h: int, text: str) -> None:
    stride = cell_w // 8
    for ch in text:
        code = ord(ch)
        if not FIRST_CODE <= code <= LAST_CODE:
            print(f"  {ch!r}: out of atlas range")
            continue
        base = (code - FIRST_CODE) * cell_h * stride
        print(f"  {ch!r}:")
        for row in range(cell_h):
            line = ""
            for half in range(stride):
                b = data[base + half * cell_h + row]
                line += "".join("#" if b & (1 << (7 - col)) else "." for col in range(8))
            print("   " + line)


if __name__ == "__main__":
    if len(sys.argv) < 4:
        raise SystemExit(__doc__)
    src, dst, cells = sys.argv[1], sys.argv[2], sys.argv[3]
    em = int(sys.argv[4]) if len(sys.argv) > 4 else 12
    threshold = int(sys.argv[5]) if len(sys.argv) > 5 else 128
    w_s, _, h_s = cells.partition("x")
    cell_w, cell_h = int(w_s), int(h_s)
    atlas = ttf_to_atlas(src, cell_w, cell_h, em, threshold)
    out = Path(dst)
    comment = f"{Path(src).stem} {cell_w}x{cell_h} 1bpp glyph atlas (em={em}, threshold={threshold})"
    emit_tal(atlas, out, comment)
    if out.suffix == ".uf2":
        emit_tal(atlas, out.with_suffix(".tal"), comment)
