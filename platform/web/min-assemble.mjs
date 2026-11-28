const [, , input, output] = process.argv
const createUxnasm = (await import('/Users/bergie/Projects/volvelle/platform/web/build/uxnasm.js')).default
const uxnasm = await createUxnasm()
process.exitCode = uxnasm.callMain([input, output])
