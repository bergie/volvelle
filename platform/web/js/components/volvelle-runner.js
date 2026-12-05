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
import { startAppHostGraph, stopAppHostGraph } from '../host-graph.js'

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
    // dual-VM chrome: a resident status ROM owns the top strip (W×16) while
    // the foreground ROM owns the pane below (W×(H-16)) — full shell only;
    // per-app PWAs render the app over the whole canvas
    this.chrome = env.chrome ?? null

    await this.ensureTheme()
    if (this.chrome) await this.ensureTheme(this.chrome.fs)
    this.buildDom()

    this.emu = new Volvelle(this.fs)
    this.emu.onHalt = () => this.halted()
    // context capture (context.md §3.2): the host owns every File-device
    // open; attribute them to the foreground ROM and feed the engine. The
    // engine (and the Factotum at-rest store) arrives via env.context
    if (env.context) {
      const slug = workdir.startsWith('apps/') ? workdir.slice('apps/'.length) : (workdir || 'launcher')
      this.context = env.context
      this.emu.onFileActivity = (info) => env.context.captureFile(info, { actor: `rom:${slug}` })
    }
    await this.emu.init()
    await this.startEmu(this.emu, romBytes, this.canvas, this.splitHeight())

    if (this.chrome) await this.startChrome()

    this.fit()
    this.resizeObserver = new ResizeObserver(() => this.fit())
    this.resizeObserver.observe(this.screenArea)

    // host graph: bundles ship graphs/host.json in their working directory;
    // boot it beside the ROM (fs rooted at the app prefix), standalone ROMs
    // run without one
    startAppHostGraph(env.fs, { workdir, rns: env.rns, factotum: env.factotum }).then((handle) => {
      this.hostGraph = handle
    })

    // frame loop: a Worker ticker. Timer-based loops in the page are
    // throttled to ~1Hz for hidden or occluded documents, which would stall
    // the ROM's own timers (spool polls, toasts, the console); Worker
    // timers are never throttled, so the ROM keeps ticking when the tab is
    // in the background
    this.ticker = new Worker(URL.createObjectURL(new Blob([
      'let t=null;onmessage=(e)=>{if(e.data===0){clearInterval(t);t=null}else if(t==null)t=setInterval(()=>postMessage(0),'+Math.round(1000/60)+')}'
    ], { type: 'text/javascript' })))
    this.ticker.onmessage = () => {
      if (!this.emu) return
      this.emu.tick()
      this.pollLaunch()
    }
    this.ticker.postMessage(1)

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

  splitHeight() {
    // foreground viewport height in split mode, null when full-screen: the
    // pane is the shell viewport minus the 16px status strip (W×(H-16))
    return this.chrome ? Math.max(8, (this.screenArea?.clientHeight ?? 240) - 16) : null
  }

  statusHeight() {
    // the strip reads back W×16; fixed until status.rom scales
    return 16
  }

  async startEmu(emu, romBytes, canvas, maxHeight = null) {
    if (maxHeight != null) {
      // the host exposes the split viewport: clamp Screen/height writes so a
      // ROM's full-screen request lands on its pane (it reads back the
      // clamped size and lays out accordingly)
      const original = emu.screen.resize.bind(emu.screen)
      emu.screen.resize = (w, h, zoom) => original(w, Math.min(h, maxHeight), zoom)
    }
    emu.screen.init(canvas)
    if (maxHeight != null) emu.screen.resize(canvas.width, maxHeight, 1)
    await emu.start(romBytes)
  }

  async startChrome() {
    this.chromeFs = new SubFs(this.envFs, this.chrome.workdir)
    this.chromeEmu = new Volvelle(this.chromeFs)
    await this.chromeEmu.init()
    // keyboard focus stays with the foreground ROM; the strip wakes only
    // when the host nudges it (minute boundary, foreground change)
    this.chromeEmu.controller.dispose()
    await this.startEmu(this.chromeEmu, this.chrome.rom, this.statusCanvas, this.statusHeight())
    this.scheduleMinuteWake()
    this.wakeChrome()
  }

  // wake the status ROM: re-read its state files and redraw the strip
  wakeChrome() {
    if (!this.chromeEmu) return
    this.chromeEmu.tick()
  }

  scheduleMinuteWake() {
    const arm = () => {
      const now = Date.now()
      const delay = 60000 - (now % 60000)
      this.minuteTimer = setTimeout(() => {
        this.wakeChrome()
        arm()
      }, delay + 20) // land just past the boundary so Datetime has ticked
    }
    arm()
  }

  buildDom() {
    const area = document.createElement('div')
    area.className = 'screen-area'
    const canvas = document.createElement('canvas')
    canvas.id = 'display'
    canvas.tabIndex = 0
    if (this.chrome) {
      // stacked viewports: the status strip above, the foreground pane below
      const strip = document.createElement('canvas')
      strip.id = 'display-status'
      const column = document.createElement('div')
      column.className = 'screen-column'
      column.append(strip, canvas)
      area.append(column)
      this.statusCanvas = strip
    } else {
      area.append(canvas)
    }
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

  // Ensure a working directory carries a .theme matching the OS
  // preference, so ROMs look native without host-side rewrites.
  async ensureTheme(fs = this.fs) {
    const scheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    const existing = fs.read('.theme')
    if (existing && existing.length === 6) return
    fs.write('.theme', THEMES[scheme])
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
  // zooms, per uxn-app §2). In split mode both viewports share one zoom.
  fit() {
    const screen = this.emu?.screen
    if (!screen || !screen.width) return
    const w = screen.width
    const h = screen.height + (this.chromeEmu?.screen?.height ?? 0)
    const availW = this.screenArea.clientWidth
    const availH = this.screenArea.clientHeight
    if (!availW || !availH) return
    // only rewrite the zoom when something actually changed
    if (this.lastFitKey === `${w}x${h}@${availW}x${availH}`) return
    this.lastFitKey = `${w}x${h}@${availW}x${availH}`
    let zoom = Math.min(availW / w, availH / h)
    zoom = zoom >= 1 ? Math.floor(zoom) : Math.max(zoom, 0.25)
    screen.set_zoom(zoom)
    this.chromeEmu?.screen.set_zoom(zoom)
  }

  halted() {
    // System/state written: the ROM ended. Hand control back to the shell.
    this.ticker?.postMessage(0)
    this.dispatchEvent(new CustomEvent('exit'))
  }

  stop() {
    this.ticker?.postMessage(0)
    this.ticker?.terminate()
    clearTimeout(this.minuteTimer)
    this.resizeObserver?.disconnect()
    document.removeEventListener('visibilitychange', this.flush)
    document.removeEventListener('keydown', this.homeKey, true)
    this.emu?.controller?.dispose()
    this.chromeEmu?.controller?.dispose()
    stopAppHostGraph(this.hostGraph)
      .catch((error) => console.warn('volvelle: host graph teardown failed', error))
      .then(() => { this.hostGraph = null })
    if (this.persistable && this.envFs) this.opfs.persist(this.envFs)
    this.emu = null
    this.chromeEmu = null
  }
}

customElements.define('volvelle-runner', VolvelleRunner)
