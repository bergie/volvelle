// SPDX-License-Identifier: EUPL-1.2
// Node test for volvelle-cli (docs/platform_macos.md §160): the generated
// per-app CLI shim resolves its ROM against the data root (absolute path,
// runs from any cwd), honors the ~/.volvelle/host override, and keeps the
// headless Screen contract (width == 0) plus console argument delivery.
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, readFileSync, writeFileSync, existsSync, copyFileSync, chmodSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const platformDir = dirname(here)
const host = join(platformDir, 'build/bin/volvelle-host')
const cli = join(platformDir, 'build/bin/volvelle-cli')
const echoRom = join(platformDir, 'build/echo.rom')

let failures = 0
function check(name, cond) {
	if (cond) console.log(`ok - ${name}`)
	else { failures++; console.log(`NOT OK - ${name}`) }
}

const scratch = join(platformDir, 'build/t/cli-test')
rmSync(scratch, { recursive: true, force: true })
mkdirSync(join(scratch, 'apps', 'hello'), { recursive: true })
mkdirSync(join(scratch, 'home', '.volvelle'), { recursive: true })
mkdirSync(join(scratch, 'home', 'Applications'), { recursive: true })
mkdirSync(join(scratch, 'foreign-cwd'), { recursive: true })

// a fake installed home: no Volvelle.app, so the shim must fall through to
// the ~/.volvelle/host override
writeFileSync(join(scratch, 'home', '.volvelle', 'host'), cli + '\n')

// the app ships a terminal variant; reconcile generates the shim. The
// terminal variant needs a ROM that echoes console ARGs (echo.rom echoes
// stdin) — args.rom is the arg-echo fixture
const cliRom = join(scratch, 'apps', 'hello', 'hello-cli.rom')
copyFileSync(join(platformDir, 'build/args.rom'), cliRom)
copyFileSync(join(platformDir, 'build/hello.rom'), join(scratch, 'apps', 'hello.rom'))
copyFileSync(join(platformDir, 'build/hello.rom'), join(scratch, 'apps', 'hello', 'hello.rom'))

// reconcile runs at host boot: a bounded launch contract with the fake HOME
writeFileSync(join(scratch, 'launch'), 'hello')
const env = { ...process.env, HOME: join(scratch, 'home') }
const boot = spawnSync(host, ['--renderer', 'dummy', '--restarts', '1', '--status', 'none',
	'--launcher', join(platformDir, 'build/launcher.rom'), '--apps', 'apps', '--shell'],
	{ encoding: 'utf8', cwd: scratch, env, timeout: 30000 })
check('reconcile boot exits cleanly', boot.status === 0)

const shimPath = join(scratch, 'home', '.local', 'bin', 'hello')
check('CLI shim generated', existsSync(shimPath))
if (existsSync(shimPath)) {
	const shim = readFileSync(shimPath, 'utf8')
	const romMatch = shim.match(/"([^"]*hello-cli\.rom)"/)
	check('shim ROM path is absolute (data-root anchored)',
		!!romMatch && romMatch[1].startsWith('/'))
	// run the shim from a foreign cwd; the ~/.volvelle/host override picks
	// the CLI binary; the ROM resolves through the absolute path
	const run = spawnSync(shimPath, ['alpha', 'beta'], {
		encoding: 'utf8', cwd: join(scratch, 'foreign-cwd'), env, timeout: 30000 })
	check('shim runs from a foreign cwd', run.status === 0)
	check('console args delivered to the ROM', (run.stdout || '').includes('ok 1 - args'))
}

// headless contract: a dual-mode ROM detects Screen/width == 0 in the CLI
// and takes its Console path
const dual = spawnSync(cli, [join(platformDir, 'build/dualmode.rom')], {
	encoding: 'utf8', timeout: 30000 })
check('headless detection (Screen width == 0) takes the Console path',
	dual.status === 0 && (dual.stdout || '').trim() === 'w0000')

rmSync(scratch, { recursive: true, force: true })

console.log(failures === 0 ? '\nall cli tests passed' : `\n${failures} test(s) failed`)
process.exit(failures === 0 ? 0 : 1)
