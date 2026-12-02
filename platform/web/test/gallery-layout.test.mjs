// SPDX-License-Identifier: EUPL-1.2
// Layout regression test for the widget toolkit (lib/ui.tal) driving the
// gallery ROM on the repo's own Volvelle runtime.
//
// Guards the recurring "list overflows its sibling band" regression class:
// at every zoom scale and several viewport sizes, scrolling the list must
// never wipe the action header or the buttons, never paint list items over
// other widgets, and the visible item count must respect the next
// widget's band (the cap clamp).

import { readFile, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const webDir = dirname(here)
const require = createRequire(import.meta.url)

let failures = 0
function check(name, cond, detail = '') {
  if (!cond) {
    failures++
    console.error(`not ok - ${name}${detail ? ` (${detail})` : ''}`)
  } else {
    console.log(`ok - ${name}`)
  }
}

// --- the vendored vanilla Uxn core + uxn5 devices, as the browser loads them
{
  const stubEl = {
    getContext: () => ({ putImageData() {}, canvas: { width: 0, height: 0 } }),
    addEventListener() {},
    style: {},
  }
  globalThis.document = { getElementById: () => stubEl }
  globalThis.window = { addEventListener() {}, location: { search: '', hash: '' } }
  globalThis.ImageData = class {
    constructor(data, width, height) { this.data = data; this.width = width; this.height = height }
  }
  for (const f of ['uxn.js', 'devices/system.js', 'devices/console.js', 'devices/screen.js', 'devices/datetime.js', 'devices/mouse.js']) {
    const src = readFileSync(join(webDir, 'vendor/uxn5/src', f), 'utf8')
    vm.runInThisContext(src, { filename: f })
  }
}
const Uxn = globalThis.Uxn
check('vendored Uxn core loaded', typeof Uxn === 'function')

const { Volvelle } = await import(join(webDir, 'js/volvelle-emu.js'))
const { VolvelleFs } = await import(join(webDir, 'js/volvelle-fs.js'))

// --- ROM + symbol table ------------------------------------------------------
const romPath = join(webDir, 'roms/ui-gallery/ui-gallery.rom')
const rom = readFileSync(romPath)
const sym = readFileSync(romPath + '.sym')

// uxnasm .sym: big-endian 16-bit address, NUL-terminated name, repeating
const syms = {}
for (let i = 0; i + 2 < sym.length;) {
  const addr = (sym[i] << 8) | sym[i + 1]
  const end = sym.indexOf(0, i + 2)
  if (end < 0) break
  const name = sym.toString('latin1', i + 2, end)
  if (!(name in syms)) syms[name] = addr
  i = end + 1
}
check('symbol ui/tl-nxt present', syms['ui/tl-nxt'] !== undefined)
check('symbol ui/scale-cycle present', syms['ui/scale-cycle'] !== undefined)
check('symbol ui-zp/cell-h present', syms['ui-zp/cell-h'] !== undefined)
check('symbol ui-zp/widget-h present', syms['ui-zp/widget-h'] !== undefined)
check('symbol ui-zp/inter present', syms['ui-zp/inter'] !== undefined)
// the tl- scratch block is declared contiguously
// (… tl-cap, tl-tw, tl-nxt …), so the neighbors anchor off tl-nxt —
// the standalone sym lookups for these names are unreliable because
// uxnasm also emits address-annotated junk entries for references
const tlNxtAddr = syms['ui/tl-nxt']
const tlCapAddr = tlNxtAddr - 2
const tlWrowAddr = tlNxtAddr - 6

// --- machine -----------------------------------------------------------------
const volvelle = new Volvelle(new VolvelleFs())
await volvelle.init()
volvelle.start(rom)
const uxn = volvelle.uxn
const ram = uxn.ram
const dev = uxn.dev

const peek = (name) => ram[syms[name]]
const peekTlCap = () => ram[tlCapAddr]
const peekTlWrow = () => ram[tlWrowAddr]
const peekShort = (name) => (ram[syms[name]] << 8) | ram[syms[name] + 1]

function screenVector() {
  return (dev[0x20] << 8) | dev[0x21]
}
function runFrames(n = 2) {
  for (let i = 0; i < n; i++) volvelle.tick()
}
function tap(x, y) {
  dev[0x92] = x >> 8; dev[0x93] = x & 0xff
  dev[0x94] = y >> 8; dev[0x95] = y & 0xff
  dev[0x96] = 1
  uxn.eval((dev[0x90] << 8) | dev[0x91])
  dev[0x96] = 0
  uxn.eval((dev[0x90] << 8) | dev[0x91])
  volvelle.tick()
}
function key(code) {
  dev[0x82] = code
  uxn.eval((dev[0x80] << 8) | dev[0x81])
  dev[0x82] = 0
  uxn.eval((dev[0x80] << 8) | dev[0x81])
  volvelle.tick()
}
function cycleScale() {
  uxn.eval(syms['ui/scale-cycle'])
  volvelle.tick()
}

// per-row ink counts of the composited RGBA frame
function rowInk(y) {
  const px = volvelle.screen.pixels
  let n = 0
  for (let x = 0; x < volvelle.screen.width; x++) {
    // two-tone palette: ink and hairlines are dark, paper is white
    if (px[(y * volvelle.screen.width + x) * 4] < 128) n++
  }
  return n
}
function bandInk(y0, y1) {
  let total = 0
  for (let y = y0; y < y1; y++) total += rowInk(y)
  return total
}

// --- invariants --------------------------------------------------------------

// hdr-actions (descriptor row 12) and the buttons (row 13): each interactive
// widget occupies `inter` grid rows from its row's pixel origin
function bandBounds(row) {
  const cellH = peek('ui-zp/cell-h')
  const inter = peek('ui-zp/inter')
  const widgetH = peek('ui-zp/widget-h')
  const y0 = row * inter * cellH
  return { y0, y1: y0 + widgetH - 1 }
}

// the dead strip: between the buttons band and the screen bottom — only the
// separator rule and the menu bar live there; list items must never reach it
function deadStrip() {
  const h = volvelle.screen.height
  const widgetH = peek('ui-zp/widget-h')
  const buttons = bandBounds(13)
  // start past the focused button's fill bleed (inter rows can reach a
  // few px past the nominal band edge at compact)
  return { y0: buttons.y1 + 8, y1: h - widgetH }
}

function checkChromeIntact(tag, baseline, buttonTap = false) {
  const ha = bandBounds(12)
  const btn = bandBounds(13)
  const haInk = bandInk(ha.y0, ha.y1 + 1)
  const btnInk = bandInk(btn.y0, btn.y1)
  // two-sided: a wipe collapses the ink, an overflowing list inflates it.
  // a tap on the button itself legitimately draws the focused fill
  check(`${tag}: action header band intact`, Math.abs(haInk - baseline.ha) <= baseline.ha * 0.25 + 8, `baseline ${baseline.ha}, now ${haInk}`)
  if (buttonTap) {
    check(`${tag}: focused button fill drawn`, btnInk >= baseline.btn * 0.8 && btnInk <= baseline.btn * 3 + 200, `baseline ${baseline.btn}, now ${btnInk}`)
  } else {
    check(`${tag}: buttons band intact`, Math.abs(btnInk - baseline.btn) <= baseline.btn * 0.25 + 8, `baseline ${baseline.btn}, now ${btnInk}`)
  }
  // the dead strip: baseline holds the separator; a save tap also shows
  // the confirmation toast in this row — bounded growth, not a flood
  const dead0 = deadStrip()
  const deadInk = bandInk(dead0.y0, dead0.y1)
  const toastSlack = buttonTap ? 900 : 0
  check(`${tag}: dead strip clean`, deadInk <= baseline.dead + baseline.dead * 0.2 + 4 + toastSlack, `baseline ${baseline.dead}, now ${deadInk}`)
}

// --- scale/viewport matrix ---------------------------------------------------
const viewports = [
  [320, 240],
  [508, 374],
  [1016, 749],
]
const scaleNames = ['compact', 'standard', 'large']

for (const [vw, vh] of viewports) {
  volvelle.screen.resize(vw, vh, 1)
  for (const scaleName of scaleNames) {
    // cycle until the zoom step matches (compact → standard → large → …)
    const target = { compact: 0, standard: 1, large: 2 }[scaleName]
    for (let i = 0; i < 3; i++) {
      if (peek('ui-zp/font-scale') === target) break
      cycleScale()
      runFrames(2)
    }
    check(`${scaleName} ${vw}x${vh}: zoom step reached`, peek('ui-zp/font-scale') === target)
    runFrames(2)

    // baseline: chrome ink at this scale/viewport
    const ha = bandBounds(12)
    const btn = bandBounds(13)
    const dead = deadStrip()
    const baseline = {
      ha: bandInk(ha.y0, ha.y1 + 1),
      btn: bandInk(btn.y0, btn.y1),
      dead: bandInk(dead.y0, dead.y1),
    }
    if (ha.y1 < vh) {
      check(`${scaleName} ${vw}x${vh}: header rendered at boot`, baseline.ha > 40, `ink ${baseline.ha}`)
    }
    // the large-tier form has no buttons row: the menu bar carries the verbs
    if (scaleName !== 'large' && btn.y1 < vh) {
      check(`${scaleName} ${vw}x${vh}: buttons rendered at boot`, baseline.btn > 40, `ink ${baseline.btn}`)
    }
    check(`${scaleName} ${vw}x${vh}: list cap bounded by the viewport`, peekTlCap() <= Math.ceil(vh / peek('ui-zp/cell-h')) + 2, `cap ${peekTlCap()}`)

    // scroll the list through the whole selection with the arrows
    for (let step = 0; step < 7; step++) {
      key(20) // down
      checkChromeIntact(`${scaleName} ${vw}x${vh} down ${step + 1}`, baseline)
    }
    for (let step = 0; step < 7; step++) {
      key(19) // up
    }
    runFrames(2)

    // tap two list rows and the action button: focus must land on the
    // tapped widget, selection must follow, and the chrome must survive
    tap(200, bandBounds(8).y0 + 2)
    console.error(`    leak-meter list tap: wst ${uxn.wst.ptr}`)
    checkChromeIntact(`${scaleName} ${vw}x${vh} list tap`, baseline, false, scaleName === 'large')
    if (scaleName !== 'large') {
      tap(40, bandBounds(13).y0 + 2)
      console.error(`    leak-meter button tap: wst ${uxn.wst.ptr}`)
      // the focused button draws its fill: the band ink grows, then the
      // toast fades — either way the core must stay alive and sane
      check(`${scaleName} ${vw}x${vh} button tap: core alive`, uxn.wst.ptr < 16 && uxn.rst.ptr < 16, `wst ${uxn.wst.ptr}, rst ${uxn.rst.ptr}`)
      checkChromeIntact(`${scaleName} ${vw}x${vh} button tap`, baseline, true)
    }
  }
}

console.log(failures ? `\n${failures} failure(s)` : '\nall gallery layout checks passed')
process.exit(failures ? 1 : 0)
