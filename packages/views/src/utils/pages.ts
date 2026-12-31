import { druxtPrefixPaths } from '@druxt/core/kit'
import type { DruxtViewPage } from '../runtime/types'

/** A route for Nuxt's page list. */
export interface DruxtViewPageRoute {
  name: string
  path: string
  alias?: string[]
  file: string
  meta: { druxtView: DruxtViewPage, langcode?: string }
}

/**
 * Builds the routes of `druxt.views.pages`.
 *
 * Each pattern gets one route, and one more under the prefix of each language Drupal serves prefixed, with that
 * language's langcode in its meta, as the router module's routes have it. The prefix is text in the path, and a
 * prefix outside ASCII gets its other spellings as aliases, as on the router module's routes.
 *
 * @param pages - The patterns and their pages.
 * @param languages - The site's languages, each with the prefix it is served at.
 * @param file - The page component's file.
 * @returns The routes.
 * @throws When a pattern does not start with `/`, or its page names no view.
 */
export const viewPageRoutes = (pages: Record<string, DruxtViewPage>, languages: Array<{ langcode: string, prefix: string }>, file: string): DruxtViewPageRoute[] => {
  const routes: DruxtViewPageRoute[] = []
  for (const [index, [pattern, page]] of Object.entries(pages).entries()) {
    if (!pattern.startsWith('/')) throw new Error(`[druxt] druxt.views.pages: the pattern "${pattern}" has to start with "/".`)
    if (!page || typeof page.viewId !== 'string' || !page.viewId) throw new Error(`[druxt] druxt.views.pages: "${pattern}" needs a viewId.`)
    for (const { langcode, prefix } of languages) {
      if (prefix) routes.push({ name: `druxt-view-${index}__${langcode}`, ...druxtPrefixPaths(prefix, pattern), file, meta: { druxtView: page, langcode } })
    }
    routes.push({ name: `druxt-view-${index}`, path: pattern, file, meta: { druxtView: page } })
  }
  return routes
}
