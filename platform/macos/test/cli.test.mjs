// SPDX-License-Identifier: EUPL-1.2
// Node test for volvelle-cli (docs/platform_macos.md §160): the generated
// per-app CLI shim resolves its ROM against the data root (absolute path,
// runs from any cwd), honors the ~/.volvelle/host override, and keeps the
// headless Screen contract (width == 0) plus console argument delivery.
import { spawnSync, spawn } from 'node:child_process'
import { mkdirSync, rmSync, readFileSync, writeFileSync, existsSync, copyFileSync, chmodSync, symlinkSync } from 'node:fs'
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

// ---- SIGWINCH resize chord (platform_macos.md §CLI) ----
// The CLI delivers terminal dimensions as the Console type-0x5 event
// (cols on 0x13, rows on 0x14); a non-tty run falls back to COLUMNS/LINES
await new Promise((resolve) => {
	const resizeRom = join(platformDir, 'build/resize.rom')
	const p = spawn(cli, [resizeRom], {
		env: { ...process.env, COLUMNS: '64', LINES: '24' }, stdio: ['pipe', 'pipe', 'pipe'] })
	let out = ''
	p.stdout.on('data', (d) => { out += d })
	setTimeout(() => { p.kill('SIGWINCH') }, 300)
	setTimeout(() => {
		p.kill('SIGKILL')
		check('SIGWINCH delivers the resize event (cols/rows via Console)',
			out.includes('C40R18'))
		resolve()
	}, 900)
})

// ---- the volvelle multi-call entry point (ls / install / open) ----
{
	const mroot = join(scratch, 'mroot')
	mkdirSync(mroot, { recursive: true })
	const volvelleBin = join(scratch, 'volvelle')
	symlinkSync(cli, volvelleBin)
	const envM = { ...process.env, VOLVELLE_DATA_ROOT: mroot, HOME: join(scratch, 'home') }
	const inst = spawnSync(volvelleBin, ['install', join(platformDir, 'build/hello.rom')],
		{ encoding: 'utf8', env: envM, timeout: 30000 })
	check('volvelle install copies the ROM into the data root',
		inst.status === 0 && existsSync(join(mroot, 'apps', 'hello', 'hello.rom')))
	const ls = spawnSync(volvelleBin, ['ls'], { encoding: 'utf8', env: envM, timeout: 30000 })
	check('volvelle ls lists the installed app', (ls.stdout || '').includes('hello'))
	const open = spawnSync(volvelleBin, ['open', 'volvelle://hello'],
		{ encoding: 'utf8', env: envM, timeout: 30000 })
	const ctl = existsSync(join(mroot, 'sys', 'ctl')) ? readFileSync(join(mroot, 'sys', 'ctl'), 'utf8') : ''
	check('volvelle open dispatches through sys/ctl exec',
		open.status === 0 && ctl.includes('exec sys/app/hello/hello.rom'))

	// a CLI-capable install regenerates the shim immediately (no GUI boot)
	mkdirSync(join(mroot, 'apps', 'notes'), { recursive: true })
	copyFileSync(join(platformDir, 'build/args.rom'), join(mroot, 'apps', 'notes', 'notes-cli.rom'))
	copyFileSync(join(platformDir, 'build/hello.rom'), join(mroot, 'apps', 'notes', 'notes.rom'))
	const rinst = spawnSync(volvelleBin, ['reconcile'], { encoding: 'utf8', env: envM, timeout: 30000 })
	check('volvelle reconcile regenerates shims headlessly', rinst.status === 0)
	const cliShim = join(scratch, 'home', '.local', 'bin', 'notes')
	check('install-time reconcile wrote the CLI shim', existsSync(cliShim))

	// uninstall removes the app, its trampoline and its shim
	const rm = spawnSync(volvelleBin, ['uninstall', 'notes'], { encoding: 'utf8', env: envM, timeout: 30000 })
	check('volvelle uninstall removes the app', rm.status === 0 &&
		!existsSync(join(mroot, 'apps', 'notes')))
	check('uninstall removed the orphan CLI shim', !existsSync(cliShim))
}

// ---- shim cleanup on uninstall (orphan sweep removes dead shims) ----
rmSync(join(scratch, 'apps', 'hello'), { recursive: true, force: true })
rmSync(join(scratch, 'apps', 'hello.rom'), { force: true })
rmSync(join(scratch, 'launch'), { force: true })
// shell mode with --app boots straight into a halting ROM, so the run
// exits within the restarts budget while still reconciling
const sweep = spawnSync(host, ['--renderer', 'dummy', '--restarts', '1', '--status', 'none',
	'--app', join(platformDir, 'build/args.rom'),
	'--launcher', join(platformDir, 'build/launcher.rom'), '--apps', 'apps', '--shell'],
	{ encoding: 'utf8', cwd: scratch, env, timeout: 30000 })
check('reconcile after uninstall exits cleanly', sweep.status === 0)
check('orphan CLI shim removed on uninstall', !existsSync(shimPath))

rmSync(scratch, { recursive: true, force: true })

console.log(failures === 0 ? '\nall cli tests passed' : `\n${failures} test(s) failed`)
process.exit(failures === 0 ? 0 : 1)
