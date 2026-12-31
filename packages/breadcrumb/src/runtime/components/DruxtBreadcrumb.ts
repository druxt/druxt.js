import { computed, defineComponent, h, provide, ref, shallowRef, toRaw, useId, watch } from 'vue'
import { createError, useNuxtApp, useRoute } from '#imports'
import { druxtLink, druxtModuleEmits, druxtModuleProps, useDruxtClasses, useDruxtLanguages, useDruxtModule, useDruxtPageLangcode } from '@druxt/core/runtime'
import type { DruxtModuleContext, DruxtModuleContract, DruxtModuleRun } from '@druxt/core/runtime'
import { useDruxtSettings } from '@druxt/core/settings'
import { getDruxtStores } from '@druxt/core/registry'
import { isMapKey, ownValue } from '@druxt/core/routes'
import type { DruxtMenuLink } from '@druxt/menu/tree'
import type { DruxtMenuTreeHelpers, useDruxtMenuStore } from '@druxt/menu/runtime'
import { useDruxtRouterStore } from '@druxt/router/runtime'
import type { DruxtStoredRoute } from '@druxt/router/runtime'
import { DRUXT_BREADCRUMB } from '../composables'
import { buildCrumbs, DRUXT_E10001, DRUXT_E10002, frontPageTitle, isFrontPath, normalPath, parentPaths, trailLevels } from '../crumbs'
import { systemPathOf } from '../utils/system-path'
import type { DruxtBreadcrumbLevel, DruxtBreadcrumbSettings, DruxtCrumb } from '../types'

/**
 * What the crumbs were last built from. The payload carries it.
 *
 * It holds the path and its prefix, and for a menu, where the menu is stored. These are references into the router
 * and menu stores. It holds the trail itself on a prerender only.
 */
interface DruxtBreadcrumbRead {
  source: 'path' | 'menu'
  path: string
  /** The URL prefix the trail is under, such as `uk`. It is unset for the unprefixed language. */
  lang?: string
  /** The trail's langcode, such as `en-gb`. It picks the home label, and the menu is read under it. */
  langcode?: string
  /** The menu's prefix and key in the menu store, as JSON. It is unset when the menu has no readable source. */
  key?: string
  /** The route entity's path under the prefix, such as `/es/node/7`. It marks a menu link to the entity itself. */
  systemPath?: string
  /** Whether the page is one of Druxt's own sign-in pages. Its trail is built from no route. */
  own?: boolean
  /**
   * The trail itself, on a prerender only.
   *
   * A generated site's client navigation loads a page's data but no store. So the restore renders these levels when
   * the stores lack what the references name.
   */
  copy?: DruxtBreadcrumbLevel[]
}

/** Makes a class attribute. It is left off when the list is empty. */
const classAttr = (names: string[]): { class?: string[] } => (names.length ? { class: names } : {})

/**
 * Whether a route is one the breadcrumb cannot build from.
 *
 * It is when there is no route, when the route is empty, and when Drupal failed to answer the lookup with a 5xx.
 */
const unreadable = (route: DruxtStoredRoute | undefined): boolean =>
  !route || !Object.keys(route).length || (!!route.error && route.error.statusCode >= 500)

