// SPDX-License-Identifier: EUPL-1.2
// OPFS-backed persistence for the VolvelleFs snapshot.
//
// The Varvara File device contract is synchronous, so the ROM works against the
// in-memory VolvelleFs snapshot; this module loads the snapshot from OPFS when a
// ROM starts and flushes dirty entries back to OPFS afterwards. If OPFS is
// unavailable (insecure origin), everything degrades to memory-only.

import { VolvelleFs } from './volvelle-fs.js'

const TEXT = new TextEncoder()
const TEXTDEC = new TextDecoder()

export function opfsAvailable() {
  
return typeof navigator !== 'undefined' && !!navigator.storage?.getDirectory
}

export class OpfsRoot {
  
constructor() {
  
  
this.handle = null
  
}

  
async init() {
  
  
if (!opfsAvailable()) return false
  
  
try {
  
  
  
this.handle = await navigator.storage.getDirectory()
  
  
  
return true
  
  
} catch {
  
  
  
this.handle = null
  
  
  
return false
  
  
}
  
}

  
async #dirHandle(segments, { create = false } = {}) {
  
  
let dir = this.handle
  
  
for (const seg of segments) dir = await dir.getDirectoryHandle(seg, { create })
  
  
return dir
  
}

  
async load(fs) {
  
  
if (!this.handle) return false
  
  
fs.root.clear()
  
  
fs.root.set('', { dir: true })
  
  
await this.#walk(fs, this.handle, [])
  
  
return true
  
}

  
async #walk(fs, dir, prefix) {
  
  
for await (const [name, child] of dir.entries()) {
  
  
  
const path = [...prefix, name]
  
  
  
if (child.kind === 'directory') {
  
  
  
  
fs.root.set(path.join('/'), { dir: true })
  
  
  
  
await this.#walk(fs, child, path)
  
  
  
} else {
  
  
  
  
const file = await child.getFile()
  
  
  
  
fs.root.set(path.join('/'), { dir: false, data: new Uint8Array(await file.arrayBuffer()) })
  
  
  
}
  
  
}
  
}

  
async persist(fs) {
  
  
if (!this.handle) return false
  
  
for (const [key, entry] of fs.root.entries()) {
  
  
  
if (key === '') continue
  
  
  
const parts = key.split('/')
  
  
  
const name = parts[parts.length - 1]
  
  
  
try {
  
  
  
  
if (entry.dir) {
  
  
  
  
  
await this.#dirHandle(parts, { create: true })
  
  
  
  
} else {
  
  
  
  
  
const dir = await this.#dirHandle(parts.slice(0, -1), { create: true })
  
  
  
  
  
const file = await dir.getFileHandle(name, { create: true })
  
  
  
  
  
const writable = await file.createWritable()
  
  
  
  
  
await writable.write(entry.data ?? new Uint8Array(0))
  
  
  
  
  
await writable.close()
  
  
  
  
}
  
  
  
} catch {
  
  
  
  
// best effort; the in-memory snapshot remains the working truth
  
  
  
}
  
  
}
  
  
return true
  
}

  
async remove(fs, path) {
  
  
if (!this.handle) return
  
  
const parts = path.split('/')
  
  
try {
  
  
  
if (parts.length === 1) {
  
  
  
  
await this.handle.removeEntry(parts[0], { recursive: true })
  
  
  
} else {
  
  
  
  
const dir = await this.#dirHandle(parts.slice(0, -1))
  
  
  
  
await dir.removeEntry(parts[parts.length - 1], { recursive: true })
  
  
  
}
  
  
} catch {
  
  
  
// entry may not exist in OPFS yet
  
  
}
  
}
}

export function bytesToText(bytes) {
  
return TEXTDEC.decode(bytes)
}

export function textToBytes(text) {
  
return TEXT.encode(text)
}

export { VolvelleFs }
