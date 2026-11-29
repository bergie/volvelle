// SPDX-License-Identifier: EUPL-1.2
// Generate roms/index.json from the built-in apps' ROM metadata blocks.
// Usage: node tools/rom-index.mjs <rom-name>... (writes index.json to stdout)

import { readFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseMetadata, displayName, describe, formatBinding } from '../js/rom-meta.js'

const webDir = dirname(dirname(fileURLToPath(import.meta.url)))

const entries = []
for (const id of process.argv.slice(2)) {
  const rom = new Uint8Array(await readFile(join(webDir, 'roms', id, `${id}.rom`)))
  const meta = parseMetadata(rom) ?? {}
  const entry = { id, name: displayName(meta), description: describe(meta) }
  // menu categories come from the manifest table (tag 0xa0), when present
  if (meta.manifest?.categories?.length) {
    entry.menus = meta.manifest.categories.map((cat) => ({
      name: cat.name,
      verbs: cat.entries.map((e) => ({ binding: formatBinding(e), label: e.label ?? '' }))
    }))
  }
  entries.push(entry)
}

console.log(JSON.stringify({ roms: entries }, null, '\t'))
