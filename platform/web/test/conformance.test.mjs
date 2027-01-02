// SPDX-License-Identifier: EUPL-1.2
// @ts-check
/**
 * Opcode/toolchain conformance for the web host's Varvara runtime
 * (vendored uxn5 core + the Volvelle shell wrapper, js/volvelle-emu.js).
 *
 * Runs the upstream wiki opctest ROM ('54K . Opcode Tester',
 * wiki.xxiivv.com/etc/opctest.tal.txt) through the shell's full vector
 * discipline — including the 78K entry-pointer snapshot/restore the
 * wrapper supplies over the pre-79K vendored core (under 78K the
 * System/wst|rst ports no longer read or write the stack pointers, so
 * there is no port view to supply) — and asserts byte-identical Console
 * output against stock uxncli (Varvara 79K, 2026-12-07), which executed
 * the same ROM as the golden pipeline (drifloon + uxncli).
 *
 * Known upstream gap (see vendor/uxn5/VENDOR.md): the vendored core's
 * program counter crosses the 16-bit boundary into bank 1 instead of
 * wrapping in-bank (pre-79K behavior), so the opctest PC-wrap section
 * ('Pc1-wrap' onward) halts the run early. The full-output test is
 * skipped until upstream uxn5 syncs to 79K; the prefix test pins
 * everything up to the divergence point.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'
import vm from 'node:vm'

const here = path.dirname(url.fileURLToPath(import.meta.url))
const webDir = path.join(here, '..')

// Minimal DOM surface for the uxn5 device init calls (console streams,
// screen canvas + pointer listeners, controller keyboard listeners).
const magicEl = () => ({
  style: {},
  innerHTML: '',
  width: 0,
  height: 0,
  addEventListener() {},
  getContext: () => new Proxy({}, { get: () => () => magicEl() }),
})
const elements = new Map()
globalThis.document = {
  getElementById: (id) => {
    if (!elements.has(id)) elements.set(id, magicEl())
    return elements.get(id)
  },
}
globalThis.window = { addEventListener() {}, location: { search: '' } }
globalThis.ImageData = class {}

// The vendored uxn5 sources are classic scripts defining global device
// constructors; load them the same way the browser does. Strip each file's
// leading 'use strict' so the declarations land on globalThis.
for (const rel of [
  'vendor/uxn5/src/uxn.js',
  'vendor/uxn5/src/devices/system.js',
  'vendor/uxn5/src/devices/console.js',
  'vendor/uxn5/src/devices/screen.js',
  'vendor/uxn5/src/devices/controller.js',
  'vendor/uxn5/src/devices/mouse.js',
  'vendor/uxn5/src/devices/datetime.js',
]) {
  const code = fs.readFileSync(path.join(webDir, rel), 'utf8').replace("'use strict'", '')
  vm.runInThisContext(code, { filename: rel })
}

const { Volvelle } = await import('../js/volvelle-emu.js')

async function runOpctest() {
  const v = new Volvelle()
  await v.init()
  const rom = fs.readFileSync(path.join(here, 'fixtures', 'opctest.rom'))
  v.uxn.load(rom)
  v.uxn.eval(0x100)
  return elements.get('console_std').innerHTML
}

const DIVERGENCE_PREFIX = 865 // bytes through 'Ram-wrap: pass' — see header

test('conformance: opctest prefix (pre-PC-wrap) matches stock uxncli', async () => {
  const out = await runOpctest()
  const golden = fs.readFileSync(path.join(here, 'fixtures', 'opctest-stdout.golden'), 'utf8')
  assert.ok(golden.startsWith(out), 'wrapper output is not a prefix of the stock output')
  assert.equal(out.length, DIVERGENCE_PREFIX, 'divergence point moved — re-check the vendored core')
})

test('conformance: opctest full run matches stock uxncli', { skip: 'vendored uxn5 pc fetch crosses into bank 1 at the 16-bit boundary (pre-79K) instead of wrapping in-bank — the PC-wrap section halts the run early; see vendor/uxn5/VENDOR.md' }, async () => {
  const out = await runOpctest()
  const golden = fs.readFileSync(path.join(here, 'fixtures', 'opctest-stdout.golden'), 'utf8')
  assert.equal(out, golden)
})
