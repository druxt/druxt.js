/**
 * Checks the pending changesets against the project style, so the version pull
 * request needs no clean-up pass before a release.
 *
 *   node scripts/release/lint-changesets.mjs [--preview]
 *
 * --preview  also print each package's changelog section as the version pull
 *            request would write it, so a changeset that names several
 *            packages can be read the way each of their changelogs shows it.
 *
 * Prose is Vale's job (yarn lint:prose covers .changeset/). This covers the
 * shape changesets and the changelog generator need, and how a changeset
 * reads once it is copied into more than one changelog.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import semver from 'semver'
import { readPackages } from './check.mjs'

const require = createRequire(import.meta.url)

// The conventional prefix the changelog generator turns into the trailing
// issue link: `fix(#836): …`, or `feat(#87)!: …` for a breaking change.
const PREFIX = /^(feat|fix|perf|refactor|docs|revert)\((#\d+(?:, ?#\d+)*)\)(!)?: (.*)$/
// "Fix a …" renders as "Fixed a …": it narrates the patch instead of saying
// what is true for the site now.
const NARRATING = /^(fix|fixes|fixed|fixing)\b/i
const META = /\b(this|the) (PR|pull request|changeset|commit)\b|\bwe\b/i
const DEICTIC = /\b(this|these) (package|module|packages|modules)\b/i
const BREAKING_FOOTER = /^BREAKING[ -]CHANGE:/m

// The package a component belongs to, by its name. Druxt's own core
// (`DruxtClient`, `DruxtModule`, `DruxtWrapper`) is shared by every module,
// so naming it reads correctly in any changelog.
const OWNERS = [
  [/^DruxtBlock/, 'druxt-blocks'],
  [/^DruxtBreadcrumb/, 'druxt-breadcrumb'],
  [/^Druxt(Entity|Field)/, 'druxt-entity'],
  [/^DruxtMenu/, 'druxt-menu'],
  [/^DruxtRouter/, 'druxt-router'],
  [/^DruxtSchema/, 'druxt-schema'],
  [/^DruxtSite/, 'druxt-site'],
  [/^DruxtView/, 'druxt-views'],
]

/**
 * Splits a changeset into its releases and its summary.
 *
 * @param {string} source - The changeset file.
 * @returns {{ releases: object, duplicates: string[], summary: string }|null} `null` when it has no frontmatter.
 */
