// SPDX-License-Identifier: EUPL-1.2
// Volvelle shell root: owns the shared filesystem, installs bundled ROMs into
// OPFS on boot, and switches between ROMs through the `launch` contract.
//
// The shell is chromeless: ROMs own the whole viewport and draw their own
// headers. The DOM launcher exists only as a fallback when the launcher ROM
// cannot run.

import { VolvelleFs } from '../volvelle-fs.js'
import { OpfsRoot } from '../opfs-fs.js'
import { parseMetadata, displayName } from '../rom-meta.js'
import { asFsPort } from '../host-graph.js'
import { bootRns, identityHash } from '../rns.js'
import { bootFactotum } from '../factotum.js'
import { ContextEngine, grantsFor } from '../context.js'
import './volvelle-launcher.js'
import './volvelle-runner.js'

export class VolvelleApp extends HTMLElement {
  connectedCallback() {
    this.main = document.createElement('main')
    this.append(this.main)

    this.fs = new VolvelleFs()
    this.opfs = new OpfsRoot()
    // single-ROM mode (`rom` attribute): one bundled ROM as a self-contained
    // app — no launcher, no shell chrome; exiting the ROM restarts it
    this.romId = this.getAttribute('rom')
    this.boot()
  }

  async boot() {
    this.persistable = await this.opfs.init()
    if (this.persistable) await this.opfs.load(this.fs)
    // host-level RNS: identity + engine + gateway WebSocket. Boots in the
    // background — an unreachable gateway leaves the shell fully usable.
    // The promise stays on the element: host graphs (rns/* components) share
    // the same engine via the runner env.
    this.rnsReady = bootRns({ fs: asFsPort(this.fs) })
    this.rnsReady
      .then(({ identity, gateway }) => {
        this.rnsIdentity = identity
        this.rnsGateway = gateway
        console.log(`volvelle: rns identity ${identityHash(identity)}${gateway ? ` via ${gateway}` : ' (offline)'}`)
      })
      .catch((error) => console.warn('volvelle: rns boot failed', error))
    // the Factotum engine shares the RNS keystore (D20, A41): one identity,
    // two frontends — host graphs call it in memory via env.factotum
    this.factotumReady = bootFactotum(this.rnsReady)
    this.factotumReady
      .then(() => {})
      .catch((error) => console.warn('volvelle: factotum boot failed', error))
    // the context engine (context.md): captures at the File-device choke
    // point, persists ciphertext through proto=aead, restores on boot
    this.context = new ContextEngine({ factotum: this.factotumReady, fs: this.fs })
    this.context.restore().catch(() => {})
    this.contextReady = Promise.resolve(this.context)
    // persist on the slow cadence and when the tab hides (context.md §4.1:
    // the durable store is ciphertext; the warm session is the working set)
    this.contextTimer = setInterval(() => {
      this.context?.persist().catch(() => {})
      if (this.contextWorkdir) this.context.consumePlumb(this.contextWorkdir, this.contextGrants)
      this.context?.refreshViews({ link_profile: this.rnsGateway ? 'gateway' : null })
    }, 60000)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.context?.persist().catch(() => {})
    })
    // clean orphaned session views from a previous session (CE10) and load
    // the host-owned privacy blacklist
    this.context.loadIgnore()
    for (const [id] of this.fs.listEntries ? this.fs.listEntries('apps').filter((e) => e.dir) : []) {
      this.context.unmountViews(`apps/${id}`)
    }
    const rnsEnv = { rns: this.rnsReady, factotum: this.factotumReady, context: this.context }
    if (this.romId) {
      await this.installSingle()
      this.launchRom(this.romId, rnsEnv)
      return
    }
    await this.installBundled()
    this.contextFirstParty = (this.fs.read('apps.txt') ? new TextDecoder().decode(this.fs.read('apps.txt')).split('\n').filter(Boolean) : ['notes'])
    this.statusRom = await this.loadStatusRom()
    this.launchRom('launcher', rnsEnv)
  }

  // The dual-VM host's status strip ROM (VM #1): full-shell only — per-app
  // PWAs render their ROM over the whole canvas without system chrome.
  async loadStatusRom() {
    try {
      const bytes = new Uint8Array(await (await fetch('roms/status/status.rom')).arrayBuffer())
      return bytes.length > 0 ? bytes : null
    } catch {
      return null
    }
  }

  // Fetch the bundled ROM and install it under the shared `apps/<id>/` layout,
  // so the File device sees the same working directory as in the full shell.
  // Self-heals partial installs like installBundled. The ROM location comes
  // from the `rom-src` attribute (generated single-ROM pages), defaulting to
  // the platform's bundled-ROM layout.
  async installSingle() {
    const id = this.romId
    const path = `apps/${id}/${id}.rom`
    const romSrc = this.getAttribute('rom-src') ?? `../../roms/${id}/${id}.rom`
    let bytes
    try {
      bytes = new Uint8Array(await (await fetch(new URL(romSrc, document.baseURI))).arrayBuffer())
    } catch {
      this.showRomMissing()
      return
    }
    if (bytes.length === 0) {
      this.showRomMissing()
      return
    }
    const stored = this.fs.read(path)
    if (!stored || stored.length !== bytes.length) this.fs.write(path, bytes)
    // install the bundle's host graph when it ships one (rom-graph attribute)
    const graphSrc = this.getAttribute('rom-graph')
    if (graphSrc) await this.installGraph(id, graphSrc)
    if (this.persistable) await this.opfs.persist(this.fs)
  }

  // Optional per-bundle host graph, fetched from an advertised location.
  async installGraph(id, graphSrc) {
    try {
      const res = await fetch(new URL(graphSrc, document.baseURI))
      if (!res.ok) return
      const bytes = new Uint8Array(await res.arrayBuffer())
      if (bytes.length === 0) return
      const dest = `apps/${id}/graphs/host.json`
      const stored = this.fs.read(dest)
      if (stored && stored.length === bytes.length) return
      this.fs.write(dest, bytes)
    } catch {
      // no graph: the app runs standalone
    }
  }

  // Install bundled ROMs, overwriting stored copies whose size differs from
  // the served one (self-heals empty or partially-written installs), then
  // regenerate the launcher's app list. Alongside the plain `apps.txt` id
  // list, the launcher's `apps.meta` manifest carries the display names and
  // made-for-Volvelle flags extracted from each ROM's embedded metadata
  // (the 0x57 platform degree tag marks first-class Volvelle apps).
  async installBundled() {
    let index
    try {
      index = await fetch('roms/index.json').then((r) => r.json())
    } catch {
      return
    }
    const bundled = []
    for (const rom of index.roms ?? []) {
      const path = `apps/${rom.id}/${rom.id}.rom`
      const bytes = new Uint8Array(await (await fetch(`roms/${rom.id}/${rom.id}.rom`)).arrayBuffer())
      if (bytes.length === 0) continue
      const stored = this.fs.read(path)
      if (stored && stored.length === bytes.length) continue
      this.fs.write(path, bytes)
    }
    // optional per-bundle host graphs ship next to the bundled ROMs; the
    // graphs index is always generated, so its fetch never 404s
    try {
      const graphs = await fetch('roms/graphs.json').then((r) => r.json())
      for (const id of graphs.graphs ?? []) {
        await this.installGraph(id, `roms/${id}/graphs/host.json`)
      }
    } catch {
      // no graphs index: no bundled app ships a host graph
    }
    for (const rom of index.roms ?? []) {
      if (rom.id === 'launcher') continue
      const bytes = this.fs.read(`apps/${rom.id}/${rom.id}.rom`)
      if (!bytes) continue
      const meta = parseMetadata(bytes)
      const made = meta?.fields?.[0x57] != null
      bundled.push(`${rom.id}\t${displayName(meta)}\t${made ? 'v' : 'w'}\n`)
    }
    this.fs.write('apps/launcher/apps.txt', new TextEncoder().encode(bundled.map((l) => l.split('\t')[0] + '\n').join('')))
    this.fs.write('apps/launcher/apps.meta', new TextEncoder().encode(bundled.join('')))
    if (this.persistable) await this.opfs.persist(this.fs)
  }

  async launchRom(id, rnsEnv = {}) {
    const bytes = this.fs.read(`apps/${id}/${id}.rom`)
    if (!bytes) {
      if (this.romId) {
        this.showRomMissing()
        return
      }
      this.showDomLauncher()
      return
    }
    if (this.runner?.isConnected) {
      this.runner.stop()
      this.runner.remove()
    }
    // tell the status strip which ROM owns the foreground before it boots
    if (this.statusRom) {
      this.fs.write('apps/status/status.txt', new TextEncoder().encode(`ctx:${id}\n`))
    }
    this.runner = document.createElement('volvelle-runner')
    this.runner.addEventListener('exit', () => this.launchRom(this.romId ?? 'launcher', rnsEnv))
    // app switching only exists in the full shell; a single-ROM app ignores
    // the `launch` contract (the runner still consumes the file)
    if (!this.romId) {
      this.runner.addEventListener('launch', (event) => this.launchRom(event.detail.id, rnsEnv))
    }
    this.main.replaceChildren(this.runner)
    // session-scoped context views for granted ROMs (context.md §4, CE10):
    // mounted here, refreshed on the slow cadence, removed at teardown
    this.contextGrants = grantsFor(id, this.contextFirstParty ?? ['notes'])
    if (this.context && !this.romId) {
      if (this.contextWorkdir && this.contextWorkdir !== `apps/${id}`) {
        this.context.unmountViews(this.contextWorkdir)
      }
      this.contextWorkdir = `apps/${id}`
      this.context.mountViews(this.contextWorkdir, this.contextGrants, {
        link_profile: this.rnsGateway ? 'gateway' : null,
      })
      this.context.actor = `rom:${id}`
    }
    await this.runner.run(bytes, `apps/${id}`, {
      fs: this.fs,
      opfs: this.opfs,
      persistable: this.persistable,
      rns: rnsEnv.rns,
      context: rnsEnv.context,
      chrome: this.statusRom && !this.romId ? { rom: this.statusRom, workdir: 'apps/status' } : null
    })
    if (this.statusRom && !this.romId) this.runner.wakeChrome()
  }

  // Single-ROM mode fallback: the bundled ROM is unreachable.
  showRomMissing() {
    this.main.replaceChildren()
    const note = document.createElement('p')
    note.textContent = `The ${this.romId} ROM could not be loaded.`
    this.main.append(note)
  }

  // Fallback view when the launcher ROM itself cannot run: the DOM launcher
  // lists bundled ROMs directly and opens .rom files from the host.
  showDomLauncher() {
    if (this.runner?.isConnected) {
      this.runner.stop()
      this.runner.remove()
    }
    this.runner = null
    if (!this.launcher) {
      this.launcher = document.createElement('volvelle-launcher')
      this.launcher.addEventListener('load-rom', (event) => {
        if (this.runner?.isConnected) this.runner.stop()
        this.runner = null
        const node = document.createElement('volvelle-runner')
        this.main.replaceChildren(node)
        node.run(event.detail.bytes, '', { fs: this.fs, opfs: this.opfs, persistable: this.persistable, rns: this.rnsReady })
      })
    }
    this.main.replaceChildren(this.launcher)
  }
}

customElements.define('volvelle-app', VolvelleApp)
