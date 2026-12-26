import { computed } from 'vue'
import type { ComputedRef } from 'vue'
import { ownValue } from '@druxt/client'
import type { DruxtClient } from '@druxt/client'
import { useNuxtApp, useState } from '#imports'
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
   * It is the language the build marked as the default, which is the language served with no prefix unless every
   * language has one. Undefined when the site has no languages.
   */
  defaultLangcode: ComputedRef<string | undefined>
}

/**
 * Gets the site's languages and their URL prefixes, as the build read them from Drupal, and the default language.
 *
 * The default language is the one Drupal answers an unprefixed request in. It is the language served with no prefix,
 * unless every language has one. A page at an unprefixed path is in that language, whatever the langcode of the
 * entity it shows.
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
