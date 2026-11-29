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
    const s = new TextDecoder().decode(rom.subarray(p, end))
    strings.push(s)
    p = end + 1
    // Hundred-Rabbits style packs name/author/date/description into one
    // 0a-separated string; Volvelle ROMs use four NUL-terminated strings.
    if (i === 0 && s.includes('\n')) break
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
    fields,
    manifest: fields[0xa0] != null ? parseManifest(rom, fields[0xa0]) : null
  }
}

// Read a NUL-terminated string at the given ROM memory address.
function readString(rom, addr) {
  const off = addr - 0x100
  if (off < 0 || off >= rom.length) return null
  let end = off
  while (end < rom.length && rom[end] !== 0) end++
  return new TextDecoder().decode(rom.subarray(off, end))
}

// Decode a manifest table (metadata tag 0xa0) statically from ROM bytes.
// Byte layout pinned against the upstream manifest.tal usage
// (~rabbits/nebu), verified against uxnasm output:
//   table:    category* 0x00
//   category: [len][name-ptr u16][entries ...]
//     len is the offset from category+1 to the last entry byte, so the
//     entries occupy (len - 1) bytes from category+3 and the next
//     category begins at category + len + 2
//   entry:    [mod][key][routine u16][label u16]
//     mod is a Controller/button modifier byte (01 Ctrl, 02 Alt,
//     04 Shift, 10/20/40/80 arrows with key 00); label points at a
//     NUL-terminated display string in the ROM (0 = no label)
export function parseManifest(rom, addr) {
  if (!Number.isInteger(addr) || addr < 0x100 || addr > rom.length + 0x100) return null
  let p = addr - 0x100
  const categories = []
  while (p < rom.length) {
    const len = rom[p++]
    if (len === 0) break
    if (p + 2 > rom.length) return null
    const name = readString(rom, (rom[p] << 8) | rom[p + 1])
    const entries = []
    const end = p + len // offset of the last entry byte, inclusive
    for (let q = p + 2; q + 5 <= end && q + 5 < rom.length; q += 6) {
      const labelAddr = (rom[q + 4] << 8) | rom[q + 5]
      entries.push({
        mod: rom[q],
        key: rom[q + 1],
        fn: (rom[q + 2] << 8) | rom[q + 3],
        label: labelAddr ? readString(rom, labelAddr) : null
      })
    }
    categories.push({ name, entries })
    p = p + len + 1
  }
  return { categories }
}

// Human-readable binding for a manifest entry, e.g. `Alt+E`, `Ctrl+X`,
// `Left` (arrow-button entries carry no key byte).
export function formatBinding(entry) {
  const mods = []
  if (entry.mod & 0x01) mods.push('Ctrl')
  if (entry.mod & 0x02) mods.push('Alt')
  if (entry.mod & 0x04) mods.push('Shift')
  const arrows = { 0x10: 'Up', 0x20: 'Down', 0x40: 'Left', 0x80: 'Right' }
  const arrow = arrows[entry.mod & 0xf0]
  if (arrow && !entry.key) return [...mods, arrow].join('+')
  const key = entry.key ? String.fromCharCode(entry.key).toUpperCase() : ''
  return [...mods, key].join('+')
}

// Display name: the first line of the metadata name string.
export function displayName(meta) {
  return (meta?.name ?? '').split('\n')[0].trim() || 'ROM'
}

// Human description for app listings: ROMs that declare the Volvelle platform
// degree (0x57) carry a separate description string; others (Hundred Rabbits
// style) pack a subtitle into the name block's second line.
export function describe(meta) {
  if (meta?.fields?.[0x57] != null && meta.description) {
    return meta.description.split('\n')[0].trim()
  }
  return (meta?.name ?? '').split('\n')[1]?.trim() || ''
}
