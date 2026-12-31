/**
 * Pins the packages of a release set to each other, so `npm pack` writes
 * manifests that install from npm. Run after `changeset version`, before
 * `yarn release:check` and the pack.
 *
 *   node scripts/release/pin-siblings.mjs
 *
 * Sibling packages name each other with a `workspace:` range. Changesets
 * leaves it alone, and `npm pack` copies it into the tarball, where npm
 * refuses it. This writes the sibling's exact version in its place. A caret
 * range would let an install mix two snapshots.
 *
 * It edits the manifests of the checkout, so run it where the checkout is
 * thrown away.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readPackages } from './check.mjs'

// devDependencies too: an install skips them, but they are in the packed manifest.
const DEPENDENCY_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies', 'devDependencies']

/**
 * Lists the `workspace:` ranges a manifest holds.
 *
 * @param {object} manifest - The package manifest.
 * @returns {string[]} One `field.name is "range"` per range.
 */
export function workspaceRanges(manifest) {
  return DEPENDENCY_FIELDS.flatMap((field) => Object.entries(manifest[field] || {})
    .filter(([, range]) => range.startsWith('workspace:'))
    .map(([dep, range]) => `${field}.${dep} is "${range}"`))
}

/**
 * Replaces each `workspace:` range between published packages with the
 * sibling's exact version.
 *
 * @param {object[]} packages - `{ dir, manifest }` entries, private packages included.
 * @returns {object[]} The published packages that changed, as `{ dir, manifest }` entries with new manifests.
 * @throws {Error} When a `workspace:` range names no published sibling, so it has no version to pin.
 */
export function pinSiblings(packages) {
  const published = packages.filter(({ manifest }) => !manifest.private)
  const versions = new Map(published.map(({ manifest }) => [manifest.name, manifest.version]))

  const changed = []
  const problems = []
  for (const { dir, manifest } of published) {
    if (!workspaceRanges(manifest).length) continue

    const pinned = structuredClone(manifest)
    for (const field of DEPENDENCY_FIELDS) {
      for (const [dep, range] of Object.entries(pinned[field] || {})) {
        if (range.startsWith('workspace:') && versions.has(dep)) pinned[field][dep] = versions.get(dep)
      }
    }
    problems.push(...workspaceRanges(pinned).map((range) => `${manifest.name}: ${range}, which names no package of this release.`))
    changed.push({ dir, manifest: pinned })
  }

  if (problems.length) throw new Error(problems.join('\n'))
  return changed
}

function main() {
  const changed = pinSiblings(readPackages(process.cwd()))
  for (const { dir, manifest } of changed) {
    fs.writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
    console.log(`release-pin: pinned the siblings of ${manifest.name}@${manifest.version}.`)
  }
  if (!changed.length) console.log('release-pin: no sibling ranges to pin.')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(`release-pin: ${error.message}`)
    process.exit(1)
  }
}
