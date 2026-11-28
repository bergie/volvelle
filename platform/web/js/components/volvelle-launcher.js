// SPDX-License-Identifier: EUPL-1.2
// Launcher view: lists installable/installed utility bundles and lets the
// user open a .rom file directly. Keyboard-first: every item is a button.

import { opfsAvailable } from '../opfs-fs.js'

export class VolvelleLauncher extends HTMLElement {
  
connectedCallback() {
  
  
this.render()
  
}

  
async render() {
  
  
this.replaceChildren()
  
  
const list = document.createElement('ul')
  
  
list.style.listStyle = 'none'
  
  
list.style.padding = '0'
  
  
list.style.margin = '0'

  
  
let roms = []
  
  
try {
  
  
  
const index = await fetch('roms/index.json').then((r) => r.json())
  
  
  
roms = index.roms ?? []
  
  
} catch {
  
  
  
roms = []
  
  
}

  
  
for (const rom of roms) {
  
  
  
const item = document.createElement('li')
  
  
  
const button = document.createElement('button')
  
  
  
const title = document.createElement('strong')
  
  
  
title.textContent = rom.name
  
  
  
const meta = document.createElement('small')
  
  
  
meta.textContent = rom.description ?? ''
  
  
  
button.append(title, meta)
  
  
  
button.addEventListener('click', async () => {
  
  
  
  
const bytes = new Uint8Array(await (await fetch(`roms/${rom.id}/${rom.id}.rom`)).arrayBuffer())
  
  
  
  
this.dispatchEvent(new CustomEvent('load-rom', { detail: { name: rom.name, bytes } }))
  
  
  
})
  
  
  
item.append(button)
  
  
  
list.append(item)
  
  
}

  
  
if (!roms.length) {
  
  
  
const empty = document.createElement('li')
  
  
  
empty.textContent = 'No ROMs available.'
  
  
  
list.append(empty)
  
  
}

  
  
const openRow = document.createElement('li')
  
  
const label = document.createElement('button')
  
  
label.textContent = 'Open a .rom file…'
  
  
const input = document.createElement('input')
  
  
input.type = 'file'
  
  
input.accept = '.rom,application/octet-stream'
  
  
input.hidden = true
  
  
label.addEventListener('click', () => input.click())
  
  
input.addEventListener('change', async () => {
  
  
  
const file = input.files[0]
  
  
  
if (!file) return
  
  
  
const bytes = new Uint8Array(await file.arrayBuffer())
  
  
  
this.dispatchEvent(new CustomEvent('load-rom', { detail: { name: file.name.replace(/\.rom$/, ''), bytes } }))
  
  
})
  
  
openRow.append(label, input)
  
  
list.append(openRow)

  
  
const storage = document.createElement('li')
  
  
const storageInfo = document.createElement('small')
  
  
storageInfo.textContent = opfsAvailable()
  
  
  
? 'Persistent storage: available'
  
  
  
: 'Persistent storage: unavailable (running from a file:// or insecure origin — data is memory-only)'
  
  
storage.append(storageInfo)
  
  
list.append(storage)

  
  
this.append(list)
  
  
// prevent key events from reaching the ROM controller while browsing
  
  
this.addEventListener('keydown', (event) => event.stopPropagation())
  
}
}

customElements.define('volvelle-launcher', VolvelleLauncher)
