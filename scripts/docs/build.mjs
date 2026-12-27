// Builds druxtjs.org's API content: `node scripts/docs/build.mjs --out docs/nuxt/content [--ref <sha>] [--packages a,b]`.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { renderComponents } from './components.mjs'
import { renderDeprecations } from './deprecations.mjs'
import { checkLinks, renderPages } from './pages.mjs'
import { renderPackage } from './typedoc.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))

// The workspace packages with sources: `packages/<name>/src`.
const workspacePackages = () => JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).workspaces
  .filter((workspace) => existsSync(join(root, workspace, 'src')))
  .map((workspace) => workspace.replace(/^packages\//, ''))

/**
 * Empties the generated directories of `out` and writes the API reference for `packages` into it.
 *
 * @param {object} options - The options.
 * @param {string} options.out - The content directory.
 * @param {string} [options.ref] - The git ref source links point at, HEAD by default.
 * @param {string[]} [options.packages] - The package directory names, every workspace package with a `src/` by default.
 * @returns {Promise<{ pages: string[] }>} The written pages, relative to `out`.
 */
export async function buildDocs({ out, ref, packages = workspacePackages() }) {
  ref ??= execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  // Only what this script generates: the rest of `out` may be the site's own.
  for (const dir of ['api', 'modules']) rmSync(join(out, dir), { recursive: true, force: true })
  mkdirSync(out, { recursive: true })

  // tsconfig.runtime.json extends the prepared test app's Nuxt types.
  if (packages.some((pkg) => !['client', 'devtools'].includes(pkg)) && !existsSync(join(root, 'test/types/.nuxt'))) {
    execFileSync('yarn', ['prepare:types'], { cwd: root, stdio: 'inherit' })
  }

  const pages = []
  for (const pkg of packages) pages.push(...await renderPackage({ pkg, out, ref }))
  pages.push(...await renderComponents({ out, packages, pages }))
  pages.push(...await renderPages({ out, ref, packages }))
  pages.push(...await renderDeprecations({ out, packages }))
  return { pages }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { out: { type: 'string' }, ref: { type: 'string' }, packages: { type: 'string' } } })
  if (!values.out) throw new Error('--out is required')
  const out = resolve(values.out)
  const { pages } = await buildDocs({ out, ref: values.ref, packages: values.packages?.split(',') })
  console.log(`Wrote ${pages.length} pages to ${out}`)
  const dead = checkLinks(out)
  if (dead.length) {
    console.error(`${dead.length} dead links:\n${dead.map((link) => `  ${link}`).join('\n')}`)
    process.exitCode = 1
  }
}
