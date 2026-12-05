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
  page.on('pageerror', (err) => { errors.push(`pageerror: ${err.stack ?? err.message}`); console.log('PAGEERROR', err.message) })
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`)
  })

  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'domcontentloaded' })

  // the launcher ROM boots into its own working directory; the host-level
  // RNS identity persists in the shared tree
  const canvas = page.locator('canvas#display')
  await canvas.waitFor({ timeout: 5000 })
  await page.waitForTimeout(300)
  const state = await page.evaluate(() => {
    const app = window.__volvelle()
    return { workdir: app.runner?.workdir, romActive: app.runner?.emu?.romActive, rnsIdentity: app.rnsIdentity != null }
  })
  check('launcher ROM is running', state.romActive === true)
  check('launcher workdir is apps/launcher', state.workdir === 'apps/launcher')
  // host-level RNS boots in the background (WebCrypto identity generation)
  try {
    await page.waitForFunction(() => window.__volvelle().rnsIdentity != null, { timeout: 10000 })
    check('RNS identity generated for the host', true)
  } catch {
    check('RNS identity generated for the host', false)
  }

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

  // keyboard: Enter launches the first app (edit); keys reach the ROM
  await canvas.focus()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  const afterLaunch = await page.evaluate(() => {
    const app = window.__volvelle()
    return { workdir: app.runner?.workdir, romActive: app.runner?.emu?.romActive }
  })
  check('Enter launches the edit ROM', afterLaunch.workdir === 'apps/edit' && afterLaunch.romActive === true)

  // keys reach the ROM: typing changes the screen (edit may swallow the
  // first keypress while entering its editing mode)
  const snapshot = await canvas.evaluate((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.join(','))
  await canvas.focus()
  await page.keyboard.type('hello volvelle')
  await page.waitForTimeout(500)
  const afterKeys = await canvas.evaluate((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.join(','))
  check('keys reach the ROM (screen changes on typing)', snapshot !== afterKeys)

  // Alt+Esc is the host intercept back to the launcher (bare Esc belongs to apps)
  await page.keyboard.press('Alt+Escape')
  await page.waitForTimeout(300)
  const afterHome = await page.evaluate(() => {
    const app = window.__volvelle()
    return { workdir: app.runner?.workdir }
  })
  check('Alt+Esc returns to the launcher', afterHome.workdir === 'apps/launcher')

  // --- the notes demo bundle: the full stack end to end ---
  // notes is the last launcher entry: type-to-filter selects it
  await canvas.focus()
  await page.keyboard.press('n')
  await page.waitForTimeout(300)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(400)
  const notesLaunch = await page.evaluate(() => {
    const app = window.__volvelle()
    return { workdir: app.runner?.workdir, romActive: app.runner?.emu?.romActive, hasGraph: app.runner?.hostGraph != null }
  })
  check('Enter launches the notes ROM', notesLaunch.workdir === 'apps/notes' && notesLaunch.romActive === true)
  check('notes ROM booted with its host graph', notesLaunch.hasGraph === true)

  // type an entry and commit it: the ROM appends to notes/log.md and
  // queues a spool job; the host graph stores the entry and answers a receipt
  await canvas.focus()
  await page.keyboard.type('berth 14 free')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(400)
  const logged = await page.evaluate(() => {
    const app = window.__volvelle()
    const bytes = app.fs.read('apps/notes/notes/log.md')
    return bytes ? new TextDecoder().decode(bytes) : ''
  })
  check('the entry appended to notes/log.md', logged.includes('berth 14 free'))
  const queued = await page.evaluate(() => {
    const app = window.__volvelle()
    const bytes = app.fs.read('apps/notes/spool/out/notes/00000001.msg')
    return bytes ? new TextDecoder().decode(bytes) : ''
  })
  check('the sync job queued in spool/out/notes', queued.includes('schema: notes/entry') && queued.includes('text: berth 14 free'))
  // the full round trip: the graph drains the queued job, stores the entry
  // (storage/WriteKV), publishes the receipt — and the ROM consumes the
  // receipt (read = delete, the Maildir rule). The intermediate states race
  // the frame loop, so assert the stable outcome only.
  try {
    const timeline = await page.evaluate(() => new Promise((resolve) => {
      const app = window.__volvelle()
      const events = []
      const t0 = Date.now()
      const iv = setInterval(() => {
        const hasJob = (app.fs.list('apps/notes/spool/out/notes') ?? []).length
        const hasReceipt = app.fs.read('apps/notes/spool/in/notes/00000001.msg') != null
        const last = events[events.length - 1]
        const now = `${Date.now() - t0}`
        if (!last || last.job !== hasJob || last.receipt !== hasReceipt) {
          events.push({ t: now, job: hasJob, receipt: hasReceipt })
        }
        if (hasJob === 0 && !hasReceipt) {
          clearInterval(iv)
          resolve({ done: true, events })
        }
        if (Date.now() - t0 > 15000) {
          clearInterval(iv)
          resolve({ done: false, events })
        }
      }, 200)
    }))
    console.error(`TIMELINE: ${JSON.stringify(timeline)}`)
    check('the full round trip: job drained, receipt consumed', timeline.done === true)
  } catch {
    const state = await page.evaluate(() => {
      const app = window.__volvelle()
      return {
        out: (app.fs.list('apps/notes/spool/out/notes') ?? []).map((e) => e[0]),
        in: (app.fs.list('apps/notes/spool/in/notes') ?? []).map((e) => e[0]),
        kv: app.fs.read('apps/notes/.kv/log/00000001') != null,
      }
    })
    console.error(`NOTES-DIAG: ${JSON.stringify(state)}`)
    check('the full round trip: job drained, receipt consumed', false)
  }

  // leaving the notes app stops its host graph
  await page.evaluate(() => { window.__notesRunner = window.__volvelle().runner })
  await page.keyboard.press('Alt+Escape')
  await page.waitForTimeout(400)
  // clear the launcher's type-to-filter so the edit block's Enter lands on edit
  await canvas.focus()
  await page.keyboard.press('Escape')
  const notesRunner = await page.evaluate(() => ({ stopped: window.__notesRunner?.hostGraph == null }))
  check('leaving the notes app stops its host graph', notesRunner.stopped === true)

  // host-graph wiring: an app bundle that ships graphs/host.json gets its
  // NoFlo host graph booted beside the ROM, rooted at the app's own working
  // directory (apps/<id>/spool/...); apps without a graph run standalone
  await page.evaluate(() => {
    const app = window.__volvelle()
    const enc = (text) => new TextEncoder().encode(text)
    const graph = {
      nodes: [
        { id: 'tick', component: 'clock/Tick' },
        { id: 'watch', component: 'mailbox/Watch' },
        { id: 'action', component: 'msg/GetStr' },
        { id: 'match', component: 'math/StrEqual' },
        { id: 'pong', component: 'flow/Const' },
        { id: 'set', component: 'msg/SetField' },
        { id: 'publish', component: 'mailbox/Publish' }
      ],
      edges: [
        { source: { id: 'tick', port: 'pulse' }, target: { id: 'watch', port: 'poll' } },
        { source: { id: 'watch', port: 'record' }, target: { id: 'action', port: 'record' } },
        { source: { id: 'watch', port: 'record' }, target: { id: 'set', port: 'record' } },
        { source: { id: 'action', port: 'value' }, target: { id: 'match', port: 'value' } },
        { source: { id: 'match', port: 'yes' }, target: { id: 'pong', port: 'trigger' } },
        { source: { id: 'pong', port: 'out' }, target: { id: 'set', port: 'value' } },
        { source: { id: 'set', port: 'record' }, target: { id: 'publish', port: 'record' } }
      ],
      inits: [
        { data: 100, target: { id: 'tick', port: 'intervalMs' } },
        { data: true, target: { id: 'tick', port: 'enable' } },
        { data: 'demo', target: { id: 'watch', port: 'port' } },
        { data: 'demo', target: { id: 'watch', port: 'schema' } },
        { data: 'action', target: { id: 'action', port: 'key' } },
        { data: 'ping', target: { id: 'match', port: 'expected' } },
        { data: 'pong', target: { id: 'pong', port: 'value' } },
        { data: 'action', target: { id: 'set', port: 'key' } },
        { data: 'demo', target: { id: 'publish', port: 'port' } },
        { data: 'demo', target: { id: 'publish', port: 'schema' } }
      ]
    }
    app.fs.write('apps/edit/graphs/host.json', enc(JSON.stringify(graph)))
    app.fs.write('apps/edit/spool/out/demo/00000001.msg', enc('schema: demo\n\naction: ping\n--end--\n'))
  })
  await canvas.focus()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  const editRunner = await page.evaluate(() => {
    const app = window.__volvelle()
    window.__editRunner = app.runner
    return { workdir: app.runner?.workdir, hasGraph: app.runner?.hostGraph != null }
  })
  check('edit ROM booted with its host graph', editRunner.workdir === 'apps/edit' && editRunner.hasGraph === true)
  // the host graph answers the seeded ping job inside the app's own spool
  try {
    await page.waitForFunction(() => {
      const app = window.__volvelle()
      const bytes = app.fs.read('apps/edit/spool/in/demo/00000001.msg')
      return bytes && new TextDecoder().decode(bytes).includes('action: pong')
    }, { timeout: 3000 })
    check('host graph answers the ping job in spool/in', true)
  } catch {
    check('host graph answers the ping job in spool/in', false)
  }
  // leaving the app stops its host graph
  await page.keyboard.press('Alt+Escape')
  await page.waitForTimeout(400)
  const editStopped = await page.evaluate(() => ({ stopped: window.__editRunner?.hostGraph == null }))
  check('leaving the app stops its host graph', editStopped.stopped === true)

  check('no page errors', errors.length === 0)
  if (errors.length) console.error(errors.join('\n'))

  // --- single-ROM app PWA: boots one ROM directly, no launcher involved ---
  await page.goto(`http://localhost:${port}/apps/calculator/index.html`, { waitUntil: 'domcontentloaded' })
  await canvas.waitFor({ timeout: 5000 })
  await page.waitForTimeout(500)
  const single = await page.evaluate(() => {
    const app = window.__volvelle()
    return { romId: app.romId, workdir: app.runner?.workdir, romActive: app.runner?.emu?.romActive }
  })
  check('single-ROM app binds to the calculator ROM', single.romId === 'calculator')
  check('single-ROM app boots without the launcher', single.workdir === 'apps/calculator' && single.romActive === true)

  // the calculator renders and responds to keys
  const calcLit = await canvas.evaluate((c) => {
    const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
    let lit = 0
    for (let i = 0; i < px.length; i += 4) {
      if (px[i] > 64 || px[i + 1] > 64 || px[i + 2] > 64) lit++
    }
    return lit
  })
  check('single-ROM app renders (non-blank screen)', calcLit > 500)
  const calcSnapshot = await canvas.evaluate((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.join(','))
  await canvas.focus()
  await page.keyboard.type('5')
  await page.waitForTimeout(300)
  const calcAfterKey = await canvas.evaluate((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.join(','))
  check('keys reach the single-ROM app', calcSnapshot !== calcAfterKey)

  // a halting ROM restarts instead of returning to a launcher (simulate the
  // ROM ending via System/state, like calculator would after a halt opcode)
  await page.evaluate(() => {
    window.__volvelle().runner.emu.deo(0x0f, 0x01)
  })
  await page.waitForTimeout(700)
  const singleAfterEsc = await page.evaluate(() => {
    const app = window.__volvelle()
    return { workdir: app.runner?.workdir, romActive: app.runner?.emu?.romActive }
  })
  check('single-ROM app restarts its ROM on exit', singleAfterEsc.workdir === 'apps/calculator' && singleAfterEsc.romActive === true)

  await browser.close()
} finally {
  server.kill()
}

if (failures) {
  console.error(`${failures} failure(s)`)
  process.exit(1)
}
console.log('browser smoke passed')