export function parseChangeset(source) {
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(source.replace(/\r\n/g, '\n'))
  if (!match) return null
  const releases = {}
  // Changesets refuses a file that names a package twice, at `changeset version`.
  const duplicates = []
  for (const line of match[1].split('\n').filter((l) => l.trim())) {
    const entry = /^\s*['"]?([^'":]+)['"]?\s*:\s*['"]?(\w+)['"]?\s*$/.exec(line)
    const name = entry ? entry[1] : line.trim()
    if (name in releases) duplicates.push(name)
    releases[name] = entry ? entry[2] : null
  }
  return { releases, duplicates, summary: match[2].trim() }
}

/**
 * Splits a summary into the lines outside its code blocks and the info
 * strings of the blocks, as CommonMark reads fences: three or more backticks
 * or tildes, closed only by the same character at least as long.
 *
 * @param {string} text - The summary.
 * @returns {{ outside: string[], infos: string[] }} The lines outside code, and each block's info string.
 */
export function scanFences(text) {
  const outside = []
  const infos = []
  let open = null
  for (const line of text.split('\n')) {
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (open) {
      if (fence && fence[1][0] === open[0] && fence[1].length >= open.length && !fence[2].trim()) open = null
    } else if (fence && !(fence[1][0] === '`' && fence[2].includes('`'))) {
      open = fence[1]
      infos.push(fence[2].trim())
    } else {
      outside.push(line)
    }
  }
  return { outside, infos }
}

// The prose of a summary with its code removed, so a rule about wording
// never fires on an identifier or a code sample.
const prose = (text) => scanFences(text).outside.join('\n').replace(/`[^`]*`/g, '`code`')

/**
 * Reads a release line's major from the branch changesets compares against.
 *
 * @param {string} baseBranch - `baseBranch` of `.changeset/config.json`, such
 *   as `origin/1.0.x`.
 * @returns {number} The major, 1 for `origin/1.0.x`.
 * @throws When the branch names no release line. A guess could let a major
 *   through.
 */
export function lineMajor(baseBranch) {
  const match = /(?:^|\/)(\d+)(?:\.\d+)?\.x$/.exec(baseBranch ?? '')
  if (!match) {
    throw new Error(`The baseBranch "${baseBranch}" in .changeset/config.json names no release line, such as origin/1.0.x.`)
  }
  return Number(match[1])
}

/**
 * Checks one changeset.
 *
 * @param {string} source - The changeset file.
 * @param {Map<string, object>} packages - Published package name to its manifest.
 * @param {number} line - The major of the release line, from `lineMajor()`.
 * @returns {string[]} One message per problem.
 */
export function lintChangeset(source, packages, line) {
  if (!Number.isInteger(line)) throw new TypeError('lintChangeset() needs the major of the release line.')
  const parsed = parseChangeset(source)
  if (!parsed) return ['has no frontmatter naming the packages it releases.']
  const { releases, duplicates, summary } = parsed
  const problems = []
  const names = Object.keys(releases)

  for (const name of new Set(duplicates)) problems.push(`names "${name}" more than once, which changesets refuses.`)

  if (!names.length) problems.push('releases no package. Remove it, or name the packages it changes.')
  for (const name of names) {
    const manifest = packages.get(name)
    const bump = releases[name]
    if (!manifest) {
      problems.push(`names "${name}", which is not a published package here.`)
    } else if (!['patch', 'minor', 'major'].includes(bump)) {
      problems.push(`gives ${name} the bump "${bump}". Use patch, minor or major.`)
    } else if (bump === 'major' && semver.major(semver.inc(manifest.version, 'major')) > line) {
      // A major may reach the line's own major, as 0.x to 1.0.0 does on 1.0.x.
      // Past it, the version belongs to another line. The next version is
      // worked out as changesets does it: a major from a candidate such as
      // 1.0.0-rc.0 is 1.0.0, which is the case after `changeset pre exit`.
      const next = semver.inc(manifest.version, 'major')
      // On 0.x a breaking change is a minor. From 1.0.0 it is a major release, which the next line takes.
      const direction = line === 0 ? 'so a breaking change here is a minor' : 'so a breaking change goes to the next line'
      problems.push(`gives ${name} a major bump, which publishes ${next}. This line releases ${line}.x, ${direction}.`)
    }
  }

  const [first = '', ...rest] = summary.split('\n')
  const body = rest.join('\n')
  const prefix = PREFIX.exec(first)
  if (!prefix) {
    problems.push('must start with `type(#N): `, such as `fix(#836): `, where #N is the GitHub issue, or the pull request when there is no issue. The changelog links it.')
  } else {
    const [, , , bang, sentence] = prefix
    if (!/^[a-z`]/.test(sentence)) {
      problems.push('starts its sentence with a capital. Write it lowercase after the colon, or open with code in backticks. The changelog adds the capital.')
    }
    if (NARRATING.test(sentence)) {
      problems.push('opens with "fix", which the changelog renders as "Fixed …". Say what is true for the site now, such as "`getSchema()` resolves `false` …".')
    }
    const breaking = Boolean(bang) || BREAKING_FOOTER.test(body)
    if (breaking && line > 0 && names.some((name) => releases[name] !== 'major')) {
      // A stable line's ranges promise no breaking change, so it can't be a
      // minor or a patch. As a major, the check above says whether the line
      // takes it: only the one that reaches the line's own first version.
      problems.push(`is breaking. This line releases ${line}.x, and a breaking change is a major release, which the next line takes.`)
    } else if (breaking && names.some((name) => releases[name] === 'patch')) {
      problems.push('is breaking but releases a patch. A breaking change is a minor on 0.x.')
    }
  }

  // Headings would end the release's section in the changelog. A tab, or
  // nothing at all, after the hashes makes a heading as a space does.
  const { outside, infos } = scanFences(summary)
  if (outside.some((line) => /^ {0,3}#{1,6}(?:[ \t]|$)/.test(line))) {
    problems.push('has a Markdown heading, which would cut the changelog section short. Use a paragraph or a list.')
  }
  if (infos.some((info) => !info)) problems.push('has a code block without a language, such as ```js.')
  if (META.test(prose(summary))) {
    problems.push('talks about the change itself ("this PR", "we"). Write for someone upgrading: what changed for their site.')
  }

  if (names.length > 1) {
    const text = prose(summary)
    if (DEICTIC.test(text)) {
      problems.push(`says "this package" while it is copied into ${names.length} changelogs. Name what changed instead.`)
    }
    const components = new Set((summary.match(/\bDruxt[A-Z]\w*/g) || []))
    for (const component of components) {
      const owner = (OWNERS.find(([pattern]) => pattern.test(component)) || [])[1]
      if (owner && names.includes(owner) && !summary.includes(owner)) {
        const others = names.filter((name) => name !== owner).join(', ')
        problems.push(`names \`${component}\` from ${owner}, which reads as off-topic in the changelogs of ${others}. Name ${owner} beside it, or split the changeset per package.`)
      }
    }
  }

  return problems
}

/**
 * Renders each package's changelog section from the pending changesets, as
 * `changeset version` would, without changing any file.
 *
 * @param {object[]} changesets - `{ id, source }` entries.
 * @returns {Promise<Map<string, string>>} Package name to its rendered lines.
 */
export async function previewSections(changesets) {
  const { getReleaseLine } = require(path.resolve('.changeset/changelog.cjs'))
  const sections = new Map()
  for (const { id, source } of changesets) {
    const parsed = parseChangeset(source)
    if (!parsed) continue
    const line = await getReleaseLine({ id, summary: parsed.summary }, 'patch')
    for (const name of Object.keys(parsed.releases)) {
      sections.set(name, [sections.get(name), line].filter(Boolean).join('\n'))
    }
  }
  return sections
}

const readChangesets = (root) => {
  const dir = path.join(root, '.changeset')
  return fs.readdirSync(dir)
    .filter((file) => file.endsWith('.md') && file !== 'README.md')
    .sort()
    .map((file) => ({ id: file.replace(/\.md$/, ''), file, source: fs.readFileSync(path.join(dir, file), 'utf8') }))
}

/**
 * Lists the changesets that are still to be released.
 *
 * In pre mode, changesets keeps a changeset's file after it has versioned it,
 * and records its id in `.changeset/pre.json`. Such a changeset is part of a
 * candidate that is already versioned. It is not pending, and the packages it
 * names have moved on since it was checked.
 *
 * @param {string} root - The repository root.
 * @returns {{id: string, file: string, source: string}[]} The pending changesets.
 */
export function pendingChangesets(root) {
  const file = path.join(root, '.changeset/pre.json')
  const pre = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
  const consumed = new Set(pre && pre.mode === 'pre' ? pre.changesets : [])
  return readChangesets(root).filter(({ id }) => !consumed.has(id))
}

/**
 * Lists the changesets a development snapshot is cut from.
 *
 * Those are the ones no candidate has versioned. After `changeset pre exit`
 * the stable release is due the versioned ones again, and so they are
 * pending. A snapshot is not due them: a candidate has already carried them,
 * and the push that leaves pre mode would otherwise publish a snapshot of
 * every package ahead of the stable release.
 *
 * @param {string} root - The repository root.
 * @returns {{id: string, file: string, source: string}[]} The changesets.
 */
export function snapshotChangesets(root) {
  const file = path.join(root, '.changeset/pre.json')
  const pre = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
  const versioned = new Set(pre ? pre.changesets : [])
  return readChangesets(root).filter(({ id }) => !versioned.has(id))
}

async function main() {
  const root = process.cwd()
  const packages = new Map(readPackages(root).filter(({ manifest }) => !manifest.private).map(({ manifest }) => [manifest.name, manifest]))
  const changesets = pendingChangesets(root)
  const config = JSON.parse(fs.readFileSync(path.join(root, '.changeset/config.json'), 'utf8'))
  const line = lineMajor(config.baseBranch)

  let failed = 0
  for (const { file, source } of changesets) {
    for (const problem of lintChangeset(source, packages, line)) {
      console.error(`.changeset/${file} ${problem}`)
      failed += 1
    }
  }

  if (process.argv.includes('--preview')) {
    for (const [name, lines] of await previewSections(changesets)) console.log(`## ${name}\n\n${lines}\n`)
  }

  if (failed) process.exit(1)
  console.log(`lint-changesets: ${changesets.length} changeset(s) follow the project style.`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`lint-changesets: ${error.message}`)
    process.exit(1)
  })
}
