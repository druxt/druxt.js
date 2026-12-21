const cap = (text) => text.charAt(0).toUpperCase() + text.slice(1)

// The id a Markdown renderer gives a heading from its text, as GitHub and the
// docs site do. It is the text in lower case without punctuation, with a hyphen
// for each space.
const slug = (heading) =>
  heading
    .toLowerCase()
    .replace(/[^a-z0-9 _-]/g, '')
    .replace(/ /g, '-')

// The longest description a search result shows in full.
const DESCRIPTION_LENGTH = 160

// What the description calls a kind of deprecation it counts rather than names:
// every kind a record may have.
const KINDS = {
  argument: ['an argument', 'arguments'],
  behaviour: ['a behaviour', 'behaviours'],
  class: ['a class', 'classes'],
  component: ['a component', 'components'],
  composable: ['a composable', 'composables'],
  function: ['a function', 'functions'],
  method: ['a method', 'methods'],
  mixin: ['a mixin', 'mixins'],
  option: ['an option', 'options'],
  prop: ['a prop', 'props'],
  'store-action': ['a store action', 'store actions'],
  'store-mutation': ['a store mutation', 'store mutations'],
  wrapper: ['a wrapper', 'wrappers'],
}

// Compare two versions, newest first.
const newest = (a, b) => {
  const [x, y] = [a, b].map((v) => `${v || 0}`.split('.').map(Number))
  const i = [0, 1, 2].find((n) => (x[n] || 0) !== (y[n] || 0))
  return i === undefined ? 0 : (y[i] || 0) - (x[i] || 0)
}

// Join a list as prose: "a, b and c".
const prose = (items) =>
  items.length > 1
    ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
    : items.join('')

/**
 * Describe the page by its package and what that package has deprecated, so no
 * two packages' pages describe themselves the same way.
 *
 * The records are grouped by kind. The kinds with the fewest records are named
 * first, so one mixin is not lost behind sixteen components, and among kinds of
 * the same size the newest deprecation comes first. A kind whose names would
 * make the description too long for a search result is counted instead, as
 * "16 components" or "a method", never as "1 more", after the kinds it names.
 * When even the counts are too long, the description counts the deprecations.
 *
 * @param {string} pkg - The package name.
 * @param {Object[]} records - The deprecations, with `kind`, `since` and `subject` as inline Markdown.
 *
 * @returns {string} The description, as plain text.
 */
const pageDescription = (pkg, records) => {
  const lead = `Deprecated in ${pkg}: `
  const tail = `. The version that removes ${records.length > 1 ? 'each' : 'it'}, and what to use instead.`
  const kinds = new Map()
  records.forEach((record, index) => {
    const group = kinds.get(record.kind) || {
      kind: record.kind,
      index,
      since: record.since,
      names: [],
    }
    group.names.push(record.subject.replace(/`/g, ''))
    if (newest(record.since, group.since) < 0) group.since = record.since
    kinds.set(record.kind, group)
  })
  const groups = [...kinds.values()].sort(
    (a, b) =>
      a.names.length - b.names.length ||
      newest(a.since, b.since) ||
      a.index - b.index,
  )
  const count = ({ kind, names }) => {
    const [one, many] = KINDS[kind] || ['one more', 'more']
    return names.length > 1 ? `${names.length} ${many}` : one
  }
  const describe = (named) =>
    lead +
    prose([
      ...groups
        .filter((group) => named.includes(group))
        .flatMap((group) => group.names),
      ...groups.filter((group) => !named.includes(group)).map(count),
    ]) +
    tail
  // Naming a kind takes its count out, so a kind that did not fit can fit
  // once a later one is named: go over the kinds again until none is added.
  const named = []
  for (let added = true; added;) {
    added = false
    for (const group of groups) {
      if (
        !named.includes(group) &&
        describe([...named, group]).length <= DESCRIPTION_LENGTH
      ) {
        named.push(group)
        added = true
      }
    }
  }
  const described = describe(named)
  return described.length <= DESCRIPTION_LENGTH
    ? described
    : `${lead}${records.length} deprecations${tail}`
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
export const buildDeprecations = ({
  registry,
  version,
  ref,
  sources,
  apiRoutes = {},
  descriptions = {},
  intro = '',
}) => {
  const url = (id) =>
    `https://druxtjs.org/modules/${registry.module}/deprecations#${id}`

  const sourceOf = (id) => {
    const tagged = sources.filter(({ text }) =>
      text.includes(`/modules/${registry.module}/deprecations#${id}\n`),
    )
    const warns = sources.filter(({ text }) =>
      text.includes(`deprecated('${id}')`),
    )
    // A symbol is tagged where it is defined and where it is exported again,
    // and it warns where it is defined.
    return (
      (tagged.find((o) => warns.includes(o)) || tagged[0] || warns[0] || {})
        .file || null
    )
  }

  const deprecations = Object.entries(registry.deprecations).map(
    ([id, record]) => {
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
    },
  )

  const data = {
    schema: 1,
    package: registry.package,
    line: '0.x',
    version,
    deprecations,
    removed: [],
  }

  const title =
    registry.module === 'druxt' ? 'Druxt core' : `Druxt${cap(registry.module)}`
  const versioned = (number) => `\`${registry.package}:${number}\``
  const entries = deprecations.map((o) =>
    [
      // An anchor that repeats the heading's own id would put the id on the
      // page twice.
      slug(o.subject) !== o.id && `<a id="${o.id}"></a>`,
      `## ${o.subject}`,
      o.message
        ? `> [${registry.package}] ${o.message} See ${url(o.id)}`
        : 'Nothing is printed when it is used.',
      `**Deprecated in:** ${versioned(o.since)}  \n**Removed in:** ${o.removal ? versioned(o.removal) : 'Not set'}`,
      o.replacement,
      o.description,
      [
        o.apiPage && `[API reference](${o.apiPage})`,
        o.source &&
          `Source: [\`${o.source}\`](https://github.com/druxt/druxt.js/tree/${ref}/${o.source})`,
      ]
        .filter(Boolean)
        .join(' · '),
    ]
      .filter(Boolean)
      .join('\n\n'),
  )

  const registryFile = `packages/${registry.module}/src/deprecations.json`
  const page = `---
title: ${title} deprecations
description: '${pageDescription(registry.package, deprecations).replace(/'/g, "''")}'
---

${[
  [
    '| Deprecated | Since | Removed in | Use instead |',
    '| --- | --- | --- | --- |',
    ...deprecations.map(
      (o) =>
        `| [${o.subject}](#${o.id}) | \`${o.since}\` | ${o.removal ? `\`${o.removal}\`` : 'Not set'} |${o.replacement ? ` ${o.replacement} |` : ' |'}`,
    ),
  ].join('\n'),
  intro.trim(),
  ...entries,
]
  .filter(Boolean)
  .join('\n\n')}

* * *

_Note: The contents of this file were automatically generated from [\`${registryFile}\`](https://github.com/druxt/druxt.js/tree/${ref}/${registryFile})._
`

  return { data, page }
}
