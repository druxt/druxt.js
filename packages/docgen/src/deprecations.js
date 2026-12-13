const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1)

// The id a Markdown renderer gives a heading from its text, as GitHub and the
// docs site do. It is the text in lower case without punctuation, with a hyphen
// for each space.
const slug = (heading) => heading.toLowerCase().replace(/[^a-z0-9 _-]/g, '').replace(/ /g, '-')

// The longest description a search result shows in full.
const DESCRIPTION_LENGTH = 160

/**
 * Describe the page by its package and what that package has deprecated, by
 * name, so no two packages' pages describe themselves the same way. Names that
 * would make it too long for a search result are counted instead.
 *
 * @param {string} pkg - The package name.
 * @param {string[]} subjects - What each record deprecates, as inline Markdown.
 *
 * @returns {string} The description, as plain text.
 */
const pageDescription = (pkg, subjects) => {
  const names = subjects.map((subject) => subject.replace(/`/g, ''))
  const lead = `Deprecated in ${pkg}: `
  const tail = `. The version that removes ${names.length > 1 ? 'each' : 'it'}, and what to use instead.`
  const list = (shown) => {
    const more = names.length - shown.length
    if (more) return `${shown.join(', ')} and ${more} more`
    return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown.join('')
  }
  let shown = names.slice(0, 1)
  while (shown.length < names.length && (lead + list(names.slice(0, shown.length + 1)) + tail).length <= DESCRIPTION_LENGTH) {
    shown = names.slice(0, shown.length + 1)
  }
  return lead + list(shown) + tail
}

/**
 * Build a package's deprecations page and its data file from the package's
 * deprecation records, `src/deprecations.json`.
 *
 * The runtime warnings print the same records, so the page cannot say
 * something the code does not.
 *
 * @param {object} options - The options.
 * @param {object} options.registry - The package's deprecation records.
 * @param {string} options.version - The version of the package the records were read at.
 * @param {string} options.ref - The git ref that source links point at.
 * @param {object[]} options.sources - The package's source files, as `{ file, text }`.
 * @param {object} [options.apiRoutes] - The API page route of each source file that has one.
 * @param {object} [options.descriptions] - Markdown to show under an entry, by ID.
 * @param {string} [options.intro] - Markdown to show above the entries.
 *
 * @returns {{ data: object, page: string }} The data file's content and the page's Markdown.
 */
export const buildDeprecations = ({ registry, version, ref, sources, apiRoutes = {}, descriptions = {}, intro = '' }) => {
  const url = (id) => `https://druxtjs.org/modules/${registry.module}/deprecations#${id}`

  const sourceOf = (id) => {
    const tagged = sources.filter(({ text }) => text.includes(`/modules/${registry.module}/deprecations#${id}\n`))
    const warns = sources.filter(({ text }) => text.includes(`deprecated('${id}')`))
    // A symbol is tagged where it is defined and where it is exported again,
    // and it warns where it is defined.
    return (tagged.find((o) => warns.includes(o)) || tagged[0] || warns[0] || {}).file || null
  }

  const deprecations = Object.entries(registry.deprecations).map(([id, record]) => {
    const source = sourceOf(id)
    return {
      id,
      code: null,
      kind: record.kind,
      subject: record.subject,
      since: record.since,
      removal: record.removal,
      message: record.message,
      replacement: record.replacement,
      description: descriptions[id] || null,
      source,
      apiPage: (source && apiRoutes[source]) || null,
    }
  })

  const data = { schema: 1, package: registry.package, line: '0.x', version, deprecations, removed: [] }

  const title = registry.module === 'druxt' ? 'Druxt core' : `Druxt${cap(registry.module)}`
  const versioned = (number) => `\`${registry.package}:${number}\``
  const entries = deprecations.map((o) => [
    // An anchor that repeats the heading's own id would put the id on the page twice.
    slug(o.subject) !== o.id && `<a id="${o.id}"></a>`,
    `## ${o.subject}`,
    o.message ? `> [${registry.package}] ${o.message} See ${url(o.id)}` : 'Nothing is printed when it is used.',
    `**Deprecated in:** ${versioned(o.since)}  \n**Removed in:** ${o.removal ? versioned(o.removal) : 'Not set'}`,
    o.replacement,
    o.description,
    [
      o.apiPage && `[API reference](${o.apiPage})`,
      o.source && `Source: [\`${o.source}\`](https://github.com/druxt/druxt.js/tree/${ref}/${o.source})`,
    ].filter(Boolean).join(' · '),
  ].filter(Boolean).join('\n\n'))

  const registryFile = `packages/${registry.module}/src/deprecations.json`
  const page = `---
title: ${title} deprecations
description: '${pageDescription(registry.package, deprecations.map((o) => o.subject)).replace(/'/g, "''")}'
---

${[
    [
      '| Deprecated | Since | Removed in | Use instead |',
      '| --- | --- | --- | --- |',
      ...deprecations.map((o) => `| [${o.subject}](#${o.id}) | \`${o.since}\` | ${o.removal ? `\`${o.removal}\`` : 'Not set'} |${o.replacement ? ` ${o.replacement} |` : ' |'}`),
    ].join('\n'),
    intro.trim(),
    ...entries,
  ].filter(Boolean).join('\n\n')}

* * *

_Note: The contents of this file were automatically generated from [\`${registryFile}\`](https://github.com/druxt/druxt.js/tree/${ref}/${registryFile})._
`

  return { data, page }
}
