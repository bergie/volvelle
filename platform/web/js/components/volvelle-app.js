// SPDX-License-Identifier: EUPL-1.2
// Volvelle shell root: owns the shared filesystem, installs bundled ROMs into
// OPFS on boot, and switches between ROMs through the `launch` contract.

import { VolvelleFs } from '../volvelle-fs.js'
import { OpfsRoot, bytesToText } from '../opfs-fs.js'
import './volvelle-launcher.js'
import './volvelle-runner.js'

export class VolvelleApp extends HTMLElement {
  connectedCallback() {
    const shell = document.createElement('volvelle-shell')
    const header = document.createElement('header')
    this.titleEl = document.createElement('h1')
    this.titleEl.textContent = 'Volvelle'
    this.backButton = document.createElement('button')
    this.backButton.textContent = 'Launcher'
    this.backButton.hidden = true
    this.backButton.addEventListener('click', () => this.launchRom('launcher'))
    header.append(this.titleEl, this.backButton)
    this.main = document.createElement('main')
    shell.append(header, this.main)
    this.append(shell)

    this.fs = new VolvelleFs()
    this.opfs = new OpfsRoot()
    this.boot()
  }

  async boot() {
    this.persistable = await this.opfs.init()
    if (this.persistable) await this.opfs.load(this.fs)
    await this.installBundled()
    this.launchRom('launcher')
  }

  // Fetch the bundled ROMs that are not installed yet, then regenerate the
  // launcher's app list.
  async installBundled() {
    let index
    try {
      index = await fetch('roms/index.json').then((r) => r.json())
    } catch {
      return
    }
    for (const rom of index.roms ?? []) {
      const path = `apps/${rom.id}/${rom.id}.rom`
      if (this.fs.read(path)) continue
      const bytes = new Uint8Array(await (await fetch(`roms/${rom.id}/${rom.id}.rom`)).arrayBuffer())
      this.fs.write(path, bytes)
    }
    const apps = (index.roms ?? []).filter((r) => r.id !== 'launcher')
    this.fs.write('apps/launcher/apps.txt', new TextEncoder().encode(apps.map((a) => a.id + '\n').join('')))
    if (this.persistable) await this.opfs.persist(this.fs)
  }

  async launchRom(id) {
    const bytes = this.fs.read(`apps/${id}/${id}.rom`)
    if (!bytes) {
      this.showDomLauncher()
      return
    }
    if (this.runner?.connected) {
      this.runner.stop()
      this.runner.remove()
    }
    this.runner = document.createElement('volvelle-runner')
    this.runner.addEventListener('exit', () => this.launchRom('launcher'))
    this.runner.addEventListener('launch', (event) => this.launchRom(event.detail.id))
    this.main.replaceChildren(this.runner)
    this.backButton.hidden = false
    this.titleEl.textContent = 'Volvelle'
    await this.runner.run(bytes, `apps/${id}`, { fs: this.fs, opfs: this.opfs, persistable: this.persistable })
  }

  // Fallback view when the launcher ROM itself cannot run: the DOM launcher
  // lists bundled ROMs directly and opens .rom files from the host.
  showDomLauncher() {
    if (this.runner?.connected) {
      this.runner.stop()
      this.runner.remove()
    }
    this.runner = null
    this.backButton.hidden = true
    this.titleEl.textContent = 'Volvelle'
    if (!this.launcher) {
      this.launcher = document.createElement('volvelle-launcher')
      this.launcher.addEventListener('load-rom', (event) => {
        if (this.runner?.connected) this.runner.stop()
        this.runner = null
        const bytes = event.detail.bytes
        const node = document.createElement('volvelle-runner')
        this.main.replaceChildren(node)
        this.backButton.hidden = false
        node.run(bytes, '', { fs: this.fs, opfs: this.opfs, persistable: this.persistable })
      })
    }
    this.main.replaceChildren(this.launcher)
  }
}

customElements.define('volvelle-app', VolvelleApp)
