// SPDX-License-Identifier: EUPL-1.2
// Generate roms/index.json from the assembled ROMs' metadata blocks.
// Usage: node tools/rom-index.mjs <rom-name>... (writes index.json to stdout)

import { readFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const webDir = dirname(dirname(fileURLToPath(import.meta.url)))

function parseName(rom) {
  if (rom.length < 6) return null
  // the rom file starts at memory 0x0100; the registration is its first op
  if (rom[0] !== 0xa0 || rom[3] !== 0x80 || rom[4] !== 0x06 || rom[5] !== 0x37) return null
  const addr = (rom[1] << 8) | rom[2]
  const meta = addr - 0x100
  if (meta < 0 || meta >= rom.length) return null
  let p = meta + 1 // version byte
  let end = p
  while (end < rom.length && rom[end] !== 0) end++
  // display name = the first line of the metadata text
  const text = new TextDecoder().decode(rom.subarray(p, end))
  return text.split('\n')[0]
}

const entries = []
for (const id of process.argv.slice(2)) {
  const rom = new Uint8Array(await readFile(join(webDir, 'roms', id, id + '.rom')))
  entries.push({ id, name: parseName(rom) ?? id, description: 'Volvelle utility' })
}

console.log(JSON.stringify({ roms: entries }, null, '\t'))
