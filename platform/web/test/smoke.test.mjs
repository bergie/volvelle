// SPDX-License-Identifier: EUPL-1.2
// Node smoke test for the Volvelle browser host:
//  1. the assembled smoke ROM runs on the vendored vanilla Uxn core with
//     correct Varvara device behavior (screen request/echo, frame vector,
//     controller key),
//  2. the File device matches the reference semantics (read/write/append/
//     stat/delete/dir listing/sandboxing).

import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = dirname(here)
const require = createRequire(import.meta.url)

let failures = 0
function check(name, cond) {
  if (!cond) {
    failures++
    console.error(`not ok - ${name}`)
  } else {
    console.log(`ok - ${name}`)
  }
}

// --- load the vendored vanilla core into this context (it is a classic script)
{
  const src = await readFile(join(webDir, 'vendor/uxn5/src/uxn.js'), 'utf8')
  vm.runInThisContext(src, { filename: 'uxn.js' })
}
const Uxn = globalThis.Uxn
check('vendored Uxn core loaded', typeof Uxn === 'function')

// --- File device semantics ---------------------------------------------------

async function testFileDevice() {
  const { FileDevice } = await import(join(webDir, 'js/file-device.js'))
  const { VolvelleFs } = await import(join(webDir, 'js/volvelle-fs.js'))

  const emu = { uxn: { dev: new Uint8Array(0x100), ram: new Uint8Array(0x10000) } }
  const fs = new VolvelleFs()
  const file = new FileDevice(emu, 0xa0, fs)
  const dev = emu.uxn.dev
  const ram = emu.uxn.ram

  // DEO2 as the reference core does: high byte to dev[port], hook on port+1
  const deo2 = (port, val) => {
    dev[port] = (val >> 8) & 0xff
    dev[port + 1] = val & 0xff
    file.deo(port)
    file.deo(port + 1)
  }

  // prepare a buffer in RAM at 0x0200
  ram.set(new TextEncoder().encode('hello, volvelle\n'), 0x0200)

  // write a file: name, length, write buffer
  ram.set(new TextEncoder().encode('notes.txt\0'), 0x100)
  deo2(0xa8, 0x0100)
  deo2(0xaa, 16)
  deo2(0xae, 0x0200)
  check('file write reports byte count', (dev[0xa2] << 8 | dev[0xa3]) === 16)
  check('file write persists to fs', new TextDecoder().decode(fs.read('notes.txt')) === 'hello, volvelle\n')

  // append
  ram.set(new TextEncoder().encode('more'), 0x0210)
  dev[0xa7] = 0x01
  deo2(0xaa, 4)
  deo2(0xae, 0x0210)
  check('append extends the file', new TextDecoder().decode(fs.read('notes.txt')) === 'hello, volvelle\nmore')

  // re-read from the start (name write resets the cursor)
  ram.fill(0, 0x0300, 0x0320)
  deo2(0xa8, 0x0100)
  deo2(0xaa, 10)
  deo2(0xac, 0x0300)
  check('read returns bytes', (dev[0xa2] << 8 | dev[0xa3]) === 10)
  check('read lands in ram', new TextDecoder().decode(ram.slice(0x0300, 0x030a)) === 'hello, vol')

  // stat: size 20 = 0x14 as right-aligned 4-byte hex
  deo2(0xaa, 4)
  deo2(0xa4, 0x0400)
  const statText = String.fromCharCode(...ram.slice(0x0400, 0x0404))
  check('stat reports size as hex', statText === '0014')

  // dir listing
  fs.mkdir('spool/')
  fs.write('spool/in/one', new Uint8Array([65]))
  fs.write('spool/out/two', new Uint8Array([66]))
  ram.set(new TextEncoder().encode('spool/\0'), 0x140)
  deo2(0xa8, 0x0140)
  deo2(0xaa, 0x40)
  deo2(0xac, 0x0500)
  const listed = new TextDecoder().decode(ram.slice(0x0500, 0x0500 + (dev[0xa2] << 8 | dev[0xa3])))
  check('dir read lists entries with type', listed.includes('in/\n') && listed.includes('out/\n'))
  check('dir read marks dirs with /', /\t(in|out)\/\n/.test(listed))

  // host-managed spool dotfiles (the .seq counters) never appear in the
  // ROM's directory reads; dotfiles elsewhere list like any file
  fs.write('spool/in/.seq', new Uint8Array([48, 48, 48, 48, 48, 48, 48, 49]))
  fs.mkdir('etc/')
  fs.write('etc/.keeps', new Uint8Array([104, 105]))
  deo2(0xa8, 0x0140)
  deo2(0xaa, 0x40)
  deo2(0xac, 0x0500)
  const spoolListed = new TextDecoder().decode(ram.slice(0x0500, 0x0500 + (dev[0xa2] << 8 | dev[0xa3])))
  check('spool listing hides the .seq counter', !spoolListed.includes('.seq'))
  ram.set(new TextEncoder().encode('etc/\0'), 0x0140)
  deo2(0xa8, 0x0140)
  deo2(0xaa, 0x40)
  deo2(0xac, 0x0500)
  const etcListed = new TextDecoder().decode(ram.slice(0x0500, 0x0500 + (dev[0xa2] << 8 | dev[0xa3])))
  check('non-spool listing still shows dotfiles', etcListed.includes('.keeps'))
  // by-name reads of the hidden counter keep working (host tooling)
  ram.set(new TextEncoder().encode('spool/in/.seq\0'), 0x0140)
  deo2(0xa8, 0x0140)
  deo2(0xaa, 8)
  deo2(0xac, 0x0540)
  check('dotfile read by name still works', (dev[0xa2] << 8 | dev[0xa3]) === 8)

  // delete: operates on the currently-set name, so set it again first
  ram.set(new TextEncoder().encode('notes.txt\0'), 0x100)
  deo2(0xa8, 0x0100)
  dev[0xa6] = 0x01
  file.deo(0xa6)
  check('delete removes the file', fs.read('notes.txt') === null && (dev[0xa2] << 8 | dev[0xa3]) === 1)

  // sandbox: paths cannot escape the working directory
  ram.set(new TextEncoder().encode('../escape.txt\0'), 0x160)
  deo2(0xa8, 0x0160)
  deo2(0xae, 0x0300)
  check('sandbox rejects .. escapes', fs.read('../escape.txt') === null)
}

