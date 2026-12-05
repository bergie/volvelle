// SPDX-License-Identifier: EUPL-1.2
// Node test for the notes logbook ROM: the add path (draft -> log append ->
// spool job), the standalone/hosted discovery, and the receipt consumption.

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = dirname(here)
const require = createRequire(import.meta.url)

// load the vendored vanilla core into this context (it is a classic script)
{
  const src = await readFile(join(webDir, 'vendor/uxn5/src/uxn.js'), 'utf8')
  const vm = await import('node:vm')
  vm.runInThisContext(src, { filename: 'uxn.js' })
}
const Uxn = globalThis.Uxn

// boot the ROM in a fresh emulator with a File device rooted at apps/notes,
// the way the host does: screen size set before the reset vector runs
const bootNotes = async (fs) => {
  const rom = new Uint8Array(await readFile(join(webDir, 'roms/notes/notes.rom')))
  const { FileDevice } = await import(join(webDir, 'js/file-device.js'))
  const { SubFs } = await import(join(webDir, 'js/volvelle-fs.js'))
  const emu = { uxn: { dev: new Uint8Array(0x100), ram: new Uint8Array(0x10000) } }
  const file = new FileDevice(emu, 0xa0, new SubFs(fs, 'apps/notes'))
  emu.dei = (port) => emu.uxn.dev[port]
  emu.deo = (port, val) => {
    emu.uxn.dev[port] = val
    if ((port & 0xf0) === 0xa0) file.deo(port)
  }
  const uxn = new Uxn(emu)
  emu.uxn = uxn
  // the host sizes the screen before vectors fire; without this the
  // menubar draw loops forever on a zero width
  emu.uxn.dev[0x22] = 320 >> 8
  emu.uxn.dev[0x23] = 320 & 0xff
  emu.uxn.dev[0x24] = 240 >> 8
  emu.uxn.dev[0x25] = 240 & 0xff
  uxn.load(rom)
  uxn.eval(0x100)
  return { emu, uxn }
}

const key = (uxn, c) => {
  uxn.dev[0x82] = 0
  uxn.dev[0x83] = c
  uxn.eval(uxn.dev[0x80] << 8 | uxn.dev[0x81])
}

test('notes ROM: add appends the log and queues a job', async () => {
  const { VolvelleFs } = await import(join(webDir, 'js/volvelle-fs.js'))
  const fs = new VolvelleFs()
  const { emu, uxn } = await bootNotes(fs)

  // type the draft, then Enter commits it
  for (const c of 'berth') key(uxn, c.charCodeAt(0))
  key(uxn, 0x0d)
  // a frame settles the dirty redraws
  const frameVector = uxn.dev[0x20] << 8 | uxn.dev[0x21]
  for (let f = 0; f < 4; f++) uxn.eval(frameVector)

  const log = fs.read('apps/notes/notes/log.md')
  assert.ok(log, 'the log file was written')
  assert.equal(new TextDecoder().decode(log), '- berth\n')
  const job = fs.read('apps/notes/spool/out/notes/00000001.msg')
  assert.ok(job, 'the spool job was queued')
  const body = new TextDecoder().decode(job)
  assert.ok(body.includes('schema: notes/entry'), 'job schema header')
  assert.ok(body.includes('text: berth'), 'job carries the entry text')
  assert.ok(body.length < 200, 'the job length is the buffer size, not garbage')

  // a second add continues the sequence
  for (const c of 'row 2') key(uxn, c.charCodeAt(0))
  key(uxn, 0x0d)
  const job2 = fs.read('apps/notes/spool/out/notes/00000002.msg')
  assert.ok(job2, 'the second job continues the sequence')
  assert.ok(emu.uxn.wst.ptr < 4, 'no runaway stack leak across adds')
})

test('notes ROM: the hosted spooler is discovered at reset', async () => {
  const { VolvelleFs } = await import(join(webDir, 'js/volvelle-fs.js'))
  const fs = new VolvelleFs()
  fs.write('apps/notes/spool/ctl', new TextEncoder().encode('status=online\nroute=notes state=local\n'))
  const { uxn } = await bootNotes(fs)
  // spool-live is the ROM's zero-page hosted flag (0x0001)
  assert.equal(uxn.ram[0x01], 1, 'spool/ctl present marks the spooler live')
})

test('notes ROM: receipts are consumed', async () => {
  const { VolvelleFs } = await import(join(webDir, 'js/volvelle-fs.js'))
  const fs = new VolvelleFs()
  fs.write('apps/notes/spool/ctl', new TextEncoder().encode('status=online\nroute=notes state=local\n'))
  fs.write('apps/notes/spool/in/notes/00000001.msg', new TextEncoder().encode('id: 00000001\nschema: notes/receipt\n\naction: ack\n--end--\n'))
  const { emu, uxn } = await bootNotes(fs)

  // two seconds of frames trigger the 1/sec receipt poll
  const frameVector = uxn.dev[0x20] << 8 | uxn.dev[0x21]
  for (let f = 0; f < 120; f++) uxn.eval(frameVector)

  const left = fs.read('apps/notes/spool/in/notes/00000001.msg')
  assert.equal(left, null, 'the receipt was consumed')
  assert.ok(emu.uxn.wst.ptr < 4, 'no runaway stack leak across polls')
})
