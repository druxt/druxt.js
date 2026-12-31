// Reads the 1.x API reference, as druxt-docgen wrote it into llms-full.txt,
// into an inventory: each documented symbol and member, whether it has a
// description, its described parameters and its examples.

/**
 * Splits the API part into pages, one per `Source:` URL.
 *
 * @param {string} text - The whole llms-full.txt.
 * @returns {{ url: string, body: string }[]} The API pages.
 */
export function apiPages(text) {
  const start = text.indexOf('\n# API\n')
  const api = start === -1 ? text : text.slice(start)
  const pages = []
  const re = /^Source: (https:\/\/druxtjs\.org\/api\/\S+)$/gm
  const marks = [...api.matchAll(re)]
  for (const [i, mark] of marks.entries()) {
    const end = i + 1 < marks.length ? marks[i + 1].index : api.length
    pages.push({ url: mark[1], body: api.slice(mark.index, end) })
  }
  return pages
}

/** The cells of a table's row. A pipe with a backslash before it is a cell's own. */
const cells = (row) => row.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map((cell) => cell.trim())

/**
 * The entries of one page: every `<a name>` anchor jsdoc2md writes, with what
 * follows it up to the next anchor.
 *
 * @param {{ url: string, body: string }} page - An API page.
 * @returns {object[]} One entry per documented symbol or member.
 */
export function pageEntries(page) {
  const pkg = page.url.replace('https://druxtjs.org/api/packages/', '').split('/')[0]
  const anchors = [...page.body.matchAll(/^<a name="([^"]+)"><\/a>$/gm)]
  const entries = []
  for (const [i, anchor] of anchors.entries()) {
    const end = i + 1 < anchors.length ? anchors[i + 1].index : page.body.length
    const chunk = page.body.slice(anchor.index, end)
    const lines = chunk.split('\n').slice(1)
    const heading = lines.findIndex((l) => /^#{2,4} /.test(l))
    const rest = lines.slice(heading + 1)
    // The description: prose before the first table, tag line or example.
    const description = rest
      .slice(0, rest.findIndex((l) => /^(\||\*\*|```|\* \[|<a )/.test(l)) >>> 0)
      .join(' ').trim()
    // Rows of parameter tables only: jsdoc2md also writes Properties tables.
    const params = []
    for (const [, head, body] of chunk.matchAll(/^(\| Param \|.*)\n\| ---.*\n((?:\|.*\n?)*)/gm)) {
      const column = cells(head).indexOf('Description')
      params.push(...body.trimEnd().split('\n').map((row) => cells(row)[column] || ''))
    }
    entries.push({
      package: pkg,
      id: normalise(anchor[1]),
      description: description.length > 0,
      params: params.length,
      describedParams: params.filter(Boolean).length,
      examples: (chunk.match(/^\*\*Example\*\*/gm) || []).length,
    })
  }
  return entries
}

/**
 * A jsdoc2md anchor as a comparable id: `module_DruxtEntity.props.mode` and
 * `DruxtClient+getResource` become `DruxtEntity.props.mode` and
 * `DruxtClient.getResource`.
 *
 * @param {string} anchor - The anchor name.
 */
export function normalise(anchor) {
  return anchor
    .replace(/^module_/, '')
    .replace(/^new_(\w+)_new$/, '$1.constructor')
    .replace(/[+~#]/g, '.')
    .replace(/\.{2,}/g, '.')
}
