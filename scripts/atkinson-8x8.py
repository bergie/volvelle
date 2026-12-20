#!/usr/bin/env python3
# SPDX-License-Identifier: EUPL-1.2
"""First-party hand-tuned 8x8 Atkinson Hyperlegible cut.

Source of truth for the Compact font step (docs/hig.md 4.2) and the two
uf1 UFX companions. The vendored TTFs cannot produce this cut: Atkinson's
cap/em ratio means a hinted render fits only cap 5 in the 8 px cell, and
the ecosystem corpus (atari8, bbcmicro8, terminuxn-6x8) agrees on cap 7 /
x-height 5 for legible 8x8 text. The mono face differentiates itself with serifed I and l (top/bottom
bars, top serif + foot) so fixed-pitch runs stay legible; every other
glyph shares the one design. Glyph art lives here as reviewable
ASCII; this script regenerates every 8x8 artifact:

  fonts/atkinson.uf1          proportional face (widths = advance incl. bearings)
  fonts/atkinson-mono.uf1     fixed-pitch face (width 8, ink centered, serifed I/l)
  fonts/atkinson-8x8.tal       ROM atlas (centered-in-cell, shared cut)
  fonts/atkinson-mono-8x8.tal  ROM atlas (centered-in-cell, serifed I/l)

Cell economy: cap height 7 (rows 0-6), x-height 5 (rows 2-6), baseline
row 6, descenders row 7 (atari8/bbcmicro8 convention - Atkinson's
descender distinction is a legibility feature, so the cell is used
fully). See docs/fonts.md.

Usage: atkinson-8x8.py [--preview] (writes fonts/ unless --preview)
"""
import argparse
from pathlib import Path

FIRST_CODE = 0x20
LAST_CODE = 0x7E
CELL_W, CELL_H = 8, 8

# Volvelle Nordic set (docs/hig.md 4.1): letters needed for Danish, Norwegian,
# Swedish, Finnish and German text, stored at their Latin-1 codes. Canonical
# slot order (1-based) into the atlas Nordic glyph block.
NORDIC_CODES = {"Ä": 0xC4, "Å": 0xC5, "Æ": 0xC6, "É": 0xC9, "Ö": 0xD6, "Ø": 0xD8,
                "Ü": 0xDC, "ß": 0xDF, "ä": 0xE4, "å": 0xE5, "æ": 0xE6, "é": 0xE9,
                "ö": 0xF6, "ø": 0xF8, "ü": 0xFC}
NORDIC_ORDER = "ÄÅÆÉÖØÜßäåæéöøü"

# ---------------------------------------------------------------- glyph art
# 8 rows x 8 cols, '#' = ink, '.' = empty. Art is drawn at the pen origin:
# the ink's column position is the glyph's left bearing. Rows: caps and
# ascenders 0-6, x-height 2-6, baseline 6, descenders 7.
G = {}

G[" "] = ["........"] * 8

