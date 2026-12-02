#!/usr/bin/env python3
# SPDX-License-Identifier: EUPL-1.2
"""Hand-tuned 16x16 Atkinson Hyperlegible cut (the uf2 companions).

Source of truth for the canonical 16x16 UFX companions (docs/fonts.md):
the letterforms are the hand-tuned 8x8 Compact cut (scripts/atkinson-8x8.py,
the single design source for the Compact step) resolved onto the 16x16 grid:
every glyph is doubled from the 8x8 art with vertical stems slimmed back to
the corpus-standard single pixel (docs/fonts.md: "1 px stems in 16x16"), so
the uf2 pair shares one design language with uf1 and the 8x8 ROM atlases.
Cell economy doubles the Compact step exactly: cap 14 (rows 0-13), x-height
10 (rows 4-13), baseline row 13, descenders rows 14-15. This script
regenerates both companions:

  fonts/atkinson.uf2       proportional face (widths = advance incl. bearings)
  fonts/atkinson-mono.uf2  fixed-pitch face (width 16, ink centered)

The generated glyph art is emitted below as reviewable ASCII (GLYPHS) and
committed with the script; edits to individual letterforms happen there.
Usage: atkinson-16x16.py [--preview] (writes fonts/ unless --preview)
"""
import argparse
import importlib.util
from pathlib import Path

FIRST_CODE = 0x20
LAST_CODE = 0x7E
CELL_W, CELL_H = 16, 16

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


def double_rows(rows: list[str]) -> list[str]:
    """Double a glyph vertically: 8 rows -> 16."""
    out = []
    for r in rows:
        out.append(r)
        out.append(r)
    return out


def double_cols(rows: list[str]) -> list[str]:
    """Double a glyph horizontally: 8 cols -> 16."""
    out = []
    for r in rows:
        out.append("".join(c * 2 for c in r))
    return out


