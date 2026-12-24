# Font Generation Pipeline

How Volvelle's bitmap fonts are produced, where each artifact lives, and how to add a new face. The typographic rules (families, cell metrics, usage) are normative in `hig.md` §4. This document is the how-to.

## Layout

- `fonts/` holds every first-party font artifact: the hand-tuned `8×8` Compact cut (`scripts/atkinson-8x8.py`, emitting `atkinson-8x8.tal`, `atkinson-mono-8x8.tal`, `atkinson.uf1`, `atkinson-mono.uf1`, where the uf1 companions and the 8×8 atlases share one design), its scaled companions (`scripts/atkinson-16x16.py` emitting `atkinson.uf2` and `atkinson-mono.uf2` onto the doubled grid, and `scripts/atkinson-24x24.py` emitting `atkinson.uf3` and `atkinson-mono.uf3` onto the tripled grid), the TTF-cut HIG-cell atlases (`atkinson-8x16.tal`, `atkinson-16x24.tal` and `-mono` variants, `ceva-16x16.tal`), the UFX companions cut from TTFs (`ceva.uf2/uf3`), the companion raster sources for non-HIG geometries (`atkinson-16x16.tal`, `atkinson-24x24.tal`, `ceva-24x24.tal`), and the bundle `fonts/volvelle-fonts.tal`.
- `vendor/fonts/` holds the third-party source TTFs ([Atkinson Hyperlegible](https://en.wikipedia.org/wiki/Atkinson_Hyperlegible) and c-base Ceva) plus their license files (SIL OFL 1.1). Every atlas except the hand-tuned `8×8` cut must be reproducible from these.
- The **Volvelle Nordic set** (`Ä Å Æ É Ö Ø Ü ß ä å æ é ö ø ü`, docs/hig.md 4.1) rides along every artifact. UFX companions carry the letters at their raw Latin-1 codes. ROM atlases append a 96-byte slot table for codes `0xa0-0xff` plus the glyph block after the solid tile, and `lib/ui.tal` draws through it (slot `0` renders `?`). Unsupported Latin-1 codes add nothing.

Third-party binary fonts are not vendored. ROMs that need an external font ship its converted atlas instead.

## Canonical cuts

ROM-side cells (HIG §4.2, normative): `8×8` (Compact, hand-tuned cut at cap 7 / x-height 5, see below), `8×16` at em 12 (Standard), `16×24` at em 18 (Large), plus the fixed `16×16` Display cell. The constraint for TTF cuts is `ascent + descent ≤ cell height`. Check with [`PIL.ImageFont.getmetrics()`](https://python-pillow.github.io/) and pick the largest em that fits.

UFX companions (for hosts that composite text themselves) exist only in the canonical UFX geometries ([file formats](https://wiki.xxiivv.com/site/file_formats.html)), which differ from the HIG cells: `uf1` = `8×8`, `uf2` = `16×16`, `uf3` = `24×24`. The extension fully implies the geometry. Never write a `.ufX` file whose size does not match this table (Turye and every ecosystem tool reject it). The `uf1` pair is the hand-tuned Compact cut. `uf2`/`uf3` are baseline-pinned, stem-normalized TTF cuts (`em 15` with 1 px stems in `16×16`, `em 24` with 2 px stems in `24×24`) sized to use the full cell like the Kare-era corpus, in geometries that never clip wide glyphs. The `8×16` and `16×24` HIG cells have no UFX shape and ship as atlases only.

## Generating

The `8×8` Compact step is the one hand-tuned cut. `scripts/atkinson-8x8.py` holds the glyph art as reviewable ASCII (cap height 7 in rows 0-6, x-height 5 in rows 2-6, baseline row 6, descenders row 7: the cell economy every working ecosystem uf1 uses, and the large x-height Atkinson Hyperlegible itself is drawn with) and emits both uf1 companions plus the two `8×8` ROM atlases in one run. `--preview` renders sample composites without writing.

The `uf2` and `uf3` pairs are hand-tuned from the same design. `scripts/atkinson-16x16.py` resolves the Compact glyph art onto the doubled `16×16` grid (cap 14 in rows 0-13, x-height 10 in rows 4-13, baseline row 13, descenders rows 14-15), slimming the doubled 2px stems back to the corpus-standard single pixel. `scripts/atkinson-24x24.py` resolves it onto the tripled `24×24` grid (cap 21 in rows 0-20, x-height 15 in rows 6-20, baseline row 20, descenders rows 21-23), slimming tripled stems to the corpus-standard 2 px. Both preserve crossbars, serifs and rounded corners while slimming, and carry the Volvelle accented capitals fully inside the cell (compressed dots over an x-height-sized cap, since the em-24 TTF cut clipped them). Per-glyph hand corrections land in each script's `OVERRIDES` table. Each emits both companions in one run, and `--preview` renders sample composites without writing.

`scripts/ttf-to-atlas.py <font.ttf> <out.tal> <W>x<H> [em]` writes the half-major atlas and, when the cell has a canonical UFX shape, a sibling `.ufN` (size stripped from the stem, with `--ufx-dir` to redirect it):

```
python3 scripts/ttf-to-atlas.py vendor/fonts/AtkinsonHyperlegibleNext-Regular.ttf fonts/atkinson-8x16.tal 8x16 12
python3 scripts/atkinson-8x16-overrides.py fonts/atkinson-8x16.tal
python3 scripts/ttf-to-atlas.py vendor/fonts/AtkinsonHyperlegibleNext-Regular.ttf fonts/atkinson-16x16.tal 16x16 15 --pen-origin --baseline 13 --slim-stems 1 --ufx-dir /tmp
python3 scripts/ttf-to-atlas.py vendor/fonts/AtkinsonHyperlegibleNext-Regular.ttf fonts/atkinson-24x24.tal 24x24 24 --pen-origin --baseline 20 --slim-stems 2 --ufx-dir /tmp
```

The `8×16` Standard cut always needs the second step. At em 12 the wide Next glyphs (`m`, `w`, `M`, `W`, `%` and friends) exceed the 8px cell and the TTF cut clips them. `scripts/atkinson-8x16-overrides.py` patches those glyphs with complete letterforms derived from the Atkinson Hyperlegible Mono em-12 cut (whose advances all fit), keeping the Next letterforms everywhere else.

Rasterizer modes (`--mode`):

- `mono` (default): [FreeType](https://freetype.org/) hinted 1bpp rendering. Deterministic, crisp grid-fitted stems, no threshold tuning. It breaks on fonts with broken hinting bytecode (c-base Ceva renders garbage through it), so verify a few glyphs before trusting it.
- `aa`: grayscale render at the target em, binarized at `--threshold`. Kept for byte-exact regeneration of legacy atlases.
- `ss`: supersample (`--ss`, default ×8), box-filter down, binarize at `--threshold`.

Ceva uses the same pipeline with two wrinkles: the `16×16` cut needs two runs (the ROM atlas is centered, the companion is pen-origin), and it stays ASCII-only (`--no-nordic`) because it writes c_lang, where Scandinavian letters are romanized as digraphs (`oe`, `ae`, `aa`, `ue`, `ss`) rather than accented letters:

```
python3 scripts/ttf-to-atlas.py vendor/fonts/ceva-c2.ttf fonts/ceva-16x16.tal 16x16 14 --mode ss --no-nordic --ufx-dir /tmp
python3 scripts/ttf-to-atlas.py vendor/fonts/ceva-c2.ttf /tmp/ceva-16x16.tal 16x16 14 --mode ss --no-nordic --pen-origin --ufx-dir fonts
python3 scripts/ttf-to-atlas.py vendor/fonts/ceva-c2.ttf fonts/ceva-24x24.tal 24x24 23 --mode ss --no-nordic --pen-origin --ufx-dir fonts
```

`--pen-origin` draws glyphs at their natural bearing instead of centering them in the cell. Use it for proportional UFX companions so the width byte equals the advance. Centered (default) is correct for fixed-pitch ROM atlases.

`--baseline N` pins the baseline to cell row N instead of drawing from the cell top, letting an em whose `ascent + descent` exceeds the cell use it fully (ink outside the cell clips, Kare-corpus style). The shipped `16×16`/`24×24` ROM-atlas cuts use it (em 15 with baseline 13, em 24 with baseline 20). The UFX companions are hand-tuned (see above) and fit the whole set, accents included, inside the cell. Without the flag the script keeps enforcing `ascent + descent ≤ cell height`.

`--slim-stems N` (mono/ss modes) normalizes vertical stems wider than N px down to N px, keeping the highest-ink column and preserving crossbars, serifs and curves. Atkinson Hyperlegible's stems are ~8.5% of em, which sits on the 1px/2px binarization boundary at small sizes. Hinted and supersampled renders both phase-split into mixed weights (thick `i`/`j` next to thin `l`). The shipped `16×16` ROM atlas slims to 1 px, and the `24×24` atlas to 2 px. The uf1/uf2/uf3 companions are hand-tuned (see above), not TTF cuts.

## Bundle and tests

`python3 scripts/build-fonts.py` concatenates the per-font atlases listed in its `FONTS` table under stable labels (`font-atlas`, `font-atlas-mono-8`, …) into `fonts/volvelle-fonts.tal`, which `lib/ui.tal` includes once. New fonts must be added to that table.

`fonts/fonts.test.tal` pins the bundle: solid-cell tile offsets and glyph spot checks. Regenerating an atlas can change pinned bytes. Recompute the expectations and run the suite via the pi-uxn harness (`uxn_test fonts/fonts.test.tal`).

## Adding a new face

1. Vendor the TTF into `vendor/fonts/` with a license file (EUPL-compatible).
2. Cut the HIG-cell atlases. Choose the largest em with `ascent + descent ≤ cell height`, and regenerate any pinned test bytes.
3. Add the atlases to `scripts/build-fonts.py` and rebuild the bundle.
4. If a canonical UFX geometry applies, cut the companion with `--pen-origin` and `--ufx-dir fonts`.
5. Verify companions load in [Turye](https://wiki.xxiivv.com/site/turye) (canonical sizes only, and check a few glyphs against the atlas).
6. Add the face to `hig.md` §4.1/§4.2 and `app.md` §5.1.

## Ingesting a UFX-only font

For a font that exists only as a `.uf1/.uf2/.uf3` (ecosystem fonts, Turye edits) with no available TTF, `scripts/ufx-to-atlas.py <font.ufN> <out.tal> <W>x<H>` converts it into the half-major atlas layout. `--order horizontal` handles legacy row-major files (the retired `ttf-to-uf2-16x16.py` convention), and `--rewrite-ufx` normalizes the file to the spec's column-major order in place.
