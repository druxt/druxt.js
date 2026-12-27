// Roots the relative links TypeDoc writes at the routes druxtjs.org serves, as 1.x docgen rooted every link.
import { posix } from 'node:path'

// A target may hold one level of balanced parentheses, `(a(b))`, and no deeper.
const link = /\]\(<?((?:[^()\s>]|\([^()\s]*\))+)>?((?:\s+"[^"]*")?)\)/g

/**
 * The site route of a page: no `.md`, and no trailing `/index` or `/README`.
 *
 * @param {string} path - The page path or a link path, `/api/packages/core/index.md`.
 * @returns {string} The route, `/api/packages/core`.
 */
export function routeOf(path) {
  return path.replace(/\.md$/, '').replace(/\/(?:index|README)$/, '') || '/'
}

/**
 * Rewrites each relative link of a page to an absolute route, keeping the anchor. Links in code spans and fences, external links and absolute links stay as written.
 *
 * @param {string} contents - The page's markdown.
 * @param {string} page - The page path below the content directory, `api/packages/core/index.md`.
 * @returns {string} The markdown with rooted links.
 */
export function routeLinks(contents, page) {
  const dir = posix.dirname(`/${page}`)
  return contents
    .split(/(^(?:```|~~~)[^\n]*\n[\s\S]*?\n(?:```|~~~)[ \t]*$|`[^`\n]*`)/gm)
    .map((part, i) => i % 2 ? part : part.replace(link, (match, target, title) => {
      if (/^(?:[a-z][a-z0-9+.-]*:|[#/])/i.test(target)) return match
      const [path, hash] = target.split('#')
      return `](${routeOf(posix.resolve(dir, path))}${hash === undefined ? '' : `#${hash}`}${title})`
    }))
    .join('')
}
