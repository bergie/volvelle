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
Canonical UFX companion cuts (host compositing; widths never clip):
  16x16  em 12   (.uf2)
  24x24  em 18   (.uf3)

Usage: ttf-to-atlas.py <font.ttf> <out.tal> <W>x<H> [em] [--mode mono|aa|ss]
                              [--ss N] [--threshold T] [--pen-origin]
                              [--ufx-dir DIR]

Modes:
  mono  FreeType hinted 1bpp rendering (draw onto a mode-"1" canvas).
        Deterministic, no threshold tuning; crisp grid-fitted stems.
  aa    Legacy: anti-aliased grayscale render at the target em, binarized
        at --threshold. Ragged at small ems (kept for byte-exact
        regeneration of the pre-v2 atlases).
  ss    Supersample: render at --ss x the cell size, box-filter down to
        the cell, binarize at --threshold.

For every atlas this also writes a sibling UFX font (ufx_format.html)
for canonical cell shapes:
  - 256-byte per-glyph advance width table (proportional, from the TTF)
  - pixel data as 8x8 1bpp icn tiles in column-major order (wiki: tiles
    go down each column before moving right, so narrow glyphs skip the
    right-hand draw calls). The .tal atlas half-major layout is already
    column-major, so glyph bytes transfer as-is.
Cell -> file shape (UFX sizes are closed: the extension implies the
geometry, and tools like Turye reject any other file size):
  8x8   -> .uf1 (256x8 data, 0x0900)
  16x16 -> .uf2 (256x32 data, 0x2100)
  24x24 -> .uf3 (256x72 data, 0x4900)
