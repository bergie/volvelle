// SPDX-License-Identifier: EUPL-1.2
// Single-ROM app bootstrap: same shell element as the full Volvelle PWA but
// bound to one bundled ROM (see the `rom` attribute). No launcher, no shell
// chrome; caching is handled by the app's own generated service worker, so
// the root one is not registered here.

import './components/volvelle-app.js'

// debug/test probe: lets headless tests and users inspect the shell state
window.__volvelle = () => document.querySelector('volvelle-app')