// --- smoke ROM runtime -------------------------------------------------------

async function testSmokeRom() {
  const rom = new Uint8Array(await readFile(join(webDir, 'roms/smoke/smoke.rom')))
  check('smoke rom exists and is non-trivial', rom.length > 128)
  check('smoke rom opens with metadata registration', rom[0] === 0xa0 && rom[3] === 0x80 && rom[4] === 0x06 && rom[5] === 0x37)

  const { parseMetadata, displayName } = await import(join(webDir, 'js/rom-meta.js'))
  const meta = parseMetadata(rom)
  check('rom metadata parses', meta && displayName(meta) === 'Smoke')
  check('rom declares Varvara 80K', meta.fields[0x56] === 0x50)
  check('rom declares Volvelle 100K', meta.fields[0x57] === 0x64)

  const events = []
  const emu = {
    uxn: null,
    dei(port) {
      if ((port & 0xf0) === 0x20) {
        if (port === 0x22) return this.width >> 8
        if (port === 0x23) return this.width
        if (port === 0x24) return this.height >> 8
        if (port === 0x25) return this.height
      }
      return this.uxn.dev[port]
    },
    width: 0,
    height: 0,
    deo(port, val) {
      this.uxn.dev[port] = val
      if (port === 0x23) this.width = (this.uxn.dev[0x22] << 8) | val
      if (port === 0x25) this.height = (this.uxn.dev[0x24] << 8) | val
      events.push({ port, val })
    }
  }
  const uxn = new Uxn(emu)
  emu.uxn = uxn
  uxn.load(rom)

  // reset vector
  uxn.eval(0x100)
  check('screen width request honored and echoed', emu.width === 320)
  check('screen height request honored and echoed', emu.height === 240)
  check('screen vector registered', (uxn.dev[0x20] << 8 | uxn.dev[0x21]) !== 0)
  check('controller vector registered', (uxn.dev[0x80] << 8 | uxn.dev[0x81]) !== 0)

  // header bar fill happens once during reset
  const headerFill = events.findLast((e) => e.port === 0x2e)
  check('header fill pixel op fired', headerFill?.val === 0xa1)

  // two frames: erase + draw cursor, alternating positions
  const frameVector = uxn.dev[0x20] << 8 | uxn.dev[0x21]
  for (let f = 0; f < 2; f++) {
    events.length = 0
    uxn.eval(frameVector)
    const spriteOps = events.filter((e) => e.port === 0x2f)
    check(`frame ${f} drives exactly two sprite draws`, spriteOps.length === 2)
    check(`frame ${f} redraws cursor`, spriteOps[1]?.val === 0x03)
  }

  // key press leaves a marker
  events.length = 0
  uxn.dev[0x82] = 0
  uxn.dev[0x83] = 65 // 'A' -> column 65 & 0x1f = 1 -> x = 8
  uxn.eval(uxn.dev[0x80] << 8 | uxn.dev[0x81])
  check('controller vector fires on key', events.some((e) => e.port === 0x2f))
  const markerLow = events.findLast((e) => e.port === 0x29)
  check('marker lands at key-derived column', markerLow?.val === 8)
}

