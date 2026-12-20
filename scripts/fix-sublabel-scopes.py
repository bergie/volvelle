#!/usr/bin/env python3
# SPDX-License-Identifier: EUPL-1.2
"""Rename colliding uxntal sublabels for drifblim's sublabel scoping.

drifblim scopes `&sub` labels under the parent label's first path segment,
so `&loop` under both `@ui/tick` and `@ui/hit-test` collides as `ui/loop`.
This script renames every def in a colliding group to `<name>-<parent-tail>`
and remaps every ref token to the def it binds to under uxntal semantics:
nearest same-named def within the SAME parent scope, searching backward
first, then forward.

Usage:
  fix-sublabel-scopes.py <file.tal>           # apply
  fix-sublabel-scopes.py <file.tal> revert    # undo previous renames
"""
import re
import sys
from collections import defaultdict

PATH = sys.argv[1] if len(sys.argv) > 1 else 'lib/ui.tal'
MODE = sys.argv[2] if len(sys.argv) > 2 else 'apply'

# New names produced by previous runs -> original names
REVERT_MAP = [
    'color-fill-cell', 'color-text-clip',
    'x-fill-cell', 'x-text-clip',
    'y-fill-cell', 'y-text-clip',
    'loop-fmt-dec', 'loop-parse-dec',
    'done-len', 'done-nth',
    'loop-len', 'loop-nth', 'loop-eq-p',
    'done-tick', 'done-activate-focused', 'done-step-focused',
    'done-cmd-copy', 'done-cmd-paste', 'done-cmd-clear', 'done-cmd-plumb',
    'found-focus-next', 'found-focus-prev',
    'loop-draw-widgets', 'loop-hit-test', 'loop-focus-next',
    'loop-focus-prev', 'loop-kv-save',
    'next-hit-test', 'next-kv-save',
]

lines = open(PATH).read().splitlines(keepends=True)

if MODE == 'revert':
    for new in sorted(REVERT_MAP, key=len, reverse=True):
        lines = [l.replace(f"&{new}", "&" + new.split('-', 1)[0]) for l in lines]
    open(PATH, 'w').write(''.join(lines))
    print(f"reverted {len(REVERT_MAP)} renamed tokens in {PATH}")
    sys.exit(0)

label_re = re.compile(r'^\s*@([\w-]+(?:/[\w-]+)*)')
ref_re = re.compile(r'([.,;:?!])&([\w-]+)')

defs = []  # (line_idx, col, name, parent)
parent = None
for idx, line in enumerate(lines):
    m = label_re.match(line)
    if m:
        parent = m.group(1)
        continue
    for sm in re.finditer(r'&([\w-]+)', line):
        pre = line[:sm.start()].rstrip()
        if pre and pre[-1] in '.,;:?!':
            continue  # ref, not a def
        defs.append((idx, sm.start(1), sm.group(1), parent))

by_key = defaultdict(list)    # (full parent, name) -> sites, for ref resolution
by_scope = defaultdict(list)  # (prefix scope, name) -> sites, for collision detection
for d in defs:
    by_key[(d[3], d[2])].append(d)
    by_scope[(d[3].split('/')[0], d[2])].append(d)
for sites in by_key.values():
    sites.sort()
for sites in by_scope.values():
    sites.sort()

# Assign new names to defs in colliding groups
renames = {}
for (prefix, name), sites in by_scope.items():
    if len(sites) < 2:
        continue
    for idx, col, name, par in sites:
        renames[(idx, col, name)] = f"{name}-{par.split('/')[-1]}"

# Remap refs by same-parent scope resolution
result = []
parent = None
for idx, line in enumerate(lines):
    cur_parent = parent

    def fix(m, idx=idx, parent=cur_parent):
        rune, name = m.group(1), m.group(2)
        sites = by_key.get((parent, name), [])
        if not sites:
            return m.group(0)
        # nearest preceding def in the same parent scope (or on the same line before)
        target = None
        for s_idx, s_col, s_name, s_parent in sites:
            if s_idx < idx or (s_idx == idx and s_col < m.start()):
                target = s_parent
        if target is None:
            target = sites[0][3]  # nearest following def
        for s_idx, s_col, s_name, s_parent in sites:
            if s_parent == parent:
                new = renames.get((s_idx, s_col, name))
                if new:
                    return f"{rune}&{new}"
                return m.group(0)
        return m.group(0)

    new_line = re.sub(ref_re, fix, line)
    result.append(new_line)

    m = label_re.match(line)
    if m:
        parent = m.group(1)

# Apply def renames in reverse order to avoid column drift
for (idx, col, name) in sorted(renames, key=lambda k: (k[0], k[1]), reverse=True):
    line = result[idx]
    result[idx] = line[:col] + renames[(idx, col, name)] + line[col + len(name):]

open(PATH, 'w').write(''.join(result))

for (prefix, name), sites in sorted(by_scope.items()):
    if len(sites) > 1:
        ren = [renames.get((i, c, n), n) for i, c, n, p in sites]
        print(f"{parent} &{name}: -> {', '.join('&' + r for r in ren)}")
