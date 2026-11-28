#!/usr/bin/env python3
"""Convert a TTF/OTF font into a 16x16 Uxn/Varvara .uf2 proportional bitmap font.

Standard .uf2 layout:
  - 256 bytes: per-glyph advance width in pixels (0 = unused)
  - 256 * 32 bytes: glyph data, four 8x8 1bpp tiles per glyph (TL, TR, BL, BR),
    one byte per row, bit 7 = leftmost pixel

Usage: ttf-to-uf2-16x16.py <font.ttf> <out.uf2> [pixel-height]
"""
import sys
from PIL import Image, ImageDraw, ImageFont


def ttf_to_uf2(ttf_path: str, out_path: str, pixel_height: int = 15) -> None:
    font = ImageFont.truetype(ttf_path, pixel_height)
    ascent, descent = font.getmetrics()
    y_offset = max(0, (16 - (ascent + descent)) // 2)

    widths = bytearray(256)
    glyph_data = bytearray(256 * 32)

    for code in range(32, 127):
        ch = chr(code)
        canvas = Image.new("1", (16, 16), 0)
        draw = ImageDraw.Draw(canvas)
        bbox = font.getbbox(ch)

        if bbox:
            adv = int(round(font.getlength(ch)))
            widths[code] = max(1, min(16, adv))
            # Draw at the pen origin so glyphs line up across cells exactly as
            # they do in a plain string render (no re-centering of fragments).
            draw.text((0, y_offset), ch, font=font, fill=1)
        else:
            widths[code] = 4

        base = code * 32
        # Pack 16x16 pixels into 4 x 8x8 1-bit tiles (TL, TR, BL, BR)
        for t_idx, (tx, ty) in enumerate(((0, 0), (8, 0), (0, 8), (8, 8))):
            for row in range(8):
                byte_val = 0
                for col in range(8):
                    if canvas.getpixel((tx + col, ty + row)):
                        byte_val |= 1 << (7 - col)
                glyph_data[base + t_idx * 8 + row] = byte_val

    widths[32] = 4  # space

    with open(out_path, "wb") as f:
        f.write(widths)
        f.write(glyph_data)

    print(f"Wrote {out_path} ({len(widths) + len(glyph_data)} bytes, pixel_height={pixel_height})")
    if out_path.endswith(".uf2"):
        tal_path = out_path[:-4] + ".tal"
        data = bytes(widths) + bytes(glyph_data)
        lines = [f"( {src.rsplit('/', 1)[-1]} 16x16 uf2 - do not edit; regenerate with scripts/ttf-to-uf2-16x16.py )", ""]
        for i in range(0, len(data), 16):
            lines.append(" " + " ".join(f"{b:02x}" for b in data[i:i+16]))
        open(tal_path, "w").write("\n".join(lines) + "\n")
        print(f"Wrote {tal_path} ({len(data)} bytes as hex)")


def preview(uf2_path: str, chars: str) -> None:
    data = open(uf2_path, "rb").read()
    widths, glyphs = data[:256], data[256:]
    for ch in chars:
        code = ord(ch)
        if not 32 <= code < 127:
            print(f"  {ch!r}: out of range")
            continue
        print(f"  {ch!r} width={widths[code]}")
        base = code * 32
        rows = []
        for row in range(16):
            lo = glyphs[base + (0 if row < 8 else 16) * 8 + row % 8]
            hi = glyphs[base + (8 if row < 8 else 24) * 8 + row % 8]
            rows.append("".join("#" if hi & (1 << (7 - c)) else "." for c in range(8)) +
                        "".join("#" if lo & (1 << (7 - c)) else "." for c in range(8)))
        print("\n".join("    " + r for r in rows))


if __name__ == "__main__":
    argv = sys.argv[1:]
    chars = ""
    if "--preview" in argv:
        p = argv.index("--preview")
        chars = argv[p + 1] if p + 1 < len(argv) else ""
        argv = argv[:p]
    src = argv[0] if argv else "ceva.ttf"
    dst = argv[1] if len(argv) > 1 else "ceva.uf2"
    size = int(argv[2]) if len(argv) > 2 else 15
    ttf_to_uf2(src, dst, size)
    if chars:
        preview(dst, chars)