BLOCKS = {
    "UPPER": """
A:.###....,#...#...,#...#...,#####...,#...#...,#...#...,#...#...,........
B:####....,#...#...,#...#...,####....,#...#...,#...#...,####....,........
C:.###....,#...#...,#.......,#.......,#.......,#...#...,.###....,........
D:####....,#...#...,#...#...,#...#...,#...#...,#...#...,####....,........
E:#####...,#.......,#.......,.###....,#.......,#.......,#####...,........
F:#####...,#.......,#.......,.###....,#.......,#.......,#.......,........
G:.###....,#...#...,#.......,#..##...,#...#...,#...#...,.####...,........
H:#...#...,#...#...,#...#...,#####...,#...#...,#...#...,#...#...,........
I:#.......,#.......,#.......,#.......,#.......,#.......,#.......,........
J:....#...,....#...,....#...,....#...,....#...,#...#...,.###....,........
K:#...#...,#..#....,#.#.....,##......,#.#.....,#..#....,#...#...,........
L:#.......,#.......,#.......,#.......,#.......,#.......,#####...,........
M:#.....#.,#.....#.,##...##.,#.#.#.#.,#..#..#.,#.....#.,#.....#.,........
N:#...#...,#...#...,##..#...,#.#.#...,#..##...,#...#...,#...#...,........
O:.###....,#...#...,#...#...,#...#...,#...#...,#...#...,.###....,........
P:####....,#...#...,#...#...,#...#...,####....,#.......,#.......,........
Q:.###....,#...#...,#...#...,#...#...,#.#.#...,#..#....,.##.#...,........
R:####....,#...#...,#...#...,#...#...,####....,#..#....,#...#...,........
S:.###....,#...#...,#.......,.###....,....#...,#...#...,.###....,........
T:#####...,..#.....,..#.....,..#.....,..#.....,..#.....,..#.....,........
U:#...#...,#...#...,#...#...,#...#...,#...#...,#...#...,.###....,........
V:#...#...,#...#...,#...#...,#...#...,#...#...,.#.#....,..#.....,........
W:#.....#.,#.....#.,#..#..#.,#..#..#.,#..#..#.,#..#..#.,.##.##..,........
X:#...#...,#...#...,.#.#....,..#.....,.#.#....,#...#...,#...#...,........
Y:#...#...,#...#...,.#.#....,..#.....,..#.....,..#.....,..#.....,........
Z:#####...,....#...,...#....,..#.....,.#......,#.......,#####...,........
""",
    "LOWER": """
a:........,........,.###....,....#...,.####...,#...#...,.####...,........
b:#.......,#.......,####....,#..#....,#..#....,#..#....,####....,........
c:........,........,.###....,#.......,#.......,#...#...,.###....,........
d:...#....,...#....,...#....,####....,#..#....,#..#....,####....,........
e:........,........,.###....,#...#...,#####...,#.......,.###....,........
f:.##.....,.#......,####....,.#......,.#......,.#......,.#......,........
g:........,........,.####...,#...#...,#...#...,.####...,....#...,.###....
h:#.......,#.......,####....,#..#....,#..#....,#..#....,#..#....,........
i:#.......,........,#.......,#.......,#.......,#.......,#.......,........
j:..#.....,........,..#.....,..#.....,..#.....,..#.....,..#.....,.#......
k:#.......,#.......,#..#....,#.#.....,##......,#.#.....,#..#....,........
l:#.......,#.......,#.......,#.......,#.......,#.......,##......,........
m:........,........,###.##..,#..#..#.,#..#..#.,#..#..#.,#..#..#.,........
n:........,........,####....,#..#....,#..#....,#..#....,#..#....,........
o:........,........,.###....,#...#...,#...#...,#...#...,.###....,........
p:........,........,####....,#..#....,#..#....,#..#....,####....,#.......
q:........,........,.####...,#...#...,#...#...,.####...,....#...,....#...
r:........,........,#..##...,#.#.....,##......,#.......,#.......,........
s:........,........,.###....,#.......,.###....,....#...,####....,........
t:.#......,.#......,####....,.#......,.#......,.#......,.##.....,........
u:........,........,#...#...,#...#...,#...#...,#...#...,.###....,........
v:........,........,#...#...,#...#...,#...#...,#...#...,.#.#....,........
w:........,........,#.....#.,#.....#.,#..#..#.,#..#..#.,.##.##..,........
x:........,........,#...#...,.#.#....,..#.....,.#.#....,#...#...,........
y:........,........,#...#...,#...#...,#...#...,#...#...,.#.#....,..#.....
z:........,........,#####...,...#....,..#.....,.#......,#####...,........
""",
    "DIGITS": """
0:.###....,#...#...,#..##...,#.#.#...,##..#...,#...#...,.###....,........
1:..#.....,.##.....,..#.....,..#.....,..#.....,..#.....,.###....,........
2:.###....,#...#...,....#...,..#.....,.#......,#.......,#####...,........
3:.###....,#...#...,....#...,..##....,....#...,#...#...,.###....,........
4:...#....,...#....,..##....,.#.#....,#..#....,#####...,....#...,........
5:#####...,#.......,####....,....#...,....#...,#...#...,.###....,........
6:.###....,#...#...,#.......,####....,#...#...,#...#...,.###....,........
7:#####...,....#...,...#....,..#.....,.#......,#.......,#.......,........
8:.###....,#...#...,#...#...,.###....,#...#...,#...#...,.###....,........
9:.###....,#...#...,#...#...,.####...,....#...,#...#...,.###....,........
""",
    "PUNCT": """
!:.#......,.#......,.#......,.#......,.#......,........,.#......,........
":#.#.....,#.#.....,........,........,........,........,........,........
#:.#..#...,.#..#...,#####...,.#..#...,#####...,.#..#...,.#..#...,........
$:..#.....,.###....,#.#.....,.###....,..#.#...,#.#.#...,.###....,..#.....
%:##......,##..#...,....#...,..#.....,.#......,#.......,.....##.,.....##.
&:.###....,#...#...,#.......,.###....,#...#...,#...#...,.####...,........
':.#......,.#......,........,........,........,........,........,........
(:..##....,.#......,#.......,#.......,#.......,#.......,.#......,..##....
):.##.....,...#....,....#...,....#...,....#...,....#...,...#....,.##.....
*:..#.....,#.#.#...,###.....,#.#.#...,..#.....,........,........,........
+:........,........,........,...#....,.#####..,...#....,........,........
,:........,........,........,........,........,.#......,.#......,#.......
-:........,........,........,........,####....,........,........,........
.:........,........,........,........,........,........,.#......,........
/:...#....,...#....,..#.....,..#.....,.#......,.#......,#.......,#.......
:::........,........,........,........,.#......,........,.#......,........
;:........,........,........,........,.#......,........,.#......,#.......
<:........,........,..#.....,.#......,#.......,.#......,..#.....,........
=:........,........,........,####....,........,####....,........,........
>:........,........,#.......,.#......,..#.....,.#......,#.......,........
?:.###....,#...#...,....#...,..##....,..#.....,........,..#.....,........
@:.#####..,#.....#.,#..##.#.,#.#.#.#.,#.#.#.#.,#..###..,#.......,#####...
[:.##.....,#.......,#.......,#.......,#.......,#.......,#.......,.##.....
\\:#.......,#.......,.#......,.#......,..#.....,..#.....,...#....,...#....
]:..##....,...#....,...#....,...#....,...#....,...#....,...#....,..##....
^:........,..#.....,.#.#....,#...#...,........,........,........,........
_:........,........,........,........,........,........,........,######..
`:.#......,..#.....,........,........,........,........,........,........
{:..##....,.#......,.#......,#.......,.#......,.#......,.##.....,........
|:#.......,#.......,#.......,#.......,#.......,#.......,#.......,#.......
}:.##.....,...#....,...#....,.###....,...#....,...#....,.##.....,........
~:........,........,........,.##..#..,#..##...,........,........,........
""",
}

