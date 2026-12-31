/**
 * Pre-publish gate: refuses a release set that would publish broken or
 * skewed packages. Run after `changeset version` and `yarn build`, before
 * any `changeset publish`.
 *
 *   node scripts/release/check.mjs [--offline] [--skip-files] [--require-packages]
 *   node scripts/release/check.mjs --list-unpublished [--tag=<tag>]
 *
 * --offline           skip the npm registry comparison.
 * --skip-files        skip the built-files check (no build has run).
 * --require-packages  fail when no package would publish, so a rehearsal
 *                     that checks nothing cannot pass.
 * --list-unpublished  print `name@version` for each package version npm
 *                     does not have yet, and check nothing.
 * --tag=<tag>         with --list-unpublished, list only the prereleases of
 *                     that tag, such as `dev` for a snapshot's own versions.
 */
import fs from 'node:fs'
import https from 'node:https'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import semver from 'semver'

const DEPENDENCY_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies']

const REGISTRY_TIMEOUT = 15000

// The application owns these; a package's own copy can differ from the application's vue-server-renderer.
const HOST_OWNED = ['vue', 'vuex']

// Specifiers that only resolve inside this repository or off the registry.
const UNPUBLISHABLE = /^(workspace|link|file|portal|git|git\+ssh|git\+https|github|https?):/

// The range in an `npm:<package>@<range>` alias, or '' when it names none. A scoped
// package starts with '@', so only an '@' after the first character opens the range.
const aliasRange = (range) => {
  const target = range.slice('npm:'.length)
  const at = target.lastIndexOf('@')
  return at > 0 ? target.slice(at + 1) : ''
}

/**
 * Reads every package manifest of the repository's workspaces, or under
 * `packages/` when there is no root manifest. A 1.x package not yet ported
 * to the 2.x line is no workspace, so it is not part of a release.
 *
 * A root manifest without a `workspaces` key has no package yet, since Yarn
 * drops an empty list, and gives an empty set. A key that resolves to no
 * package manifest is an error, so a mistyped entry cannot pass as an empty
 * release.
 *
 * @param {string} root - The repository root.
 * @returns {object[]} One `{ dir, manifest }` entry per package.
 */
export function readPackages(root) {
  const rootManifest = path.join(root, 'package.json')
  const workspaces = fs.existsSync(rootManifest) ? JSON.parse(fs.readFileSync(rootManifest, 'utf8')).workspaces || null : undefined
  if (workspaces === null) return []
  const dirs = Array.isArray(workspaces)
    ? workspaces.flatMap((entry) => entry.endsWith('/*')
      ? fs.readdirSync(path.join(root, entry.slice(0, -2))).map((name) => path.join(root, entry.slice(0, -2), name))
      : [path.join(root, entry)])
    : fs.readdirSync(path.join(root, 'packages')).map((name) => path.join(root, 'packages', name))
  const packages = dirs
    .filter((dir) => fs.existsSync(path.join(dir, 'package.json')))
    .map((dir) => ({ dir, manifest: JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) }))
  if (Array.isArray(workspaces) && packages.length === 0) {
    throw new Error('package.json declares workspaces, but none of them holds a package.json.')
  }
  return packages
}

/**
 * Checks a release set.
 *
 * @param {object} options - The check input.
 * @param {object[]} options.packages - `{ dir, manifest }` entries, private packages included.
 * @param {object} [options.registry] - Package name to `{ latest, versions }`, or `null` when unpublished. Omit to skip the registry rules.
 * @param {boolean} [options.files] - Whether to check that each `files` entry was built.
 * @returns {string[]} One message per problem. Empty when the set can publish.
 */
export function checkPackages({ packages, registry, files = true }) {
  const problems = []
  const workspace = new Map(packages.map(({ manifest }) => [manifest.name, manifest]))
  const published = packages.filter(({ manifest }) => !manifest.private)

  for (const { dir, manifest } of published) {
    const { name, version } = manifest

    if (!semver.valid(version)) {
      problems.push(`${name}: "${version}" is not a valid version.`)
      continue
    }

    for (const field of DEPENDENCY_FIELDS) {
      for (const [dep, range] of Object.entries(manifest[field] || {})) {
        if (UNPUBLISHABLE.test(range)) {
          problems.push(`${name}: ${field}.${dep} is "${range}", which does not resolve from npm.`)
          continue
        }

        if (HOST_OWNED.includes(dep) && field !== 'peerDependencies') {
          problems.push(`${name}: ${field}.${dep} lets the package install its own ${dep}. Declare it in peerDependencies so the application's copy is used.`)
          continue
        }

        const sibling = workspace.get(dep)
        if (!sibling) {
          // A dist-tag such as `latest` or `dev` is no range at all. An alias,
          // `npm:<package>@<range>`, is judged by its range; with none it installs `latest`.
          const spec = range.startsWith('npm:') ? aliasRange(range) : range
          const valid = semver.validRange(spec)
          if (valid === '*' || valid === null) {
            problems.push(`${name}: ${field}.${dep} is "${range}", which accepts any future release. State the range the package supports.`)
          }
          continue
        }

        if (sibling.private) {
          problems.push(`${name}: ${field}.${dep} names a private package, so an install from npm cannot resolve it.`)
        // No includePrerelease: npm keeps a snapshot out of a range that does not
        // name one, and installs a second, released copy of the sibling instead.
        } else if (!semver.satisfies(sibling.version, range)) {
          problems.push(`${name}: ${field}.${dep} is "${range}", but this release carries ${dep}@${sibling.version}.`)
        }
      }
    }

    const record = registry && registry[name]
    if (record && !record.versions.includes(version)) {
      const base = `${semver.major(version)}.${semver.minor(version)}.${semver.patch(version)}`
      if (semver.prerelease(version) && !semver.gt(base, record.latest)) {
        problems.push(`${name}: ${version} sorts below the published ${record.latest}. Raise the version in package.json to the published one.`)
      } else if (!semver.prerelease(version) && !semver.gt(version, record.latest)) {
        problems.push(`${name}: ${version} is not above the published ${record.latest}.`)
      }
    }

    if (files) {
      // Without a list npm packs the whole directory, and nothing here could say whether the build output is in it.
      if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
        problems.push(`${name}: package.json has no "files" list to check the build by.`)
      }
      for (const entry of manifest.files || []) {
        const target = path.join(dir, entry)
        if (!fs.existsSync(target)) {
          problems.push(`${name}: files entry "${entry}" does not exist. Run yarn build first.`)
        } else if (fs.statSync(target).isDirectory() && fs.readdirSync(target).length === 0) {
          problems.push(`${name}: files entry "${entry}" is empty.`)
        }
      }
    }
  }

  return problems
}

