#!/usr/bin/env python3
# SPDX-License-Identifier: EUPL-1.2
"""Convert a UFX font (.uf1/.uf2/.uf3) into a fixed-cell 1bpp glyph atlas
for lib/ui.tal, and optionally rewrite the UFX file into the wiki's
column-major tile order (wiki.xxiivv.com/site/ufx_format.html).

This is the reproducible path for fonts whose source TTF is not vendored
(e.g. c-base Ceva): the .uf2 pixel data is the ground truth.

Atlas layout (see scripts/ttf-to-atlas.py): half-major, i.e. the left
8px column block top-to-bottom, then the next block — which is exactly
the UFX column-major tile order, so glyph bytes transfer as-is. Glyphs
are taken from slots 0x20-0x7e; one solid cell tile is appended.

Usage: ufx-to-atlas.py <font.ufN> <out.tal> <W>x<H> [--order ORDER]
                       [--rewrite-ufx]

  --order  tile order of the input UFX: vertical (wiki spec, default) or
           horizontal (TL,TR,BL,BR, as produced by the retired
           ttf-to-uf2-16x16.py)
  --rewrite-ufx  rewrite the input file in column-major order in place
"""
import argparse
from pathlib import Path

FIRST_CODE = 0x20
LAST_CODE = 0x7E

# cell -> expected UFX file size and per-glyph data bytes
UFX_SIZES = {
    (8, 8): (0x0900, 8),
    (8, 16): (0x1100, 16),
    (16, 16): (0x2100, 32),
    (16, 24): (0x3100, 48),
}


def to_columns(glyph: bytes, cols: int, rows_per_tile: int, order: str) -> list[int]:
    """Return the glyph's bytes as column-major blocks (left column
    top-to-bottom, then next column). Input is `cols` x `rows_per_tile`
    tiles of 8 bytes each."""
    tiles = [glyph[t * 8 : (t + 1) * 8] for t in range(cols * rows_per_tile)]
    out = []
    for col in range(cols):
        for t in range(rows_per_tile):
            idx = col * rows_per_tile + t if order == "vertical" else t * cols + col
            out.extend(tiles[idx])
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("dst")
    ap.add_argument("cells")
    ap.add_argument("--order", default="vertical", choices=("vertical", "horizontal"))
    ap.add_argument("--rewrite-ufx", action="store_true")
    args = ap.parse_args()

    w_s, _, h_s = args.cells.partition("x")
    cell_w, cell_h = int(w_s), int(h_s)
    if (cell_w, cell_h) not in UFX_SIZES:
        raise SystemExit(f"unsupported cell {args.cells}; expected one of {sorted(UFX_SIZES)}")
    expected_size, per_glyph = UFX_SIZES[(cell_w, cell_h)]

    src, dst = Path(args.src), Path(args.dst)
    data = src.read_bytes()
    if len(data) != expected_size:
        raise SystemExit(f"{src}: expected {expected_size:#x} bytes, got {len(data):#x}")
    widths, glyphs = data[:256], data[256:]

    count = LAST_CODE - FIRST_CODE + 1
    stride = cell_w // 8
    cols = stride
    rows_per_tile = cell_h // 8
    atlas = bytearray(count * cell_h * stride) + bytes([0xFF]) * (cell_h * stride)
    for i, code in enumerate(range(FIRST_CODE, LAST_CODE + 1)):
        glyph = glyphs[code * per_glyph : (code + 1) * per_glyph]
        atlas[i * per_glyph : (i + 1) * per_glyph] = bytes(
            to_columns(glyph, cols, rows_per_tile, args.order)
        )

    # Volvelle Nordic set (docs/hig.md 4.1; keep in sync with
    # ttf-to-atlas.py): carried at the raw Latin-1 codes in the UFX file,
    # re-packed after the solid tile as slot table + glyph block.
    nordic_codes = {"Ä": 0xC4, "Å": 0xC5, "Æ": 0xC6, "É": 0xC9, "Ö": 0xD6, "Ø": 0xD8,
                    "Ü": 0xDC, "ß": 0xDF, "ä": 0xE4, "å": 0xE5, "æ": 0xE6, "é": 0xE9,
                    "ö": 0xF6, "ø": 0xF8, "ü": 0xFC}
    nordic_order = "ÄÅÆÉÖØÜßäåæéöøü"
    slot_table = bytearray(96)
    nordic_block = bytearray()
    for slot, ch in enumerate(nordic_order, start=1):
        code = nordic_codes[ch]
        glyph = glyphs[code * per_glyph : (code + 1) * per_glyph]
        if any(glyph):
            slot_table[code - 0xA0] = slot
            nordic_block += bytes(to_columns(glyph, cols, rows_per_tile, args.order))
    atlas += slot_table + nordic_block

    comment = f"{src.stem} {cell_w}x{cell_h} 1bpp glyph atlas (repacked from {src.name}, {args.order} tile order; source TTF not vendored)"
    lines = ["( SPDX-License-Identifier: EUPL-1.2 )",
             f"( {comment} - do not edit; regenerate with scripts/ufx-to-atlas.py )", ""]
    for i in range(0, len(atlas), 16):
        lines.append(" " + " ".join(f"{b:02x}" for b in atlas[i : i + 16]))
    dst.write_text("\n".join(lines) + "\n")
    print(f"Wrote {dst} ({len(atlas)} bytes as hex)")

    if args.rewrite_ufx:
        rewritten = bytearray(widths)
        for code in range(0x20, 0x7F):
            glyph = glyphs[code * per_glyph : (code + 1) * per_glyph]
            rewritten += bytes(to_columns(glyph, cols, rows_per_tile, args.order))
        src.write_bytes(bytes(rewritten))
        print(f"Rewrote {src} in column-major tile order ({len(rewritten)} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
