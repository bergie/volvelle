// SPDX-License-Identifier: EUPL-1.2
// Parse Varvara ROM metadata: the ROM registers `;meta #06 DEO2` at 0x0100
// (bytes a0 hb lb 80 06 37); the meta block is version byte, four
// NUL-terminated strings (name, author, date, description), then a count of
// tagged short fields (56 = Varvara degree, 57 = Volvelle platform degree,
// 83 = 24x24 icon address).

export function parseMetadata(rom) {
  
if (rom.length < 8) return null
  
// the rom file starts at memory 0x0100; the registration is its first op
  
if (rom[0] !== 0xa0 || rom[3] !== 0x80 || rom[4] !== 0x06 || rom[5] !== 0x37) return null
  
const addr = (rom[1] << 8) | rom[2]
  
const meta = addr - 0x100
  
if (meta < 0 || meta >= rom.length) return null
  
let p = meta
  
const version = rom[p++]
  
const strings = []
  
for (let i = 0; i < 4 && p < rom.length; i++) {
  
  
let end = p
  
  
while (end < rom.length && rom[end] !== 0) end++
  
  
strings.push(new TextDecoder().decode(rom.subarray(p, end)))
  
  
p = end + 1
  
}
  
const fields = {}
  
if (p < rom.length) {
  
  
const count = rom[p++]
  
  
for (let i = 0; i < count && p + 2 < rom.length; i++) {
  
  
  
const tag = rom[p++]
  
  
  
fields[tag] = (rom[p] << 8) | rom[p + 1]
  
  
  
p += 2
  
  
}
  
}
  
return {
  
  
version,
  
  
name: strings[0] || 'ROM',
  
  
author: strings[1] || '',
  
  
date: strings[2] || '',
  
  
description: strings[3] || '',
  
  
fields
  
}
}
