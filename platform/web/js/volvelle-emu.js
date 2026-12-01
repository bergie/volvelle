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
    this.console.init()
    this.screen.init()
    this.controller.init()
  }

  // Run a vector and reset the stack pointers. Uxn vectors must end with
  // empty stacks (they interrupt arbitrarily, so no ROM can pass state
  // through them); enforcing the convention here keeps a leaky draw or
  // handler from eventually wrapping the stacks over live ROM state.
  runVector(addr) {
    this.uxn.eval(addr)
    this.uxn.wst.ptr = 0
    this.uxn.rst.ptr = 0
  }

  start(rom) {
    this.romActive = true
    // ROMs written against uxnemu expect a default window (512x320) when they
    // do not request a size; size the screen before reset so read-back works
    if (!this.screen.width) this.screen.resize(512, 320, this.screen.zoom)
    this.uxn.load(rom).eval(0x100)
  }

  dei(port) {
    switch (port & 0xf0) {
      case 0xc0: return this.datetime.dei(port) & 0xff
      case 0x20: return this.screen.dei(port) & 0xff
    }
    return this.uxn.dev[port]
  }

  deo(port, val) {
    this.uxn.dev[port] = val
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