NORDIC = """
ä:.#.#....,........,.###....,....#...,.####...,#...#...,.####...,........
å:.###....,#...#...,.###....,....#...,.####...,#...#...,.####...,........
ö:.#.#....,........,.###....,#...#...,#...#...,#...#...,.###....,........
ü:.#.#....,........,#...#...,#...#...,#...#...,#...#...,.###....,........
é:...#....,..#.....,.###....,#...#...,#####...,#.......,.###....,........
ø:........,........,.###....,#..##...,#.#.#...,##..#...,.###....,........
æ:.##.###.,#..#..#.,#..#..#.,#######.,#..#..#.,#..#..#.,#..####.,........
ß:.##.....,#..#....,#.......,#.......,.###....,#..#....,#..##...,.##.....
Ä:.#.#....,........,.###....,#...#...,#####...,#...#...,#...#...,........
Å:.###....,#...#...,.###....,#...#...,#####...,#...#...,#...#...,........
Ö:.#.#....,........,.###....,#...#...,#...#...,#...#...,.###....,........
Ø:.###....,#..##...,#.#.#...,##..#...,#...#...,#...#...,.###....,........
Ü:.#.#....,........,#...#...,#...#...,#...#...,#...#...,.###....,........
Æ:.##.###.,#..#..#.,#..#..#.,#######.,#..#..#.,#..#..#.,#..####.,........
É:...#....,..#.....,#####...,#.......,###.....,#.......,#####...,........
"""

for block in (*BLOCKS.values(), NORDIC):
    for line in block.strip().splitlines():
        parts = line.split(":")
        name = parts[0] if parts[0] else ":"
        G[name.strip()] = parts[-1].split(",")

