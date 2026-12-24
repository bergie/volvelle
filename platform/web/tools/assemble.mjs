// SPDX-License-Identifier: EUPL-1.2
// Assemble a Uxntal source with the vendored official uxnasm, compiled to WASM.
// Usage: node tools/assemble.mjs <input.tal> <output.rom>

import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)

const [, , input, output] = process.argv
if (!input || !output) {
  
console.error('usage: node assemble.mjs <input.tal> <output.rom>')
  
process.exit(1)
}

const createUxnasm = (await import(join(here, '..', 'build', 'uxnasm.js'))).default
const uxnasm = await createUxnasm()

const status = uxnasm.callMain([input, output])
if (status !== 0) {
  
console.error(`uxnasm failed with exit code ${status}`)
  
process.exit(1)
}
