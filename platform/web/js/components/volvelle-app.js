// SPDX-License-Identifier: EUPL-1.2
// Volvelle shell root: switches between launcher and runner views.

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
  
  
this.backButton.addEventListener('click', () => this.showLauncher())
  
  
header.append(this.titleEl, this.backButton)
  
  
this.main = document.createElement('main')
  
  
shell.append(header, this.main)
  
  
this.append(shell)
  
  
this.showLauncher()
  
}

  
showLauncher() {
  
  
if (this.runner?.connected) {
  
  
  
this.runner.stop()
  
  
  
this.runner.remove()
  
  
}
  
  
this.runner = null
  
  
this.backButton.hidden = true
  
  
this.titleEl.textContent = 'Volvelle'
  
  
if (!this.launcher) {
  
  
  
this.launcher = document.createElement('volvelle-launcher')
  
  
  
this.launcher.addEventListener('load-rom', (event) => this.loadRom(event.detail))
  
  
}
  
  
this.main.replaceChildren(this.launcher)
  
}

  
async loadRom({ name, bytes }) {
  
  
this.runner = document.createElement('volvelle-runner')
  
  
this.runner.addEventListener('exit', () => this.showLauncher())
  
  
this.main.replaceChildren(this.runner)
  
  
this.backButton.hidden = false
  
  
this.titleEl.textContent = name ?? 'ROM'
  
  
this.launcher = null // rebuild launcher next time (state may have changed)
  
  
await this.runner.run(bytes)
  
}
}

customElements.define('volvelle-app', VolvelleApp)
