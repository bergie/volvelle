#!/usr/bin/env python3
# SPDX-License-Identifier: EUPL-1.2
"""Hand corrections for the fixed-pitch 8x16 proportional atlas.

At em 12 the Atkinson Hyperlegible Next advances of the wide glyphs
exceed the 8px HIG cell (docs/hig.md 4.2), so the TTF cut clips them:
percent, ampersand, at, D, G, H, M, N, O, Q, U, W, m, w lose their
right side (m loses its middle stem, M/W lose their outer strokes).
This step patches those 14 glyphs with complete letterforms derived
from the Atkinson Hyperlegible Mono em-12 cut — the same family at the
same metrics, whose advances all fit the cell — keeping the Next
letterforms everywhere else.

Both 8x16 cuts also get FreeType mono-hinting repairs: at em 12 the
hinted render pokes a single pixel out of the left edge of every round
bowl at its widest row (O and G in both atlases; the lowercase o d g q
bowls only in the Next cut — the Mono cut's lowercase is clean). The
bump rows are pulled back onto the bowl curve so the bowls read smooth
and symmetric.

The art below is the reviewable source (docs/fonts.md: per-glyph hand
corrections land in an OVERRIDES table). OVERRIDES patches
fonts/atkinson-8x16.tal; MONO_OVERRIDES (the bowl subset shared by both
cuts) patches fonts/atkinson-mono-8x16.tal. Keys may be ASCII codes or
Nordic letters (addressed through the atlas slot table).

Usage: python3 scripts/atkinson-8x16-overrides.py
       [fonts/atkinson-8x16.tal] [fonts/atkinson-mono-8x16.tal]
Run after scripts/ttf-to-atlas.py regenerates the atlases. Idempotent.
"""
import sys
from pathlib import Path

# Volvelle Nordic set (docs/hig.md 4.1), canonical slot order — keep in
# sync with the generators (ttf-to-atlas.py / atkinson-8x8.py).
NORDIC_CODES = {"Ä": 0xC4, "Å": 0xC5, "Æ": 0xC6, "É": 0xC9, "Ö": 0xD6, "Ø": 0xD8,
                "Ü": 0xDC, "ß": 0xDF, "ä": 0xE4, "å": 0xE5, "æ": 0xE6, "é": 0xE9,
                "ö": 0xF6, "ø": 0xF8, "ü": 0xFC}
NORDIC_ORDER = "ÄÅÆÉÖØÜßäåæéöøü"


def record_index(ch: str) -> int:
    """Glyph record index (16-byte hex lines from the top) for an override
    key: ASCII codes map straight onto the glyph block; Nordic letters sit
    after the solid tile and the 96-byte slot table (6 records at this
    stride), in NORDIC_ORDER."""
    code = ord(ch)
    if 0x20 <= code <= 0x7E:
        return code - 0x20
    slot = NORDIC_ORDER.index(ch) + 1
    return 95 + 1 + 96 // 16 + (slot - 1)

