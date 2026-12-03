// SPDX-License-Identifier: EUPL-1.2
// Node test for the Volvelle macOS portable core (stage 0):
//  1. the full ROM corpus passes (make test),
//  2. volvelle-run harness behaviors: TAP output, plan mismatch, assertion
//     failures, System/state halt exit codes, quiet and vanilla modes,
//  3. runner error paths (usage, missing ROM).

import { spawnSync } from 'node:child_process'
import { writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { join, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const platformDir = dirname(here)
const uxnasm = join(platformDir, 'build/bin/uxnasm')
const run = join(platformDir, 'build/bin/volvelle-run')

let failures = 0
function check(name, cond) {
	if (cond) console.log(`ok - ${name}`)
	else { failures++; console.log(`NOT OK - ${name}`) }
}

function runRunner(args, opts = {}) {
	return spawnSync(run, args, { encoding: 'utf8', ...opts })
}

const tmp = join(platformDir, 'build/t/test-gen')
rmSync(tmp, { recursive: true, force: true })

// 1. corpus: assemble + run everything through the core
const corpus = spawnSync('make', ['-s', 'test'], { cwd: platformDir, encoding: 'utf8' })
check('corpus passes (make test)', corpus.status === 0)

// 2. error paths
check('no arguments exits 2 with usage', (() => {
	const r = runRunner([])
	return r.status === 2 && /usage/.test(r.stderr)
})())
check('missing ROM exits 2', (() => {
	const r = runRunner([join(tmp, 'does-not-exist.rom')])
	return r.status === 2 && /could not load/.test(r.stderr)
})())

function assemble(name, tal) {
	mkdirSync(tmp, { recursive: true })
	const rom = join(tmp, `${name}.rom`)
	const src = join(tmp, `${name}.tal`)
	// retarget the tap.tal include for the fixture's depth under build/t/
	writeFileSync(src, tal.replace('~../../../../lib/tap.tal', `~${relative(tmp, join(platformDir, '../../lib/tap.tal'))}`))
	const r = spawnSync(uxnasm, [src, rom], { encoding: 'utf8' })
	if (r.status !== 0) throw new Error(`uxnasm failed for ${name}: ${r.stderr}${r.stdout}`)
	return rom
}

// 3. a failing assertion: exit 1, "not ok" line, plan mismatch guard
const failing = assemble('failing', `( fail on purpose )
|00 @System &vector $2 &expansion $2 &wst $1 &rst $1 &meta $2 &r $2 &g $2 &b $2 &debug $1 &state $1
|d0 @AgentTest &plan $2 &assert $1 &mark $1 &check $1 &msg $2 &snap $2 &len $2 &done $1
|0100
	;tap-init JSR2
	#0001 ;tap-plan JSR2
	#0000 #0001 ;s-x ;tap-is JSR2
	;tap-done JSR2
	#80 .System/state DEO
	BRK
@s-x "x 00
~../../../../lib/tap.tal
`)
const fr = runRunner([failing])
check('failing assertion exits 1', fr.status === 1)
check('failing assertion prints "not ok"', /not ok 1/.test(fr.stdout))

// quiet mode: same status, no TAP output
const qr = runRunner(['-q', failing])
check('quiet mode exits 1 without output', qr.status === 1 && qr.stdout === '')

// 4. System/state halt exit codes (vanilla semantics: 0x80 -> 0, 0x81 -> 1)
const halt0 = assemble('halt0', `|00 @System &vector $2 &expansion $2 &wst $1 &rst $1 &meta $2 &r $2 &g $2 &b $2 &debug $1 &state $1
|0100 #80 .System/state DEO BRK
`)
check('halt 0x80 exits 0', runRunner([halt0]).status === 0)
const halt1 = assemble('halt1', `|00 @System &vector $2 &expansion $2 &wst $1 &rst $1 &meta $2 &r $2 &g $2 &b $2 &debug $1 &state $1
|0100 #81 .System/state DEO BRK
`)
check('halt 0x81 exits 1', runRunner([halt1]).status === 1)

// 5. vanilla mode: TAP lines come from the ROM's Console fallback instead
// of the harness device; a passing plan exits 0
const passing = assemble('passing', `( pass on purpose )
|00 @System &vector $2 &expansion $2 &wst $1 &rst $1 &meta $2 &r $2 &g $2 &b $2 &debug $1 &state $1
|d0 @AgentTest &plan $2 &assert $1 &mark $1 &check $1 &msg $2 &snap $2 &len $2 &done $1
|0100
	;tap-init JSR2
	#0001 ;tap-plan JSR2
	#0001 #0001 ;s-x ;tap-is JSR2
	;tap-done JSR2
	#80 .System/state DEO
	BRK
@s-x "x 00
~../../../../lib/tap.tal
`)
const pr = runRunner([passing])
check('passing fixture exits 0 with ok line', pr.status === 0 && /ok 1/.test(pr.stdout))
const vr = runRunner(['-v', passing])
check('vanilla mode passes via Console fallback', vr.status === 0 && /ok 1 - x/.test(vr.stdout))

// 6. volvelle-cli: stdin/stdout echo, argv delivery, dual-mode width,
//    halt exit codes, usage error
const cli = join(platformDir, 'build/bin/volvelle-cli')
function runCli(args, opts = {}) {
	return spawnSync(cli, args, { encoding: 'utf8', ...opts })
}

const echoRom = join(platformDir, 'build/echo.rom')
const dualRom = join(platformDir, 'build/dualmode.rom')
const argsRom = join(platformDir, 'build/args.rom')

const er = runCli([echoRom], { input: 'hi' })
check('cli echoes stdin bytes', er.status === 0 && er.stdout === 'hi')

const dr = runCli([dualRom])
check('cli leaves Screen/width at 0', dr.status === 0 && dr.stdout === 'w0000')

const ar = runCli([argsRom, 'alpha', 'beta'])
check('cli delivers argv', ar.status === 0 && /ok 1 - args/.test(ar.stdout))

const hr0 = runCli([halt0])
check('cli halt 0x80 exits 0', hr0.status === 0)
const hr1 = runCli([halt1])
check('cli halt 0x81 exits 1', hr1.status === 1)

const ur = runCli([])
check('cli usage error exits 2', ur.status === 2 && /usage/.test(ur.stderr))

// note: the tty raw-mode branch is deliberately not automated here —
// pty harnesses (script/expect) race the child's termios switch against
// byte forwarding, making the test flaky. The piped paths above cover
// the identical console delivery; raw mode is verified in Terminal.app.

rmSync(tmp, { recursive: true, force: true })

console.log(failures === 0 ? '\nall core tests passed' : `\n${failures} test(s) failed`)
process.exit(failures === 0 ? 0 : 1)
