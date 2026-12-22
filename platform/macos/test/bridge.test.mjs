// SPDX-License-Identifier: EUPL-1.2
// Node test for the Cocoa bridge (docs/platform_macos.md stage 3):
//   1. bundle structure: Info.plist validity, UTI + volvelle:// scheme,
//      bundled system ROMs, ad-hoc signature
//   2. .snarf <-> NSPasteboard round-trips through the running host
//      (saves and restores the user's general pasteboard around each)
//   3. system appearance -> .theme mapping
//   4. end-to-end deep link through Launch Services: open the bundle,
//      then `open volvelle://hello/open?path=...` must land as a `key:
//      value` open request that the app consumes
// Tests 2-4 open a real (brief) window in this GUI session.
import { spawnSync, execSync } from 'node:child_process'
import zlib from 'node:zlib'
import { mkdirSync, rmSync, readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const platformDir = dirname(here)
const buildApp = join(platformDir, 'build/Volvelle.app')
const host = join(platformDir, 'build/bin/volvelle-host')

// URL routing is process-global: LaunchServices delivers volvelle:// to
// the registered default handler (the installed Volvelle.app — same
// bundle id), so a test driving its own build/Volvelle.app copy would
// watch the URL land in a foreign data root. The test therefore runs a
// private bundle copy with its own bundle id: its scheme claim is the
// only registered volvelle:// handler for the duration.
const testApp = join(platformDir, 'build/t/bridge-app/Volvelle.app')
rmSync(join(platformDir, 'build/t/bridge-app'), { recursive: true, force: true })
mkdirSync(join(platformDir, 'build/t/bridge-app'), { recursive: true })
execSync(`cp -R '${buildApp}' '${testApp}'`)
execSync(`plutil -replace CFBundleIdentifier -string org.volvelle.test-shell '${testApp}/Contents/Info.plist'`)
execSync(`codesign --force --deep --sign - '${testApp}' 2>/dev/null || true`)

// the bundle-structure checks target the test copy (same contents, own id)
const app = testApp

let failures = 0
function check(name, cond) {
	if (cond) console.log(`ok - ${name}`)
	else { failures++; console.log(`NOT OK - ${name}`) }
}

// 1. bundle structure
const plist = join(app, 'Contents/Info.plist')
check('bundle Info.plist exists', existsSync(plist))
const lint = spawnSync('plutil', ['-lint', plist], { encoding: 'utf8' })
check('bundle Info.plist is valid', lint.status === 0)
const bundleXml = readFileSync(plist, 'utf8')
check('bundle registers the volvelle:// scheme', bundleXml.includes('<string>volvelle</string>'))
check('bundle registers the rom UTI', bundleXml.includes('org.volvelle.uxn-rom'))
check('bundle ships the system ROMs', existsSync(join(app, 'Contents/Resources/roms/status.rom')) &&
	existsSync(join(app, 'Contents/Resources/roms/launcher.rom')))
const codesign = spawnSync('codesign', ['-dv', app], { encoding: 'utf8' })
check('bundle is signed (ad-hoc)', codesign.status === 0 && /Identifier=org\.volvelle\.test-shell/.test(codesign.stderr + codesign.stdout))
check('bundle carries the Apple-guideline icns', existsSync(join(app, 'Contents/Resources/Volvelle.icns')))
// the icon honors ~/.theme when present, else the HIG built-ins: run the
// generator with a temp theme and compare paper/ink colors in the BMPs
{
	const iconDir = join(platformDir, 'build/t/icon-test')
	rmSync(iconDir, { recursive: true, force: true })
	mkdirSync(iconDir, { recursive: true })
	writeFileSync(join(iconDir, 'theme'), Buffer.from([0xf0, 0xa4, 0xf0, 0xa4, 0xf0, 0xa4]))
	const g = spawnSync(join(platformDir, 'build/bin/icongen'),
		['--glyph', join(platformDir, 'build/volvelle.chr'), '--theme', join(iconDir, 'theme'), '--out-dir', join(iconDir, 'set')],
		{ encoding: 'utf8' })
	check('icongen generates the iconset', g.status === 0)
	check('iconset has all Apple sizes', [16, 32, 128, 256, 512].every(s =>
		existsSync(join(iconDir, `set/icon_${s}x${s}.png`)) && existsSync(join(iconDir, `set/icon_${s}x${s}@2x.png`))))
	// PNG reader: RGBA8, filter 0 (the spec chunk layout: [len][type][data])
	function pngPx(file, x, y) {
		const d = readFileSync(join(iconDir, 'set', file))
		let pos = 8, idat = Buffer.alloc(0), w = 0
		while (pos < d.length) {
			const len = d.readUInt32BE(pos), type = d.toString('ascii', pos + 4, pos + 8)
			if (type === 'IHDR') w = d.readUInt32BE(pos + 8)
			if (type === 'IDAT') idat = Buffer.concat([idat, d.subarray(pos + 8, pos + 8 + len)])
			pos += 12 + len
		}
		const raw = zlib.inflateSync(idat), stride = w * 4
		const y0 = y
		const row = raw.subarray(y0 * (stride + 1) + 1, y0 * (stride + 1) + 1 + stride)
		return ((row[x * 4 + 3] << 24) | (row[x * 4] << 16) | (row[x * 4 + 1] << 8) | row[x * 4 + 2]) >>> 0
	}
	// paper sampled inside the squircle but outside the glyph zone (the
	// glyph's center now carries its hub)
	check('icon paper is the theme color', pngPx('icon_512x512.png', 80, 256) === 0xffffffff)
	check('icon is transparent outside the squircle', pngPx('icon_512x512.png', 6, 6) === 0)
	check('squircle mid-edge inside', pngPx('icon_512x512.png', 60, 256) === 0xffffffff)
	let ink = 0
	for (let y = 140; y < 372; y++) for (let x = 140; x < 372; x++) if (pngPx('icon_512x512.png', x, y) === 0xff000000) ink++
	check('glyph ink present at HIG proportions', ink > 5000)
	rmSync(iconDir, { recursive: true, force: true })
}

// 2. snarf <-> pasteboard on the GENERAL pasteboard, with the user's
// clipboard saved to a temp file and restored afterwards (base64 decode
// is not portable on macOS, so the round trip goes through a file)
const scratch = join(platformDir, 'build/t/bridge')
rmSync(scratch, { recursive: true, force: true })
mkdirSync(scratch, { recursive: true })
const prevPbFile = join(platformDir, 'build/t/.pb-prev')
writeFileSync(prevPbFile, execSync('pbpaste', { encoding: 'utf8' }))
try {
	// push is gesture-gated (SPEC.md §8.4, SD27): a copy chord (granted
	// here via the test hook — a headless host cannot receive real Cmd
	// chords) lets the next .snarf write reach the pasteboard
	writeFileSync(join(scratch, '.pb'), '')
	spawnSync('pbcopy', [], { input: readFileSync(join(scratch, '.pb')) })
	const unpushed = spawnSync(host, ['--renderer', 'sdl', '--hidden', '--no-rns', '--restarts', '0', join(platformDir, 'build/snarf-write.rom')],
		{ encoding: 'utf8', cwd: scratch, timeout: 30000 })
	check('ungated snarf write host exits cleanly', unpushed.status === 0)
	check('.snarf write without a chord stays local', execSync('pbpaste', { encoding: 'utf8' }) === '')
	const push = spawnSync(host, ['--renderer', 'sdl', '--hidden', '--no-rns', '--restarts', '0', join(platformDir, 'build/snarf-write.rom')],
		{ encoding: 'utf8', cwd: scratch, timeout: 30000, env: { ...process.env, VOLVELLE_TEST_CLIPBOARD: 'copy' } })
	check('snarf push host exits cleanly', push.status === 0)
	check('.snarf bridged to the pasteboard after the copy chord', execSync('pbpaste', { encoding: 'utf8' }) === 'pb push test\n')

	// pull-on-paste (SD35): the host serves clipboard content only for a
	// session opened after a paste chord, and never materializes it
	writeFileSync(join(scratch, '.pb'), 'pb pull test')
	spawnSync('pbcopy', [], { input: readFileSync(join(scratch, '.pb')) })
	const pull = spawnSync(host, ['--renderer', 'sdl', '--hidden', '--no-rns', '--restarts', '0', join(platformDir, 'build/snarf-read.rom')],
		{ encoding: 'utf8', cwd: scratch, timeout: 30000, env: { ...process.env, VOLVELLE_TEST_CLIPBOARD: 'paste' } })
	check('snarf pull host exits cleanly', pull.status === 0)
	check('pasteboard served into the ROM read session', existsSync(join(scratch, 'snarf-echo.txt')) &&
		readFileSync(join(scratch, 'snarf-echo.txt'), 'utf8') === 'pb pull test')
	// without the chord the ROM reads its own (empty) .snarf
	rmSync(join(scratch, 'snarf-echo.txt'), { force: true })
	rmSync(join(scratch, '.snarf'), { force: true })
	const unpulled = spawnSync(host, ['--renderer', 'sdl', '--hidden', '--no-rns', '--restarts', '0', join(platformDir, 'build/snarf-read.rom')],
		{ encoding: 'utf8', cwd: scratch, timeout: 30000 })
	check('ungated snarf read host exits cleanly', unpulled.status === 0)
	check('no paste chord: no clipboard served', !existsSync(join(scratch, 'snarf-echo.txt')) ||
		readFileSync(join(scratch, 'snarf-echo.txt'), 'utf8') === '')
} finally {
	spawnSync('pbcopy', [], { input: readFileSync(prevPbFile) })
	rmSync(prevPbFile, { force: true })
}

// 3. appearance -> .theme (a HOME override without a user .theme, so the
// HIG fallback is what the host writes)
{
	rmSync(scratch, { recursive: true, force: true })
	mkdirSync(scratch, { recursive: true })
	const rom = join(platformDir, 'build/rebooter.rom')
	const r = spawnSync(host, ['--renderer', 'sdl', '--hidden', '--no-rns', '--restarts', '0', '--status', 'none', rom],
		{ encoding: 'utf8', cwd: scratch, timeout: 30000, env: { ...process.env, HOME: scratch } })
	check('appearance host exits cleanly', r.status === 0)
	let style = ''
	try { style = execSync('defaults read -g AppleInterfaceStyle', { encoding: 'utf8' }).trim() } catch { /* day */ }
	const expect = style === 'Dark' ? '0f5c0f5c0f5c' : 'f0a4f0a4f0a4'
	const theme = readFileSync(join(scratch, '.theme')).toString('hex')
	check(`.theme matches system appearance (${style || 'day'})`, theme === expect)
}

// 4. deep link through Launch Services
{
	const root = join(platformDir, 'build/t/bridge-data-root')
	rmSync(root, { recursive: true, force: true })
	mkdirSync(join(root, 'apps'), { recursive: true })
	copyFileSync(join(platformDir, 'build/hello.rom'), join(root, 'apps/hello.rom'))
	// URL routing is process-global: Launch Services delivers a volvelle://
	// open to WHICHEVER running instance it picks, so the test must be the
	// only Volvelle on the machine or the URL lands in a foreign data root
	spawnSync('pkill', ['-x', 'Volvelle'], { encoding: 'utf8' })
	Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500)
	// launch the bundle: stays hidden and in the background (accessory
	// activation policy + open -g, so no window ever comes forward in the
	// GUI session)
	// capture the host's stderr so the deep-link check can distinguish "the
	// GetURL event never reached the host" (LS routing) from "the event
	// arrived but the open request never published" (host-side drain)
	const hostErr = join(root, 'host.err')
	const launch = spawnSync('open', ['-g', '-n', '-a', testApp, '--stdout', join(root, 'host.out'),
		'--stderr', hostErr, '--args',
		'--renderer', 'sdl', '--hidden', '--no-rns', '--shell', '--root', root], { encoding: 'utf8' })
	check('bundle launched via open', launch.status === 0)
	// wait for the host process to be up
	let up = false
	for (let i = 0; i < 40 && !up; i++) {
		const ps = spawnSync('pgrep', ['-f', 'bridge-data-root'], { encoding: 'utf8' })
		up = ps.status === 0
		if (!up) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250)
	}
	check('bundle host process running', up)
	if (up) {
		// the scheme claim (LSSetDefaultHandlerForURLScheme) registers during
		// this launch itself; give the Launch Services database a moment to
		// propagate before routing a URL
		Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 4500)
		// deep link: percent-encoded value lands as a key: value open request.
		// Driven as a direct Apple event (kAEGetURL) to the test bundle —
		// `open volvelle://...` routes through the LaunchServices default
		// handler, whose resolution races with the user's own registrations
		let logged = false, launched = false
		for (let attempt = 0; attempt < 4; attempt++) {
			spawnSync('osascript', ['-e',
				'tell application id "org.volvelle.test-shell" to open location "volvelle://hello/open?path=notes%2Ftodo.md"'], { encoding: 'utf8' })
			for (let i = 0; i < 60 && !(logged && launched); i++) {
				try {
					logged ||= existsSync(join(root, 'apps/hello/open.log')) && readFileSync(join(root, 'apps/hello/open.log'), 'utf8') === 'path: notes/todo.md\n'
					launched ||= existsSync(join(root, 'apps/hello/launched.txt'))
				} catch { /* not yet */ }
				if (!(logged && launched)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250)
			}
			if (logged && launched) break
		}
		check('deep link translated into the open request', logged)
		check('deep link target booted (app ran, marker in its root)', launched)
		if (!(logged && launched)) {
			// diagnostics: the captured stderr distinguishes "the GetURL event
			// never reached the host" (LS routing) from "the event arrived but
			// the open request never published" (host-side drain)
			const hostErrText = existsSync(hostErr) ? readFileSync(hostErr, 'utf8') : ''
			console.log(`deep-link diagnostics: GetURL event seen: ${hostErrText.includes('[url] GetURL event received')}`)
		}
		check('ctx published for the app', readFileSync(join(root, 'status.txt'), 'utf8') === 'ctx:hello\n')
		// .rom document open through Launch Services
		rmSync(join(root, 'apps/hello/launched.txt'), { force: true })
		spawnSync('open', ['-a', testApp, join(root, 'apps/hello.rom')], { encoding: 'utf8' })
		let docOpen = false
		for (let i = 0; i < 40 && !docOpen; i++) {
			docOpen = existsSync(join(root, 'apps/hello/launched.txt'))
			if (!docOpen) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250)
		}
		check('.rom document open launches the ROM', docOpen)
	}

	// Install to Volvelle: an external ROM opened through Launch Services
	// is copied into the app tree (--install-auto skips the NSAlert) and
	// the launcher index regenerates
	{
		const extDir = join(root, 'ext')
		mkdirSync(extDir, { recursive: true })
		copyFileSync(join(platformDir, 'build/hello.rom'), join(extDir, 'world.rom'))
		rmSync(join(root, 'apps/hello/launched.txt'), { force: true })
		rmSync(join(root, 'status.txt'), { force: true }) /* fresh readiness signal */
		rmSync(join(root, 'volvelle-debug.log'), { force: true })
		const relaunch = spawnSync('open', ['-n', '-a', testApp, '--args',
			'--renderer', 'sdl', '--hidden', '--install-auto', '--debug', '--shell', '--root', root], { encoding: 'utf8' })
		check('bundle relaunched for install test', relaunch.status === 0)
		let ready = false
		for (let i = 0; i < 40 && !ready; i++) {
			ready = existsSync(join(root, 'status.txt')) /* host boot writes it */
			if (!ready) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250)
		}
		check('bundle host running for install test', ready)
		if (ready) {
			let installed = false, worldRan = false
			/* deliver the document AT launch: open -n with the file as an
			   argument means the fresh instance handles it from its very first
			   loop iteration — no reuse race with the running shell */
			spawnSync('pkill', ['-f', 'bridge-data-root'])
			Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 800)
			/* the doc goes BEFORE --args so Launch Services delivers it as an
			   Apple event at launch (the double-click path), while --args
			   still carries the host configuration */
			spawnSync('open', ['-n', '-a', testApp, join(extDir, 'world.rom'), '--args',
				'--renderer', 'sdl', '--hidden', '--install-auto', '--debug', '--shell',
				'--root', root], { encoding: 'utf8' })
			for (let j = 0; j < 60 && !(installed && worldRan); j++) {
				installed ||= existsSync(join(root, 'apps/world/world.rom'))
				worldRan ||= existsSync(join(root, 'apps/world/launched.txt'))
				if (!(installed && worldRan)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250)
			}
			check('external ROM installed into the app tree', installed)
			check('installed ROM index regenerated and launched', worldRan)
		}
	}
	// cleanup: kill any instance the test launched (retry — pkill can race
	// a just-spawned child)
	for (let i = 0; i < 5; i++) {
		spawnSync('pkill', ['-f', 'bridge-data-root'])
		Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400)
		const ps = spawnSync('pgrep', ['-f', 'bridge-data-root'], { encoding: 'utf8' })
		if (ps.status !== 0) break
	}
}

rmSync(scratch, { recursive: true, force: true })

console.log(failures === 0 ? '\nall bridge tests passed' : `\n${failures} test(s) failed`)
process.exit(failures === 0 ? 0 : 1)
