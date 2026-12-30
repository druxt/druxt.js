import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { useNuxtApp, useRoute, useRouter } from '#imports'
import { prefixPath, withoutPrefix } from '@druxt/client'
import { getDruxtStores } from '@druxt/core/registry'
import { useDruxtLanguages } from '@druxt/core/runtime'
import type { DruxtSiteLanguage } from '@druxt/core/runtime'

/** The parts of the route's entity that the switcher reads: its type, bundle, internal id and uuid. */
export interface RouteEntity {
  type?: string
  bundle?: string
  id?: string
  uuid?: string
}

/** A language the switcher links, with the page's path under the language's prefix. */
export interface SwitcherLanguage {
  language: DruxtSiteLanguage
  /** The start of a path in the language, such as `/es`, or nothing. */
  prefix: string
  /** The page's path with the prefix swapped. */
  path: string
}

/** What `useLanguageSwitcher()` returns. */
export interface LanguageSwitcher {
  /** The route's entity, when the router resolved one. */
  entity: ComputedRef<RouteEntity | undefined>
  /** Every language of the site. */
  languages: ComputedRef<DruxtSiteLanguage[]>
  /** The page's language. */
  current: (langcode?: string) => string | undefined
  /** The languages the page has a link for. */
  linked: (langcode?: string) => SwitcherLanguage[]
  /** Whether the site has languages and the page has a link for none of them. */
  empty: (langcode?: string) => boolean
}

/**
 * Gets the languages the switcher links on the current page.
 *
 * The switcher's wrapper renders them, and `DruxtBlock` reads whether there are none, so the two agree.
 *
 * Call it in `setup()`. Each function takes the language the block renders in.
 *
 * @returns The route's entity, the languages, and the functions that read them for the page.
 */
export const useLanguageSwitcher = (): LanguageSwitcher => {
  const nuxtApp = useNuxtApp()
  const route = useRoute()
  const router = useRouter()
  const { languages, defaultLangcode } = useDruxtLanguages()

  // Whether a route is druxt-router's wildcard, which asks Drupal for the path. Its name is `druxt-router`, or
  // `druxt-router__<langcode>` under a language's prefix. Blocks never depend on the router.
  const asksDrupal = (name: unknown): boolean => /^druxt-router(?:__|$)/.test(String(name ?? ''))

  // The router's store, when @druxt/router is installed. It has the route's entity. Blocks never depend on the
  // router.
  const useRouterStore = getDruxtStores().druxtRouter
  const routerStore = useRouterStore ? useRouterStore(nuxtApp.$pinia) as { route?: { entity?: RouteEntity } } : undefined
  const entity = computed<RouteEntity | undefined>(() => {
    const found = routerStore?.route?.entity
    return found?.type && found.bundle && found.uuid ? found : undefined
  })

  // A module on a page in the default language has no langcode.
  const current = (langcode?: string): string | undefined => langcode || defaultLangcode.value

  const linked = (langcode?: string): SwitcherLanguage[] => {
    // The page's path without its language's prefix. The route's path is percent-encoded, so the prefix is compared
    // decoded.
    const bare = withoutPrefix(route.path, languages.value.find((language) => language.langcode === current(langcode))?.prefix ?? current(langcode))
    return languages.value.map((language) => {
      const prefix = prefixPath(language.prefix)
      return { language, prefix, path: `${prefix}${bare === '/' ? '' : bare}` || '/' }
    // A site's own page is no Drupal route. The same path under another language's prefix is a page only when the site
    // made one. Where it did not, the wildcard would ask Drupal and get a 404, so there is no link.
    }).filter(({ path }) => !!entity.value || asksDrupal(route.name) || path === route.path || !asksDrupal(router.resolve(path).name))
  }

  return { entity, languages, current, linked, empty: (langcode) => !!languages.value.length && !linked(langcode).length }
}