Other canonical cells (8x16, 16x24) have NO UFX shape; they ship as
.tal atlases only.
"""
import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

FIRST_CODE = 0x20
LAST_CODE = 0x7E


# (extension, bytes per glyph): bytes/glyph = (cell_w // 8) * cell_h, i.e.
# the atlas glyph block itself, which is already column-major tile data.
# Only canonical UFX shapes are emitted; 8x16 and 16x24 have none.
UFX_SHAPES = {
    (8, 8): (".uf1", 8),
    (16, 16): (".uf2", 32),
    (24, 24): (".uf3", 72),
}


# Volvelle Nordic set (docs/hig.md 4.1): letters needed for Danish,
# Norwegian, Swedish, Finnish and German, stored at their Latin-1 codes.
# The atlas carries them after the solid tile: a 96-byte slot table for
# codes 0xa0-0xff (1-based index into the Nordic glyph block, 0 = host
# draws '?'), then the glyphs in NORDIC_ORDER. The UFX companions carry
# the same letters directly at their raw codes.
NORDIC_CODES = {"Ä": 0xC4, "Å": 0xC5, "Æ": 0xC6, "É": 0xC9, "Ö": 0xD6, "Ø": 0xD8,
                "Ü": 0xDC, "ß": 0xDF, "ä": 0xE4, "å": 0xE5, "æ": 0xE6, "é": 0xE9,
                "ö": 0xF6, "ø": 0xF8, "ü": 0xFC}
NORDIC_ORDER = "ÄÅÆÉÖØÜßäåæéöøü"


def ufx_bytes(atlas: bytes, nordic: dict[int, bytes], cell_w: int, cell_h: int, font: "ImageFont.FreeTypeFont") -> bytes:
    """Wrap the atlas glyph data into a UFX font: 256-byte advance width
    table (proportional, from the TTF at the atlas em), then 256 glyph
    slots of column-major tile data (slots outside 0x20-0x7e and the
    Nordic set stay zero). The solid cell tile and the atlas slot table
    appended after the dense range are dropped: they are .tal drawing
    aids, not glyphs."""
    ext, per_glyph = UFX_SHAPES[(cell_w, cell_h)]
    widths = bytearray(256)
    for code in range(FIRST_CODE, LAST_CODE + 1):
        adv = int(round(font.getlength(chr(code))))
        widths[code] = max(1, min(cell_w, adv))
    for ch, code in NORDIC_CODES.items():
        if code not in nordic:
            continue  # face stays ASCII-only: no width, no tile
        adv = int(round(font.getlength(ch)))
        widths[code] = max(1, min(cell_w, adv))
    glyphs = bytearray(256 * per_glyph)
    count = LAST_CODE - FIRST_CODE + 1
    glyph_bytes = cell_w // 8 * cell_h
    glyphs[FIRST_CODE * per_glyph : FIRST_CODE * per_glyph + count * glyph_bytes] = atlas[: count * glyph_bytes]
    for code, tile in nordic.items():
        glyphs[code * per_glyph : (code + 1) * per_glyph] = tile
    return bytes(widths) + bytes(glyphs), ext

def emit_tal(data: bytes, out_path: Path, comment: str) -> None:
    """Emit raw bytes as a .tal hex-data include (for assemblers like
    drifblim that cannot include binary files via ~)."""
    lines = ["( SPDX-License-Identifier: EUPL-1.2 )",
             f"( {comment} - do not edit; regenerate with scripts/ttf-to-atlas.py )", ""]
    for i in range(0, len(data), 16):
        lines.append(" " + " ".join(f"{b:02x}" for b in data[i:i + 16]))
    out_path.write_text("\n".join(lines) + "\n")
    print(f"Wrote {out_path} ({len(data)} bytes as hex)")


def slim_stems(gray: "Image.Image", threshold: int, target: int = 1, min_run: int = 4) -> "Image.Image":
    """Normalize vertical stem weight: adjacent columns sharing a common
    ink run of >= min_run rows form a stem strip; strips wider than
    `target` keep the highest-coverage `target`-column window and lose
    their other columns - but only in rows where the dropped pixel's
    horizontal run stays inside the strip, so crossbars, serifs and
    curves survive. Atkinson Hyperlegible's stems (~8.5% of em) sit on
    the 1px/2px binarization boundary at uf2 sizes, so supersampled
    renders phase-split into mixed weights; this snaps them to the
    corpus-standard single-pixel stem."""
    cell_w, cell_h = gray.size
    g = gray.load()
    ink = [[g[c, r] >= threshold for c in range(cell_w)] for r in range(cell_h)]

    def hrun(c: int, r: int) -> tuple[int, int] | None:
        if not ink[r][c]:
            return None
        left = c
        while left > 0 and ink[r][left - 1]:
            left -= 1
        right = c
        while right < cell_w - 1 and ink[r][right + 1]:
            right += 1
        return left, right

    c = 0
    while c < cell_w - 1:
        grp = [c]
        while grp[-1] + 1 < cell_w:
            nxt = grp[-1] + 1
            run = best = 0
            for r in range(cell_h):
                if all(ink[r][x] for x in [*grp, nxt]):
                    run += 1
                    best = max(best, run)
                else:
                    run = 0
            if best >= min_run:
                grp.append(nxt)
            else:
                break
        if len(grp) > target:
            best_win, best_cov = None, -1
            for i in range(len(grp) - target + 1):
                win = grp[i : i + target]
                cov = sum(g[x, r] for x in win for r in range(cell_h) if ink[r][x])
                if cov > best_cov:
                    best_cov, best_win = cov, win
            for x in grp:
                if x in best_win:
                    continue
                for r in range(cell_h):
                    if not ink[r][x]:
                        continue
                    run = hrun(x, r)
                    # drop only if this pixel's horizontal run stays inside
                    # the strip (one column of grace absorbs hinting smears
                    # at junctions); crossbars and serifs reach past it and
                    # survive
                    if run and run[0] >= grp[0] - 1 and run[1] <= grp[-1] + 1:
                        ink[r][x] = False
            c = grp[-1] + 1
        else:
            c += 1
    out = Image.new("L", gray.size, 0)
    po = out.load()
    for r in range(cell_h):
        for c in range(cell_w):
            if ink[r][c]:
                po[c, r] = 255
    return out


def ttf_to_atlas(
    ttf_path: str,
    cell_w: int,
    cell_h: int,
    em: int,
    threshold: int = 128,
    mode: str = "mono",
    ss: int = 8,
    pen_origin: bool = False,
    baseline: int | None = None,
    slim: int | None = None,
    nordic_set: bool = True,
) -> bytes:
    if cell_w % 8 != 0 or cell_w < 8 or cell_w > 24:
        raise SystemExit("cell width must be 8, 16 or 24")
    if mode not in ("mono", "aa", "ss"):
        raise SystemExit("mode must be mono, aa or ss")
    if mode == "mono":
        threshold = 1  # mode-"1" canvases yield 0/1 pixels
    font = ImageFont.truetype(ttf_path, em)
    ascent, descent = font.getmetrics()
    total = ascent + descent
    # --baseline pins the baseline row (0 = top) instead of drawing from
    # the cell top, letting a larger em use the full cell (ink that falls
    # outside clips, corpus-style; check the rendered result).
    y_off = 0 if baseline is None else baseline - ascent
    if baseline is None and total > cell_h:
        raise SystemExit(f"line height {total} exceeds {cell_h} rows; lower em or use --baseline")
    big = ImageFont.truetype(ttf_path, em * ss) if mode == "ss" else None
    stride = cell_w // 8
    count = LAST_CODE - FIRST_CODE + 1
    atlas = bytearray(count * cell_h * stride) + bytes([0xff]) * (cell_h * stride)

    def render_glyph(code: int) -> bytes:
        """Render one glyph into packed half-major atlas bytes."""
        canvas = Image.new("L" if mode != "mono" else "1", (cell_w, cell_h), 0)
        if code != 0x20:
            # --pen-origin: draw at the pen origin so glyph ink sits at its
            # natural bearing and the width byte matches the advance — the
            # correct mode for proportional UFX companions. Default: center
            # the glyph in the cell (natural advance is narrower than the
            # fixed cell pitch at every scale step). mono/ss use a floored
            # slack so every glyph gets the same rounding rule; mixed
            # round-half-up/down centering made stems wobble per glyph.
            # aa keeps the legacy round() for byte-exact regeneration of
            # pre-v2 atlases.
            adv = font.getlength(chr(code))
            if pen_origin:
                x_off = 0
            elif mode == "aa":
                x_off = max(0, (cell_w - round(adv)) // 2)
            else:
                x_off = max(0, int((cell_w - adv) // 2))
            if mode == "ss":
                hi = Image.new("L", (cell_w * ss, cell_h * ss), 0)
                ImageDraw.Draw(hi).text((x_off * ss, y_off * ss), chr(code), font=big, fill=255)
                canvas = hi.resize((cell_w, cell_h), Image.BOX)
                if slim is not None:
                    canvas = slim_stems(canvas, threshold, target=slim)
            else:
                ImageDraw.Draw(canvas).text(
                    (x_off, y_off), chr(code), font=font, fill=1 if mode == "mono" else 255
                )
                if slim is not None:
                    if mode != "mono":
                        raise SystemExit("--slim-stems supports mono and ss modes")
                    canvas = slim_stems(canvas.convert("L"), threshold, target=slim)
        px = canvas.load()
        out = bytearray(cell_h * stride)
        if stride == 1:
            # one byte column: rows top to bottom, which is exactly the
            # Varvara sprite column layout (auto-y batches read straight)
            for row in range(cell_h):
                byte = 0
                for col in range(8):
                    if px[col, row] >= threshold:
                        byte |= 1 << (7 - col)
                out[row] = byte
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
                    out[half * cell_h + row] = byte
        return bytes(out)

    for code in range(FIRST_CODE, LAST_CODE + 1):
        atlas[(code - FIRST_CODE) * cell_h * stride : (code - FIRST_CODE + 1) * cell_h * stride] = render_glyph(code)

    # Nordic section: slot table for codes 0xa0-0xff + glyph block
    nordic_tiles: dict[int, bytes] = {}
    if nordic_set:
        nordic_tiles = {code: render_glyph(code) for code in NORDIC_CODES.values()}
        slot_table = bytearray(96)
        nordic_block = bytearray()
        for slot, ch in enumerate(NORDIC_ORDER, start=1):
            slot_table[NORDIC_CODES[ch] - 0xA0] = slot
            nordic_block += nordic_tiles[NORDIC_CODES[ch]]
        atlas += slot_table + nordic_block
    return atlas, font, nordic_tiles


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
    ap = argparse.ArgumentParser(
        description="Convert a TTF/OTF into a fixed-cell 1bpp glyph atlas plus a sibling UFX font."
    )
    ap.add_argument("src")
    ap.add_argument("dst")
    ap.add_argument("cells")
    ap.add_argument("em", nargs="?", type=int, default=12)
    ap.add_argument("--mode", default="mono", choices=("mono", "aa", "ss"))
    ap.add_argument("--ss", type=int, default=8)
    ap.add_argument("--threshold", type=int, default=128)
    ap.add_argument(
        "--pen-origin",
        action="store_true",
        help="draw glyphs at the pen origin (proportional UFX companions)",
    )
    ap.add_argument(
        "--baseline",
        type=int,
        default=None,
        help="pin the baseline to this cell row (0 = top); enables cuts "
        "whose ascent+descent exceed the cell (ink outside the cell clips)",
    )
    ap.add_argument(
        "--no-nordic",
        action="store_true",
        help="omit the Volvelle Nordic set (for faces that stay ASCII-only, e.g. Ceva)",
    )
    ap.add_argument(
        "--slim-stems",
        type=int,
        default=None,
        metavar="TARGET",
        help="mono/ss modes only: normalize vertical stems wider than TARGET px "
        "down to TARGET px (keeps crossbars/serifs); 1 = light uf2 cut",
    )
    ap.add_argument(
        "--ufx-dir",
        default=None,
        help="directory for the sibling .ufX binary (default: next to the atlas)",
    )
    args = ap.parse_args()
    em = args.em
    threshold = args.threshold
    w_s, _, h_s = args.cells.partition("x")
    cell_w, cell_h = int(w_s), int(h_s)
    src, dst = args.src, args.dst
    if args.slim_stems is not None and args.mode not in ("ss", "mono"):
        raise SystemExit("--slim-stems requires --mode ss or mono")
    atlas, font, nordic = ttf_to_atlas(src, cell_w, cell_h, em, threshold, mode=args.mode, ss=args.ss, pen_origin=args.pen_origin, baseline=args.baseline, slim=args.slim_stems, nordic_set=not args.no_nordic)
    out = Path(dst)
    comment = (
        f"{Path(src).stem} {cell_w}x{cell_h} 1bpp glyph atlas "
        f"(em={em}, mode={args.mode}"
        + (f", threshold={threshold}" if args.mode != "mono" else "")
        + (f", baseline={args.baseline}" if args.baseline is not None else "")
        + (f", slim-stems={args.slim_stems}" if args.slim_stems is not None else "")
        + ")"
    )
    emit_tal(atlas, out, comment)
    # sibling UFX font next to the atlas, size stripped from the stem;
    # skipped entirely for cells with no canonical UFX shape
    ufx_shape = UFX_SHAPES.get((cell_w, cell_h))
    if ufx_shape:
        stem = out.stem.removesuffix(f"-{cell_w}x{cell_h}")
        ext, _per_glyph = ufx_shape
        ufx, ext = ufx_bytes(atlas, nordic, cell_w, cell_h, font)
        ufx_dir = Path(args.ufx_dir) if args.ufx_dir else out.parent
        ufx_path = ufx_dir / (stem + ext)
        ufx_path.write_bytes(ufx)
        print(f"Wrote {ufx_path} ({len(ufx)} bytes, {cell_w}x{cell_h} {ext.strip('.')})")
