// SPDX-License-Identifier: EUPL-1.2
// Varvara runtime glue for the Volvelle shell.
//
// Wraps the vendored uxn5 devices (vanilla + uxn.wasm cores) behind the same
// emu contract uxn5 uses, and adds the two devices uxn5 lacks: two File
// devices (0xa0/0xb0) over a VolvelleFs working directory snapshot.

globalThis.peek16 = (mem, addr) => (mem[addr] << 8) + mem[addr + 1]
globalThis.poke16 = (mem, addr, val) => {
  mem[addr] = val >> 8
  mem[addr + 1] = val
}

import { FileDevice } from './file-device.js'
import { VolvelleFs } from './volvelle-fs.js'
import { VolvelleController } from './controller-device.js'

export class Volvelle {
  constructor(fs = null) {
    this.system = new System(this)
    this.console = new Console(this)
    this.controller = new VolvelleController(this)
    this.screen = new Screen(this)
    this.datetime = new DateTime(this)
    this.mouse = new Mouse(this)
    this.fs = fs ?? new VolvelleFs()
    this.file1 = new FileDevice(this, 0xa0, this.fs)
    this.file2 = new FileDevice(this, 0xb0, this.fs)
    this.uxn = null
    this.onHalt = null
    // The System/wst|rst port view (Varvara 79K): what DEI on ports 0x04/0x05
    // reports — frozen at the vector-entry depth for the whole vector, and
    // never the live in-vector depth (see platform_web.md, vendored uxn5 note).
    this.wstPort = 0
    this.rstPort = 0
  }

  async init() {
    if (globalThis.UxnWASM) {
      console.log('volvelle: using WebAssembly core')
      this.uxn = new UxnWASM.Uxn()
      await this.uxn.init({
        deo: (port, val) => this.deo(port, val),
        dei: (port) => this.dei(port)
      })
    } else {
      console.log('volvelle: using vanilla JS core')
      this.uxn = new Uxn(this)
      await this.uxn.init()
    }
    // Stock Varvara 79K vector discipline: the core runs each vector on an
    // internal copy of the stack pointers and restores them at BRK, so no
    // stack byte survives a vector and vectors are stack-balanced by
    // construction. The vendored uxn5 core predates 79K (its BRK leaves the
    // pointers as the vector left them), so the shell provides the
    // discipline here. The vanilla JS core exposes the pointers as settable
    // numbers; the WASM core exposes wst.ptr/rst.ptr as read-only functions
    // over the WASM state — for it the discipline must come from the core
    // itself, so the wrapper restores only what is settable.
    const rawEval = this.uxn.eval.bind(this.uxn)
    this.uxn.eval = (addr) => {
      const vanilla = typeof this.uxn.wst.ptr === "number"
      const wst = this.ptrOf(this.uxn.wst)
      const rst = this.ptrOf(this.uxn.rst)
      this.wstPort = wst
      this.rstPort = rst
      try {
        return rawEval(addr)
      } finally {
        if (vanilla) {
          this.uxn.wst.ptr = wst
          this.uxn.rst.ptr = rst
        }
        this.wstPort = wst
        this.rstPort = rst
      }
    }
    this.console.init()
    this.screen.init()
    this.controller.init()
  }

  // Stack-pointer access normalized across the two cores: the vanilla JS
  // core holds the pointer as a settable number, the WASM core as a
  // read-only function over the WASM state.
  ptrOf(stack) {
    return typeof stack.ptr === "number" ? stack.ptr : stack.ptr()
  }

  // Run a vector under the stock 79K discipline (the eval wrapper installed
  // in init restores the entry stack pointers at exit — a vector cannot pass
  // state to the next one through the stacks, and a leaky draw or handler
  // cannot wrap the stacks over live ROM state).
  runVector(addr) {
    this.uxn.eval(addr)
  }

  start(rom) {
    this.romActive = true
    // ROMs written against uxnemu expect a default window (512x320) when they
    // do not request a size; size the screen before reset so read-back works
    if (!this.screen.width) this.screen.resize(512, 320, this.screen.zoom)
    this.uxn.load(rom).eval(0x100)
  }

  dei(port) {
    // System/wst|rst: the 79K port view, not device-memory echo (stock DEI
    // reports the vector-entry depth; write-only echo is not guaranteed).
    if (port === 0x04) return this.wstPort & 0xff
    if (port === 0x05) return this.rstPort & 0xff
    switch (port & 0xf0) {
      case 0xc0: return this.datetime.dei(port) & 0xff
      case 0x20: return this.screen.dei(port) & 0xff
    }
    return this.uxn.dev[port]
  }

  deo(port, val) {
    this.uxn.dev[port] = val
    // Stock 79K: a rewind DEO to System/wst|rst updates the port view only
    // — never the live stacks (which the eval wrapper restores at exit).
    if (port === 0x04) this.wstPort = val
    if (port === 0x05) this.rstPort = val
    switch (port & 0xf0) {
      case 0x00: this.system.deo(port); break
      case 0x10: this.console.deo(port); break
      case 0x20: this.screen.deo(port); break
      case 0xa0: this.file1.deo(port); break
      case 0xb0: this.file2.deo(port); break
    }
    if (port === 0x0f && val !== 0) this.onHalt?.()
  }

  // One 60 Hz frame: run the screen vector, then blit if dirty.
  tick() {
    const screen = this.screen
    if (screen.vector) this.runVector(screen.vector)
    if (screen.repaint || screen.changed()) {
      screen.x1 = 0
      screen.y1 = 0
      screen.x2 = screen.width
      screen.y2 = screen.height
      screen.repaint = 0
      screen.redraw()
      const imagedata = new ImageData(screen.pixels, screen.width, screen.height)
      screen.displayctx.putImageData(imagedata, 0, 0)
    }
  }
}
