import { joinURL } from 'ufo'
import { druxtPrefixPaths } from '@druxt/core/kit'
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

/** A page as Nuxt's page list has it, with the pages nested in it. */
interface NestedPage<T> {
  path: string
  children?: T[]
}

/**
 * Finds the catch-all pages of a page list, with the path that each one owns.
 *
 * A page nested in another has a path relative to it, unless its path starts with a `/`. The pages nested in a
 * catch-all page are under the path it owns already, and are left out.
 *
 * @param pages - Nuxt's page list, as the `pages:extend` hook gives it.
 * @param parent - The full path of the page the list is nested in.
 * @returns Each catch-all page and its owned path, as `catchAllPrefix()` gives it.
 */
export const catchAllPages = <T extends NestedPage<T>>(pages: T[], parent = '/'): { page: T, owned: string }[] => pages.flatMap((page) => {
  const path = page.path.startsWith('/') ? page.path : joinURL(parent, page.path)
  const owned = catchAllPrefix(path)
  return owned === undefined ? catchAllPages(page.children || [], path) : [{ page, owned }]
})

/**
 * Drops the site's own pages from Nuxt's page list, in place.
 *
 * A site's own page has its file in one of the site's pages directories. A page that a module registered, such as
 * core's sign-in and callback pages, has its file elsewhere and is kept. The pages nested in a kept page are read the
 * same way. A page nested in a dropped one goes with it.
 *
 * @param pages - Nuxt's page list, as the `pages:extend` hook gives it.
 * @param dirs - The pages directory of the site and of each layer, as absolute paths.
 */
export const dropSitePages = <T extends { file?: string, children?: T[] }>(pages: T[], dirs: string[]): void => {
  const roots = dirs.map((dir) => `${trimEndSlashes(dir.replace(/\\/g, '/'))}/`)
  for (let i = pages.length - 1; i >= 0; i--) {
    const { file, children } = pages[i]!
    const path = file?.replace(/\\/g, '/')
    if (path && roots.some((root) => path.startsWith(root))) pages.splice(i, 1)
    else if (children) dropSitePages(children, dirs)
  }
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
    // A language's front page and every path below it. The prefix is a whole segment.
    pages.push({ name: `druxt-router__${langcode}`, ...druxtPrefixPaths(prefix, '/:pathMatch(.*)*'), file, meta: { ...meta, langcode } })
  }
  pages.push({ name: 'druxt-router', path: '/:pathMatch(.*)*', file, meta })
  return pages
}