/**
 * The DruxtBreadcrumb component renders a breadcrumb trail for the current page.
 *
 * By default it walks the path through Drupal's decoupled router. It looks up the page, then each path above it,
 * such as `/recipes` above `/recipes/pasta`.
 *
 * - The lookups run at once, not one after another.
 * - They go through the router store, so a page already resolved costs nothing.
 *
 * With `menu`, it reads that menu's active trail from the menu store, in place of the path. A page that is a link
 * of the menu then needs no router request.
 *
 * The home crumb comes first, unless `home` is false. It is labelled by `druxt.breadcrumb.homeLabel`, which is a
 * string or a map by langcode. It links to the front page under the URL language's prefix. The current page comes
 * last, without a link, with `aria-current="page"`.
 *
 * Without a wrapper of the site's, it renders this markup:
 *
 * - A `nav.druxt-breadcrumb`, labelled `Breadcrumb`.
 * - In it, an `ol.druxt-breadcrumb__items` of `li.druxt-breadcrumb__item`.
 * - In each item, an `a.druxt-breadcrumb__link` through `NuxtLink`, or the current page's text.
 * - An empty trail renders no element.
 *
 * A hydrated page rebuilds the trail from the stores, with no request.
 *
 * The `v-model` is the crumbs. A value given through it renders without a request.
 *
 * @slot default { crumbs } - The crumbs, or the template used in place of a wrapper component.
 *
 * @see https://druxtjs.org/modules/breadcrumb
 *
 * @example @lang vue
 * <DruxtBreadcrumb />
 *
 * @example <caption>Another path, without the home crumb</caption> @lang vue
 * <DruxtBreadcrumb path="/recipes/pasta" :home="false" />
 *
 * @example <caption>The main menu's active trail</caption> @lang vue
 * <DruxtBreadcrumb menu="main" />
 *
 * @example <caption>DruxtBreadcrumb wrapper component boilerplate, DruxtBreadcrumbDefault.vue</caption> @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtBreadcrumbProps)
 * const { crumbs } = useDruxtBreadcrumb(props)
 * </script>
 *
 * <template>
 *   <DruxtDebug :json="crumbs" />
 * </template>
 */
