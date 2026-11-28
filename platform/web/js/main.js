// SPDX-License-Identifier: EUPL-1.2
// Volvelle shell bootstrap: service worker, custom elements, debug probe.

import './components/volvelle-app.js'
import './components/volvelle-launcher.js'
import './components/volvelle-runner.js'

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((err) => {
    console.warn('volvelle: service worker unavailable', err)
  })
}

// debug/test probe: lets headless tests and users inspect the shell state
window.__volvelle = () => document.querySelector('volvelle-app')
