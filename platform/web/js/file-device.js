// SPDX-License-Identifier: EUPL-1.2
// Varvara File device (0xa0/0xb0) over a VolvelleFs snapshot.
//
// Semantics mirror the reference implementation (uxn11 file device):
// - name write resets the open state; the path is sandboxed to the working dir
// - read continues chunked from the last position; success=0 marks EOF
// - directory reads return "stat\tname[/]\n" entries, skipping . and ..
// - within spool/ subtrees, dotfiles are host-managed state (e.g. the
//   per-route .seq counters, components.md §4) and never appear in the
//   ROM's directory reads; elsewhere dotfiles (.theme, .snarf) list and
//   read like any file, by name or listing
// - writes: first write with append clear truncates; parent dirs are created
// - stat returns len right-aligned hex size, '-' for dirs, '!' for missing
// - delete removes the file; success reports 1/0

import { bytesToText } from './opfs-fs.js'

const MAX_NAME = 256 // bytes incl. NUL

function resolvePath(parts) {
  // returns joined path or null when the path escapes the root
  const out = []
  for (const part of parts) {
    if (part === '' || part === '.') continue
    if (part === '..') return null
    out.push(part)
  }
  if (out.length === 0) return null
  if (out.join('').length >= MAX_NAME) return null
  return out
}

export class FileDevice {
  constructor(emu, base, fs) {
    this.emu = emu
    this.base = base // 0xa0 or 0xb0
    this.fs = fs
    this.length = 0
    this.open = { state: 'idle', path: null, pos: 0, list: null }
  }

