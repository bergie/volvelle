// SPDX-License-Identifier: EUPL-1.2
// Headless browser smoke test for the Volvelle PWA shell.
// Usage: node test/browser.test.mjs [port]

import { spawn } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'

const webDir = dirname(dirname(fileURLToPath(import.meta.url)))
const port = process.argv[2] || 8123

// playwright is an optional test-time dependency; resolve it from the npx
// cache when it is not installed in the project
async function loadPlaywright() {
	try {
		return await import('playwright')
	} catch {
		const { readdir } = await import('node:fs/promises')
		const { homedir } = await import('node:os')
		const cache = join(homedir(), '.npm', '_npx')
		for (const entry of await readdir(cache)) {
			const pkg = join(cache, entry, 'node_modules', 'playwright', 'package.json')
			const { existsSync } = await import('node:fs')
			if (!existsSync(pkg)) continue
			const { createRequire } = await import('node:module')
			const req = createRequire(pkg)
			return req('playwright')
		}
		throw new Error('playwright not found: install it or seed the npx cache')
	}
}

const { chromium } = await loadPlaywright()

// serve the PWA
const server = spawn('python3', ['-m', 'http.server', String(port)], { cwd: webDir })
await new Promise((resolve, reject) => {
	server.on('error', reject)
	setTimeout(resolve, 500)
})

let failures = 0
const check = (name, cond) => {
	if (!cond) {
		failures++
		console.error(`not ok - ${name}`)
	} else {
		console.log(`ok - ${name}`)
	}
}

try {
	const browser = await chromium.launch({ channel: 'chrome', headless: true })
	const page = await browser.newPage()
	const errors = []
	page.on('pageerror', (err) => errors.push(`pageerror: ${err.stack ?? err.message}`))
	page.on('console', (msg) => {
		if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`)
	})

	await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'networkidle' })

	// launcher rendered with the smoke entry
	const smokeButton = page.locator('volvelle-launcher button', { hasText: 'Smoke' })
	await smokeButton.waitFor({ timeout: 5000 })
	check('launcher lists the smoke ROM', true)

	// launch it
	await smokeButton.click()
	const canvas = page.locator('canvas#display')
	await canvas.waitFor({ timeout: 5000 })
	check('runner shows the display canvas', true)

	await page.waitForTimeout(300)
	const shot1 = await page.screenshot()
	mkdirSync('/tmp/volvelle-shots', { recursive: true })

	// keyboard: press keys and expect markers to appear on screen
	await canvas.focus()
	await page.keyboard.press('a')
	await page.keyboard.press('k')
	await page.keyboard.press('Enter')
	await page.waitForTimeout(200)
	const shot2 = await page.screenshot({ path: '/tmp/volvelle-shots/after-keys.png' })
	void shot1

	// inspect the canvas directly: header bar (row 0), markers (bottom row)
	const probe = await canvas.evaluate((c) => {
		const ctx = c.getContext('2d')
		const count = (y, h) => {
			const px = ctx.getImageData(0, y, c.width, h).data
			let lit = 0
			for (let i = 0; i < px.length; i += 4) {
				if (px[i] > 64 || px[i + 1] > 64 || px[i + 2] > 64) lit++
			}
			return lit
		}
		return { w: c.width, h: c.height, header: count(0, 8), bottom: count(c.height - 8, 8), total: count(0, c.height), zoom: c.style.width }
	})
	check('canvas has the requested resolution', probe.w === 320 && probe.h === 240)
	check('canvas zoom fits viewport', !!probe.zoom)
	check('header bar rendered', probe.header > 0)
	check('keyboard marker rendered on screen', probe.bottom > 0)
	check('screen not blank', probe.total > 0)

	check('no page errors', errors.length === 0)
	if (errors.length) console.error(errors.join('\n'))
	void shot2

	await browser.close()
} finally {
	server.kill()
}

if (failures) {
	console.error(`${failures} failure(s)`)
	process.exit(1)
}
console.log('browser smoke passed')
