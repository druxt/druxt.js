import { computed, defineComponent, h } from 'vue'
import { useAsyncData, useNuxtApp } from '#imports'
import { druxtLink, useDruxtClasses } from '@druxt/core/runtime'
import { druxtBlockProps } from '../../props'
import { useDruxtBlockLabel } from '../../utils/label'
import { useLanguageSwitcher } from '../../utils/switcher'
import { systemPathOf } from '../../utils/system-path'

/** A translation of the route's entity: its alias, and the langcode Drupal answered in. */
interface Translation {
  alias?: string
  langcode?: string
}

/**
 * The default for the language switcher block, `language_block:<type>`.
 *
 * It renders a `ul.druxt-language-switcher`, with a link for each language the build read. A link is labelled as
 * Drupal labels the language, such as `Spanish`. The link of the current language has `aria-current="true"`.
 *
 * Drupal holds no native name for a language, such as `Español`. A site that wants one maps it in a wrapper of its
 * own.
 *
 * Where each link goes:
 *
 * - On an entity's page, it goes to the entity's alias in that language. The alias is read under each language's
 *   prefix, with only the `path` and `langcode` fields.
 * - A translation with no alias links to its canonical path, such as `/es/taxonomy/term/5`.
 * - A language the entity has no translation in links to the canonical path under that prefix, such as `/es/node/1`.
 *   The link has the class `druxt-language-switcher__link--untranslated`.
 * - On any other page, each link swaps the prefix.
 *
 * It has no root element of its own. The block renders its element around it.
 */
export default defineComponent({
  name: 'DruxtBlockLanguageBlock',
  druxtBlockDefault: true,
  druxtRootless: true,
  props: {
    ...druxtBlockProps,
    /** The block's language, the current one. It is the site's default language when not set. */
    langcode: { type: String, default: undefined },
  },
  setup(props) {
    const nuxtApp = useNuxtApp()
    const classes = useDruxtClasses()
    const { entity, languages, current: currentOf, linked } = useLanguageSwitcher()

    // The page's language. A module on a page in the default language has no langcode.
    const current = computed(() => currentOf(props.langcode))

    // The translation of the route's entity in each language. They are read once for each entity, and sent in the
    // payload. A language whose read fails gets no translation.
    const { data: translations } = useAsyncData<Record<string, Translation>>(
      () => `druxt:language-switcher:${entity.value?.uuid || '-'}`,
      async () => {
        const target = entity.value
        if (!target) return {}
        const type = `${target.type}--${target.bundle}`
        const query = `fields[${type}]=path,langcode`
        const read = await Promise.all(languages.value.map(async (language): Promise<[string, Translation]> => {
          try {
            // The client gives the langcode its prefix. An empty prefix would ask for the default language, which can
            // be another one.
            const { data } = await nuxtApp.$druxt.getResource(type, target.uuid!, query, language.langcode)
            const attributes = (data.attributes || {}) as { langcode?: string, path?: { alias?: string } }
            return [language.langcode, { alias: attributes.path?.alias, langcode: attributes.langcode }]
          } catch {
            return [language.langcode, {}]
          }
        }))
        return Object.fromEntries(read)
      },
      { watch: [() => entity.value?.uuid], default: () => ({}) },
    )

    const labelled = useDruxtBlockLabel()

    return () => {
      const target = entity.value
      const list = classes({ element: 'language-switcher' })
      const item = classes({ element: 'language-switcher', part: 'language-item' })

      const items = linked(props.langcode).map(({ language, prefix, path }) => {
        let to = path
        let untranslated = false

        if (target) {
          const translation = translations.value?.[language.langcode]

          // A translation links to its alias, or to its own canonical path without one. A language with no
          // translation links to the canonical path, and the link is marked as untranslated.
          untranslated = translation?.langcode !== language.langcode
          to = `${prefix}${!untranslated && translation?.alias ? translation.alias : systemPathOf(target)}`
        }

        const link = classes({ element: 'language-switcher', part: 'language-link', ...(untranslated ? { variant: 'untranslated' } : {}) })
        const attrs = {
          ...(link.length ? { class: link } : {}),
          hreflang: language.langcode,
          ...(language.langcode === current.value ? { 'aria-current': 'true' } : {}),
        }
        return h('li', { key: language.langcode, ...(item.length ? { class: item } : {}) }, [druxtLink(to, attrs, language.label || language.langcode)])
      })
      // A page of the site's own that no language has under its prefix is given no switcher. A site with no languages
      // to list keeps what it rendered before.
      if (!items.length && languages.value.length) return undefined
      return labelled(props.block, [h('ul', list.length ? { class: list } : {}, items)])
    }
  },
})
