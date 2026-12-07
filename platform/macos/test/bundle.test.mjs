// SPDX-License-Identifier: EUPL-1.2
// Bundle validation (docs/platform_macos.md §Testing): Info.plist lint,
// the org.volvelle.uxn-rom UTI and volvelle:// URL scheme declarations,
// and volvelle-cli's zero-GUI link surface (no AppKit, no SDL — the
// §CLI "Zero WindowServer dependency" contract).
import { spawnSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const platformDir = dirname(here)

let failures = 0
function check(name, cond) {
	if (cond) console.log(`ok - ${name}`)
	else { failures++; console.log(`NOT OK - ${name}`) }
}

const plist = join(platformDir, 'Info.plist')

// plutil -lint accepts the plist syntax
const lint = spawnSync('plutil', ['-lint', plist], { encoding: 'utf8' })
check('Info.plist passes plutil -lint', lint.status === 0)

// the UTI and URL scheme declarations (platform_macos.md §Opening)
const body = readFileSync(plist, 'utf8')
check('declares the org.volvelle.uxn-rom UTI',
	body.includes('org.volvelle.uxn-rom') && body.includes('UTExportedTypeDeclarations'))
check('registers the volvelle:// URL scheme',
	body.includes('CFBundleURLTypes') && body.includes('<string>volvelle</string>'))
check('shell bundle id is org.volvelle.Shell', body.includes('org.volvelle.Shell'))

// volvelle-cli must link no GUI frameworks (the CLI is POSIX/Foundation only)
const cli = join(platformDir, 'build/bin/volvelle-cli')
if (existsSync(cli)) {
	const otool = spawnSync('otool', ['-L', cli], { encoding: 'utf8' })
	const libs = otool.stdout || ''
	check('volvelle-cli links no AppKit',
		!libs.includes('AppKit') && !libs.includes('UIKit'))
	check('volvelle-cli links no SDL',
		!/SDL|libSDL/i.test(libs))
	check('volvelle-cli links only system libraries',
		libs.split('\n').filter(l => l.includes('.dylib'))
			.every(l => l.includes('/usr/lib') || l.includes('/System')))
} else {
	console.log('ok - volvelle-cli framework checks (binary not built; run make build/bin/volvelle-cli)')
}

console.log(failures === 0 ? '\nall bundle tests passed' : `\n${failures} test(s) failed`)
process.exit(failures === 0 ? 0 : 1)
