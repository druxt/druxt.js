import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { ownValue, servedLangcode } from '@druxt/client'
import type { DruxtClient } from '@druxt/client'
import { useNuxtApp, useRoute, useState } from '#imports'
import { languages as built } from '#druxt/languages'

/** The Nuxt state that holds the site's languages, as the build read them. */
export const DRUXT_LANGUAGES_STATE = 'druxt:languages'

/** A Drupal language and the URL prefix it is served under. The prefix is empty for none. */
export interface DruxtSiteLanguage {
  langcode: string
  prefix: string
  /** Set on the default language, the one a request without a langcode asks for. */
  default?: true
  /**
   * The language's label, as Drupal names it in its own language, such as `Spanish`.
   *
   * It is not the language's native name, such as `Español`. Drupal's configurable language holds none.
   */
  label?: string
}

/** What `useDruxtLanguages()` returns. */
export interface UseDruxtLanguages {
  /** The site's languages, each with its URL prefix. */
  languages: ComputedRef<DruxtSiteLanguage[]>
  /**
   * The langcode of the site's default language: the one a request without a langcode asks for.
   *
   * It is `druxt.defaultLangcode` when that is set. Otherwise it is the language the build marked as the default: the
   * one served with no prefix, or the one Drupal answers in when every language has a prefix. Undefined when the site
   * has no languages.
   */
  defaultLangcode: ComputedRef<string | undefined>
}

/**
 * Gets the site's languages and their URL prefixes, as the build read them from Drupal, and the default language.
 *
 * The `druxt.prefixes` option goes over the prefixes. The default language is the one a request without a langcode
 * asks for. A page at an unprefixed path is in the language served with no prefix, whatever the langcode of the entity
 * it shows. That is the default language too, unless `druxt.defaultLangcode` names a language under a prefix.
 *
 * @example @lang ts
 * const { defaultLangcode } = useDruxtLanguages()
 * const lang = route.meta.langcode || defaultLangcode.value
 */
export const useDruxtLanguages = (): UseDruxtLanguages => {
  const state = useState<DruxtSiteLanguage[]>(DRUXT_LANGUAGES_STATE, () => built)
  // The client has the site's `prefixes` and `defaultLangcode` options over the build's list. Either can be set when
  // the site starts, and the client's are the ones every request and link follows. So the list follows them too.
  const site = (useNuxtApp().$druxt as DruxtClient | undefined)?.options
  const languages = computed(() => {
    const prefixes = site?.prefixes
    const listed = state.value.map((language) => {
      const prefix = ownValue(prefixes, language.langcode)
      return typeof prefix !== 'string' || prefix === language.prefix ? language : { ...language, prefix }
    })
    // A language only the option names has a prefix and no entry yet.
    const added = Object.entries(prefixes || {}).filter(([langcode, prefix]) => typeof prefix === 'string' && !state.value.some((language) => language.langcode === langcode))
    return added.length ? [...listed, ...added.map(([langcode, prefix]) => ({ langcode, prefix }))] : listed
  })
  return {
    languages,
    defaultLangcode: computed(() => site?.defaultLangcode || (state.value.find((language) => language.default) || languages.value.find((language) => language.prefix === ''))?.langcode),
  }
}

/**
 * Gets the language of a module on the page: the langcode it is given, else the page's.
 *
 * The page's language is the one served at its URL. It is the route's `meta.langcode`, as a language route has it.
 * Without one, it is the language served at the path's prefix, when that is not the default language, as on a site
 * whose `defaultLangcode` names a language under a prefix and serves another with none. Otherwise it is undefined, and a
 * read goes to the default language.
 *
 * Call it in `setup()`.
 *
 * @param given - The module's own langcode, such as its `langcode` prop.
 * @returns The langcode, or undefined for the default language.
 *
 * @example @lang ts
 * const lang = useDruxtPageLangcode(() => props.langcode)
 */
export const useDruxtPageLangcode = (given: () => string | undefined = () => undefined): ComputedRef<string | undefined> => {
  const route = useRoute()
  const client = useNuxtApp().$druxt as DruxtClient | undefined
  return computed(() => given() || (route.meta.langcode as string | undefined) || (client ? servedLangcode(route.path, client.options) : undefined))
}

