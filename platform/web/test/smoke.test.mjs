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

  
// prepare a buffer in RAM at 0x0200
  
ram.set(new TextEncoder().encode('hello, volvelle\n'), 0x0200)

  
// write a file: name, length, write port
  
ram.set(new TextEncoder().encode('notes.txt\0'), 0x100)
  
dev[0xa8] = 0x01
  
dev[0xa9] = 0x00
  
dev[0xaa] = 0x00
  
dev[0xab] = 0x10 // length 16
  
dev[0xae] = 0x02
  
dev[0xaf] = 0x00
  
file.deo(0xa8)
  
file.deo(0xaa)
  
file.deo(0xae)
  
check('file write reports byte count', (dev[0xa2] << 8 | dev[0xa3]) === 16)
  
check('file write persists to fs', new TextDecoder().decode(fs.read('notes.txt')) === 'hello, volvelle\n')

  
// append
  
ram.set(new TextEncoder().encode('more'), 0x0210)
  
dev[0xa7] = 0x01
  
dev[0xaa] = 0x00
  
dev[0xab] = 0x04
  
dev[0xae] = 0x02
  
dev[0xaf] = 0x10
  
file.deo(0xaa)
  
file.deo(0xae)
  
check('append extends the file', new TextDecoder().decode(fs.read('notes.txt')) === 'hello, volvelle\nmore')

  
// re-read from the start (name write resets the cursor)
  
ram.fill(0, 0x0300, 0x0320)
  
dev[0xa8] = 0x01
  
dev[0xa9] = 0x00
  
dev[0xaa] = 0x00
  
dev[0xab] = 0x0a
  
dev[0xac] = 0x03
  
dev[0xad] = 0x00
  
file.deo(0xa8)
  
file.deo(0xaa)
  
file.deo(0xac)
  
check('read returns bytes', (dev[0xa2] << 8 | dev[0xa3]) === 10)
  
check('read lands in ram', new TextDecoder().decode(ram.slice(0x0300, 0x030a)) === 'hello, vol')

  
// stat: size 18 = 0x12 as right-aligned 4-byte hex
  
dev[0xa4] = 0x04
  
dev[0xa5] = 0x00
  
dev[0xaa] = 0x00
  
dev[0xab] = 0x04
  
file.deo(0xaa)
  
file.deo(0xa4)
  
const statText = String.fromCharCode(...ram.slice(0x0400, 0x0404))
  
check('stat reports size as hex', statText === '0014')

  
// dir listing
  
fs.mkdir('spool/')
  
fs.write('spool/in/one', new Uint8Array([65]))
  
fs.write('spool/out/two', new Uint8Array([66]))
  
ram.set(new TextEncoder().encode('spool/\0'), 0x140)
  
dev[0xa8] = 0x01
  
dev[0xa9] = 0x40
  
dev[0xaa] = 0x00
  
dev[0xab] = 0x40
  
dev[0xac] = 0x05
  
dev[0xad] = 0x00
  
file.deo(0xa8)
  
file.deo(0xaa)
  
file.deo(0xac)
  
const listed = new TextDecoder().decode(ram.slice(0x0500, 0x0500 + (dev[0xa2] << 8 | dev[0xa3])))
  
check('dir read lists entries with type', listed.includes('in/\n') && listed.includes('out/\n'))
  
check('dir read marks dirs with /', /\t(in|out)\/\n/.test(listed))

  
// delete: operates on the currently-set name, so set it again first
  
ram.set(new TextEncoder().encode('notes.txt\0'), 0x100)
  
dev[0xa8] = 0x01
  
dev[0xa9] = 0x00
  
file.deo(0xa8)
  
dev[0xa6] = 0x01
  
file.deo(0xa6)
  
check('delete removes the file', fs.read('notes.txt') === null && (dev[0xa2] << 8 | dev[0xa3]) === 1)

  
// sandbox: paths cannot escape the working directory
  
ram.set(new TextEncoder().encode('../escape.txt\0'), 0x160)
  
dev[0xa8] = 0x01
  
dev[0xa9] = 0x60
  
file.deo(0xa8)
  
dev[0xae] = 0x00
  
dev[0xaf] = 0x01
  
file.deo(0xae)
  
check('sandbox rejects .. escapes', fs.read('../escape.txt') === null)
}

// --- smoke ROM runtime -------------------------------------------------------

async function testSmokeRom() {
  
const rom = new Uint8Array(await readFile(join(webDir, 'roms/smoke/smoke.rom')))
  
check('smoke rom exists and is non-trivial', rom.length > 128)
  
check('smoke rom opens with metadata registration', rom[0] === 0xa0 && rom[3] === 0x80 && rom[4] === 0x06 && rom[5] === 0x37)

  
const { parseMetadata } = await import(join(webDir, 'js/rom-meta.js'))
  
const meta = parseMetadata(rom)
  
check('rom metadata parses', meta && meta.name === 'Smoke')
  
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

try {
  
await testFileDevice()
  
await testSmokeRom()
} catch (err) {
  
console.error('test crashed:', err)
  
failures++
}

if (failures) {
  
console.error(`${failures} failure(s)`)
  
process.exit(1)
}
console.log('all smoke tests passed')