export default defineComponent({
  name: 'DruxtBreadcrumb',

  props: {
    ...druxtModuleProps,
    /**
     * Starts the trail with the home crumb.
     *
     * @example <caption>No home crumb</caption> @lang vue
     * <DruxtBreadcrumb :home="false" />
     */
    home: { type: Boolean, default: true },
    /**
     * The path to build the trail for. It is the current route's path when not set or empty.
     *
     * @example @lang vue
     * <DruxtBreadcrumb path="/en/recipes/borscht-with-pork-ribs" />
     */
    path: { type: String, default: undefined },
    /**
     * A menu's machine name, such as `main`.
     *
     * The menu's active trail then gives the crumbs, in place of the router. It needs `@druxt/menu`.
     */
    menu: { type: String, default: undefined },
  },

  // The module's events are spread, because Vue types `emits` as a mutable array.
  emits: [...druxtModuleEmits],

  setup(props) {
    // These are read here, in setup. A hook awaits outside the Nuxt context, where a composable throws.
    const nuxtApp = useNuxtApp()
    const route = useRoute()
    const druxtSettings = useDruxtSettings()
    const classes = useDruxtClasses()
    const routerStore = useDruxtRouterStore(nuxtApp.$pinia)

    // The menu store, when @druxt/menu is installed. Its plugin registers it. The breadcrumb never installs the menu.
    const useMenuStore = getDruxtStores().druxtMenu as typeof useDruxtMenuStore | undefined
    const menuStore = useMenuStore?.(nuxtApp.$pinia)
    // The menu's tree helpers, from the service its plugin provides. They are taken from there, not imported, so a
    // site with no menu trail needs no @druxt/menu. With no menu module there is no store either, and no trail to build.
    const menuTree = (nuxtApp as { $druxtMenu?: { tree?: DruxtMenuTreeHelpers } }).$druxtMenu?.tree
    const id = useId()
    const { languages } = useDruxtLanguages()

    /**
     * Finds the langcode and the URL prefix a trail is built in. Each is mapped to the other through the site's
     * languages.
     *
     * - The `langcode` prop comes first, with its prefix.
     * - For a `path` prop, it is the prefix that path starts with, and its langcode. A path with no prefix gives the
     *   unprefixed language.
     * - Otherwise it is the page's language.
     *
     * With no languages read, a langcode stands in for its prefix.
     */
    const trailLanguage = (pageLang: string | undefined, path: string): { langcode?: string, prefix?: string } => {
      const list = languages.value
      const prefixOf = (langcode: string): string => list.find((language) => language.langcode === langcode)?.prefix ?? langcode
      const langcodeOf = (prefix: string): string | undefined => list.find((language) => language.prefix === prefix)?.langcode
      if (props.langcode) return { langcode: props.langcode, prefix: prefixOf(props.langcode) || undefined }
      if (!props.path) return pageLang ? { langcode: pageLang, prefix: prefixOf(pageLang) || undefined } : {}
      const first = path.split('/')[1] || ''
      if (!list.length) return first && first === pageLang ? { langcode: first, prefix: first } : {}
      const langcode = first ? langcodeOf(first) : undefined
      return langcode ? { langcode, prefix: first } : { langcode: langcodeOf('') }
    }

    /** The trail's source: the path and the menu last read. The module's state sends it in the payload. */
    const read = ref<DruxtBreadcrumbRead | undefined>()

    /** Whether the trail renders the prerender's copy. It does when the restore found the stores lacked what it names. */
    const fromCopy = ref(false)

    // The module context, once a hook has it. With it, a store change after a read reaches the model.
    const module = shallowRef<DruxtModuleContext>()

    // The crumbs the parent gave through `v-model` render in place of the breadcrumb's own.
    let fetched: unknown
    const given = ref(0)
    const owned = ref(!!props.modelValue)
    watch(() => props.modelValue, (value) => {
      if (value && toRaw(value) !== toRaw(fetched)) {
        owned.value = true
        given.value++
      }
    })

    // Lets go of the crumbs a wrapper wrote, so the next read replaces them. The crumbs a parent gives stay.
    //
    // A write is noted after the tick it is made in. One made just before the change is still in the model alone, and
    // goes too.
    const release = () => {
      const value = module.value?.model.value
      if (props.modelValue || (!owned.value && (!value || toRaw(value) === toRaw(fetched)))) return
      owned.value = false
      fetched = value
    }
    if (import.meta.client) {
      // The crumbs the breadcrumb's wrapper wrote to the model render in place of its own too, as on 1.x. A bound
      // parent gets them first, and gives them back through the watcher above.
      watch(() => module.value?.model.value, (value) => {
        if (!value || toRaw(value) === toRaw(fetched) || toRaw(value) === toRaw(props.modelValue)) return
        owned.value = true
        given.value++
      })
      // Another path, menu or language replaces the crumbs a wrapper wrote. The watcher is synchronous, so the read
      // that follows the change finds them gone.
      const lang = useDruxtPageLangcode(() => props.langcode)
      watch([() => props.path || route.path, () => props.home, () => props.menu, lang], release, { flush: 'sync' })
    }

    const settings = () => druxtSettings.breadcrumb as Partial<DruxtBreadcrumbSettings> | undefined

    /** The menu's links, from the menu store. */
    const stored = computed<DruxtMenuLink[] | undefined>(() => {
      if (!read.value?.key) return undefined
      const [prefix, key] = JSON.parse(read.value.key) as [string, string]
      // The menu store's own links. A prefix can be any path segment, one every object inherits a member for too.
      return ownValue(ownValue(menuStore?.links, prefix), key)
    })

    /** The whole menu as a tree, with the trail marked for the path read. */
    const tree = computed<DruxtMenuLink[]>(() => {
      const source = read.value
      if (source?.source !== 'menu') return []
      if (!menuTree) return []
      return menuTree.markTrail(menuTree.buildTree(stored.value || []), { path: source.path, systemPath: source.systemPath, prefix: source.lang })
    })

    /** The levels of the trail. They are built from the stores, or are the given crumbs. */
    const levels = computed<DruxtBreadcrumbLevel[]>(() => {
      if (owned.value) return (((module.value?.model.value ?? props.modelValue) as DruxtCrumb[] | undefined) || []).map((crumb) => ({ crumb, siblings: [] }))
      const source = read.value
      if (!source) return []
      if (fromCopy.value && source.copy) return source.copy
      const options = { path: source.path, home: props.home, homeLabel: settings()?.homeLabel, lang: source.lang, langcode: source.langcode }
      if (source.source === 'menu') {
        const page = ownValue(routerStore.routes, source.path)
        return trailLevels(menuTree ? menuTree.trailLinks(tree.value) : [], {
          ...options,
          homeTitle: frontPageTitle(tree.value, source.lang),
          currentTitle: page && !page.error ? page.label : undefined,
          siblings: (link) => (menuTree ? menuTree.siblingsOf(tree.value, link) : []),
        })
      }
      return buildCrumbs({ ...options, routes: source.own ? {} : routerStore.routes }).map((crumb) => ({ crumb, siblings: [] }))
    })
    const crumbs = computed<DruxtCrumb[]>(() => levels.value.map((level) => level.crumb))

    provide(DRUXT_BREADCRUMB, { levels })

    /** Sets the breadcrumb's own crumbs on the model, unless the parent gave its own. */
    const publish = (ctx: DruxtModuleContext) => {
      if (owned.value) return
      if (ctx.model.value && toRaw(ctx.model.value) !== toRaw(fetched)) return
      fetched = crumbs.value
      ctx.model.value = crumbs.value
    }
    // The watcher stops with the instance, as any watcher made in setup does.
    watch(crumbs, () => { if (module.value) publish(module.value) })

    // A flush, such as a cache clear or the one at a browser login, empties the store under a trail that was read.
    // The trail is then read again, in place of what its wrapper wrote too, as on 1.x.
    if (import.meta.client) {
      const readAgain = () => {
        release()
        if (!owned.value) void module.value?.refresh()
      }
      // The page's own route is what both sources read. A path trail is built from it and the routes above it, and a
      // menu trail takes its last crumb from it when the page is no link of the menu. The keys are watched, not the
      // routes object, so a flush of one path is seen as a flush of every path is. Only a route that was held and
      // then went counts: a trail restored from a prerendered page's own copy never had its routes in the store.
      watch(() => {
        const source = read.value
        // The `path` prop can be any text. Its route is held once the router's store has it as its own.
        return { path: source?.path, held: source ? routePaths(source).filter((to) => !!ownValue(routerStore.routes, to)) : [] }
      }, (now, before) => {
        const source = read.value
        if (!source || now.path !== before.path || before.held.every((to) => now.held.includes(to))) return
        if (source.source === 'path' || (!!source.key && outsideMenu(source))) readAgain()
      })
      watch(() => read.value?.source === 'menu' && !!read.value.key && !stored.value, (missing) => { if (missing) readAgain() })
    }

    /**
     * The paths whose routes a trail is built from: the page's own, and for a path trail those above it. A sign-in
     * page of Druxt's own has none.
     */
    const routePaths = (source: DruxtBreadcrumbRead): string[] => {
      if (source.own) return []
      return source.source === 'path' && !isFrontPath(source.path, source.lang) ? [source.path, ...parentPaths(source.path, source.lang)] : [source.path]
    }

    /**
     * Reads routes into the router's store, at once, so a parent's lookup never waits for another's. A lookup that
     * throws counts as no route.
     *
     * A flush that lands while the lookups are out keeps their answers out of the store. They are then read again, as
     * 1.x read once more, up to three times in all. The store keeps no route under a key such as `__proto__`, so such a
     * path is read once.
     *
     * @param paths - The paths.
     * @param run - Tells whether the read is still the current one.
     * @returns The first path's route.
     */
    const readRoutes = async (paths: string[], run: DruxtModuleRun): Promise<DruxtStoredRoute | undefined> => {
      let routes: Array<DruxtStoredRoute | undefined> = []
      for (let attempt = 0; attempt < 3; attempt += 1) {
        routes = await Promise.all(paths.map((to) => routerStore.getRoute(to).catch(() => undefined)))
        const lost = paths.some((to, index) => routes[index] && !routes[index].error && isMapKey(to) && !ownValue(routerStore.routes, to))
        if (!lost || !run.current()) break
      }
      return routes[0]
    }

    /** On a prerender, puts the built trail beside the references, for a page payload that carries no store. */
    const keepCopy = () => {
      if (import.meta.prerender && read.value) read.value = { ...read.value, copy: JSON.parse(JSON.stringify(levels.value)) as DruxtBreadcrumbLevel[] }
    }

    /** Whether the page of a menu source is no link of the menu. Its own route then labels the last crumb. */
    const outsideMenu = (source: DruxtBreadcrumbRead): boolean => {
      if (isFrontPath(source.path, source.lang) || !source.key) return false
      const [prefix, key] = JSON.parse(source.key) as [string, string]
      if (!menuTree) return true
      const marked = menuTree.markTrail(menuTree.buildTree(ownValue(ownValue(menuStore?.links, prefix), key) || []), { path: source.path, systemPath: source.systemPath, prefix: source.lang })
      return !menuTree.trailLinks(marked).some((link) => link.active)
    }

    /**
     * The route entity's path under the prefix. It matches a menu link to the entity itself.
     *
     * It is given only when the trail is the current route's. The entity is the one of the route stored for the page's
     * own path. The store's active route can be the page's before, as on a page that runs without the router's
     * middleware.
     */
    const systemPath = (page: string, lang?: string): string | undefined => {
      const path = props.path ? undefined : systemPathOf(ownValue(routerStore.routes, page)?.entity)
      return path && `${lang ? `/${lang}` : ''}${path}`
    }

    /**
     * The breadcrumb's module contract.
     *
     * It gives the wrapper candidates, the reads the trail needs, the trail's default markup, and what the payload
     * holds. The core module runs it, as it ran 1.x's `druxt` option.
     */
    const contract: DruxtModuleContract = {
      /**
       * The wrapper candidates: `Default`, with the language first.
       *
       * @example <caption>Wrapper candidates in English</caption> @lang js
       * ['DruxtBreadcrumbDefaultEn', 'DruxtBreadcrumbDefault']
       *
       * @example <caption>Wrapper candidates without a language</caption> @lang js
       * ['DruxtBreadcrumbDefault']
       */
      componentOptions: () => [['default']],

      /**
       * Reads what the trail needs into the stores.
       *
       * That is the routes of the path and of every path above it, read at once, or the menu. A `v-model` value
       * needs nothing. The path or the language may change during the read. The answers are then in the stores, and
       * the page keeps the trail of the newer read.
       *
       * @param ctx - The module context: the language, the client and the model.
       * @param _settings - The settings, which the read does not use.
       * @param run - Tells whether this read is still the current one.
       */
      async fetchData(ctx, _settings, run) {
        module.value = ctx
        if (owned.value) return
        const path = normalPath(props.path || route.path)
        const { langcode, prefix: lang } = trailLanguage(ctx.lang.value, path)

        if (props.menu) {
          if (!menuStore) {
            throw createError({ statusCode: 500, message: `${DRUXT_E10002}: The breadcrumb reads the ${props.menu} menu, which needs @druxt/menu. Add it to your modules.` })
          }

          // The menu is read under the langcode, as DruxtMenu reads it, so the two share one read.
          const menu = { name: props.menu, prefix: langcode || '' }

          // The store gives nothing when a flush landed during each of its attempts. The menu is then asked for again,
          // as nothing else would read it for this path.
          while (!await menuStore.get(menu, ctx.client)) {
            if (!run.current()) return
          }
          if (!run.current()) return

          const key = menuStore.keyFor(menu)
          const source: DruxtBreadcrumbRead = { source: 'menu', path, lang, langcode, systemPath: systemPath(path, lang), ...(key ? { key: JSON.stringify([menu.prefix, key]) } : {}) }

          // A page that is no menu link, such as a recipe under Recipes, ends the trail with its route's label. So the
          // route is read. That costs no request when the route middleware has already read it.
          if (outsideMenu(source)) {
            await readRoutes([path], run)
            // The store lacked the route until now, as after a cache clear. The menu can have a link to its entity.
            source.systemPath = systemPath(path, lang)
          }
          if (!run.current()) return

          fromCopy.value = false
          read.value = source
          keepCopy()
          publish(ctx)
          return
        }

        // Druxt's own sign-in pages, its callback and its login page, are no Drupal path. Drupal answers their lookup
        // with a 404, so they are not looked up. Their trail is the front page's crumb, whatever routes the store has.
        const ownPage = !props.path && typeof route.name === 'string' && route.name.startsWith('druxt-auth-')
        if (!ownPage && !isFrontPath(path, lang)) {
          const page = await readRoutes([path, ...parentPaths(path, lang)], run)
          if (!run.current()) return
          if (unreadable(page)) {
            throw createError({ statusCode: page?.error?.statusCode || 500, message: `${DRUXT_E10001}: Drupal gave no route for ${path}, so the breadcrumb has nothing to build its trail from.` })
          }
        }

        fromCopy.value = false
        read.value = { source: 'path', path, lang, langcode, ...(ownPage ? { own: true } : {}) }
        keepCopy()
        publish(ctx)
      },

      /**
       * The props the wrapper receives, beside the language and the model.
       *
       * @example @lang js
       * { crumbs: [{ text: 'Home', to: '/en' }, { text: 'Recipes', to: '/en/recipes' }, { text: 'Borscht with pork ribs', current: true }] }
       */
      propsData: () => ({ crumbs: crumbs.value }),

      /**
       * The `default` slot: the crumbs in an `ol.druxt-breadcrumb__items`, or nothing for an empty trail.
       *
       * @example <caption>The default slot in a wrapper</caption> @lang vue
       * <template>
       *   <nav aria-label="Breadcrumb"><slot /></nav>
       * </template>
       */
      slots: () => ({
        default: () => {
          if (!crumbs.value.length) return []
          const link = classes({ element: 'link', breadcrumb: true })
          return [h('ol', classAttr(classes({ element: 'items', breadcrumb: true })), crumbs.value.map((crumb, index) => h('li', {
            key: `${index}:${crumb.text}`,
            ...classAttr(classes({ element: 'item', breadcrumb: true })),
            ...(crumb.current ? { 'aria-current': 'page' } : {}),
          }, [
            // Druxt's own anchor, which has no router class. The trail is the state.
            crumb.to && !crumb.current ? druxtLink(crumb.to, classAttr(link), crumb.text) : crumb.text,
          ])))]
        },
      }),

      /**
       * Whether the breadcrumb is empty.
       *
       * A breadcrumb with no trail renders nothing: no wrapper and no `nav`, whatever the site set on it.
       */
      empty: () => !crumbs.value.length,

      /** The root's classes and accessible name. Without a site wrapper, they go on a `nav`. */
      wrapperAttrs: () => ({ ...classAttr(classes({ element: 'breadcrumb', breadcrumb: true })), 'aria-label': 'Breadcrumb' }),
      wrapperTag: 'nav',

      /** What a wrapper starts with, when the development template tool creates it. */
      template: {
        debug: 'crumbs',
        from: '@druxt/breadcrumb/runtime',
        props: 'druxtBreadcrumbProps',
        composable: { name: 'useDruxtBreadcrumb', use: ['crumbs'] },
      },

      /**
       * The state sent in the payload: what the trail was built from. The stores' state carries the routes and the
       * links.
       *
       * A prerender sends the trail too, because a generated site's page payload carries no store.
       */
      state: { read },

      /**
       * Rebuilds the crumbs from the stores, which hydration filled, and sets them on the model.
       *
       * When the stores lack the routes or the menu the state names, the prerender's copy renders. With no copy, the
       * restore is a miss, and the trail is read again. Another prerendered page's shared entry gives no copy.
       */
      restore(ctx) {
        module.value = ctx
        const source = read.value
        if (!owned.value && source) {
          const missed = (source.source === 'menu' && source.key && !stored.value)
            || (source.source === 'menu' && outsideMenu(source) && !ownValue(routerStore.routes, source.path))
            || (source.source === 'path' && !isFrontPath(source.path, source.lang)
              && routePaths(source).some((to) => !ownValue(routerStore.routes, to)))
          if (missed && !source.copy) return false
          fromCopy.value = !!missed
        }
        publish(ctx)
      },

      /**
       * Every input the crumbs depend on. Core adds the language.
       *
       * The instance id joins them for a given model. So a breadcrumb given its crumbs never shares its data with a
       * plain one on the same page.
       */
      watch: () => [props.path || route.path, props.home, props.menu, given.value, ...(owned.value ? [id] : [])],
    }

    return useDruxtModule(props, contract)
  },
})