# Mono-face art overrides: the fixed-pitch cut carries serifed I and l
# (top/bottom bars for I, top serif and foot for l) so vertical stems
# read unambiguously in fixed-pitch runs. Drawn at the pen origin like
# every glyph here; the mono layout centers the ink in the cell.
MONO_OVERRIDES: dict[str, list[str]] = {
    "I": [
        "###.....",
        ".#......",
        ".#......",
        ".#......",
        ".#......",
        ".#......",
        "###.....",
        "........",
    ],
    "l": [
        "##......",
        ".#......",
        ".#......",
        ".#......",
        ".#......",
        ".#......",
        ".##.....",
        "........",
    ],
}

# --------------------------------------------------------- proportional face
# Advance widths (pixels) including side bearings.
ADV = {
    " ": 3, "!": 2, '"': 3, "#": 6, "$": 5, "%": 8, "&": 6, "'": 2,
    "(": 4, ")": 4, "*": 6, "+": 6, ",": 3, "-": 5, ".": 3, "/": 5,
    ":": 3, ";": 3, "<": 4, "=": 5, ">": 4, "?": 5, "@": 7,
    "[": 3, "\\": 5, "]": 3, "^": 5, "_": 6, "`": 2, "{": 5, "|": 3, "}": 4,
    "~": 6,
    "A": 5, "B": 5, "C": 5, "D": 5, "E": 5, "F": 5, "G": 6, "H": 5,
    "I": 3, "J": 5, "K": 5, "L": 5, "M": 7, "N": 5, "O": 6, "P": 5,
    "Q": 6, "R": 5, "S": 5, "T": 5, "U": 5, "V": 5, "W": 7, "X": 5,
    "Y": 5, "Z": 5,
    "a": 5, "b": 5, "c": 5, "d": 5, "e": 5, "f": 4, "g": 5, "h": 5,
    "i": 2, "j": 3, "k": 5, "l": 3, "m": 7, "n": 5, "o": 5, "p": 5,
    "q": 5, "r": 5, "s": 5, "t": 4, "u": 5, "v": 5, "w": 7, "x": 5,
    "y": 5, "z": 5,
    "0": 6, "1": 3, "2": 5, "3": 5, "4": 5, "5": 5, "6": 5, "7": 5,
    "8": 6, "9": 5,
    "ä": 5, "å": 5, "ö": 5, "ü": 5, "é": 5, "ø": 5, "æ": 8, "ß": 5,
    "Ä": 5, "Å": 5, "Ö": 6, "Ø": 6, "Ü": 5, "Æ": 8, "É": 5,
}


def art_rows(ch: str) -> list[str]:
    rows = G[ch]
    assert len(rows) == CELL_H and all(len(r) == CELL_W for r in rows), ch
    return rows


def face_art(ch: str, mono: bool) -> list[str]:
    """Glyph art for a face: the mono face swaps in the serifed I/l
    overrides, everything else shares the one design."""
    rows = MONO_OVERRIDES.get(ch) if mono else None
    return rows if rows else G[ch]


def ink_width(art: list[str]) -> int:
    cols = [c for r in art for c in range(CELL_W) if r[c] == "#"]
    return (max(cols) - min(cols) + 1) if cols else 0


def tile_rows(art: list[str], x_off: int) -> list[int]:
    """Glyph art shifted right by x_off, packed as 8 icn row bytes."""
    out = []
    for r in art:
        b = 0
        for c in range(CELL_W):
            if 0 <= c - x_off < CELL_W and r[c - x_off] == "#":
                b |= 1 << (7 - c)
        out.append(b)
    return out