  #dev() {
    return this.emu.uxn.dev
  }

  #setSuccess(n) {
    this.#dev()[this.base + 2] = (n >> 8) & 0xff
    this.#dev()[this.base + 3] = n & 0xff
  }

  #ramPath(addr) {
    const dev = this.#dev()
    let bytes = []
    for (let i = 0; i < MAX_NAME; i++) {
      const b = this.emu.uxn.ram[(addr + i) & 0xffff]
      if (b === 0) break
      bytes.push(b)
    }
    return bytesToText(new Uint8Array(bytes))
  }

  deo(port) {
    // the reference core dispatches device hooks on the low byte of a DEO2
    // (the high byte is written straight to dev), so operations fire here on
    // the odd ports; uxn5's JS core fires both ports, hence the no-op cases
    const p = port - this.base
    switch (p) {
      case 0x4: break // stat buffer: high byte
      case 0x5: this.#stat(); break
      case 0x6: this.#remove(); break
      case 0x8: break // name: high byte
      case 0x9: this.#setname(); break
      case 0xa: break // length: high byte
      case 0xb: this.length = (this.#dev()[this.base + 0xa] << 8) | this.#dev()[this.base + 0xb]; break
      case 0xc: break // read buffer: high byte
      case 0xd: this.#read(); break
      case 0xe: break // write buffer: high byte
      case 0xf: this.#write(); break
    }
  }

  #setname() {
    const dev = this.#dev()
    const addr = (dev[this.base + 8] << 8) | dev[this.base + 9]
    this.open = { state: 'idle', path: null, pos: 0, list: null }
    const raw = this.#ramPath(addr)
    const parts = resolvePath(raw.split('/'))
    // the reference file device reports success 0000 on a name write
    this.#setSuccess(0)
    if (!parts) return
    // trailing slash means the name refers to a directory
    this.open.path = parts.join('/')
    this.open.isDirPath = raw.endsWith('/')
  }

  #openForRead() {
    if (this.open.state === 'read' || this.open.state === 'list') return true
    const path = this.open.path
    if (path == null) return false
    const stat = this.fs.stat(path)
    if (stat?.dir) {
      this.open.state = 'list'
      // the spool's host-managed dotfiles (.seq counters) stay out of the
      // ROM's directory reads; dotfiles elsewhere (.theme, .snarf) list
      this.open.list = (this.fs.list(path + '/') ?? []).filter(([name]) =>
        !(name.startsWith('.') && (path === 'spool' || path.startsWith('spool/'))))
      this.open.pos = 0
      return true
    }
    if (stat) {
      this.open.state = 'read'
      this.open.pos = 0
      return true
    }
    return false
  }

  #read() {
    const dev = this.#dev()
    if (!this.open.path) return this.#setSuccess(0)
    const addr = (dev[this.base + 0xc] << 8) | dev[this.base + 0xd]
    const len = this.length
    if (!this.#openForRead()) return this.#setSuccess(0)
    let data
    if (this.open.state === 'read') {
      const file = this.fs.read(this.open.path)
      data = file.subarray(this.open.pos, this.open.pos + len)
      this.open.pos += data.length
      // context capture (§3.2): a content-file read of >0 bytes is an Access
      if (this.emu.onFileActivity && data.length > 0) {
        this.emu.onFileActivity({ path: this.open.path, mode: 'read', bytes: data.length })
      }
    } else {
      data = this.#dirListing(this.open.list, this.open.pos, len)
      this.open.pos += data.length
    }
    const ram = this.emu.uxn.ram
    for (let i = 0; i < data.length; i++) ram[(addr + i) & 0xffff] = data[i]
    this.#setSuccess(data.length)
  }

  #dirListing(entries, pos, len) {
    // format: 4-char stat, \t, name, [/,]\n — per reference file.c
    const rendered = entries
      .map(([name, entry]) => this.#statField(entry.dir ? '-' : (entry.data?.length ?? 0).toString(16).padStart(4, '0').slice(-4)) + '\t' + name + (entry.dir ? '/' : '') + '\n')
      .join('')
    const bytes = new Uint8Array(rendered.length)
    for (let i = 0; i < rendered.length; i++) bytes[i] = rendered.charCodeAt(i)
    return bytes.subarray(pos, pos + len)
  }

  #statField(field) {
    return field.padStart(4, '-').slice(-4)
  }

  #openForWrite() {
    if (this.open.state === 'write' || this.open.state === 'dirmake') return true
    const path = this.open.path
    if (path == null) return false
    if (this.open.isDirPath) {
      // mkdir -p semantics
      if (!this.fs.mkdir(path + '/')) return false
      this.open.state = 'dirmake'
      return true
    }
    const stat = this.fs.stat(path)
    if (stat?.dir) return false
    if (!stat) {
      // writing a name that does not exist: creation on first write
      this.open.state = 'create'
    } else {
      this.open.state = 'create'
    }
    return true
  }

  #write() {
    const dev = this.#dev()
    if (!this.open.path) return this.#setSuccess(0)
    const addr = (dev[this.base + 0xe] << 8) | dev[this.base + 0xf]
    const append = dev[this.base + 7] & 0x01
    const len = this.length
    if (!this.#openForWrite()) return this.#setSuccess(0)
    if (this.open.state === 'dirmake') return this.#setSuccess(1)
    const ram = this.emu.uxn.ram
    const data = new Uint8Array(len)
    for (let i = 0; i < len; i++) data[i] = ram[(addr + i) & 0xffff]
    const created = this.open.state === 'create' && !this.fs.stat(this.open.path)
    if (this.open.state === 'create') {
      this.open.state = 'write'
      this.open.appendMode = append
      this.#setSuccess(this.fs.write(this.open.path, data, { append: !!append }) ? data.length : 0)
    } else {
      // already open for writing: keep appending regardless of the flag
      this.#setSuccess(this.fs.write(this.open.path, data, { append: true }) ? data.length : 0)
    }
    // context capture (§3.2): a write is a Modify, or a Create when the
    // file did not exist
    if (this.emu.onFileActivity && len > 0) {
      this.emu.onFileActivity({ path: this.open.path, mode: 'write', bytes: len, existed: !created })
    }
  }

  #stat() {
    const dev = this.#dev()
    if (!this.open.path) return this.#setSuccess(0)
    const addr = (dev[this.base + 4] << 8) | dev[this.base + 5]
    const len = this.length
    const stat = this.fs.stat(this.open.path)
    const ram = this.emu.uxn.ram
    if (!stat) {
      for (let i = 0; i < len && i < 0x10000 - addr; i++) ram[(addr + i) & 0xffff] = '!'.charCodeAt(0)
      return this.#setSuccess(Math.min(len, Math.max(0, 0x10000 - addr)))
    }
    if (stat.dir) {
      for (let i = 0; i < len && i < 0x10000 - addr; i++) ram[(addr + i) & 0xffff] = '-'.charCodeAt(0)
      return this.#setSuccess(Math.min(len, Math.max(0, 0x10000 - addr)))
    }
    // right-aligned hex of the file size, per the reference put_size: the low
    // nibble lands in the last buffer byte, all len positions are written
    const n = Math.min(len, Math.max(0, 0x10000 - addr))
    const HEX = '0123456789abcdef'
    for (let i = 0; i < n; i++) {
      const nib = (stat.size >> ((n - 1 - i) * 4)) & 0xf
      ram[(addr + i) & 0xffff] = HEX.charCodeAt(nib)
    }
    this.#setSuccess(n)
  }

  #remove() {
    const dev = this.#dev()
    const ok = this.open.path ? this.fs.remove(this.open.path) : false
    if (ok) this.open = { state: 'idle', path: null, pos: 0, list: null }
    this.#setSuccess(ok ? 1 : 0)
  }
}
