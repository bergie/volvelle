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
letterforms everywhere else. The art below is the reviewable source
(docs/fonts.md: per-glyph hand corrections land in an OVERRIDES table).

Usage: python3 scripts/atkinson-8x16-overrides.py [fonts/atkinson-8x16.tal]
Run after scripts/ttf-to-atlas.py regenerates the atlas. Idempotent.
"""
import sys
from pathlib import Path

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
        "##......",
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
        ".#...##.",
        ".#....#.",
        ".#....#.",
        "##....#.",
        ".#....#.",
        ".#...##.",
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
}


def main() -> int:
    path = Path(sys.argv[1] if len(sys.argv) > 1 else "fonts/atkinson-8x16.tal")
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
        raise SystemExit(f"unexpected atlas layout: {len(records)} glyph lines")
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
    for ch, rows in OVERRIDES.items():
        code = ord(ch)
        idx = records[code - 0x20]
        nb = " ".join(f"{b:02x}" for b in to_bytes(rows))
        old = lines[idx]
        lines[idx] = " " + nb
        if old != lines[idx]:
            changed += 1
    path.write_text("\n".join(lines) + "\n")
    print(f"patched {changed} glyphs in {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
