// SPDX-License-Identifier: EUPL-1.2
// ROM runner view: hosts the Varvara screen, wires peripherals to the shell
// (keyboard, pointer, clipboard, theme), and runs the 60 Hz frame loop.
//
// Each ROM runs with its own working directory (a SubFs view over the shared
// host filesystem). The runner polls `launch` in the working directory each
// frame: a launcher ROM writes an app id there to switch applications.

import { Volvelle } from '../volvelle-emu.js'
import { SubFs } from '../volvelle-fs.js'
import { bytesToText } from '../opfs-fs.js'

// 6-byte default themes (r/g/b shorts), one per OS color scheme.
const THEMES = {
  dark: Uint8Array.of(0x0c, 0x8f, 0x0c, 0x8f, 0x0c, 0x8f),
  light: Uint8Array.of(0xfc, 0x05, 0xfc, 0x05, 0xfc, 0x05)
}

export class VolvelleRunner extends HTMLElement {
  connectedCallback() {}

  async run(romBytes, workdir = '', env = {}) {
    this.workdir = workdir
    this.envFs = env.fs
    this.fs = workdir ? new SubFs(env.fs, workdir) : env.fs
    this.opfs = env.opfs ?? null
    this.persistable = env.persistable ?? false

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
        this.pollLaunch()
      })
    }, 1000 / 60)

    // flush file writes to OPFS when the page is hidden or closed
    this.flush = () => { if (this.persistable && this.opfs) this.opfs.persist(env.fs) }
    document.addEventListener('visibilitychange', this.flush)

    // Host intercept: Alt+Esc returns to the shell unconditionally, per the
    // launcher spec's softkey row — bare Esc stays available to the ROM.
    this.homeKey = (event) => {
      if (event.altKey && event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        this.halted()
      }
    }
    document.addEventListener('keydown', this.homeKey, true)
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
    if (this.persistable && this.envFs) await this.opfs.persist(this.envFs)
  }

  pollLaunch() {
    const data = this.fs.read('launch')
    if (!data || data.length === 0) return
    const id = bytesToText(data).trim()
    this.fs.remove('launch')
    if (id) this.dispatchEvent(new CustomEvent('launch', { detail: { id } }))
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
    // System/state written: the ROM ended. Hand control back to the shell.
    clearInterval(this.timer)
    this.dispatchEvent(new CustomEvent('exit'))
  }

  stop() {
    clearInterval(this.timer)
    this.resizeObserver?.disconnect()
    document.removeEventListener('visibilitychange', this.flush)
    document.removeEventListener('keydown', this.homeKey, true)
    this.emu?.controller?.dispose()
    if (this.persistable && this.envFs) this.opfs.persist(this.envFs)
    this.emu = null
  }
}

customElements.define('volvelle-runner', VolvelleRunner)
