import { trimEndSlashes } from '@druxt/core/routes'

/**
 * Gets the path that a catch-all page owns.
 *
 * It is `/writing` for `/writing/:slug(.*)*`, and empty for a root catch-all, `/:slug(.*)*`.
 *
 * @param path - The page's route path.
 * @returns The owned path, or undefined for a page that is not a catch-all.
 */
export const catchAllPrefix = (path: string): string | undefined => {
  const match = /^((?:\/[^/:()*]+)*)\/:[a-z_]+\(\.\*\)\*?$/i.exec(path)
  return match ? match[1] : undefined
}

/**
 * Drops the site's own pages from Nuxt's page list, in place.
 *
 * A site's own page has its file in one of the site's pages directories. A page that a module registered, such as
 * core's sign-in and callback pages, has its file elsewhere and is kept.
 *
 * @param pages - Nuxt's page list, as the `pages:extend` hook gives it.
 * @param dirs - The pages directory of the site and of each layer, as absolute paths.
 */
export const dropSitePages = <T extends { file?: string }>(pages: T[], dirs: string[]): void => {
  const roots = dirs.map((dir) => `${trimEndSlashes(dir.replace(/\\/g, '/'))}/`)
  for (let i = pages.length - 1; i >= 0; i--) {
    const file = pages[i]!.file?.replace(/\\/g, '/')
    if (file && roots.some((root) => file.startsWith(root))) pages.splice(i, 1)
  }
}

/**
 * Writes a prefix as text in a route's path.
 *
 * Vue Router reads `:` as the start of a parameter and `\\` as an escape, and the rest as syntax after a parameter.
 */
const literal = (text: string): string => text.replace(/[\\:*?+()]/g, '\\$&')

/** The route path of a language's pages: its front page and every path below it. The prefix is a whole segment. */
const under = (prefix: string): string => `/${literal(prefix)}/:pathMatch(.*)*`

/**
 * Gets the other ways a URL can write a prefix.
 *
 * A browser percent-encodes a prefix outside ASCII, and Vue Router matches a path as it is written. So `français` is
 * also `fran%C3%A7ais`, and a prefix that Drupal wrote percent-encoded is also its decoded text.
 */
const otherSpellings = (prefix: string): string[] => {
  let decoded = prefix
  try {
    decoded = decodeURIComponent(prefix)
  } catch {
    // Not percent-encoded text, so it is used as written.
  }
  return [...new Set([decoded, encodeURI(decoded)])].filter((spelling) => spelling !== prefix)
}

/** A page of the router module: a language's route, or the wildcard. */
export interface DruxtRouterPage {
  name: string
  path: string
  alias?: string[]
  file: string
  meta: Record<string, unknown>
}

/**
 * Builds the router module's pages: one for each language Drupal serves under a URL prefix, then the wildcard.
 *
 * @param languages - The languages, each with its langcode and its URL prefix. A language with no prefix gets no page.
 *   A prefix outside ASCII gets its other spellings as aliases.
 * @param file - The page component's file.
 * @param meta - The meta every page gets.
 * @returns The pages, in the order they are added.
 */
export const routerPages = (languages: { langcode: string, prefix: string }[], file: string, meta: Record<string, unknown>): DruxtRouterPage[] => {
  const pages: DruxtRouterPage[] = []
  for (const { langcode, prefix } of languages) {
    if (!prefix) continue
    const alias = otherSpellings(prefix).map(under)
    pages.push({ name: `druxt-router__${langcode}`, path: under(prefix), ...(alias.length ? { alias } : {}), file, meta: { ...meta, langcode } })
  }
  pages.push({ name: 'druxt-router', path: '/:pathMatch(.*)*', file, meta })
  return pages
}