OVERRIDES: dict[str, list[str]] = {
    "%": [
        "........",
        "........",
        "........",
        "........",
        ".##..#..",
        "#..#.#..",
        "#..##...",
        ".##.#...",
        "...####.",
        "..#.#.#.",
        "..#.#.#.",
        ".#..###.",
        "........",
        "........",
        "........",
        "........",
    ],
    "&": [
        "........",
        "........",
        "........",
        "........",
        "..###...",
        ".#..#...",
        "..#.#...",
        "..##....",
        ".#.#..#.",
        "#...##..",
        "#....#..",
        ".####.#.",
        "........",
        "........",
        "........",
        "........",
    ],
    "@": [
        "........",
        "........",
        "........",
        "........",
        "..####..",
        ".#....#.",
        "#..##.#.",
        "#.#.#.#.",
        "#.#.#.#.",
        "#.#.#.#.",
        "#..#.##.",
        ".#......",
        "..###...",
        "........",
        "........",
        "........",
    ],
    "D": [
        "........",
        "........",
        "........",
        "........",
        ".####...",
        ".#...#..",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        ".#...#..",
        ".####...",
        "........",
        "........",
        "........",
        "........",
    ],
    "G": [
        "........",
        "........",
        "........",
        "........",
        "..####..",
        ".#...##.",
        ".#......",
        ".#......",
        ".#..###.",
        ".#....#.",
        ".#....#.",
        "..#####.",
        "........",
        "........",
        "........",
        "........",
    ],
    "H": [
        "........",
        "........",
        "........",
        "........",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        ".######.",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        "........",
        "........",
        "........",
        "........",
    ],
    "M": [
        "........",
        "........",
        "........",
        "........",
        ".#...##.",
        ".#...##.",
        ".##..##.",
        ".##..##.",
        ".##.#.#.",
        ".#.##.#.",
        ".#.##.#.",
        ".#.#..#.",
        "........",
        "........",
        "........",
        "........",
    ],
    "N": [
        "........",
        "........",
        "........",
        "........",
        ".##...#.",
        ".##...#.",
        ".#.#..#.",
        ".#.#..#.",
        ".#..#.#.",
        ".#..#.#.",
        ".#...##.",
        ".#...##.",
        "........",
        "........",
        "........",
        "........",
    ],
    "O": [
        "........",
        "........",
        "........",
        "........",
        "..####..",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        "..####..",
        "........",
        "........",
        "........",
        "........",
    ],
    "Q": [
        "........",
        "........",
        "........",
        "........",
        "..####..",
        ".#...##.",
        ".#....#.",
        ".#....#.",
        "##.##.#.",
        ".#..#.#.",
        ".#...##.",
        "..######",
        "........",
        "........",
        "........",
        "........",
    ],
    "U": [
        "........",
        "........",
        "........",
        "........",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        ".#...#..",
        "..####..",
        "........",
        "........",
        "........",
        "........",
    ],
    "W": [
        "........",
        "........",
        "........",
        "........",
        "#..#..#.",
        "#..##.#.",
        ".#.##.#.",
        ".#.##.#.",
        ".##.#.#.",
        ".##.#.#.",
        ".##..#..",
        ".##..#..",
        "........",
        "........",
        "........",
        "........",
    ],
    "m": [
        "........",
        "........",
        "........",
        "........",
        "........",
        "........",
        ".######.",
        ".#.#..#.",
        ".#.#..#.",
        ".#.#..#.",
        ".#.#..#.",
        ".#.#..#.",
        "........",
        "........",
        "........",
        "........",
    ],
    "w": [
        "........",
        "........",
        "........",
        "........",
        "........",
        "........",
        "#..#..#.",
        ".#.##.#.",
        ".#.##.#.",
        ".##.##..",
        ".##..#..",
        "..#..#..",
        "........",
        "........",
        "........",
        "........",
    ],
    # FreeType mono-hinting repairs: the em-12 hinted render protrudes
    # one pixel from the left edge of the round bowls at their widest
    # rows (bytes c4/c2 in the TTF cut). Pulled back onto the curve;
    # art otherwise identical to the shipped hinted rasters.
    "o": [
        "........",
        "........",
        "........",
        "........",
        "........",
        "........",
        "..###...",
        ".#...#..",
        ".#...#..",
        ".#...#..",
        ".#...#..",
        "..###...",
        "........",
        "........",
        "........",
        "........",
    ],
    "d": [
        "........",
        "........",
        "........",
        "........",
        ".....#..",
        ".....#..",
        "..##.#..",
        ".#..##..",
        ".#...#..",
        ".#...#..",
        ".#...#..",
        "..####..",
        "........",
        "........",
        "........",
        "........",
    ],
    "g": [
        "........",
        "........",
        "........",
        "........",
        "........",
        "........",
        "..##.#..",
        ".#..##..",
        ".#...#..",
        ".#...#..",
        ".#..##..",
        ".###.#..",
        ".#...#..",
        "..###...",
        "........",
        "........",
    ],
    "q": [
        "........",
        "........",
        "........",
        "........",
        "........",
        "........",
        "..##.#..",
        ".#..##..",
        ".#...#..",
        ".#...#..",
        ".#...#..",
        "..####..",
        ".....#..",
        ".....##.",
        "........",
        "........",
    ],
    # round-curve walls that rendered 2px at the apex while the rest of
    # the wall is 1px (c/e lower bowl, S bottom bowl — mono cut is the
    # clean 1px reference at the same em)
    "c": [
        "........",
        "........",
        "........",
        "........",
        "........",
        "........",
        "...###..",
        "..#..##.",
        ".#......",
        ".#......",
        "..#..##.",
        "...###..",
        "........",
        "........",
        "........",
        "........",
    ],
    "e": [
        "........",
        "........",
        "........",
        "........",
        "........",
        "........",
        "...###..",
        "..#...#.",
        ".######.",
        ".#......",
        "..#..##.",
        "...###..",
        "........",
        "........",
        "........",
        "........",
    ],
    "S": [
        "........",
        "........",
        "........",
        "........",
        "..###...",
        ".#...#..",
        ".#......",
        ".###....",
        "....##..",
        ".....##.",
        ".#...#..",
        "..####..",
        "........",
        "........",
        "........",
        "........",
    ],
    # symmetric slashed zero: straight walls, slash descending top-left to
    # bottom-right per the em-24 cut (the hinted em-12 render zigzags the
    # slash and tapers the right wall)
    "0": [
        "........",
        "........",
        "........",
        "........",
        "..####..",
        ".#....#.",
        ".##...#.",
        ".#.#..#.",
        ".#..#.#.",
        ".#...##.",
        ".#....#.",
        "..####..",
        "........",
        "........",
        "........",
        "........",
    ],
    "ø": [
        "........",
        "........",
        "........",
        "........",
        "........",
        "........",
        "..###.#.",
        ".#...#..",
        ".#..#.#.",
        ".#.#..#.",
        ".##..#..",
        ".#####..",
        "........",
        "........",
        "........",
        "........",
    ],
    "Ø": [
        "........",
        "........",
        "........",
        "........",
        "..####..",
        ".#....#.",
        ".#...##.",
        ".#..#.#.",
        ".#.#..#.",
        ".##...#.",
        ".#....#.",
        ".#####..",
        "........",
        "........",
        "........",
        "........",
    ],
}