def slim_stems(rows: list[str]) -> list[str]:
    """Slim doubled 2px vertical stems back to 1px, keeping the side closer
    to the glyph's ink center (left pairs keep their left column, right
    pairs their right), so bowls stay symmetric. A paired pixel survives
    (is not dropped) when it carries structure:

    - its horizontal run extends past the pair (crossbars, serifs, arch
      tops and curve junctions that reach past the stem), or
    - it continues a diagonal step from the row above or below (rounded
      corners must stay connected to the neighboring bar end).

    Everything else is stem interior and drops to the corpus-standard
    single-pixel stem."""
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

    ink_lo, ink_hi = cols[0], cols[-1]
    for c in range(CELL_W // 2):
        left, right = 2 * c, 2 * c + 1
        if ink_lo == left and ink_hi == right:
            # the pair is the glyph's entire ink (plain stems like I/l/i/j):
            # keep the pen-origin left column, not the outer one, so the
            # resolved glyph keeps its left bearing
            drop, keep = right, left
        else:
            drop = right if right <= center else left
            keep = right if drop == left else left
        # which side the diagonal continuation comes from: dropping the
        # right column means corners step down-left, and vice versa
        diag = drop + (1 if drop > keep else -1)
        y = 0
        while y < CELL_H:
            if grid[y][left] == "#" and grid[y][right] == "#":
                run_start = y
                while y < CELL_H and grid[y][left] == "#" and grid[y][right] == "#":
                    y += 1
                if y - run_start >= 4:  # a stem, not a crossbar
                    for yy in range(run_start, y):
                        lo, hi = hrun(yy, drop)
                        if lo < left or hi > right:
                            continue  # bar/junction: run extends past the pair
                        stepped = False
                        for ny in (yy - 1, yy + 1):
                            if 0 <= ny < CELL_H and 0 <= diag < CELL_W and grid[ny][diag] == "#":
                                stepped = True
                                break
                        if not stepped:
                            grid[yy][drop] = "."
            else:
                y += 1
    return ["".join(r) for r in grid]


# Hand corrections over the mechanical doubling, decided on the rendered
# previews: keys are glyph names, values replace specific rows.
OVERRIDES: dict[str, dict[int, str]] = {}


def build_art() -> dict[str, list[str]]:
    g8, _ = load_8x8()
    art: dict[str, list[str]] = {}
    for ch, rows in g8.items():
        if ch == " ":
            continue
        art[ch] = double_rows(double_cols(rows))
    for ch in list(art):
        art[ch] = slim_stems(art[ch])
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


def tile_rows(rows: list[str], x_off: int) -> list[int]:
    """Glyph art shifted right by x_off, packed as 16 icn row bytes."""
    out = []
    for r in rows:
        b = 0
        for c in range(CELL_W):
            if 0 <= c - x_off < CELL_W and r[c - x_off] == "#":
                b |= 1 << (7 - (c % 8)) if (c - x_off) < 8 else 0
        out.append(b)
    return out


def glyph_bytes(rows: list[str], x_off: int) -> bytes:
    """32 bytes: half-major layout (left 8-col block rows 0-15, then right
    block) — identical to the uf2 column-major tile order (LT, LB, RT, RB)."""
    out = bytearray(32)
    grid = [["#"] * CELL_W for _ in range(CELL_H)]
    for y in range(CELL_H):
        for x in range(CELL_W):
            src = x - x_off
            grid[y][x] = rows[y][src] if 0 <= src < CELL_W else "."
    for half in range(2):
        for row in range(CELL_H):
            byte = 0
            for col in range(8):
                if grid[row][half * 8 + col] == "#":
                    byte |= 1 << (7 - col)
            out[half * CELL_H + row] = byte
    return bytes(out)


def build_uf2(adv: dict[str, int], art: dict[str, list[str]], mono: bool = False) -> bytes:
    """256-byte width table + 256 glyph tiles, raw-code indexed (ASCII plus
    the Nordic set at their Latin-1 codes)."""
    w_table = bytearray(256)
    tiles = bytearray(256 * 32)
    for code in range(FIRST_CODE, LAST_CODE + 1):
        ch = chr(code)
        w_table[code] = adv[ch]
        if ch == " ":
            continue
        rows = art_rows(art, ch)
        ink = ink_width(rows)
        off = (CELL_W - ink) // 2 if mono else 0
        tiles[code * 32 : (code + 1) * 32] = glyph_bytes(rows, off)
    for ch, code in NORDIC_CODES.items():
        w_table[code] = adv[ch]
        rows = art_rows(art, ch)
        ink = ink_width(rows)
        off = (CELL_W - ink) // 2 if mono else 0
        tiles[code * 32 : (code + 1) * 32] = glyph_bytes(rows, off)
    return bytes(w_table) + bytes(tiles)


def composite(uf2: bytes, text: str) -> list[str]:
    w_table, tiles = uf2[:256], uf2[256:]
    grid = [[" "] * 800 for _ in range(CELL_H)]
    x = 0
    for ch in text:
        t = tiles[ord(ch) * 32 : (ord(ch) + 1) * 32]
        for half in range(2):
            for row in range(CELL_H):
                b = t[half * 16 + row]
                for col in range(8):
                    if b & (1 << (7 - col)):
                        grid[row][x + half * 8 + col] = "#"
        x += w_table[ord(ch)]
    return ["".join(row[: x + 2]).rstrip() for row in grid]


def emit_art(art: dict[str, list[str]], path: Path) -> None:
    """Write the resolved glyph art into this script's OVERRIDES-free GLYPHS
    review block (printed to stdout for the commit)."""
    lines = []
    for ch in sorted(art):
        lines.append(f"# {ch}")
        lines.extend(art[ch])
    path.write_text("\n".join(lines) + "\n")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", action="store_true", help="render sample composites, write nothing")
    args = ap.parse_args()

    g8, adv8 = load_8x8()
    art = build_art()

    adv16 = {ch: adv * 2 for ch, adv in adv8.items()}
    prop = build_uf2(adv16, art)
    mono = build_uf2({ch: 16 for ch in adv16}, art, mono=True)

    samples = ["Hamburgefonstiv", "Lille ø ærger mig!", "Volvelle reads 0123",
               "abcdefghijklmnopqrstuvwxyz", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "0123456789"]
    for label, font in (("atkinson.uf2 (proportional)", prop), ("atkinson-mono.uf2 (fixed 16)", mono)):
        print(f"== {label} ==")
        for s in samples:
            for line in composite(font, s):
                print(line)
            print()
    if args.preview:
        return 0

    fonts = Path(__file__).resolve().parent.parent / "fonts"
    (fonts / "atkinson.uf2").write_bytes(prop)
    print(f"Wrote {fonts/'atkinson.uf2'} ({len(prop)} bytes, 16x16 uf2)")
    (fonts / "atkinson-mono.uf2").write_bytes(mono)
    print(f"Wrote {fonts/'atkinson-mono.uf2'} ({len(mono)} bytes, 16x16 uf2)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
