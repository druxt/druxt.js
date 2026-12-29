import { computed, defineComponent, h } from 'vue'
import { useAsyncData, useNuxtApp, useRoute, useRouter } from '#imports'
import { getDruxtStores } from '@druxt/core/registry'
import { ownValue } from '@druxt/core/routes'
import { druxtLink, useDruxtClasses, useDruxtLanguages } from '@druxt/core/runtime'
import { druxtBlockProps } from '../../props'
import { useDruxtBlockLabel } from '../../utils/label'

/** The parts of the route's entity that the switcher reads: its type, bundle, internal id and uuid. */
interface RouteEntity {
  type?: string
  bundle?: string
  id?: string
  uuid?: string
}

/** The start of the canonical path, for each of core's entity types whose path is not `/<type>/<id>`. */
const CANONICAL: Readonly<Record<string, string>> = { taxonomy_term: '/taxonomy/term/' }

/**
 * Gets an entity's canonical path, as Drupal routes it.
 *
 * The paths are `/node/<id>`, `/taxonomy/term/<id>`, `/media/<id>` and `/user/<id>`.
 *
 * @param entity - The route's entity.
 * @returns The path.
 */
const canonicalPath = (entity: RouteEntity): string => `${ownValue(CANONICAL, entity.type!) || `/${entity.type}/`}${entity.id}`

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
    const route = useRoute()
    const router = useRouter()

    // Whether a route is druxt-router's wildcard, which asks Drupal for the path. Its name is `druxt-router`, or
    // `druxt-router__<langcode>` under a language's prefix. Blocks never depend on the router.
    const asksDrupal = (name: unknown): boolean => /^druxt-router(?:__|$)/.test(String(name ?? ''))
    const classes = useDruxtClasses()
    const { languages, defaultLangcode } = useDruxtLanguages()

    // The page's language. A module on a page in the default language has no langcode.
    const current = computed(() => props.langcode || defaultLangcode.value)

    // The router's store, when @druxt/router is installed. It has the route's entity. Blocks never depend on the
    // router.
    const useRouterStore = getDruxtStores().druxtRouter
    const routerStore = useRouterStore ? useRouterStore(nuxtApp.$pinia) as { route?: { entity?: RouteEntity } } : undefined
    const entity = computed<RouteEntity | undefined>(() => {
      const found = routerStore?.route?.entity
      return found?.type && found.bundle && found.uuid ? found : undefined
    })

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

    /** The page's path without its language's prefix. */
    const bare = computed(() => {
      const prefix = languages.value.find((language) => language.langcode === current.value)?.prefix ?? current.value
      const path = route.path
      if (prefix && (path === `/${prefix}` || path.startsWith(`/${prefix}/`))) return path.slice(prefix.length + 1) || '/'
      return path
    })

    const labelled = useDruxtBlockLabel()

    return () => {
      const target = entity.value
      const list = classes({ element: 'language-switcher' })
      const item = classes({ element: 'language-switcher', part: 'language-item' })

      const items = languages.value.map((language) => {
        const prefix = language.prefix ? `/${language.prefix}` : ''
        let to = `${prefix}${bare.value === '/' ? '' : bare.value}` || '/'
        let untranslated = false

        // A site's own page is no Drupal route. The same path under another language's prefix is a page only when
        // the site made one. Where it did not, the wildcard would ask Drupal and get a 404, so there is no link.
        if (!target && !asksDrupal(route.name) && to !== route.path && asksDrupal(router.resolve(to).name)) return undefined

        if (target) {
          const translation = translations.value?.[language.langcode]

          // A translation links to its alias, or to its own canonical path without one. A language with no
          // translation links to the canonical path, and the link is marked as untranslated.
          untranslated = translation?.langcode !== language.langcode
          to = `${prefix}${!untranslated && translation?.alias ? translation.alias : canonicalPath(target)}`
        }

        const link = classes({ element: 'language-switcher', part: 'language-link', ...(untranslated ? { variant: 'untranslated' } : {}) })
        const attrs = {
          ...(link.length ? { class: link } : {}),
          hreflang: language.langcode,
          ...(language.langcode === current.value ? { 'aria-current': 'true' } : {}),
        }
        return h('li', { key: language.langcode, ...(item.length ? { class: item } : {}) }, [druxtLink(to, attrs, language.label || language.langcode)])
      }).filter((link) => !!link)
      // A page of the site's own that no language has under its prefix is given no switcher. A site with no languages
      // to list keeps what it rendered before.
      if (!items.length && languages.value.length) return undefined
      return labelled(props.block, [h('ul', list.length ? { class: list } : {}, items)])
    }
  },
})
