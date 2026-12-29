#!/usr/bin/env node
// Checks that an example keeps the examples' contract.
//
//   node check-example.mjs [directory] [--branch <name>]
//
// An example is a repository of its own, with a branch for each Druxt line. Each branch installs on its own, runs with
// no Drupal, opens on StackBlitz and describes itself in a manifest. This script fails when a branch breaks one of
// those rules, and names the rule.
//
// It needs Node alone, with no dependency, so an example copies it and runs it in its own CI.

import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The manifest's file name. */
export const MANIFEST = 'example.json'

// The manifest's fields that are text, and the one that is a boolean.
const TEXT = ['name', 'title', 'description', 'druxt', 'renderer', 'backend']
// A Druxt line: `0.x`, `2.x`, or a compat branch's `2.x-compat`.
const LINE = /^\d+\.x(?:-compat)?$/
// A reference to a package outside the registry, which a clone of the example alone does not have. A package manager
// takes a path with no protocol too.
const OUTSIDE = /^(?:(?:link|portal|file|workspace):|\.{1,2}(?:[\\/]|$)|[\\/]|~[\\/]|[a-z]:[\\/])/i
// A package manager and its version, as Corepack reads them. A version can end with a hash.
const MANAGER = /^(?:npm|pnpm|yarn|bun)@\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/
// Where a package names what it depends on, and what it overrides.
const DEPENDENCIES = ['dependencies', 'devDependencies', 'optionalDependencies', 'resolutions', 'overrides']
const SMOKE = ['mjs', 'js', 'ts', 'mts', 'cjs'].map((extension) => `test/smoke.spec.${extension}`)

const readJson = (file) => {
  if (!existsSync(file)) return { missing: true }
  try {
    return { value: JSON.parse(readFileSync(file, 'utf8')) }
  } catch (error) {
    return { invalid: error.message }
  }
}

/** Lists each version that a field names, with its path. An npm override can have overrides of its own inside it. */
const versions = (value, path) => Object.entries(value || {}).flatMap(([name, spec]) =>
  typeof spec === 'string' ? [{ path: `${path}.${name}`, spec }] : spec && typeof spec === 'object' ? versions(spec, `${path}.${name}`) : [])

/**
 * Checks an example's directory against the contract.
 *
 * @param {string} directory - The example's root.
 * @param {{ branch?: string }} [options] - The branch the example is on, to hold the manifest's Druxt line to it.
 * @returns {Array<{ rule: string, message: string }>} The rules the example breaks. None when it keeps them all.
 */
export const checkExample = (directory, { branch } = {}) => {
  const failures = []
  const fail = (rule, message) => failures.push({ rule, message })

  // The manifest: what a tool learns about the example without reading another file.
  const manifest = readJson(join(directory, MANIFEST))
  if (manifest.missing) fail('manifest', `${MANIFEST} is missing. Add it, with ${TEXT.join(', ')} and needsDrupal.`)
  else if (manifest.invalid) fail('manifest', `${MANIFEST} is not valid JSON: ${manifest.invalid}`)
  else {
    const value = manifest.value || {}
    const wrong = [
      ...TEXT.filter((field) => typeof value[field] !== 'string' || !value[field]),
      ...(typeof value.needsDrupal === 'boolean' ? [] : ['needsDrupal']),
    ]
    if (wrong.length) fail('manifest', `${MANIFEST} needs ${wrong.join(', ')}. Each is text, and needsDrupal is true or false.`)
    else if (!LINE.test(value.druxt)) fail('manifest', `${MANIFEST} names the Druxt line as "${value.druxt}". Name it as its branch is named, such as 2.x or 2.x-compat.`)
    else if (branch && LINE.test(branch) && value.druxt !== branch) fail('manifest-branch', `${MANIFEST} names the Druxt line ${value.druxt} on the ${branch} branch. Set "druxt" to "${branch}".`)
  }

  // The package: it installs from the registry, with nothing outside the repository.
  const pkg = readJson(join(directory, 'package.json'))
  if (pkg.missing || pkg.invalid) fail('package', `package.json is ${pkg.missing ? 'missing' : `not valid JSON: ${pkg.invalid}`}.`)
  else {
    const value = pkg.value || {}
    const outside = DEPENDENCIES.flatMap((field) => versions(value[field], field)).filter(({ spec }) => OUTSIDE.test(spec)).map(({ path, spec }) => `${path} (${spec})`)
    if (outside.length) fail('standalone', `package.json depends on a file outside the repository: ${outside.join(', ')}. Depend on the published package, so a clone of the example alone installs.`)
    if (typeof value.packageManager !== 'string' || !MANAGER.test(value.packageManager)) fail('package-manager', 'package.json has no packageManager with a version. Name the one the example installs with, such as yarn@4.18.1.')
    const scripts = ['dev', 'test'].filter((script) => typeof value.scripts?.[script] !== 'string' || !value.scripts[script].trim())
    if (scripts.length) fail('scripts', `package.json has no ${scripts.join(' or ')} script. dev starts the example, and test runs its browser specs.`)
  }

  // The smoke spec, which is the same file on every branch of the example.
  if (!SMOKE.some((file) => existsSync(join(directory, file)))) fail('smoke-spec', `The smoke spec is missing. Add test/smoke.spec.mjs, the same file on every branch.`)

  // The README: how a reader opens the example, and how they point it at a Drupal of their own.
  const readme = join(directory, 'README.md')
  if (!existsSync(readme)) fail('readme', 'README.md is missing.')
  else {
    const text = readFileSync(readme, 'utf8')
    if (!/https:\/\/stackblitz\.com\//.test(text)) fail('stackblitz', 'README.md has no StackBlitz link. Link the branch, as https://stackblitz.com/github/<owner>/<repository>/tree/<branch>.')
    if (!/\b(?:DRUXT_)?BASE_URL\b/.test(text)) fail('backend', 'README.md does not say how to read a real Drupal. Name the variable that sets its URL, DRUXT_BASE_URL.')
  }

  return failures
}

// Run as a script: print each broken rule and exit 1, or say the example keeps the contract.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--branch')
  const branch = at === -1 ? undefined : args[at + 1]
  const directory = resolve(args.find((arg, index) => !arg.startsWith('--') && (at === -1 || index !== at + 1)) || '.')
  const failures = checkExample(directory, { branch })
  for (const failure of failures) console.error(`${failure.rule}: ${failure.message}`)
  if (failures.length) process.exit(1)
  console.log(`${directory} keeps the examples' contract.`)
}
