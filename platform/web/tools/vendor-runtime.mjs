// SPDX-License-Identifier: EUPL-1.2
// Vendor the Volvelle web runtime + single-ROM PWA generator into another
// repository, so that repo can generate self-contained PWAs for its own ROMs:
//
//   node tools/vendor-runtime.mjs <target-dir>          (e.g. ../../edit/vendor/volvelle-web)
//   cd <that repo> && node vendor/volvelle-web/generate-pwa.mjs rom/app.rom build/pwa
//
// The vendored directory is self-contained: the generator finds the runtime
// next to itself, and updating the dependency means re-running this script.

import { mkdir, copyFile, rm, readdir } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const webDir = dirname(dirname(fileURLToPath(import.meta.url)))

// everything a single-ROM PWA needs, mirroring RUNTIME_FILES in
// generate-pwa.mjs plus the generator itself
const FILES = [
	'vendor/uxn5/src/uxn-wasm.js',
	'vendor/uxn5/src/uxn.js',
	'vendor/uxn5/src/devices/system.js',
	'vendor/uxn5/src/devices/console.js',
	'vendor/uxn5/src/devices/screen.js',
	'vendor/uxn5/src/devices/datetime.js',
	'vendor/uxn5/src/devices/mouse.js',
	'vendor/uxn5/src/devices/controller.js',
	'js/main-rom.js',
	'js/volvelle-emu.js',
	'js/controller-device.js',
	'js/volvelle-fs.js',
	'js/opfs-fs.js',
	'js/file-device.js',
	'js/rom-meta.js',
	'js/components/volvelle-app.js',
	'js/components/volvelle-launcher.js',
	'js/components/volvelle-runner.js',
	'style.css',
	'tools/generate-pwa.mjs'
]

async function main() {
	const target = process.argv[2]
	if (!target) {
		console.error('usage: node vendor-runtime.mjs <target-dir>')
		process.exit(1)
	}
	await rm(target, { recursive: true, force: true })
	for (const file of FILES) {
		const src = join(webDir, file)
		// the generator lands at the vendor root, the rest keeps its layout
		const dest = join(target, file === 'tools/generate-pwa.mjs' ? 'generate-pwa.mjs' : file)
		await mkdir(dirname(dest), { recursive: true })
		await copyFile(src, dest)
	}
	console.log(`vendored Volvelle web runtime into ${target} (${FILES.length} files)`)
}

await main()
