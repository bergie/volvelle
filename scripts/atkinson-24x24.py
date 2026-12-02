#!/usr/bin/env python3
# SPDX-License-Identifier: EUPL-1.2
"""Hand-tuned 24x24 Atkinson Hyperlegible cut (the uf3 companions).

Source of truth for the canonical 24x24 UFX companions (docs/fonts.md):
the letterforms are the hand-tuned 8x8 Compact cut (scripts/atkinson-8x8.py,
the single design source for the Compact step, shared with the uf1/uf2
companions and the 8x8 ROM atlases) resolved onto the 24x24 grid at triple
scale: every glyph is tripled from the 8x8 art with vertical stems slimmed
from 3px back to the corpus-standard 2 px (docs/fonts.md: "2 px stems in
24x24"), preserving crossbars, serifs and rounded corners. Cell economy
triples the Compact step exactly: cap 21 (rows 0-20), x-height 15 (rows
6-20), baseline row 20, descenders rows 21-23 — accented capitals carry
their compressed dots inside the cell (rows 0-2) instead of clipping, which
the em-24 TTF cut could not do. This script regenerates both companions:

  fonts/atkinson.uf3       proportional face (widths = advance incl. bearings)
  fonts/atkinson-mono.uf3  fixed-pitch face (width 24, ink centered)

Per-glyph hand corrections land in the OVERRIDES table below.
Usage: atkinson-24x24.py [--preview] (writes fonts/ unless --preview)
"""
import argparse
import importlib.util
from pathlib import Path

FIRST_CODE = 0x20
LAST_CODE = 0x7E
CELL_W, CELL_H = 24, 24
SCALE = 3          # 8x8 art -> 24x24 grid
STEM = 2           # corpus-standard stem width at this size
MIN_RUN = 3        # rows of full-width ink that make a stem; shorter runs
                   # (single 8x8 rows) slim too — bars survive via the
                   # horizontal-run check, isolated sides slim to 2px

# Volvelle Nordic set (docs/hig.md 4.1), shared with the 8x8 cut.
NORDIC_CODES = {"Ä": 0xC4, "Å": 0xC5, "Æ": 0xC6, "É": 0xC9, "Ö": 0xD6, "Ø": 0xD8,
                "Ü": 0xDC, "ß": 0xDF, "ä": 0xE4, "å": 0xE5, "æ": 0xE6, "é": 0xE9,
                "ö": 0xF6, "ø": 0xF8, "ü": 0xFC}
NORDIC_ORDER = "ÄÅÆÉÖØÜßäåæéöøü"