async function testLauncherRom() {
  const { parseMetadata, displayName } = await import(join(webDir, 'js/rom-meta.js'))
  const rom = new Uint8Array(await readFile(join(webDir, 'roms/launcher/launcher.rom')))
  check('launcher rom exists', rom.length > 128)
  const meta = parseMetadata(rom)
  check('launcher metadata parses', meta && displayName(meta) === 'Volvelle')

  const { FileDevice } = await import(join(webDir, 'js/file-device.js'))
  const { VolvelleFs, SubFs } = await import(join(webDir, 'js/volvelle-fs.js'))

  const fs = new VolvelleFs()
  fs.write('apps/launcher/apps.txt', new TextEncoder().encode('smoke\neditor\n'))
  const emu = { uxn: { dev: new Uint8Array(0x100), ram: new Uint8Array(0x10000) } }
  const file = new FileDevice(emu, 0xa0, new SubFs(fs, 'apps/launcher'))
  emu.dei = (port) => emu.uxn.dev[port]
  emu.deo = (port, val) => {
    emu.uxn.dev[port] = val
    if ((port & 0xf0) === 0xa0) file.deo(port)
  }
  const uxn = new Uxn(emu)
  emu.uxn = uxn
  uxn.load(rom)
  uxn.eval(0x100)
  check('launcher parsed both apps', emu.uxn.ram[3] === 2)

  // Enter writes the selected id to `launch`
  uxn.dev[0x82] = 0
  uxn.dev[0x83] = 0x0d
  uxn.eval(uxn.dev[0x80] << 8 | uxn.dev[0x81])
  check('launch file carries the first entry', new TextDecoder().decode(fs.read('apps/launcher/launch') ?? new Uint8Array(0)) === 'smoke')

  // Down moves the cursor, Enter launches the second entry
  uxn.dev[0x83] = 0
  uxn.dev[0x82] = 0x20
  uxn.eval(uxn.dev[0x80] << 8 | uxn.dev[0x81])
  uxn.dev[0x82] = 0
  uxn.dev[0x83] = 0x0d
  uxn.eval(uxn.dev[0x80] << 8 | uxn.dev[0x81])
  check('Down+Enter launches the second entry', new TextDecoder().decode(fs.read('apps/launcher/launch') ?? new Uint8Array(0)) === 'editor')

  // Esc halts with System/state 0x80
  uxn.dev[0x82] = 0
  uxn.dev[0x83] = 0x1b
  uxn.eval(uxn.dev[0x80] << 8 | uxn.dev[0x81])
  check('Esc halts via System/state', emu.uxn.dev[0x0f] === 0x80)
}

// --- single-ROM app PWAs -----------------------------------------------------

// The generated apps/<id>/ PWA dirs must agree with the ROM metadata they
// were generated from: manifest name/description and the extracted 24x24 icon.
async function testAppPwas() {
  const { parseMetadata, displayName, describe } = await import(join(webDir, 'js/rom-meta.js'))
  const ids = ['edit', 'calculator', 'ui-gallery', 'notes']
  const index = JSON.parse(await readFile(join(webDir, 'roms/index.json'), 'utf8'))
  check('index lists exactly the built-in apps', JSON.stringify(index.roms.map((r) => r.id)) === JSON.stringify(['launcher', ...ids]))
  for (const id of ids) {
    const rom = new Uint8Array(await readFile(join(webDir, `roms/${id}/${id}.rom`)))
    const meta = parseMetadata(rom)
    const manifest = JSON.parse(await readFile(join(webDir, `apps/${id}/manifest.webmanifest`), 'utf8'))
    check(`${id} app manifest name matches ROM metadata`, manifest.name === displayName(meta))
    check(`${id} app manifest description matches ROM metadata`, manifest.description === (describe(meta) || 'Volvelle app'))
    check(`${id} app manifest is standalone with its own scope`, manifest.display === 'standalone' && manifest.scope === './')
    const page = await readFile(join(webDir, `apps/${id}/index.html`), 'utf8')
    check(`${id} app page binds the single-ROM element`, page.includes(`<volvelle-app rom="${id}" rom-src=`))
    const sw = await readFile(join(webDir, `apps/${id}/sw.js`), 'utf8')
    check(`${id} app service worker precaches its ROM`, sw.includes(`'../../roms/${id}/${id}.rom'`))
    const icon = await readFile(join(webDir, `apps/${id}/icon.svg`), 'utf8')
    const iconAddr = meta.fields[0x83]
    if (iconAddr) {
      const off = iconAddr - 0x100
      const iconBytes = rom.slice(off, off + 144)
      // every lit metadata pixel must appear as a 1x1 rect in the generated svg
      let lit = 0
      for (let ty = 0; ty < 3; ty++) {
        for (let tx = 0; tx < 3; tx++) {
          for (let row = 0; row < 8; row++) {
            const ch1 = iconBytes[(ty * 3 + tx) * 16 + row]
            const ch2 = iconBytes[(ty * 3 + tx) * 16 + 8 + row]
            for (let col = 0; col < 8; col++) {
              if ((((ch2 >> (7 - col)) & 1) << 1) | ((ch1 >> (7 - col)) & 1)) {
                lit++
                const px = `${tx * 8 + col}`
                const py = `${ty * 8 + row}`
                if (!icon.includes(`x="${px}" y="${py}"`)) {
                  check(`${id} icon pixel ${px},${py} present in svg`, false)
                  return
                }
              }
            }
          }
        }
      }
      check(`${id} icon svg matches the metadata bitmap (${lit} pixels)`, lit > 0)
      const maskable = await readFile(join(webDir, `apps/${id}/icon-maskable.svg`), 'utf8')
      const countRects = (s) => (s.match(/<rect /g) ?? []).length
      // maskable = the icon rects plus one full-bleed background rect
      check(`${id} maskable icon keeps the same pixels`, countRects(maskable) === countRects(icon) + 1)
    } else {
      // no metadata icon: the generator falls back to a monogram tile
      const letter = manifest.name[0].toUpperCase()
      check(`${id} icon falls back to a monogram tile`, icon.includes(`>${letter}</text>`))
    }
  }
}