# The Mono cut shares the bowl-bump artifact (its hinted O/G render with
# the same c0/c2 rows) but not the wide-glyph clipping, so only the bowl
# glyphs are patched there — its own clean lowercase stays untouched.
# Ö's bowl rows are O's hinted rows plus a diaeresis, so it carries the
# identical c2 bump; Ø is O plus the slash stroke, whose col-3 pixel at
# the bump row must survive the repair (c2 -> 42 keeps slash: d2 -> 52).
#
# The remaining mono entries repair hinted-stem defects the std cut does
# not have: E/F hint to 2px stems (std is the 1px reference), i grows a
# baseline crossbar and a right-shifted dot, I's serifs hint 4px wide
# (offset around the stem), o tapers its right wall, and 0 zigzags the
# slash and tapers like o. i/I/E/F take the std cut's bytes verbatim; o/0
# get symmetric 6px-wide forms matching the mono c/e width.
MONO_OVERRIDES = {
    **{ch: OVERRIDES[ch] for ch in "OG"},
    "Ö": [
        "........",
        "........",
        "..#.#...",
        "........",
        "..####..",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        "..####..",
        "........",
        "........",
        "........",
        "........",
    ],
    "Ø": [
        "........",
        "........",
        "........",
        "........",
        "..#####.",
        ".#...#..",
        ".#...##.",
        ".#..#.#.",
        ".#.#..#.",
        ".##...#.",
        ".#...##.",
        ".#####..",
        "........",
        "........",
        "........",
        "........",
    ],
    "i": [
        "........",
        "........",
        "........",
        "........",
        "..##....",
        "........",
        "..##....",
        "...#....",
        "...#....",
        "...#....",
        "...#....",
        "...#....",
        "........",
        "........",
        "........",
        "........",
    ],
    "I": [
        "........",
        "........",
        "........",
        "........",
        "..###...",
        "...#....",
        "...#....",
        "...#....",
        "...#....",
        "...#....",
        "...#....",
        "..###...",
        "........",
        "........",
        "........",
        "........",
    ],
    "E": [
        "........",
        "........",
        "........",
        "........",
        ".#####..",
        ".#......",
        ".#......",
        ".####...",
        ".#......",
        ".#......",
        ".#......",
        ".#####..",
        "........",
        "........",
        "........",
        "........",
    ],
    "F": [
        "........",
        "........",
        "........",
        "........",
        ".#####..",
        ".#......",
        ".#......",
        ".#####..",
        ".#......",
        ".#......",
        ".#......",
        ".#......",
        "........",
        "........",
        "........",
        "........",
    ],
    "o": [
        "........",
        "........",
        "........",
        "........",
        "........",
        "........",
        "..####..",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        ".#....#.",
        "..####..",
        "........",
        "........",
        "........",
        "........",
    ],
    "0": [
        "........",
        "........",
        "........",
        "........",
        "..####..",
        ".#....#.",
        ".##...#.",
        ".#.#..#.",
        ".#..#.#.",
        ".#...##.",
        ".#....#.",
        "..####..",
        "........",
        "........",
        "........",
        "........",
    ],
    # hinted-stem defects found by the cross-cut audit, repaired to the
    # std cut's bytes: 1 grew a baseline bar and sits 1px left, ; has its
    # dot/comma 1px right, j grows a 3px entry blob; the std ø/Ø
    # hint-mangle their walls (ø also floats 1px high) — the mono cut is
    # the clean reference for both
    "1": [
        "........",
        "........",
        "........",
        "........",
        "....#...",
        ".####...",
        "....#...",
        "....#...",
        "....#...",
        "....#...",
        "....#...",
        "....#...",
        "........",
        "........",
        "........",
        "........",
    ],
    ";": [
        "........",
        "........",
        "........",
        "........",
        "........",
        "...#....",
        "..##....",
        "........",
        "........",
        "........",
        "........",
        "..##....",
        "...#....",
        "...#....",
        "........",
        "........",
    ],
    "j": [
        "........",
        "........",
        "........",
        "........",
        "..##....",
        "........",
        "...#....",
        "...#....",
        "...#....",
        "...#....",
        "...#....",
        "...#....",
        "...#....",
        ".###....",
        "........",
        "........",
    ],

}


