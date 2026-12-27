// The page title and frontmatter rules, ported from 1.x docgen's writeTemplateData().

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
const pascal = (s) => s.split(/[^a-zA-Z0-9]+/).filter(Boolean).map(cap).join('')
const baseName = (file) => file.split('/').pop().replace(/\.[^.]+$/, '')

/**
 * @typedef {object} DocSymbol
 * @property {string} name - The exported name.
 * @property {boolean} [value] - Whether it is a class, function or variable, not a type or a re-export.
 * @property {boolean} [deprecated] - Whether it carries `@deprecated`.
 */

/**
 * Picks the symbol a page is titled after, as docgen titled a page after its root symbol.
 *
 * @param {string} file - The repo-relative source path, `packages/<pkg>/src/...`.
 * @param {DocSymbol[]} symbols - The file's exports, in source order.
 * @returns {DocSymbol | undefined} The title symbol, or undefined when the file or package names the page.
 */
export function titleSymbol(file, symbols) {
  if (/^packages\/[^/]+\/src\/index\.[cm]?[jt]s$/.test(file)) return undefined
  const subIndex = file.match(/^packages\/[^/]+\/src\/([^/]+)\/index\.[cm]?[jt]s$/)
  if (subIndex && subIndex[1] !== 'nuxt') return undefined

  // A default export has no name of its own.
  const named = symbols.filter((symbol) => symbol.name !== 'default')
  if (/\/store\.[cm]?[jt]s$/.test(file)) {
    const store = named.find((symbol) => /^use\w*Store$/.test(symbol.name))
    if (store) return store
  }
  const base = baseName(file).toLowerCase()
  // `client.ts` names `DruxtClient`, `useDruxtModule.ts` names `useDruxtModule`.
  return named.find((symbol) => [base, `druxt${base}`].includes(symbol.name.toLowerCase()))
    ?? named.find((symbol) => symbol.value)
    ?? named[0]
}

/**
 * Titles a page after its source file and the symbols that file exports.
 *
 * @param {string} file - The repo-relative source path, `packages/<pkg>/src/...`.
 * @param {DocSymbol[]} symbols - The file's exports, in source order.
 * @returns {string} The page title.
 */
export function titleFor(file, symbols) {
  // A package's index is titled after the package, not its first export.
  const packageIndex = file.match(/^packages\/([^/]+)\/src\/index\.[cm]?[jt]s$/)
  if (packageIndex) return cap(packageIndex[1])

  // A sub-directory index is titled after its role, except a Nuxt module's.
  const subIndex = file.match(/^packages\/([^/]+)\/src\/([^/]+)\/index\.[cm]?[jt]s$/)
  if (subIndex && subIndex[2] !== 'nuxt') return `${cap(subIndex[1])} ${subIndex[2]}`

  // A package's Nuxt module is titled after the package, as its module page is.
  const moduleFile = file.match(/^packages\/([^/]+)\/src\/module\.[cm]?[jt]s$/)
  if (moduleFile) return `${cap(moduleFile[1])} module`
  // A package's kit holds build-time helpers for other Druxt modules.
  const kitFile = file.match(/^packages\/([^/]+)\/src\/kit\.[cm]?[jt]s$/)
  if (kitFile) return `${cap(kitFile[1])} kit`

  const symbol = titleSymbol(file, symbols)
  if (!symbol) return pascal(baseName(file))
  // A store is titled after its store: `useDruxtRouterStore` is `DruxtRouterStore`.
  if (/\/store\.[cm]?[jt]s$/.test(file) && /^use\w*Store$/.test(symbol.name)) {
    return `Druxt${symbol.name.replace(/^use(Druxt)?/, '').replace(/Store$/, '')}Store`
  }
  return symbol.name
}

/**
 * Renders a page's frontmatter block.
 *
 * @param {object} page - The page.
 * @param {string} page.file - The repo-relative source path, for the title when none is given.
 * @param {string} [page.title] - The page title.
 * @param {boolean} [page.deprecated] - Whether the title symbol carries `@deprecated`.
 * @returns {string} The frontmatter, followed by a blank line.
 */
export function frontmatter({ file, title = titleFor(file, []), deprecated = false }) {
  return ['---', `title: ${title}`, ...(deprecated ? ['deprecated: true'] : []), '---', '', ''].join('\n')
}