// --- manifest table parsing (metadata tag 0xa0) -----------------------------

async function testManifestParsing() {
  const rom = new Uint8Array(await readFile(join(webDir, 'test/manifest-fixture.rom')))
  const { parseMetadata, parseManifest, formatBinding, displayName } = await import(join(webDir, 'js/rom-meta.js'))

  const meta = parseMetadata(rom)
  check('fixture metadata parses', meta && displayName(meta) === 'Test')
  check('fixture manifest present', !!meta.manifest)
  const cats = meta.manifest?.categories ?? []
  check('fixture has two categories', cats.length === 2)
  check('category names decode', cats[0]?.name === 'Main' && cats[1]?.name === 'Edit')

  const main = cats[0]?.entries ?? []
  check('Main category has two entries', main.length === 2)
  check('Alt+E entry decodes', main[0]?.mod === 0x02 && main[0]?.key === 0x65 && main[0]?.label === 'Edit')
  check('Alt+S entry decodes', main[1]?.mod === 0x02 && main[1]?.key === 0x73 && main[1]?.label === 'Save')

  const edit = cats[1]?.entries ?? []
  check('Edit category has arrow and letter entries', edit.length === 2)
  check('Ctrl+X entry decodes', edit[0]?.mod === 0x01 && edit[0]?.key === 0x78 && edit[0]?.label === 'Cut')
  check('Up arrow entry decodes', edit[1]?.mod === 0x10 && edit[1]?.key === 0x00 && edit[1]?.label === 'Up')

  check('formatBinding renders Alt+E', formatBinding(main[0]) === 'Alt+E')
  check('formatBinding renders Ctrl+X', formatBinding(edit[0]) === 'Ctrl+X')
  check('formatBinding renders arrow buttons', formatBinding(edit[1]) === 'Up')

  // direct parseManifest API and malformed-table hardening
  const tableAddr = meta.fields[0xa0]
  check('manifest field points at the table', parseManifest(rom, tableAddr) !== null)
  check('parseManifest rejects out-of-range pointer', parseManifest(rom, 0xffff) === null)
  const truncated = rom.slice(0, tableAddr - 0x100 + 3)
  check('parseManifest survives a truncated table', (parseManifest(truncated, tableAddr)?.categories?.length ?? 0) <= 1)
  const garbage = rom.slice()
  garbage[tableAddr - 0x100] = 0xff
  check('parseManifest survives a bogus length byte', parseManifest(garbage, tableAddr) !== undefined)

  // ROMs without a manifest field parse cleanly with manifest = null
  const launcher = new Uint8Array(await readFile(join(webDir, 'roms/launcher/launcher.rom')))
  check('launcher has no manifest yet', parseMetadata(launcher)?.manifest === null)
}

try {
  await testFileDevice()
  await testSmokeRom()
  await testManifestParsing()
  await testLauncherRom()
  await testAppPwas()
} catch (err) {
  console.error('test crashed:', err)
  failures++
}

if (failures) {
  console.error(`${failures} failure(s)`)
  process.exit(1)
}
console.log('all smoke tests passed')
