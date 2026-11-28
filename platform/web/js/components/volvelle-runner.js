// SPDX-License-Identifier: EUPL-1.2
// ROM runner view: hosts the Varvara screen, wires peripherals to the shell
// (keyboard, pointer, clipboard, theme), and runs the 60 Hz frame loop.

import { Volvelle } from '../volvelle-emu.js'
import { VolvelleFs } from '../volvelle-fs.js'
import { OpfsRoot, opfsAvailable } from '../opfs-fs.js'

// 6-byte default themes (r/g/b shorts), one per OS color scheme.
const THEMES = {
  
dark: Uint8Array.of(0x0c, 0x8f, 0x0c, 0x8f, 0x0c, 0x8f),
  
light: Uint8Array.of(0xfc, 0x05, 0xfc, 0x05, 0xfc, 0x05)
}

export class VolvelleRunner extends HTMLElement {
  
connectedCallback() {}

  
async run(romBytes) {
  
  
// working directory: OPFS snapshot, memory fallback
  
  
this.fs = new VolvelleFs()
  
  
this.opfs = new OpfsRoot()
  
  
this.persistable = await this.opfs.init()
  
  
if (this.persistable) await this.opfs.load(this.fs)
  
  
await this.ensureTheme()

  
  
this.buildDom()

  
  
this.emu = new Volvelle(this.fs)
  
  
this.emu.onHalt = () => this.halted()
  
  
await this.emu.init()
  
  
this.emu.start(romBytes)

  
  
this.fit()
  
  
this.resizeObserver = new ResizeObserver(() => this.fit())
  
  
this.resizeObserver.observe(this.screenArea)

  
  
this.timer = setInterval(() => {
  
  
  
requestAnimationFrame(() => {
  
  
  
  
if (!this.emu) return
  
  
  
  
this.emu.tick()
  
  
  
})
  
  
}, 1000 / 60)

  
  
// flush file writes to OPFS when the page is hidden or closed
  
  
this.flush = () => { if (this.persistable) this.opfs.persist(this.fs) }
  
  
document.addEventListener('visibilitychange', this.flush)
  
}

  
buildDom() {
  
  
const area = document.createElement('div')
  
  
area.className = 'screen-area'
  
  
const canvas = document.createElement('canvas')
  
  
canvas.id = 'display'
  
  
canvas.tabIndex = 0
  
  
area.append(canvas)
  
  
this.append(area)

  
  
// hidden elements the vendored uxn5 devices expect
  
  
const std = document.createElement('div')
  
  
std.id = 'console_std'
  
  
std.hidden = true
  
  
const err = document.createElement('div')
  
  
err.id = 'console_err'
  
  
err.hidden = true
  
  
const input = document.createElement('input')
  
  
input.id = 'console_input'
  
  
input.hidden = true
  
  
const metarom = document.createElement('div')
  
  
metarom.id = 'metarom'
  
  
metarom.hidden = true
  
  
this.append(std, err, input, metarom)

  
  
this.screenArea = area
  
  
this.canvas = canvas
  
}

  
// Ensure the ROM's working directory carries a .theme matching the OS
  
// preference, so ROMs look native without host-side rewrites.
  
async ensureTheme() {
  
  
const scheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  
  
const existing = this.fs.read('.theme')
  
  
if (existing && existing.length === 6) return
  
  
this.fs.write('.theme', THEMES[scheme])
  
  
if (this.persistable) await this.opfs.persist(this.fs)
  
}

  
// Size the canvas so the ROM's pixels fill the viewport at an integer
  
// scale when possible (never scaling sprites inside the ROM — the host
  
// zooms, per uxn-app §2).
  
fit() {
  
  
const screen = this.emu?.screen
  
  
if (!screen || !screen.width) return
  
  
const w = screen.width, h = screen.height
  
  
const availW = this.screenArea.clientWidth
  
  
const availH = this.screenArea.clientHeight
  
  
if (!availW || !availH) return
  
  
// only rewrite the zoom when something actually changed
  
  
if (this.lastFitKey === `${w}x${h}@${availW}x${availH}`) return
  
  
this.lastFitKey = `${w}x${h}@${availW}x${availH}`
  
  
let zoom = Math.min(availW / w, availH / h)
  
  
zoom = zoom >= 1 ? Math.floor(zoom) : Math.max(zoom, 0.25)
  
  
screen.set_zoom(zoom)
  
}

  
halted() {
  
  
// System/state written: the ROM ended. Return to the launcher.
  
  
clearInterval(this.timer)
  
  
this.dispatchEvent(new CustomEvent('exit'))
  
}

  
stop() {
  
  
clearInterval(this.timer)
  
  
this.resizeObserver?.disconnect()
  
  
document.removeEventListener('visibilitychange', this.flush)
  
  
this.emu?.controller?.dispose()
  
  
if (this.persistable) this.opfs.persist(this.fs)
  
  
this.emu = null
  
}
}

customElements.define('volvelle-runner', VolvelleRunner)