/**
 * Lists the package versions the registry does not have yet.
 *
 * @param {object} options - The input.
 * @param {object[]} options.packages - `{ dir, manifest }` entries.
 * @param {object} options.registry - Package name to `{ latest, versions }`, or `null` when unpublished.
 * @param {string} [options.tag] - Lists only the prereleases of this tag. A snapshot leaves the packages outside it
 *   alone, and their versions must not go out under the snapshot's dist-tag.
 * @returns {string[]} One `name@version` per unpublished package version.
 */
export function listUnpublished({ packages, registry, tag }) {
  return packages
    .filter(({ manifest }) => !manifest.private)
    .filter(({ manifest }) => !tag || (semver.prerelease(manifest.version) || [])[0] === tag)
    .filter(({ manifest }) => !registry[manifest.name] || !registry[manifest.name].versions.includes(manifest.version))
    .map(({ manifest }) => `${manifest.name}@${manifest.version}`)
}

/**
 * Fetches a package's published versions from the npm registry.
 *
 * @param {string} name - The package name.
 * @returns {Promise<object|null>} `{ latest, versions }`, or `null` when the package is unpublished.
 */
export function fetchRecord(name) {
  const url = `https://registry.npmjs.org/${name.replace(/\//g, '%2f')}`
  const headers = { accept: 'application/vnd.npm.install-v1+json' }

  return new Promise((resolve, reject) => {
    const request = https.get(url, { headers, timeout: REGISTRY_TIMEOUT }, (response) => {
      if (response.statusCode === 404) {
        response.resume()
        return resolve(null)
      }
      if (response.statusCode !== 200) {
        response.resume()
        return reject(new Error(`npm registry answered ${response.statusCode} for ${name}.`))
      }

      let body = ''
      response.setEncoding('utf8')
      response.on('data', (chunk) => { body += chunk })
      response.on('end', () => {
        const data = JSON.parse(body)
        resolve({ latest: data['dist-tags'].latest, versions: Object.keys(data.versions) })
      })
    })

    // Without this a stalled connection holds the job until its own timeout.
    request.on('timeout', () => request.destroy(new Error(`npm registry did not answer for ${name} within ${REGISTRY_TIMEOUT / 1000}s.`)))
    request.on('error', reject)
  })
}

async function main() {
  const args = process.argv.slice(2)
  const tag = args.find((arg) => arg.startsWith('--tag='))?.slice('--tag='.length)
  const unknown = args.filter((arg) => !['--offline', '--skip-files', '--require-packages', '--list-unpublished'].includes(arg) && !/^--tag=[a-z]+$/.test(arg))
  if (unknown.length) throw new Error(`Unknown option: ${unknown.join(', ')}`)
  if (tag && !args.includes('--list-unpublished')) throw new Error('--tag goes with --list-unpublished.')

  const packages = readPackages(process.cwd())
  const count = packages.filter(({ manifest }) => !manifest.private).length
  if (args.includes('--require-packages') && count === 0) throw new Error('no package of this release set is public, so there is nothing to check.')
  if (packages.length === 0) {
    // On stderr, so --list-unpublished prints nothing for the caller to filter by.
    console.error('release-check: no workspaces yet, so there is nothing to check.')
    return
  }

  let registry
  if (!args.includes('--offline')) {
    registry = {}
    for (const { manifest } of packages.filter(({ manifest }) => !manifest.private)) {
      registry[manifest.name] = await fetchRecord(manifest.name)
    }
  }

  if (args.includes('--list-unpublished')) {
    if (!registry) throw new Error('--list-unpublished needs the registry, so it cannot run with --offline.')
    for (const entry of listUnpublished({ packages, registry, tag })) console.log(entry)
    return
  }

  const problems = checkPackages({ packages, registry, files: !args.includes('--skip-files') })
  for (const problem of problems) console.error(`release-check: ${problem}`)

  if (problems.length) {
    console.error(`release-check: ${problems.length} problem(s) across ${count} published package(s).`)
    process.exit(1)
  }
  console.log(`release-check: ${count} published package(s) can publish.`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`release-check: ${error.message}`)
    process.exit(1)
  })
}
