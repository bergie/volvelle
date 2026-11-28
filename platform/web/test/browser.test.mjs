// SPDX-License-Identifier: EUPL-1.2
// Headless browser smoke test for the Volvelle PWA shell: boot into the
// launcher ROM, launch an app with Enter, keys reach the ROM, Esc returns.

import { spawn } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const webDir = dirname(dirname(fileURLToPath(import.meta.url)))
const port = process.argv[2] || 8123

const server = spawn('python3', ['-m', 'http.server', String(port)], { cwd: webDir })
for (let i = 0; i < 50; i++) {
  try {
    await fetch(`http://localhost:${port}/index.html`)
    break
  } catch {
    await new Promise((r) => setTimeout(r, 100))
  }
}

async function loadPlaywright() {
  try {
    return await import('playwright')
  } catch {
    const { readdir } = await import('node:fs/promises')
    const { existsSync } = await import('node:fs')
    const { homedir } = await import('node:os')
    const { createRequire } = await import('node:module')
    const cache = join(homedir(), '.npm', '_npx')
    for (const entry of await readdir(cache)) {
      const pkg = join(cache, entry, 'node_modules', 'playwright', 'package.json')
      if (!existsSync(pkg)) continue
      return createRequire(pkg)('playwright')
    }
    throw new Error('playwright not found: install it or seed the npx cache')
  }
}

const { chromium } = await loadPlaywright()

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

  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'domcontentloaded' })

  // the launcher ROM boots into its own working directory
  const canvas = page.locator('canvas#display')
  await canvas.waitFor({ timeout: 5000 })
  await page.waitForTimeout(300)
  const state = await page.evaluate(() => {
    const app = window.__volvelle()
    return { workdir: app.runner?.workdir, romActive: app.runner?.emu?.romActive }
  })
  check('launcher ROM is running', state.romActive === true)
  check('launcher workdir is apps/launcher', state.workdir === 'apps/launcher')

  // the launcher ROM must actually render: header bar + list glyphs
  const lit = await canvas.evaluate((c) => {
    const ctx = c.getContext('2d')
    const px = ctx.getImageData(0, 0, c.width, c.height).data
    let lit = 0
    for (let i = 0; i < px.length; i += 4) {
      if (px[i] > 64 || px[i + 1] > 64 || px[i + 2] > 64) lit++
    }
    return lit
  })
  check('launcher ROM renders (non-blank screen)', lit > 500)

  // keyboard: Enter launches the selected app (smoke), keys reach the ROM
  await canvas.focus()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  const afterLaunch = await page.evaluate(() => {
    const app = window.__volvelle()
    return { workdir: app.runner?.workdir, romActive: app.runner?.emu?.romActive }
  })
  check('Enter launches the smoke ROM', afterLaunch.workdir === 'apps/smoke' && afterLaunch.romActive === true)

  // the smoke ROM responds to keys: markers land on the bottom row
  await page.keyboard.press('a')
  await page.keyboard.press('k')
  await page.waitForTimeout(200)
  const probe = await canvas.evaluate((c) => {
    const ctx = c.getContext('2d')
    const px = ctx.getImageData(0, c.height - 8, c.width, 8).data
    let lit = 0
    for (let i = 0; i < px.length; i += 4) {
      if (px[i] > 64 || px[i + 1] > 64 || px[i + 2] > 64) lit++
    }
    return lit
  })
  check('keys reach the ROM (markers on the bottom row)', probe > 0)

  // Esc returns to the launcher
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  const afterEsc = await page.evaluate(() => {
    const app = window.__volvelle()
    return { workdir: app.runner?.workdir }
  })
  check('Esc returns to the launcher', afterEsc.workdir === 'apps/launcher')

  check('no page errors', errors.length === 0)
  if (errors.length) console.error(errors.join('\n'))

  // --- single-ROM app PWA: boots one ROM directly, no launcher involved ---
  await page.goto(`http://localhost:${port}/apps/smoke/index.html`, { waitUntil: 'domcontentloaded' })
  await canvas.waitFor({ timeout: 5000 })
  await page.waitForTimeout(300)
  const single = await page.evaluate(() => {
    const app = window.__volvelle()
    return { romId: app.romId, workdir: app.runner?.workdir, romActive: app.runner?.emu?.romActive }
  })
  check('single-ROM app binds to the smoke ROM', single.romId === 'smoke')
  check('single-ROM app boots without the launcher', single.workdir === 'apps/smoke' && single.romActive === true)

  // Esc restarts the ROM instead of returning to a launcher
  await canvas.focus()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  const singleAfterEsc = await page.evaluate(() => {
    const app = window.__volvelle()
    return { workdir: app.runner?.workdir, romActive: app.runner?.emu?.romActive }
  })
  check('single-ROM app restarts its ROM on exit', singleAfterEsc.workdir === 'apps/smoke' && singleAfterEsc.romActive === true)

  await browser.close()
} finally {
  server.kill()
}

if (failures) {
  console.error(`${failures} failure(s)`)
  process.exit(1)
}
console.log('browser smoke passed')
