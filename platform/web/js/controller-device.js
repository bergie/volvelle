// SPDX-License-Identifier: EUPL-1.2
// Varvara Controller device, adapted from the vendored uxn5 implementation
// (git.sr.ht/~rabbits/uxn5, src/devices/controller.js, ISC — Devine Lu Linvega)
// so the shell can enable/disable it per view without leaking window listeners.

export class VolvelleController {
  #listener = null

  constructor(emu) {
    this.emu = emu
    this.state = 0
    this.enabled = false
  }

  init() {
    this.enabled = true
    if (this.#listener) return
    const handler = (event) => this.on_keybutton(event)
    window.addEventListener('paste', this.on_paste)
    window.addEventListener('keydown', handler)
    window.addEventListener('keyup', handler)
    this.#listener = handler
  }

  dispose() {
    this.enabled = false
    if (!this.#listener) return
    window.removeEventListener('keydown', this.#listener)
    window.removeEventListener('keyup', this.#listener)
    window.removeEventListener('paste', this.on_paste)
    this.#listener = null
  }

  // Feed a synthetic key event (used by tests and future softkeys)
  sendKey(charCode, mask = 0) {
    this.state = mask
    this.emu.uxn.dev[0x82] = this.state
    this.emu.uxn.dev[0x83] = charCode
    this.emu.runVector(globalThis.peek16(this.emu.uxn.dev, 0x80))
    this.emu.uxn.dev[0x83] = 0
  }

  on_keybutton(event) {
    let mask = 0
    if (event.metaKey) mask = 0x01
    switch (event.keyCode) {
      case 17: mask = 0x01; break // Control
      case 18: mask = 0x02; break // Alt
      case 16: mask = 0x04; break // Shift
      case 36: mask = 0x08; break // Home
      case 38: mask = 0x10; break // Up
      case 40: mask = 0x20; break // Down
      case 37: mask = 0x40; break // Left
      case 39: mask = 0x80; break // Right
    }
    let charCode = 0
    if (event.type === 'keydown') {
      this.state |= mask
      if (event.key === 'Escape') charCode = 0x1b
      else if (event.key === 'Enter') charCode = 0x0d
      else if (event.key === 'Backspace') charCode = 0x08
      else if (event.key === 'Tab') charCode = 0x09
      else if (event.key.length === 1) charCode = event.key.charCodeAt(0)
      else if (mask === 0 && event.keyCode < 20) charCode = event.keyCode
      this.emu.uxn.dev[0x83] = charCode
    } else {
      this.state &= ~mask
    }
    this.emu.uxn.dev[0x82] = this.state
    if (mask || event.type === 'keydown') {
      this.emu.runVector(globalThis.peek16(this.emu.uxn.dev, 0x80))
    }
    if (event.type === 'keydown') this.emu.uxn.dev[0x83] = 0
    if (document.activeElement?.tagName === 'CANVAS' || document.activeElement === document.body) {
      event.preventDefault()
    }
  }

  on_paste = (event) => {
    const text = event.clipboardData?.getData('text/plain') ?? ''
    for (let i = 0; i < text.length; i++) {
      this.emu.console.input(text.charCodeAt(i), 0)
    }
  }
}
