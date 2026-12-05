// SPDX-License-Identifier: EUPL-1.2
// TAP runner for lib/context.test.tal: assembles with the vendored uxnasm
// (the reference assembler) and runs headlessly through the pi-uxn machine
// (File device sandboxed to a temp workdir). tap.tal reports through the
// AgentTest device; the runner replays the standard TAP verdicts.
//
// NOTE: the pi-uxn harness's own assembler (uxn_test's path) mis-compiles
// context.tal's routine-sub-label zero-page allocations, so this test
// assembles with the vendored uxnasm explicitly.

// @ts-check
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const webDir = path.resolve(import.meta.dirname, '..')
const repoDir = path.resolve(webDir, '../..')
const piUxn = path.dirname(fs.realpathSync('/Users/bergie/.pi/agent/npm/node_modules/@meri-imperiumi/pi-uxn/package.json'))

test('lib/context.tal: view loading, line indexing, and the nudge round trip', async () => {
	const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-tal-'))
	try {
		execFileSync('node', [path.join(webDir, 'tools/assemble.mjs'), path.join(repoDir, 'lib/context.test.tal'), path.join(workDir, 'ctx.rom')], { cwd: path.join(repoDir, 'lib') })
		const { createMachine } = await import(path.join(piUxn, 'src/devices.js'))
		const { runCliRom } = await import(path.join(piUxn, 'src/clitool.js'))
		const machine = createMachine({ workDir, strict: false })
		const result = runCliRom(machine, fs.readFileSync(path.join(workDir, 'ctx.rom')), [])
		assert.ok(result.ok, `ROM faulted: ${JSON.stringify(result.fault)}`)

		const agent = machine.agent
		assert.equal(agent.failed, 0, `TAP failures: ${JSON.stringify(agent.events.filter((e) => e.type === 'fail' || e.ok === false))}`)
		assert.equal(agent.done, true, 'tap-done reached')
		assert.ok(agent.passed >= 7, `expected the 7 planned assertions, got ${agent.passed}`)
		assert.equal(agent.plan, 8, 'plan matches')
	} finally {
		fs.rmSync(workDir, { recursive: true, force: true })
	}
})
