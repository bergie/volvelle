// SPDX-License-Identifier: EUPL-1.2
// Generate roms/index.json from the built-in apps' ROM metadata blocks.
// Usage: node tools/rom-index.mjs <rom-name>... (writes index.json to stdout)

import { readFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseMetadata, displayName, describe } from '../js/rom-meta.js'

const webDir = dirname(dirname(fileURLToPath(import.meta.url)))

const entries = []
for (const id of process.argv.slice(2)) {
  const rom = new Uint8Array(await readFile(join(webDir, 'roms', id, `${id}.rom`)))
  const meta = parseMetadata(rom) ?? {}
  entries.push({ id, name: displayName(meta), description: describe(meta) })
}

console.log(JSON.stringify({ roms: entries }, null, '\t'))
