#!/usr/bin/env python3
# SPDX-License-Identifier: EUPL-1.2
"""Bundle the generated font atlases into one include file.

drifblim drops everything in a file after its first ~include, so the UI
library can only carry a single include. This script concatenates the
per-font atlases from fonts/ under stable labels into fonts/volvelle-fonts.tal,
which lib/ui.tal includes once.

Usage: python3 scripts/build-fonts.py
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FONTS = [
    ("font-atlas", "atkinson-8x16.tal"),
    ("font-atlas-mono", "atkinson-mono-8x16.tal"),
    ("font-atlas-8", "atkinson-8x8.tal"),
    ("font-atlas-mono-8", "atkinson-mono-8x8.tal"),
    ("font-atlas-16", "atkinson-16x24.tal"),
    ("font-atlas-mono-16", "atkinson-mono-16x24.tal"),
]


def atlas_bytes(path: Path) -> list[str]:
    lines = []
    for line in path.read_text().splitlines():
        parts = line.split()
        if 0 < len(parts) <= 16:
            try:
                [int(p, 16) for p in parts]
            except ValueError:
                continue
            lines.append(" " + " ".join(parts))
    return lines


def main() -> int:
    out = [
        "( SPDX-License-Identifier: EUPL-1.2 )",
        "( Volvelle font atlas bundle - do not edit; regenerate with",
        "  scripts/build-fonts.py. Labels: font-atlas / font-atlas-mono",
        "  (8x16 standard), font-atlas-8 / font-atlas-mono-8 (8x8 compact),",
        "  font-atlas-16 / font-atlas-mono-16 (16x24 large). Cell metrics:",
        "  docs/hig.md section 4.2. )",
        "",
    ]
    for label, name in FONTS:
        src = ROOT / "fonts" / name
        lines = atlas_bytes(src)
        if not lines:
            print(f"no atlas data found in {src}", file=sys.stderr)
            return 1
        out.append(f"@{label}")
        out.extend(lines)
        out.append("")
    dest = ROOT / "fonts" / "volvelle-fonts.tal"
    dest.write_text("\n".join(out) + "\n")
    print(f"wrote {dest} ({len(out)} lines)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
