// SPDX-License-Identifier: EUPL-1.2
// Volvelle service worker: cache-first app shell for offline use.

const VERSION = 'volvelle-v1'
const ASSETS = [
  
'index.html',
  
'manifest.webmanifest',
  
'style.css',
  
'vendor/uxn5/src/uxn-wasm.js',
  
'vendor/uxn5/src/uxn.js',
  
'vendor/uxn5/src/devices/system.js',
  
'vendor/uxn5/src/devices/console.js',
  
'vendor/uxn5/src/devices/screen.js',
  
'vendor/uxn5/src/devices/datetime.js',
  
'vendor/uxn5/src/devices/mouse.js',
  
'js/main.js',
  
'js/volvelle-emu.js',
  
'js/controller-device.js',
  
'js/volvelle-fs.js',
  
'js/opfs-fs.js',
  
'js/file-device.js',
  
'js/components/volvelle-app.js',
  
'js/components/volvelle-launcher.js',
  
'js/components/volvelle-runner.js',
  
'roms/index.json',
  
'roms/smoke/smoke.rom',
  
'icons/volvelle.svg'
]

self.addEventListener('install', (event) => {
  
event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(ASSETS)))
})

self.addEventListener('activate', (event) => {
  
event.waitUntil(
  
  
caches.keys().then((keys) =>
  
  
  
Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key)))
  
  
)
  
)
})

self.addEventListener('fetch', (event) => {
  
const url = new URL(event.request.url)
  
if (url.origin !== self.location.origin) return
  
event.respondWith(
  
  
caches.match(event.request).then(
  
  
  
(hit) =>
  
  
  
  
hit ||
  
  
  
  
fetch(event.request).then((response) => {
  
  
  
  
  
if (response.ok) {
  
  
  
  
  
  
const copy = response.clone()
  
  
  
  
  
  
caches.open(VERSION).then((cache) => cache.put(event.request, copy))
  
  
  
  
  
}
  
  
  
  
  
return response
  
  
  
  
})
  
  
)
  
)
})