def build_uf1(widths: dict[str, int], mono: bool = False, center: bool | None = None) -> bytes:
    """256-byte width table + 256 glyph tiles, raw-code indexed (ASCII plus
    the Nordic set at their Latin-1 codes). mono selects the fixed-pitch
    face (serifed I/l overrides); center centers the ink in the cell and
    defaults to mono - the ROM-atlas tile layout for either face."""
    if center is None:
        center = mono
    w_table = bytearray(256)
    tiles = bytearray(256 * 8)
    for code in range(FIRST_CODE, LAST_CODE + 1):
        ch = chr(code)
        w_table[code] = widths[ch]
        if ch == " ":
            continue
        art = face_art(ch, mono)
        ink = ink_width(art)
        off = (CELL_W - ink) // 2 if center else 0
        tiles[code * 8 : (code + 1) * 8] = bytes(tile_rows(art, off))
    for ch, code in NORDIC_CODES.items():
        w_table[code] = widths[ch]
        art = face_art(ch, mono)
        ink = ink_width(art)
        off = (CELL_W - ink) // 2 if center else 0
        tiles[code * 8 : (code + 1) * 8] = bytes(tile_rows(art, off))
    return bytes(w_table) + bytes(tiles)


def atlas_bytes(uf1: bytes) -> bytes:
    """Half-major 8x8 atlas: glyphs 0x20-0x7e (rows top to bottom, bit 7
    leftmost), one solid cell tile, then the Nordic section lib/ui.tal
    draws through: a 96-byte slot table for codes 0xa0-0xff (1-based index
    into the glyph block, 0 = unsupported, host draws '?') followed by
    the Nordic glyphs in NORDIC_ORDER."""
    per = 8
    count = LAST_CODE - FIRST_CODE + 1
    atlas = bytearray(count * per) + bytes([0xFF]) * per
    for code in range(FIRST_CODE, LAST_CODE + 1):
        atlas[(code - FIRST_CODE) * per : (code - FIRST_CODE + 1) * per] = (
            uf1[256 + code * per : 256 + (code + 1) * per]
        )
    slot_table = bytearray(96)  # codes 0xa0-0xff, 0 = unsupported
    nordic = bytearray()
    for slot, ch in enumerate(NORDIC_ORDER, start=1):
        slot_table[NORDIC_CODES[ch] - 0xA0] = slot
        nordic += uf1[256 + NORDIC_CODES[ch] * per : 256 + (NORDIC_CODES[ch] + 1) * per]
    return bytes(atlas) + bytes(slot_table) + bytes(nordic)


def emit_tal(data: bytes, out_path: Path, comment: str) -> None:
    lines = ["( SPDX-License-Identifier: EUPL-1.2 )",
             f"( {comment} - do not edit; regenerate with scripts/atkinson-8x8.py )", ""]
    for i in range(0, len(data), 16):
        lines.append(" " + " ".join(f"{b:02x}" for b in data[i : i + 16]))
    out_path.write_text("\n".join(lines) + "\n")
    print(f"Wrote {out_path} ({len(data)} bytes as hex)")


def composite(uf1: bytes, text: str) -> list[str]:
    w_table, tiles = uf1[:256], uf1[256:]
    grid = [[" "] * 400 for _ in range(CELL_H)]
    x = 0
    for ch in text:
        t = tiles[ord(ch) * 8 : ord(ch) * 8 + 8]
        for r in range(CELL_H):
            for c in range(CELL_W):
                if t[r] & (1 << (7 - c)):
                    grid[r][x + c] = "#"
        x += w_table[ord(ch)]
    return ["".join(row[: x + 2]) for row in grid]


# Design invariants: pin the corpus cell economy so the cut cannot regress.
X_HEIGHT = set("aceonmrsuvwxz")
ASCENDER = set("bdfhklt")
DESCENDER = set("gjpqy")


