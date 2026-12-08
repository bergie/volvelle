// SPDX-License-Identifier: EUPL-1.2
// Node test for volvelle-host (macOS platform stage 2): restart-on-halt
// through both renderer paths, halt-on-boot exit, usage error, and the
// frame-callback wiring the renderer vtable depends on.

import { spawnSync, spawn } from 'node:child_process'
import { mkdirSync, rmSync, readFileSync, writeFileSync, existsSync, copyFileSync, openSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const platformDir = dirname(here)
const host = join(platformDir, 'build/bin/volvelle-host')
const rebooter = join(platformDir, 'build/rebooter.rom')

let failures = 0
function check(name, cond) {
	if (cond) console.log(`ok - ${name}`)
	else { failures++; console.log(`NOT OK - ${name}`) }
}

const scratch = join(platformDir, 'build/t/host-test')
rmSync(scratch, { recursive: true, force: true })
mkdirSync(scratch, { recursive: true })

function runHost(args, opts = {}) {
	return spawnSync(host, args, { encoding: 'utf8', cwd: scratch, ...opts })
}

// restart-on-halt: --restarts N reboots the ROM N times, so N+1 boots;
// each run gets a clean scratch so file contents are exact
function cleanScratch() {
	rmSync(join(scratch, 'restarts.txt'), { force: true })
}

cleanScratch()
const dummy = runHost(['--renderer', 'dummy', '--restarts', '2', rebooter])
check('dummy renderer exits cleanly', dummy.status === 0)
check('dummy renderer rebooted the ROM twice (3 boots)', readFileSync(join(scratch, 'restarts.txt'), 'utf8') === 'rrr')

cleanScratch()
const sdl = runHost(['--renderer', 'sdl', '--restarts', '1', rebooter], {
	env: { ...process.env, SDL_VIDEODRIVER: 'dummy' }
})
check('sdl renderer (dummy video driver) exits cleanly', sdl.status === 0)
check('sdl renderer rebooted the ROM once (2 boots)', readFileSync(join(scratch, 'restarts.txt'), 'utf8') === 'rr')

// halt-on-boot: a ROM that halts at |0100 never shows a window and the
// process exits with the halt code (upstream semantics)
writeFileSync(join(scratch, 'boot-halt.tal'), `|00 @System &vector $2 &expansion $2 &wst $1 &rst $1 &meta $2 &r $2 &g $2 &b $2 &debug $1 &state $1
|0100 #81 .System/state DEO BRK
`)
const asm = spawnSync(join(platformDir, 'build/bin/uxnasm'),
	[join(scratch, 'boot-halt.tal'), join(scratch, 'boot-halt.rom')], { encoding: 'utf8' })
if (asm.status !== 0) throw new Error(`uxnasm failed: ${asm.stderr}${asm.stdout}`)
const bootHalt = runHost(['--renderer', 'dummy', join(scratch, 'boot-halt.rom')])
check('halt-on-boot exits with the halt code, no restart loop', bootHalt.status === 1)

check('host usage error exits 2', (() => {
	const r = runHost([])
	return r.status === 2 && /usage/.test(r.stderr)
})())
check('host rejects unknown renderer', (() => {
	const r = runHost(['--renderer', 'nope', rebooter])
	return r.status === 2 && /unknown renderer/.test(r.stderr)
})())

// dual-VM compositing: the marker ROM draws red pixels at the top-left and
// bottom-right of its viewport; with the status strip resident above, the
// composite must show them at y=16 and y=239 with white status paper above
// (a HOME override with a known day .theme keeps the palette deterministic
// regardless of the system appearance)
const statusRom = join(platformDir, 'build/status.rom')
const markerRom = join(platformDir, 'build/marker.rom')
const markerDir = join(platformDir, 'build/t/marker-test')
rmSync(markerDir, { recursive: true, force: true })
mkdirSync(markerDir, { recursive: true })
writeFileSync(join(markerDir, '.theme'), Buffer.from([0xf0, 0xa4, 0xf0, 0xa4, 0xf0, 0xa4]))
rmSync(join(markerDir, 'comp.rgba'), { force: true })
const marker = spawnSync(host, ['--renderer', 'dummy', '--restarts', '1',
	'--status', statusRom, '--dump', 'comp.rgba', markerRom],
	{ encoding: 'utf8', cwd: markerDir, env: { ...process.env, HOME: markerDir } })
check('marker host exits cleanly', marker.status === 0)
try {
	const raw = readFileSync(join(markerDir, 'comp.rgba'))
	const frame = raw.subarray(raw.length - 320 * 240 * 4)
	function px(x, y) { return frame.readUInt32LE((y * 320 + x) * 4) }
	check('composite: status paper white above the strip line', px(100, 1) === 0xffffffff && px(100, 14) === 0xffffffff)
	// the clock glyphs sit at rows 4-11 (em 12 in the 16px cell); the live
	// time varies, so assert the zone has ink rather than a fixed pixel
	let clockInk = 0
	for (let y = 4; y < 12; y++) for (let x = 0; x < 40; x++) if (px(x, y) !== 0xffffffff) clockInk++
	check('composite: status clock ink in the em band', clockInk > 20)
	check('composite: app marker red at (0,16)', px(0, 16) === 0xffff0000)
	check('composite: app marker red at (319,239)', px(319, 239) === 0xffff0000)
	check('composite: app paper white at (100,17)', px(100, 17) === 0xffffffff)
} catch (e) {
	check(`composite dump readable (${e.message})`, false)
}

// full-shell mode: launcher in VM#2, app swap via the launch contract.
// The test pre-writes `launch` (the launcher itself needs keyboard input,
// which dummy mode has no path for) and asserts the full cycle:
// index written, swap executed, app ran and halted, return to launcher.
const shellDir = join(platformDir, 'build/t/shell-test')
rmSync(shellDir, { recursive: true, force: true })
mkdirSync(join(shellDir, 'apps'), { recursive: true })
writeFileSync(join(shellDir, 'apps/hello.rom'), readFileSync(join(platformDir, 'build/hello.rom')))
writeFileSync(join(shellDir, 'launch'), 'hello')
const shell = spawnSync(host, ['--renderer', 'dummy', '--restarts', '1',
	'--status', statusRom, '--launcher', join(platformDir, 'build/launcher.rom'),
	'--apps', 'apps', '--shell'], { encoding: 'utf8', cwd: shellDir })
check('shell host exits cleanly', shell.status === 0)
check('shell wrote the launcher index', /hello/.test(readFileSync(join(shellDir, 'apps.txt'), 'utf8')))
check('shell consumed the launch contract', !existsSync(join(shellDir, 'launch')))
check('shell launched the app (marker in its working root)', readFileSync(join(shellDir, 'apps/hello/launched.txt'), 'utf8') === 'hello!\n')
check('shell published the app ctx', readFileSync(join(shellDir, 'status.txt'), 'utf8') === 'ctx:hello\n')

// window frame persistence (app.md 7.4): a quit writes state/<ctx>.json;
// a relaunch restores the frame (surfaced via VOLVELLE_DEBUG)
rmSync(scratch, { recursive: true, force: true })
mkdirSync(scratch, { recursive: true })
const frameRom = join(platformDir, 'build/rebooter.rom')
const run1 = spawnSync(host, ['--renderer', 'sdl', '--hidden', '--restarts', '0', '--status', 'none', frameRom],
	{ encoding: 'utf8', cwd: scratch, timeout: 30000 })
check('frame host exits cleanly', run1.status === 0)
const stateFile = join(scratch, 'state', 'rebooter.json')
check('window frame persisted on quit', existsSync(stateFile))
if (existsSync(stateFile)) {
	const saved = JSON.parse(readFileSync(stateFile, 'utf8'))
	check('frame state is well-formed', Number.isInteger(saved.x) && Number.isInteger(saved.y) && saved.w > 0 && saved.h > 0)
	const run2 = spawnSync(host, ['--renderer', 'sdl', '--hidden', '--restarts', '0', '--status', 'none', frameRom],
		{ encoding: 'utf8', cwd: scratch, timeout: 30000, env: { ...process.env, VOLVELLE_DEBUG: '1' } })
	const m = /\[frame\] (-?\d+) (-?\d+) (\d+) (\d+)/.exec(run2.stderr || '')
	check('frame restored on relaunch', !!m && +m[3] === saved.w && +m[4] === saved.h)
}

// trampolines: Spotlight/Dock bundles + CLI shims, reconciled idempotently
// against the app tree (docs/platform_macos.md). HOME is redirected so the
// bundles land in the scratch dir.
{
	const trampDir = join(platformDir, 'build/t/trampoline-test')
	rmSync(trampDir, { recursive: true, force: true })
	mkdirSync(join(trampDir, 'apps'), { recursive: true })
	copyFileSync(join(platformDir, 'build/hello.rom'), join(trampDir, 'apps/hello.rom'))
	// a dual-artifact app gains a CLI shim (both artifacts required)
	mkdirSync(join(trampDir, 'apps/edit'), { recursive: true })
	copyFileSync(join(platformDir, 'build/echo.rom'), join(trampDir, 'apps/edit/edit.rom'))
	copyFileSync(join(platformDir, 'build/echo.rom'), join(trampDir, 'apps/edit/edit-cli.rom'))
	const trampHome = { ...process.env, HOME: trampDir }
	// the reconcile runs at boot; a pre-planted launch contract bounds the
	// run to one launcher->app->launcher cycle (--restarts 1)
	function reconcile(appId) {
		writeFileSync(join(trampDir, 'launch'), appId)
		return spawnSync(host, ['--renderer', 'dummy', '--restarts', '1', '--status', 'none',
			'--launcher', join(platformDir, 'build/launcher.rom'), '--apps', 'apps', '--shell'],
			{ encoding: 'utf8', cwd: trampDir, env: trampHome, timeout: 30000 })
	}
	check('reconcile run exits cleanly', reconcile('hello').status === 0)
	const bundleDir = join(trampDir, 'Applications/Volvelle')
	const plistPath = join(bundleDir, 'Hello.app/Contents/Info.plist')
	check('trampoline bundle created', existsSync(plistPath))
	if (existsSync(plistPath)) {
		check('trampoline Info.plist is valid', spawnSync('plutil', ['-lint', plistPath], { encoding: 'utf8' }).status === 0)
		check('trampoline carries the app icns', existsSync(join(bundleDir, 'Hello.app/Contents/Resources/app.icns')))
		const stub = readFileSync(join(bundleDir, 'Hello.app/Contents/MacOS/hello'), 'utf8')
		check('trampoline stub routes through the shell', stub.includes('open -n -b org.volvelle.Shell') && stub.includes('--app'))
		check('trampoline registry written', existsSync(join(trampDir, 'state/trampolines')))
	}
	check('CLI shim generated for the terminal variant', existsSync(join(trampDir, '.local/bin/edit')) &&
		readFileSync(join(trampDir, '.local/bin/edit'), 'utf8').includes('edit-cli.rom'))
	// idempotent: a second run must not regenerate (registry stamp matches)
	const before = readFileSync(join(trampDir, 'state/trampolines'), 'utf8')
	check('second reconcile exits cleanly', reconcile('hello').status === 0)
	const after = readFileSync(join(trampDir, 'state/trampolines'), 'utf8')
	console.log('before:', JSON.stringify(before))
	console.log('after: ', JSON.stringify(after))
	const newEntries = after.split('\n').filter(l => l && !before.split('\n').includes(l))
	check('second reconcile is idempotent (no new entries)', newEntries.length === 0)
	check('second reconcile is idempotent (no new entries)', newEntries.length === 0)
	// orphan removal: the app disappears, the bundle follows
	rmSync(join(trampDir, 'apps/hello.rom'))
	check('reconcile after app removal exits cleanly', reconcile('edit').status === 0)
	check('orphaned trampoline removed', !existsSync(join(bundleDir, 'Hello.app')))
	rmSync(trampDir, { recursive: true, force: true })
}

// transport election (platform_macos.md §19): with two instances on one
// data root, the first owns the Reticulum transport (flock on
// state/rns/transport.lock) and the second runs standalone instead of
// silently splitting UDP packets with it
{
	const electDir = join(scratch, 'elect')
	mkdirSync(join(electDir, 'apps'), { recursive: true })
	copyFileSync(join(platformDir, 'build/launcher.rom'), join(electDir, 'apps/launcher.rom'))
	// the election test pins the flock path: the attach-preference probe
	// (a live shared instance on the machine) must not capture the instances
	const electionEnv = { ...process.env, VOLVELLE_NO_SHARED_INSTANCE: '1' }
	const owner = spawn(host, ['--renderer', 'dummy', '--status', 'none', '--rns-port', '42660',
		'--restarts', '-1', '--hidden', '--shell', '--launcher', join(platformDir, 'build/launcher.rom')],
		{ encoding: 'utf8', cwd: electDir, env: electionEnv })
	// wait until the owner holds the lock file
	const lockPath = join(electDir, 'state/rns/transport.lock')
	for (let i = 0; i < 50 && !existsSync(lockPath); i++) {
		Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
	}
	check('transport lock created by the owner', existsSync(lockPath))
	// a pre-planted launch contract bounds the second run to one
	// launcher->app->launcher cycle (--restarts 1), as in the reconcile test
	writeFileSync(join(electDir, 'launch'), 'launcher')
	const second = spawnSync(host, ['--renderer', 'dummy', '--status', 'none', '--rns-port', '42660',
		'--restarts', '1', '--hidden', '--shell', '--launcher', join(platformDir, 'build/launcher.rom')],
		{ encoding: 'utf8', cwd: electDir, timeout: 30000, env: electionEnv })
	check('second instance reports the transport is owned',
		(second.stderr || '').includes('transport owned by another instance'))
	check('second instance degrades to standalone',
		!(second.stderr || '').includes('Binding UDP socket'))
	owner.kill()
}

// attach preference (platform_macos.md §19): with no shared instance on
// the elected port, the first instance wins the flock and SERVES the
// shared-instance socket; a second instance attaches to it instead of
// starting a competing transport
{
	const serveDir = join(scratch, 'serve')
	mkdirSync(join(serveDir, 'apps'), { recursive: true })
	copyFileSync(join(platformDir, 'build/launcher.rom'), join(serveDir, 'apps/launcher.rom'))
	const serveEnv = { ...process.env, VOLVELLE_SHARED_INSTANCE_PORT: '37431' }
	const server = spawn(host, ['--renderer', 'dummy', '--status', 'none', '--rns-port', '42661',
		'--restarts', '-1', '--hidden', '--shell', '--launcher', join(platformDir, 'build/launcher.rom')],
		{ cwd: serveDir, env: serveEnv, stdio: ['ignore', 'ignore', openSync(join(serveDir, 'server.err'), 'a')] })
	for (let i = 0; i < 50; i++) {
		Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
	}
	mkdirSync(join(serveDir, 'joiner'), { recursive: true })
	const joiner = spawnSync(host, ['--renderer', 'dummy', '--status', 'none', '--rns-port', '42662',
		'--restarts', '1', '--hidden', '--shell', '--launcher', join(platformDir, 'build/launcher.rom')],
		{ encoding: 'utf8', cwd: join(serveDir, 'joiner'), timeout: 30000, env: serveEnv })
	check('first instance serves the shared-instance socket',
		existsSync(join(serveDir, 'server.err')) &&
		readFileSync(join(serveDir, 'server.err'), 'utf8').includes('serving shared instance on 127.0.0.1:37431'))
	check('second instance attaches to the first instance',
		(joiner.stderr || '').includes('attached to a running shared instance'))
	server.kill()
}

rmSync(scratch, { recursive: true, force: true })

// ---- sys/ policy gating (launcher.md §12): system ROMs see the full
// shared tree; app ROMs see a per-ROM view of granted entries only, and
// writes through the view's control-file symlinks land in the shared tree
{
	const gateDir = join(scratch, 'gated')
	mkdirSync(join(gateDir, 'apps', 'notes'), { recursive: true })
	mkdirSync(join(gateDir, 'apps', 'hello'), { recursive: true })
	copyFileSync(join(platformDir, 'build/launcher.rom'), join(gateDir, 'launcher.rom'))
	copyFileSync(join(platformDir, 'build/args.rom'), join(gateDir, 'apps', 'notes', 'notes.rom'))
	copyFileSync(join(platformDir, 'build/hello.rom'), join(gateDir, 'apps', 'hello', 'hello.rom'))
	writeFileSync(join(gateDir, 'launch'), 'notes')
	const genv = { ...process.env, HOME: gateDir }
	// session-scoped observation: the context views are removed at ROM
	// teardown (CE10), so the checks run while the host is alive
	await new Promise((resolve) => {
		const p = spawn(host, ['--renderer', 'dummy', '--restarts', '-1', '--status', 'none',
			'--launcher', 'launcher.rom', '--apps', 'apps', '--shell'],
			{ cwd: gateDir, env: genv, stdio: ['ignore', 'ignore', 'ignore'] })
		setTimeout(() => {
			// the launcher (system ROM) keeps the full shared tree
			check('launcher retains the full shared tree',
				existsSync(join(gateDir, 'sys', 'clock')) && existsSync(join(gateDir, 'sys', 'rns')))
			// the app view: granted control files + ui, everything else absent
			check('app view grants the control channels',
				existsSync(join(gateDir, 'apps', 'notes', 'sys', 'plumb')) &&
				existsSync(join(gateDir, 'apps', 'notes', 'sys', 'buzz')) &&
				existsSync(join(gateDir, 'apps', 'notes', 'sys', 'ui')))
			check('app view withholds system state',
				!existsSync(join(gateDir, 'apps', 'notes', 'sys', 'clock')) &&
				!existsSync(join(gateDir, 'apps', 'notes', 'sys', 'factotum')) &&
				!existsSync(join(gateDir, 'apps', 'notes', 'sys', 'rns')))
			// first-party app: capability-gated context views in its own tree
			check('first-party app mounts context views per grants',
				existsSync(join(gateDir, 'apps', 'notes', 'sys', 'context', 'focus')))
			// an unsigned app mounts nothing
			check('unsigned app mounts no context views',
				!existsSync(join(gateDir, 'apps', 'hello', 'sys', 'context', 'focus')))
			// a write through the view lands in the shared tree (host-consumed)
			writeFileSync(join(gateDir, 'apps', 'notes', 'sys', 'plumb'), 'to: notes\n')
			check('control writes through the view reach the shared tree',
				readFileSync(join(gateDir, 'sys', 'plumb'), 'utf8').includes('to: notes'))
			p.kill('SIGKILL')
			resolve()
		}, 8000)
	})
}

// ---- sys/ctl home + sys/roms (launcher.md §2.7, §12) ----
{
	const homeDir = join(scratch, 'homeverb')
	mkdirSync(join(homeDir, 'apps'), { recursive: true })
	copyFileSync(join(platformDir, 'build/launcher.rom'), join(homeDir, 'launcher.rom'))
	copyFileSync(join(platformDir, 'build/hello.rom'), join(homeDir, 'apps', 'hello.rom'))
	const henv = { ...process.env, HOME: homeDir }
	const p = spawn(host, ['--renderer', 'dummy', '--restarts', '-1', '--status', 'none',
		'--launcher', 'launcher.rom', '--apps', 'apps', '--shell'],
		{ cwd: homeDir, env: henv, stdio: ['ignore', 'ignore', 'ignore'] })
	await new Promise((resolve) => {
		setTimeout(() => {
			check('sys/roms materializes the chrome ROMs',
				existsSync(join(homeDir, 'sys', 'roms', 'launcher.rom')))
			writeFileSync(join(homeDir, 'sys', 'ctl'), 'home\n')
			setTimeout(() => {
				check('sys/ctl home is consumed', !existsSync(join(homeDir, 'sys', 'ctl')))
				check('sys/ui/font-scale materializes the default step',
					readFileSync(join(homeDir, 'sys', 'ui', 'font-scale'), 'utf8').includes('scale: 1'))
				p.kill('SIGKILL')
				resolve()
			}, 1500)
		}, 2000)
	})
}

rmSync(scratch, { recursive: true, force: true })

console.log(failures === 0 ? '\nall host tests passed' : `\n${failures} test(s) failed`)
process.exit(failures === 0 ? 0 : 1)
