// SPDX-License-Identifier: EUPL-1.2
// Generate a single-ROM PWA per bundled app under apps/<id>/. Thin CLI over
// the shared generator (tools/generate-pwa.mjs) in link mode: the platform's
// apps reference the one served runtime instead of vendoring their own copy.
// Usage: node tools/app-pwa.mjs

import { readFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateAppPwa } from './generate-pwa.mjs'

const webDir = dirname(dirname(fileURLToPath(import.meta.url)))

async function main() {
	const index = JSON.parse(await readFile(join(webDir, 'roms/index.json'), 'utf8'))
	const apps = (index.roms ?? []).filter((r) => r.id !== 'launcher')
	for (const entry of apps) {
		const result = await generateAppPwa({
			romPath: join(webDir, 'roms', entry.id, `${entry.id}.rom`),
			outDir: join(webDir, 'apps', entry.id),
			runtimeDir: webDir,
			mode: 'link',
			linkBase: '../../',
			id: entry.id
		})
		console.log(`generated apps/${result.id}/ (${result.name})`)
	}
}

await main()
