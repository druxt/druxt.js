// The deprecations data and pages: `modules/<pkg>/.deprecations.json` for every package, and
// `modules/<pkg>/deprecations.md` for a package that has any.
//
// A package keeps its deprecations in `src/deprecations.ts`, as `DRUXT_DEPRECATIONS`. The compat package keeps what
// 2.x removed from 1.x in `src/removed.ts`, as `DRUXT_REMOVED`. Both are read from the source, so the pages say what
// the code says.
//
// The JSON is one shape for Druxt 0.x and 2.x, so druxtjs.org renders both lines with one component. Its name starts
// with a dot, so the site's content module does not make a page of it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
import { cell } from './markdown.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const jiti = createJiti(import.meta.url)

/** The version of the shape. */
export const DEPRECATIONS_SCHEMA = 1

/** The generated data file's name. */
export const DEPRECATIONS_FILE = '.deprecations.json'

const write = (out, rel, content) => {
  mkdirSync(dirname(join(out, rel)), { recursive: true })
  writeFileSync(join(out, rel), content)
  return rel
}

// A code as the slug that anchors its entry: lower-case letters, digits and hyphens.
const idOf = (code) => code.toLowerCase().replace(/[^a-z0-9]+/g, '-')

// "call useHead()" as a sentence: "Call useHead()."
const sentence = (text) => `${text.charAt(0).toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? '' : '.'}`

const load = async (file, name) => (existsSync(file) ? Object.values((await jiti.import(file))[name] || {}) : [])

/**
 * Reads a package's deprecations and removals from its source, in the shared shape.
 *
 * @param {string} pkg - The package's directory name, in `packages/`.
 * @returns {Promise<object>} The document `modules/<pkg>/.deprecations.json` holds.
 */
export async function readDeprecations(pkg) {
  const dir = join(root, 'packages', pkg)
  const info = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const source = (file) => `packages/${pkg}/src/${file}`

  const deprecations = (await load(join(dir, 'src/deprecations.ts'), 'DRUXT_DEPRECATIONS')).map((entry) => ({
    id: idOf(entry.code),
    code: entry.code,
    kind: entry.kind,
    subject: entry.subject,
    since: entry.since,
    removal: entry.removal ?? null,
    message: entry.message ?? null,
    replacement: entry.replacement ?? null,
    description: entry.description ?? null,
    source: source('deprecations.ts'),
    apiPage: null,
  }))

  // What 2.x removed from 1.x. The message is the sentence the compat package's warning prints, when it prints one.
  const removed = (await load(join(dir, 'src/removed.ts'), 'DRUXT_REMOVED')).map((entry) => ({
    id: idOf(entry.code),
    code: entry.code,
    kind: entry.kind,
    subject: entry.subject,
    // 1.x did not deprecate most of these. The version comes from the 0.x entry, when there is one.
    since: null,
    removal: '2.0.0',
    message: entry.warns ? `${entry.shim || entry.subject} is 1.x. On 2.x, ${entry.replacement}.` : null,
    replacement: sentence(entry.replacement),
    description: null,
    source: source('removed.ts'),
    apiPage: null,
    // Where it was in 1.x, and the 0.x deprecation it is the removal of.
    from: { package: entry.from, id: entry.deprecatedAs ?? null },
    // Whether @druxt/compat keeps it working on 2.x.
    shimmed: entry.shimmed,
  }))

  return { schema: DEPRECATIONS_SCHEMA, package: info.name, line: '2.x', version: info.version, deprecations, removed }
}

const table = (head, rows) => [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`)].join('\n')

/**
 * Renders a package's deprecations page.
 *
 * @param {object} doc - The package's document, as `readDeprecations()` gives it.
 * @returns {string} The page's Markdown.
 */
export const renderPage = (doc) => {
  // The title is quoted: a scoped package's name starts with `@`, which YAML reserves.
  const parts = [`---
title: '${doc.package} deprecations'
description: 'What ${doc.package} has deprecated or removed, the version each is removed in and what to use instead.'
---`]
  if (doc.deprecations.length) {
    parts.push(table(['Deprecated', 'Since', 'Removed in', 'Use instead'], doc.deprecations.map((entry) =>
      [`[${entry.subject}](#${entry.id})`, `\`${entry.since}\``, entry.removal ? `\`${entry.removal}\`` : 'Not decided', entry.replacement || ''])))
    for (const entry of doc.deprecations) {
      parts.push(`## ${entry.subject} {#${entry.id}}\n\n\`${entry.code}\`${entry.message ? `\n\n${entry.message}` : ''}${entry.description ? `\n\n${entry.description}` : ''}`)
    }
  }
  if (doc.removed.length) {
    parts.push(`## Removed from 1.x

Druxt 2 removed these from Druxt 1.x. \`@druxt/compat\` keeps most of them working while a site upgrades, and names the replacement as it does.`)
    parts.push(table(['1.x', 'Package', 'On 2.x', 'With `@druxt/compat`'], doc.removed.map((entry) =>
      [`<a id="${entry.id}"></a>${entry.subject}`, `\`${entry.from.package}\``, entry.replacement, entry.shimmed ? 'Keeps working' : 'Gone'])))
  }
  return `${parts.join('\n\n')}\n`
}

/**
 * Writes each package's deprecations data, and a page for each package that has any.
 *
 * @param {object} options - The options.
 * @param {string} options.out - The content directory.
 * @param {string[]} options.packages - The package directory names, in `packages/`.
 * @returns {Promise<string[]>} The written pages, relative to `out`. The data files are not pages.
 */
export async function renderDeprecations({ out, packages }) {
  const written = []
  for (const pkg of packages) {
    const doc = await readDeprecations(pkg)
    write(out, `modules/${pkg}/${DEPRECATIONS_FILE}`, `${JSON.stringify(doc, null, 2)}\n`)
    if (doc.deprecations.length || doc.removed.length) written.push(write(out, `modules/${pkg}/deprecations.md`, renderPage(doc)))
  }
  return written
}