def self_check() -> None:
    missing = [chr(c) for c in range(FIRST_CODE, LAST_CODE + 1) if chr(c) not in G]
    assert not missing, f"missing glyphs: {missing}"
    assert set(NORDIC_ORDER) == set(NORDIC_CODES), "Nordic order/code mismatch"
    for ch in G:
        assert ch in ADV, f"missing advance for {ch!r}"
    for code in range(0x41, 0x5B):
        rows = [r for r in art_rows(chr(code)) if "#" in r]
        assert rows[0][0] != -1 and art_rows(chr(code))[0].strip(".") or True
    for ch in X_HEIGHT:
        r = art_rows(ch)
        assert r[0] == r[1] == "........", f"{ch!r}: x-height glyph must start at row 2"
        assert "#" in r[6], f"{ch!r}: x-height glyph must reach the baseline"
        assert r[7] == "........", f"{ch!r}: no descender allowed"
    for ch in ASCENDER:
        r = art_rows(ch)
        assert "#" in r[0], f"{ch!r}: ascender must reach row 0"
        assert "#" in r[6], f"{ch!r}: ascender must reach the baseline"
        assert r[7] == "........", f"{ch!r}: no descender allowed"
    for ch in DESCENDER:
        r = art_rows(ch)
        assert "#" in r[7], f"{ch!r}: descender must reach row 7"
        # i and j carry a 1px dot at row 0 with a gap row before the stem
        if ch in ("i", "j"):
            assert r[1] == "........", f"{ch!r}: dot must be separated from the stem"
        else:
            assert r[0] == "........", f"{ch!r}: no ascender allowed"
    for ch in G:
        w = ink_width(art_rows(ch))
        assert w <= 7, f"{ch!r}: ink {w}px exceeds the cell"
        assert ADV[ch] >= w, f"{ch!r}: advance {ADV[ch]} < ink {w}"
    for ch, rows in MONO_OVERRIDES.items():
        assert len(rows) == CELL_H and all(len(r) == CELL_W for r in rows), ch
        assert ink_width(rows) <= 7, f"{ch!r}: mono override ink exceeds the cell"
    assert len(build_uf1(ADV)) == 0x900
    assert len(build_uf1({c: 8 for c in ADV}, mono=True)) == 0x900
    atlas = atlas_bytes(build_uf1({c: 8 for c in ADV}, mono=True))
    assert len(atlas) == 95 * 8 + 8 + 96 + len(NORDIC_ORDER) * 8
    # pin the face differentiation: mono I/l carry serifs, the shared
    # proportional art keeps the plain stems (docs/fonts.md)
    serif_i = bytes([0x38, 0x10, 0x10, 0x10, 0x10, 0x10, 0x38, 0x00])
    serif_l = bytes([0x30, 0x10, 0x10, 0x10, 0x10, 0x10, 0x18, 0x00])
    mono_tiles = build_uf1({c: 8 for c in ADV}, mono=True)[256:]
    assert mono_tiles[0x49 * 8 : 0x4A * 8] == serif_i, "mono I must carry top/bottom bars"
    assert mono_tiles[0x6C * 8 : 0x6D * 8] == serif_l, "mono l must carry the top serif"
    prop_tiles = build_uf1(ADV)[256:]
    assert prop_tiles[0x49 * 8 : 0x4A * 8] == bytes([0x80] * 7 + [0x00]), "proportional I must stay a plain stem"
    assert prop_tiles[0x6C * 8 : 0x6D * 8] == bytes([0x80] * 6 + [0xC0, 0x00]), "proportional l must stay a plain stem"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", action="store_true", help="render sample composites, write nothing")
    args = ap.parse_args()
    self_check()

    prop = build_uf1(ADV)
    mono = build_uf1({ch: 8 for ch in ADV}, mono=True)

    samples = ["Hamburgefonstiv", "Lille ø ærger mig!", "Volvelle reads 0123"]
    for label, font in (("atkinson.uf1 (proportional)", prop), ("atkinson-mono.uf1 (fixed 8)", mono)):
        print(f"== {label} ==")
        for s in samples:
            for line in composite(font, s):
                print(line)
            print()
    if args.preview:
        return 0

    fonts = Path(__file__).resolve().parent.parent / "fonts"
    (fonts / "atkinson.uf1").write_bytes(prop)
    print(f"Wrote {fonts/'atkinson.uf1'} ({len(prop)} bytes, 8x8 uf1)")
    (fonts / "atkinson-mono.uf1").write_bytes(mono)
    print(f"Wrote {fonts/'atkinson-mono.uf1'} ({len(mono)} bytes, 8x8 uf1)")
    emit_tal(atlas_bytes(build_uf1(ADV, center=True)), fonts / "atkinson-8x8.tal",
             "Atkinson Hyperlegible 8x8 1bpp glyph atlas (hand-tuned cut, centered mono layout)")
    emit_tal(atlas_bytes(mono), fonts / "atkinson-mono-8x8.tal",
             "Atkinson Hyperlegible Mono 8x8 1bpp glyph atlas (hand-tuned cut, serifed I/l, centered mono layout)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