def patch(path: Path, overrides: dict[str, list[str]]) -> int:
    lines = path.read_text().splitlines()
    # walk the atlas lines; glyph records are the 16-byte rows for codes
    # 0x20.. in order, one glyph per line (16 hex bytes, stride 1).
    glyphs = []
    for idx, line in enumerate(lines):
        parts = line.split()
        if 0 < len(parts) <= 16:
            try:
                [int(p, 16) for p in parts]
            except ValueError:
                continue
            glyphs.append(idx)
    records = glyphs  # first hex line is the space glyph (code 0x20)
    if len(records) < 95:
        raise SystemExit(f"unexpected atlas layout in {path}: {len(records)} glyph lines")
    def to_bytes(rows):
        out = []
        for r in rows:
            b = 0
            for c in range(8):
                if r[c] == "#":
                    b |= 1 << (7 - c)
            out.append(b)
        return out
    changed = 0
    for ch, rows in overrides.items():
        idx = records[record_index(ch)]
        nb = " ".join(f"{b:02x}" for b in to_bytes(rows))
        old = lines[idx]
        lines[idx] = " " + nb
        if old != lines[idx]:
            changed += 1
    path.write_text("\n".join(lines) + "\n")
    print(f"patched {changed} glyphs in {path}")
    return 0


def main() -> int:
    args = sys.argv[1:]
    standard = Path(args[0]) if args else Path("fonts/atkinson-8x16.tal")
    mono = Path(args[1]) if len(args) > 1 else Path("fonts/atkinson-mono-8x16.tal")
    patch(standard, OVERRIDES)
    patch(mono, MONO_OVERRIDES)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