def load_8x8():
    """Import the hand-tuned 8x8 cut (glyph art + advances)."""
    path = Path(__file__).resolve().parent / "atkinson-8x8.py"
    spec = importlib.util.spec_from_file_location("volvelle_atkinson_8x8", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.G, mod.ADV


def scale_rows(rows: list[str]) -> list[str]:
    """Scale a glyph vertically: 8 rows -> 24."""
    out = []
    for r in rows:
        out.extend([r] * SCALE)
    return out


def scale_cols(rows: list[str]) -> list[str]:
    """Scale a glyph horizontally: 8 cols -> 24."""
    return ["".join(c * SCALE for c in r) for r in rows]


def slim_stems(rows: list[str]) -> list[str]:
    """Slim tripled 3px vertical stems back to STEM px, keeping the two
    columns on the outer side of the glyph's ink center (left triples keep
    their left two columns, right triples their right two), so bowls stay
    symmetric. A column of a triple survives when it carries structure:

    - its horizontal run extends past the triple (crossbars, serifs, arch
      tops and curve junctions that reach past the stem), or
    - it continues a diagonal step from the row above or below (rounded
      corners stay connected to the neighboring bar end).

    Everything else is stem interior and drops to the 2px corpus stem."""
    grid = [list(r) for r in rows]
    cols = [x for x in range(CELL_W) if any(grid[y][x] == "#" for y in range(CELL_H))]
    if not cols:
        return rows
    center = (cols[0] + cols[-1]) / 2

    def hrun(y: int, x: int) -> tuple[int, int]:
        lo = hi = x
        while lo > 0 and grid[y][lo - 1] == "#":
            lo -= 1
        while hi < CELL_W - 1 and grid[y][hi + 1] == "#":
            hi += 1
        return lo, hi

    for c in range(CELL_W // SCALE):
        triple = [SCALE * c + i for i in range(SCALE)]
        if cols[0] == triple[0] and cols[-1] == triple[-1]:
            # the triple is the glyph's entire ink (plain stems like I/l/i/j):
            # keep the pen-origin left two columns, not the outer two
            keep, drop = triple[:STEM], triple[STEM:]
        elif triple[-1] <= center:
            keep, drop = triple[:STEM], triple[STEM:]      # left-outer two
        else:
            keep, drop = triple[SCALE - STEM :], triple[: SCALE - STEM]
        for d in drop:
            # diagonal continuation comes from the kept side's exterior
            diag = d + (1 if d > keep[-1] else -1)
            y = 0
            while y < CELL_H:
                if all(grid[y][x] == "#" for x in triple):
                    run_start = y
                    while y < CELL_H and all(grid[y][x] == "#" for x in triple):
                        y += 1
                    if y - run_start >= MIN_RUN:  # a stem, not a bar
                        for yy in range(run_start, y):
                            lo, hi = hrun(yy, d)
                            if lo < triple[0] or hi > triple[-1]:
                                continue  # bar/junction: run extends past
                            stepped = False
                            for ny in (yy - 1, yy + 1):
                                if 0 <= ny < CELL_H and 0 <= diag < CELL_W and grid[ny][diag] == "#":
                                    stepped = True
                                    break
                            if not stepped:
                                grid[yy][d] = "."
                else:
                    y += 1
    return ["".join(r) for r in grid]


# Hand corrections over the mechanical tripling, decided on the rendered
# previews: keys are glyph names, values replace specific rows.
OVERRIDES: dict[str, dict[int, str]] = {}


def build_art() -> dict[str, list[str]]:
    g8, _ = load_8x8()
    art: dict[str, list[str]] = {}
    for ch, rows in g8.items():
        if ch == " ":
            continue
        art[ch] = slim_stems(scale_rows(scale_cols(rows)))
    for ch, fixes in OVERRIDES.items():
        for row, value in fixes.items():
            assert len(value) == CELL_W, (ch, row)
            art[ch][row] = value
    return art


def art_rows(art: dict[str, list[str]], ch: str) -> list[str]:
    rows = art[ch]
    assert len(rows) == CELL_H and all(len(r) == CELL_W for r in rows), ch
    return rows


def ink_width(rows: list[str]) -> int:
    cols = [x for r in rows for x in range(CELL_W) if r[x] == "#"]
    return (max(cols) - min(cols) + 1) if cols else 0


def glyph_bytes(rows: list[str], x_off: int) -> bytes:
    """72 bytes: three 8-col blocks of 24 rows (half-major layout) —
    identical to the uf3 column-major tile order for a 24x24 glyph."""
    out = bytearray(72)
    grid = [["."] * CELL_W for _ in range(CELL_H)]
    for y in range(CELL_H):
        for x in range(CELL_W):
            src = x - x_off
            grid[y][x] = rows[y][src] if 0 <= src < CELL_W else "."
    for blk in range(CELL_W // 8):
        for row in range(CELL_H):
            byte = 0
            for col in range(8):
                if grid[row][blk * 8 + col] == "#":
                    byte |= 1 << (7 - col)
            out[blk * CELL_H + row] = byte
    return bytes(out)


def build_uf3(adv: dict[str, int], art: dict[str, list[str]], mono: bool = False) -> bytes:
    """256-byte width table + 256 glyph tiles, raw-code indexed (ASCII plus
    the Nordic set at their Latin-1 codes)."""
    w_table = bytearray(256)
    tiles = bytearray(256 * 72)
    for code in range(FIRST_CODE, LAST_CODE + 1):
        ch = chr(code)
        w_table[code] = adv[ch]
        if ch == " ":
            continue
        rows = art_rows(art, ch)
        ink = ink_width(rows)
        off = (CELL_W - ink) // 2 if mono else 0
        tiles[code * 72 : (code + 1) * 72] = glyph_bytes(rows, off)
    for ch, code in NORDIC_CODES.items():
        w_table[code] = adv[ch]
        rows = art_rows(art, ch)
        ink = ink_width(rows)
        off = (CELL_W - ink) // 2 if mono else 0
        tiles[code * 72 : (code + 1) * 72] = glyph_bytes(rows, off)
    return bytes(w_table) + bytes(tiles)


def composite(uf3: bytes, text: str) -> list[str]:
    w_table, tiles = uf3[:256], uf3[256:]
    grid = [[" "] * 1200 for _ in range(CELL_H)]
    x = 0
    for ch in text:
        t = tiles[ord(ch) * 72 : (ord(ch) + 1) * 72]
        for blk in range(3):
            for row in range(CELL_H):
                b = t[blk * 24 + row]
                for col in range(8):
                    if b & (1 << (7 - col)):
                        grid[row][x + blk * 8 + col] = "#"
        x += w_table[ord(ch)]
    return ["".join(row[: x + 2]).rstrip() for row in grid]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", action="store_true", help="render sample composites, write nothing")
    args = ap.parse_args()

    _, adv8 = load_8x8()
    art = build_art()

    adv24 = {ch: adv * SCALE for ch, adv in adv8.items()}
    prop = build_uf3(adv24, art)
    mono = build_uf3({ch: 24 for ch in adv24}, art, mono=True)

    samples = ["Hamburgefonstiv", "Lille ø ærger mig!", "Volvelle reads 0123",
               "Één ÄÖÜ åß æxample", "abcdefghijklmnopqrstuvwxyz",
               "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "0123456789"]
    for label, font in (("atkinson.uf3 (proportional)", prop), ("atkinson-mono.uf3 (fixed 24)", mono)):
        print(f"== {label} ==")
        for s in samples:
            for line in composite(font, s):
                print(line)
            print()
    if args.preview:
        return 0

    fonts = Path(__file__).resolve().parent.parent / "fonts"
    (fonts / "atkinson.uf3").write_bytes(prop)
    print(f"Wrote {fonts/'atkinson.uf3'} ({len(prop)} bytes, 24x24 uf3)")
    (fonts / "atkinson-mono.uf3").write_bytes(mono)
    print(f"Wrote {fonts/'atkinson-mono.uf3'} ({len(mono)} bytes, 24x24 uf3)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
