/**
 * Adds what a new `@deprecated` tag is missing: a record in its package's
 * `src/deprecations.json`, and a `@see` link from the tag to the record's
 * entry on the deprecations page.
 *
 *   node scripts/deprecations/sync.mjs [--check]
 *
 * --check  change nothing, and exit 1 when there is something to add.
 *
 * It only ever adds. A record that exists is left as it is, so a tag and a
 * record that disagree, or a record that nothing warns for, stay for a person
 * to settle: `test/deprecations.test.js` reports those. A record it writes is
 * a first draft, with the kind and the subject read from the code under the
 * tag, so read it before it is merged.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { plan } from './plan.mjs'

const main = () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const check = process.argv.includes('--check')
  const walk = (directory) => fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name)
    return entry.isDirectory() ? walk(file) : [file]
  })

  // docgen and test-utils are tooling, with nothing of their own to deprecate.
  const dirs = fs.readdirSync(path.join(root, 'packages'))
    .filter((dir) => !['docgen', 'test-utils'].includes(dir) && fs.existsSync(path.join(root, 'packages', dir, 'src')))
  const recordsFile = (dir) => path.join(root, 'packages', dir, 'src/deprecations.json')
  const names = Object.fromEntries(dirs.map((dir) => [dir, JSON.parse(fs.readFileSync(path.join(root, 'packages', dir, 'package.json'), 'utf8')).name]))
  const registries = dirs.filter((dir) => fs.existsSync(recordsFile(dir))).map((dir) => ({ dir, ...JSON.parse(fs.readFileSync(recordsFile(dir), 'utf8')) }))
  const sources = dirs.flatMap((dir) => walk(path.join(root, 'packages', dir, 'src'))
    .filter((file) => /\.(js|vue)$/.test(file))
    .map((file) => ({ dir, file: path.relative(root, file), text: fs.readFileSync(file, 'utf8') })))

  const result = plan(registries, sources, names)
  // A package with records and no helper to warn through. Counted on its own,
  // so a run that stopped between writing the records and the helper is
  // finished by the next one.
  const helper = (dir) => path.join(root, 'packages', dir, 'src/deprecate.js')
  const helpers = result.registries.map(({ dir }) => dir).filter((dir) => !fs.existsSync(helper(dir)))
  for (const change of result.changes) console.log(change)
  for (const dir of helpers) console.log(`packages/${dir}/src/deprecate.js: written`)
  if (!result.changes.length && !helpers.length) return console.log('Every @deprecated tag has a record and a link.')
  if (check) {
    console.log('\nRun `yarn deprecations:sync` to add these.')
    process.exitCode = 1
    return
  }

  for (const { dir, ...registry } of result.registries) {
    fs.writeFileSync(recordsFile(dir), `${JSON.stringify(registry, null, 2)}\n`)
  }
  for (const dir of helpers) {
    // The package's code warns through this file: the shared helper, bound to these records.
    fs.writeFileSync(helper(dir), `import { deprecate } from 'druxt'

import deprecations from './deprecations.json'

/**
 * Warns, once, that something this package has deprecated is in use.
 *
 * @param {string} id - The ID of the deprecation, a key of \`deprecations.json\`.
 *
 * @private
 */
export const deprecated = (id) => deprecate(deprecations, id)
`)
  }
  for (const source of result.sources) {
    if (source.text !== sources.find((o) => o.file === source.file).text) fs.writeFileSync(path.join(root, source.file), source.text)
  }
  console.log('\nRead each new record: its kind, subject and message are a first draft.')
}

main()
