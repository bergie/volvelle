// SPDX-License-Identifier: EUPL-1.2
// Generate a single-ROM PWA from any assembled Varvara ROM: a directory with
// index.html, manifest, icons, service worker, and (in copy mode) the vendored
// Volvelle web runtime — no launcher, no shell chrome. App name, description,
// and the 24x24 icon come from the ROM's metadata block (tag 0x83).
//
// Library use:
//   import { generateAppPwa } from './generate-pwa.mjs'
//   await generateAppPwa({ romPath, outDir, runtimeDir, mode: 'copy' })
//
// CLI use (paths relative to cwd):
//   node generate-pwa.mjs <rom> <outDir> [--runtime dir] [--link base]
//        [--id x] [--name x] [--description x] [--icon file.svg]
//
// Modes:
//   copy (default) — vendor the runtime files into <outDir> and reference them
//     locally; the ROM is copied in as <outDir>/<id>.rom. Fully self-contained,
//     for ROM repos that ship their own PWA.
//   link — reference the runtime through <linkBase> without copying (used by
//     the platform's own bundled apps, which share one served runtime).

import { readFile, writeFile, mkdir, copyFile, realpath } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { join, dirname, basename, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const INK = '#1a1a1a'
const PAPER = '#f2f2f0'

// runtime files (relative to the runtime dir) the single-ROM page needs
const RUNTIME_FILES = [
	'vendor/uxn5/src/uxn-wasm.js',
	'vendor/uxn5/src/uxn.js',
	'vendor/uxn5/src/devices/system.js',
	'vendor/uxn5/src/devices/console.js',
	'vendor/uxn5/src/devices/screen.js',
	'vendor/uxn5/src/devices/datetime.js',
	'vendor/uxn5/src/devices/mouse.js',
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
	'style.css'
]

function firstLine(text) {
	return (text ?? '').split('\n')[0].trim()
}

// metadata parsing comes from the runtime's rom-meta.js, resolved against
// the runtime dir so the vendored copy stays self-contained
function loadMeta(runtimeDir) {
	return import(pathToFileURL(join(runtimeDir, 'js/rom-meta.js')).href)
}

function parseMetadata(rom) {
	if (rom.length < 8) return null
	// the rom file starts at memory 0x0100; the registration is its first op
	if (rom[0] !== 0xa0 || rom[3] !== 0x80 || rom[4] !== 0x06 || rom[5] !== 0x37) return null
	const meta = ((rom[1] << 8) | rom[2]) - 0x100
	if (meta < 0 || meta >= rom.length) return null
	let p = meta
	const version = rom[p++]
	const strings = []
	for (let i = 0; i < 4 && p < rom.length; i++) {
		let end = p
		while (end < rom.length && rom[end] !== 0) end++
		strings.push(new TextDecoder().decode(rom.subarray(p, end)))
		p = end + 1
	}
	const fields = {}
	if (p < rom.length) {
		const count = rom[p++]
		for (let i = 0; i < count && p + 2 < rom.length; i++) {
			const tag = rom[p++]
			fields[tag] = (rom[p] << 8) | rom[p + 1]
			p += 2
		}
	}
	return { version, name: strings[0] || '', author: strings[1] || '', date: strings[2] || '', description: strings[3] || '', fields }
}

// The metadata icon is 144 bytes in the Varvara chr format: 9 8x8 2bpp
// tiles, row-major (ty, tx), channel 1 then channel 2 per tile; non-zero
// pixel values map to ink.
// Returns a Set of "x,y" lit-pixel coordinates, or null when absent/truncated.
function extractIcon(rom, meta) {
	const addr = meta.fields[0x83]
	if (!addr) return null
	const off = addr - 0x100
	if (off < 0 || off + 144 > rom.length) return null
	const set = new Set()
	for (let ty = 0; ty < 3; ty++) {
		for (let tx = 0; tx < 3; tx++) {
			for (let row = 0; row < 8; row++) {
				const ch1 = rom[off + (ty * 3 + tx) * 16 + row]
				const ch2 = rom[off + (ty * 3 + tx) * 16 + 8 + row]
				for (let col = 0; col < 8; col++) {
					const value = (((ch2 >> (7 - col)) & 1) << 1) | ((ch1 >> (7 - col)) & 1)
					if (value) set.add(`${tx * 8 + col},${ty * 8 + row}`)
				}
			}
		}
	}
	return set
}

function bitmapIconSvg(pixels, { maskable = false } = {}) {
	const rects = [...pixels].map((p) => {
		const [x, y] = p.split(',')
		return `<rect x="${x}" y="${y}" width="1" height="1"/>`
	})
	// maskable: background fills the whole canvas, content kept inside the
	// 40%-radius safe zone (a 0.7 scale keeps the icon's drawn extent within it)
	const body = maskable
		? `<rect width="24" height="24" fill="${PAPER}"/><g transform="translate(3.6 3.6) scale(0.7)" fill="${INK}">${rects.join('')}</g>`
		: `<g fill="${INK}">${rects.join('')}</g>`
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>\n`
}

// fallback for ROMs without a metadata icon: a monogram tile of the app name
function monogramIconSvg(letter, { maskable = false } = {}) {
	const text = `<text x="12" y="17.5" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="18" font-weight="bold" fill="${INK}">${letter}</text>`
	const body = maskable
		? `<rect width="24" height="24" fill="${PAPER}"/><g transform="translate(3.6 3.6) scale(0.7)">${text}</g>`
		: text
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>\n`
}

function appPage({ id, name, scripts, styleHref, romSrc, graphSrc }) {
	const graphAttr = graphSrc ? ` rom-graph="${graphSrc}"` : ''
	return `<!doctype html>
<!-- SPDX-License-Identifier: EUPL-1.2 -->
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
	<meta name="color-scheme" content="dark light">
	<title>${name}</title>
	<link rel="manifest" href="manifest.webmanifest">
	<link rel="icon" href="icon.svg">
	<link rel="stylesheet" href="${styleHref}">
${scripts}
	<script type="module" src="${styleHref.replace(/style\.css$/, '')}js/main-rom.js"></script>
</head>
<body>
	<volvelle-app rom="${id}" rom-src="${romSrc}"${graphAttr}></volvelle-app>
	<noscript>${name} needs JavaScript to run its Uxn runtime.</noscript>
</body>
</html>
`
}

function appManifest({ id, name, description }) {
	return JSON.stringify(
		{
			id: './',
			name,
			short_name: name,
			description,
			start_url: './index.html',
			scope: './',
			display: 'standalone',
			background_color: '#0f0f0f',
			theme_color: '#0f0f0f',
			icons: [
				{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
				{ src: 'icon-maskable.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' }
			]
		},
		null,
		'\t'
	) + '\n'
}

function appSw({ id, romSrc, precache }) {
	return `// SPDX-License-Identifier: EUPL-1.2
// generated by generate-pwa.mjs — do not edit
// Single-ROM app service worker: cache the app page and its ROM at install,
// runtime-cache the rest of the app shell on first use.

const VERSION = 'app-${id}-v1'
const ASSETS = [
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './icon-maskable.svg',${precache.map((a) => `\n  '${a}',`).join('')}
  '${romSrc}'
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
`
}

export async function generateAppPwa(options) {
	const {
		romPath,
		outDir,
		runtimeDir,
		mode = 'copy',
		linkBase = '',
		id,
		name,
		description,
		iconPath
	} = options

	const rom = new Uint8Array(await readFile(romPath))
	const { parseMetadata, displayName, describe } = await loadMeta(runtimeDir)
	const meta = parseMetadata(rom) ?? { name: '', description: '', fields: {} }
	const lines = (meta.name || '').split('\n')
	const appName = name ?? displayName(meta)
	const appId = id ?? (appName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || basename(romPath, '.rom').toLowerCase())
	const desc = description ?? (describe(meta) || 'Volvelle app')

	const base = mode === 'link' ? linkBase : './'
	const romSrc = mode === 'link' ? `${linkBase}roms/${appId}/${appId}.rom` : `./${appId}.rom`
	// the bundle's host graph, when the ROM ships one next to itself
	const graphFsPath = join(dirname(romPath), 'graphs', 'host.json')
	const hasGraph = existsSync(graphFsPath)
	const graphSrc = mode === 'link' ? `${linkBase}roms/${appId}/graphs/host.json` : './graphs/host.json'
	const scripts = RUNTIME_FILES.filter((f) => f.startsWith('vendor/')).map((f) => `	<script src="${base}${f}"></script>`).join('\n')

	await mkdir(outDir, { recursive: true })
	await writeFile(join(outDir, 'index.html'), appPage({ id: appId, name: appName, scripts, styleHref: `${base}style.css`, romSrc, graphSrc: hasGraph ? graphSrc : null }))
	await writeFile(join(outDir, 'manifest.webmanifest'), appManifest({ id: appId, name: appName, description: desc }))

	const pixels = extractIcon(rom, meta)
	if (pixels) {
		await writeFile(join(outDir, 'icon.svg'), bitmapIconSvg(pixels))
		await writeFile(join(outDir, 'icon-maskable.svg'), bitmapIconSvg(pixels, { maskable: true }))
	} else if (iconPath) {
		const svg = await readFile(iconPath, 'utf8')
		await writeFile(join(outDir, 'icon.svg'), svg)
		await writeFile(join(outDir, 'icon-maskable.svg'), svg)
	} else {
		const letter = (appName[0] ?? '?').toUpperCase()
		await writeFile(join(outDir, 'icon.svg'), monogramIconSvg(letter))
		await writeFile(join(outDir, 'icon-maskable.svg'), monogramIconSvg(letter, { maskable: true }))
	}

	// sw precache: the rom always; in copy mode the rom is local and the
	// runtime sits alongside, so precache it too (single-origin, no shared host)
	let precache = []
	if (mode === 'copy') {
		await copyFile(romPath, join(outDir, `${appId}.rom`))
		for (const file of RUNTIME_FILES) {
			const src = join(runtimeDir, file)
			const dest = join(outDir, file)
			await mkdir(dirname(dest), { recursive: true })
			await copyFile(src, dest)
		}
		precache = RUNTIME_FILES.map((f) => `./${f}`)
		// ship the bundle's host graph alongside the ROM when it has one; the
		// shell installs it into the app working directory on boot
		if (hasGraph) {
			await mkdir(join(outDir, 'graphs'), { recursive: true })
			await copyFile(graphFsPath, join(outDir, 'graphs', 'host.json'))
			precache.push('./graphs/host.json')
		}
	}
	await writeFile(join(outDir, 'sw.js'), appSw({ id: appId, romSrc, precache }))

	return { id: appId, name: appName, outDir }
}

// --- CLI ----------------------------------------------------------------------

async function main() {
	const argv = process.argv.slice(2)
	const positional = []
	const flags = {}
	for (let i = 0; i < argv.length; i++) {
		if (argv[i].startsWith('--')) {
			flags[argv[i].slice(2)] = argv[i + 1] ?? ''
			i++
		} else {
			positional.push(argv[i])
		}
	}
	const [romPath, outDir] = positional
	if (!romPath || !outDir) {
		console.error('usage: node generate-pwa.mjs <rom> <outDir> [--runtime dir] [--link base] [--id x] [--name x] [--description x] [--icon file]')
		process.exit(1)
	}
	const here = dirname(fileURLToPath(import.meta.url))
	// vendored (generator sits at the runtime root) or in-platform (tools/ under the web dir)
	const runtimeDir = flags.runtime ?? (existsSync(join(here, 'js')) ? here : dirname(here))
	const result = await generateAppPwa({
		romPath,
		outDir,
		runtimeDir,
		mode: flags.link ? 'link' : 'copy',
		linkBase: flags.link ?? '',
		id: flags.id,
		name: flags.name,
		description: flags.description,
		iconPath: flags.icon
	})
	console.log(`generated ${relative(process.cwd(), result.outDir) || result.outDir}/ (${result.name})`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === (await realpath(process.argv[1]))) {
	await main()
}
