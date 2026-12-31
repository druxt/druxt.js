import { computed, defineComponent, h, provide, ref, shallowRef, toRaw, useId, useModel, watch } from 'vue'
import type { PropType } from 'vue'
import { onNuxtReady, useNuxtApp, useRoute } from '#imports'
import { druxtModuleEmits, druxtModuleProps, useDruxtClasses, useDruxtDevtools, useDruxtModule, useDruxtPageLangcode } from '@druxt/core/runtime'
import type { DruxtModuleContext, DruxtModuleContract } from '@druxt/core/runtime'
import { getDruxtStores } from '@druxt/core/registry'
import { isMapKey, ownValue, trimEndSlashes } from '@druxt/core/routes'
import { useDruxtSettings, useDruxtStaticBuild } from '@druxt/core/settings'
import type { DruxtModuleSettings } from '@druxt/core/types'
import { DRUXT_MENU } from '../composables'
import type { DruxtMenuContext } from '../composables'
import { useDruxtMenuDevtools } from '../utils/devtools'
import { DRUXT_E09001, DRUXT_E09002 } from '../fetch'
import { toggleLabel } from '../utils/toggle'
import { menuFlush, menuReadHere, useDruxtMenuStore } from '../store'
import type { DruxtMenuLink, DruxtMenuQuerySettings, DruxtMenuSettings, DruxtMenuSource } from '../types'
import { flatten, trailLinks } from '../tree/search'
import { markTrail, trailIds } from '../tree/trail'
import { buildTree } from '../tree/tree'
import { element } from '../utils/element'
import { systemPathOf } from '../utils/system-path'
import DruxtMenuItem from './DruxtMenuItem'

/** The language prefixes whose menus in each store are a prerender's, until the page is ready. */
const prerendered = new WeakMap<object, Set<string>>()

/** A class binding, as Vue takes one. */
const classProp = { type: [String, Array, Object] as PropType<string | unknown[] | Record<string, unknown>>, default: undefined }

/** Copies the trail marks of the whole menu onto a cut tree, so every instance of a menu marks the same links. */
const withMarks = (tree: DruxtMenuLink[], marks: Map<string, DruxtMenuLink>): DruxtMenuLink[] => tree.map((link) => {
  const mark = marks.get(link.id)
  return { ...link, active: !!mark?.active, activeTrail: !!mark?.activeTrail, children: withMarks(link.children, marks) }
})

/** Whether a tree holds an active link. */
const hasActive = (tree: DruxtMenuLink[]): boolean => tree.some((link) => link.active || hasActive(link.children))

/**
 * Marks the link that stands for the current page, in a cut tree whose active link is cut off.
 *
 * The deepest link of the trail that the tree renders becomes `current`, so `aria-current` still marks where the
 * visitor is.
 *
 * The tree is returned unchanged when it renders the active link. It is also unchanged when the whole menu has no
 * active link, as for a page that is only under a menu link.
 */
const withCurrent = (tree: DruxtMenuLink[], whole: DruxtMenuLink[]): DruxtMenuLink[] => {
  if (hasActive(tree) || !hasActive(whole)) return tree
  const mark = (links: DruxtMenuLink[]): DruxtMenuLink[] => links.map((link) => {
    if (!link.activeTrail) return link
    const below = link.children.some((child) => child.activeTrail)
    return below ? { ...link, children: mark(link.children) } : { ...link, current: true }
  })
  return mark(tree)
}

/** What the menu reads of a route's entity. */
interface RouteEntity { type?: string, id?: string }

/** Maps every link of a tree by its id. */
const byId = (tree: DruxtMenuLink[], into = new Map<string, DruxtMenuLink>()): Map<string, DruxtMenuLink> => {
  for (const link of tree) {
    into.set(link.id, link)
    byId(link.children, into)
  }
  return into
}

/**
 * The DruxtMenu component renders a Drupal menu.
 *
 * It reads the whole menu once for each name and language. The source is Drupal core's linkset endpoint, JSON:API
 * Menu Items or menu link content: the one `druxt.menu.source` names, or the one `auto` finds.
 *
 * Each instance then cuts the tree to its own `depth`, `minDepth`, `maxDepth` and `parentId`. So a header and a
 * footer instance of `main` share one request, and a hydrated page makes none.
 *
 * The active trail is marked from the current path, and from the route entity's system path, such as `/node/7`.
 *
 * Without a wrapper of the site's, it renders this markup:
 *
 * - A `nav.druxt-menu.druxt-menu--<name>`, with `label` as its accessible name.
 * - In it, a `ul.druxt-menu__items` of DruxtMenuItem. Every level renders, and needs no JavaScript.
 * - With `collapsible`, a link with children gets a disclosure button. Its children are `hidden` until it is opened.
 * - An empty menu renders no element.
 *
 * The main `v-model` is the menu's items, as a tree. A value given through it renders without a request.
 *
 * `v-model:open` holds the ids of the open items. Unbound, the menu keeps its own, which start at the active trail.
 *
 * @slot default { items, parentId, name } - The items, or the template used in place of a wrapper component.
 * @slot item { item, open, toggle } - Renders a link without children, in place of DruxtMenuItem's markup.
 * @slot parent { item, open, toggle } - Renders a link with children, in place of DruxtMenuItem's markup.
 *
 * @see https://druxtjs.org/modules/menu
 *
 * @example @lang vue
 * <DruxtMenu name="main" :max-depth="2" label="Main navigation" />
 *
 * @example <caption>A disclosure menu that owns its open state</caption> @lang vue
 * <DruxtMenu name="main" collapsible v-model:open="open" />
 *
 * @example <caption>DruxtMenu wrapper component boilerplate, DruxtMenuMain.vue</caption> @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtMenuProps)
 * const { items } = useDruxtMenu(props)
 * </script>
 *
 * <template>
 *   <ul>
 *     <DruxtMenuItem v-for="item in items" :key="item.id" :item="item" />
 *   </ul>
 * </template>
 */
export default defineComponent({
  name: 'DruxtMenu',

  props: {
    ...druxtModuleProps,
    /**
     * The menu's machine name, such as `main` or `footer`.
     *
     * @example @lang vue
     * <DruxtMenu name="footer" />
     */
    name: { type: String, default: 'main' },
    /**
     * How many levels to render below the top, whatever level that is. 0 renders every level.
     *
     * @example <caption>The top level alone</caption> @lang vue
     * <DruxtMenu name="main" :depth="1" />
     */
    depth: { type: Number, default: 0 },
    /**
     * The first level to render, as Drupal counts levels: 1 for the top. A level above it is left out, and its
     * children take its place.
     *
     * @example <caption>The second level and below</caption> @lang vue
     * <DruxtMenu name="main" :min-depth="2" />
     */
    minDepth: { type: Number, default: 0 },
    /**
     * The last level to render, as Drupal counts levels. Every level renders when it is not set.
     *
     * @example <caption>The top two levels</caption> @lang vue
     * <DruxtMenu name="main" :max-depth="2" />
     */
    maxDepth: { type: Number, default: undefined },
    /**
     * The link the tree starts below, such as `views_view:views.recipes.page_1`.
     *
     * @example <caption>The links below Recipes</caption> @lang vue
     * <DruxtMenu name="main" parent-id="views_view:views.recipes.page_1" />
     */
    parentId: { type: String, default: undefined },
    /**
     * The navigation's accessible name, which is its `aria-label`, such as `Main navigation`.
     *
     * It is left out when not set. No menu source gives the label Drupal has for the menu, and the machine name means
     * nothing to a visitor. A page with more than one navigation needs a name for each.
     */
    label: { type: String, default: undefined },
    /** Renders a disclosure button on each link with children. The children are hidden until it is opened. */
    collapsible: { type: Boolean, default: false },
    /**
     * The ids of the open items. Bind it with `v-model:open`.
     *
     * Unbound, the menu keeps its own, which start at the active trail.
     */
    open: { type: Array as PropType<string[]>, default: undefined },
    /** Classes for a link without children. */
    itemClass: classProp,
    /** The element or component of a link without children. */
    itemComponent: { type: String, default: 'li' },
    /** Classes for a link with children. */
    parentClass: classProp,
    /** The element or component of a link with children. */
    parentComponent: { type: String, default: 'li' },
    /** Classes for the list of a link's children. */
    parentWrapperClass: classProp,
    /** The element or component of the menu's lists. */
    parentWrapperComponent: { type: String, default: 'ul' },
  },

  // The module's events are spread, because Vue types `emits` as a mutable array. The open model needs its own event.
  emits: [...druxtModuleEmits, 'update:open'],

  setup(props, { slots }) {
    // These are read here, in setup. A hook awaits outside the Nuxt context, where a composable throws.
    const nuxtApp = useNuxtApp()
    const route = useRoute()
    const store = useDruxtMenuStore()
    const druxtSettings = useDruxtSettings()
    const classes = useDruxtClasses()
    const devtools = useDruxtDevtools()
    const service = nuxtApp.$druxtMenu

    // The router's store, when @druxt/router is installed. It gives the route entity's system path. The menu never
    // depends on the router.
    const useRouterStore = getDruxtStores().druxtRouter
    const routerStore = useRouterStore ? useRouterStore(nuxtApp.$pinia) as { routes?: Record<string, { entity?: RouteEntity }> } : undefined
    const id = useId()

    const lang = useDruxtPageLangcode(() => props.langcode)
    // The URL prefix the site serves the language at, which is not always its langcode. Links are under it.
    const prefix = computed(() => nuxtApp.$druxt.urlPrefix(lang.value))

    /**
     * Where the menu is stored: its prefix and its key in the menu store.
     *
     * The module's state holds this reference. It holds a copy of the links on a prerender only. So a server's payload
     * carries each menu once, in the store's state.
     */
    const key = ref<string | undefined>()

    /**
     * The menu's links themselves, on a prerender only.
     *
     * A generated site's client navigation loads a page's data but no store. So the restore puts these links in the
     * store when it lacks them.
     */
    const copy = ref<DruxtMenuLink[] | undefined>()

    const stored = computed<DruxtMenuLink[] | undefined>(() => {
      if (!key.value) return undefined
      const [prefix, menu] = JSON.parse(key.value) as [string, string]
      // The store's own links. A prefix can be any path segment, one every object inherits a member for too.
      return ownValue(ownValue(store.links, prefix), menu)
    })

    // The route entity's path under the prefix, such as `/es/node/7`. It matches a link to the entity itself.
    //
    // It is read from the route stored for the page's own path. The store's active route can be the page's before, as
    // on a page that runs without the router's middleware. A cache clear empties the routes under a page that stays,
    // so the entity last seen for the path is kept.
    let seen: { path: string, entity?: RouteEntity } | undefined
    const systemPath = computed(() => {
      const page = trimEndSlashes(route.path) || '/'
      const held = ownValue(routerStore?.routes, page)
      if (held || seen?.path !== page) seen = { path: page, entity: held?.entity }
      const path = systemPathOf(seen.entity)
      return path && `${prefix.value ? `/${prefix.value}` : ''}${path}`
    })

    // The module context, once a hook has it. With it, a trail change after a navigation reaches the model.
    const module = shallowRef<DruxtModuleContext>()

    // The items the parent gave through `v-model` render in place of the menu's. Their data is this instance's own.
    // So the key carries the instance id, and two instances given different items never share an entry.
    let fetched: unknown
    const given = ref(0)
    const owned = ref(!!props.modelValue)
    watch(() => props.modelValue, (value) => {
      if (value && toRaw(value) !== toRaw(fetched)) {
        owned.value = true
        given.value++
      }
    })

    if (import.meta.client) {
      // The items the menu's wrapper wrote to the model render in place of the menu's too, as on 1.x. A bound parent
      // gets them first, and gives them back through the watcher above.
      watch(() => module.value?.model.value, (value) => {
        if (!value || toRaw(value) === toRaw(fetched) || toRaw(value) === toRaw(props.modelValue)) return
        owned.value = true
        given.value++
      })
      // Another menu or language replaces the items a wrapper wrote, unless the parent gives items. The watcher is
      // synchronous, so the read that follows the change finds them gone.
      watch([() => props.name, lang], () => release(), { flush: 'sync' })
    }

    // Lets go of the items a wrapper wrote, so the next read replaces them. The items a parent gives stay.
    //
    // A write is noted after the tick it is made in. One made just before the change is still in the model alone, and
    // goes too.
    const release = () => {
      const value = module.value?.model.value
      if (props.modelValue || (!owned.value && (!value || toRaw(value) === toRaw(fetched)))) return
      owned.value = false
      fetched = value
    }

    const mark = (links: DruxtMenuLink[]) => markTrail(links, { path: route.path, systemPath: systemPath.value, prefix: prefix.value })

    /** The given items, from the parent or a wrapper. Their trail is marked from the route, unless they have one marked. */
    const givenTree = computed<DruxtMenuLink[]>(() => {
      const value = ((module.value?.model.value ?? props.modelValue) as DruxtMenuLink[] | undefined) || []
      return trailIds(value).length ? value : mark(value)
    })

    /** The whole menu as a tree, every level, with the trail marked. When the parent gave items, it is those. */
    const whole = computed(() => (owned.value ? givenTree.value : mark(buildTree(stored.value || []))))

    /** The instance's part of the menu, with the whole menu's marks. */
    const tree = computed(() => withCurrent(withMarks(
      buildTree(stored.value || [], { parentId: props.parentId, minDepth: props.minDepth, maxDepth: props.maxDepth, depth: props.depth }),
      byId(whole.value),
    ), whole.value))
    const items = computed<DruxtMenuLink[]>(() => (owned.value ? givenTree.value : tree.value))

    // The open model is the menu's own, because only `modelValue` goes through the module. Unbound, Vue keeps it
    // locally.
    const openModel = useModel(props, 'open')
    const open = computed<string[]>({
      get: () => (openModel.value as string[] | undefined) ?? trailIds(whole.value),
      set: (value) => { openModel.value = value },
    })
    const isOpen = (item: string): boolean => open.value.includes(item)
    const toggle = (item: string): void => {
      open.value = isOpen(item) ? open.value.filter((other) => other !== item) : [...open.value, item]
    }

    const context: DruxtMenuContext = {
      props: {
        get name() { return props.name },
        get collapsible() { return props.collapsible },
        get itemClass() { return props.itemClass },
        get itemComponent() { return props.itemComponent },
        get parentClass() { return props.parentClass },
        get parentComponent() { return props.parentComponent },
        get parentWrapperClass() { return props.parentWrapperClass },
        get parentWrapperComponent() { return props.parentWrapperComponent },
      },
      id: `druxt-menu-${id}`,
      lang,
      tree: whole,
      open,
      isOpen,
      toggle,
      toggleLabel: (title) => toggleLabel((druxtSettings.menu as Partial<DruxtMenuSettings> | undefined)?.toggleLabel, title, lang.value),
      slots,
    }
    provide(DRUXT_MENU, context)

    /** Notes that the store's menus of a prefix are a prerender's. */
    const notePrerendered = (prefix: string) => {
      prerendered.set(store, (prerendered.get(store) || new Set<string>()).add(prefix))
    }

    /** Sets the menu's own items on the model, unless others were given. */
    const publish = (ctx: DruxtModuleContext) => {
      if (owned.value) return
      if (ctx.model.value && toRaw(ctx.model.value) !== toRaw(fetched)) return
      fetched = tree.value
      ctx.model.value = tree.value
    }
    // The watcher stops with the instance, as any watcher made in setup does.
    watch(tree, () => { if (module.value) publish(module.value) })

    // In development, puts a note on the instance when no source is readable, or when a source failed to answer.
    const noteSource = (ctx: DruxtModuleContext, setting: DruxtMenuSource) => {
      if (setting !== 'auto' || !service) return
      const resolved = service.source.value
      if (resolved === null) devtools.note(ctx, { kind: DRUXT_E09001, title: 'No menu source is readable, so the menu renders empty.' })
      else devtools.removeNote(ctx, DRUXT_E09001)
      if (resolved === undefined) devtools.note(ctx, { kind: DRUXT_E09002, title: 'A menu source failed to answer, so the menu renders empty. The next read asks again.' })
      else devtools.removeNote(ctx, DRUXT_E09002)
    }

    // The settings each read names: `druxt.menu`, then the wrapper's `druxt` settings over it. Until a read, as on
    // hydration, this is the site's setting.
    let read: { source: DruxtMenuSource, query: DruxtMenuQuerySettings } = { source: (druxtSettings.menu as Partial<DruxtMenuSettings> | undefined)?.source || 'auto', query: {} }

    // The prefix of a menu whose last read ended with no key, as when a source failed to answer. Such a menu has
    // nothing in the store to miss after a flush.
    let keyless: string | undefined

    // A flush, such as the one at a browser login, empties the store under a menu that was read. The menu is then
    // read again, in place of what its wrapper wrote too, as on 1.x.
    if (import.meta.client) {
      const readAgain = () => {
        release()
        if (!owned.value) void module.value?.refresh()
      }
      watch(() => !!key.value && !stored.value, (missing) => { if (missing) readAgain() })
      // Each flush is heard as it is made. The menu then reads once for all of those in a tick.
      const flushed = ref(0)
      watch(menuFlush(store), ({ prefix }) => {
        if (keyless !== undefined && (prefix === undefined || prefix === keyless)) flushed.value++
      }, { flush: 'sync' })
      watch(flushed, readAgain)
    }

    // A prerender's links are the ones an anonymous visitor may see. They come in the store of the page the browser
    // loads, and in the copy of a page it navigates to. For a visitor who arrives signed in, the menus of each such
    // language are flushed once the page has hydrated, and each is read again with the visitor's access, as 1.x read
    // it. The first menu to be ready flushes them for every menu of the page, so no flush overtakes a read another one
    // brought.
    if (import.meta.client) {
      const { enabled: staticBuild } = useDruxtStaticBuild()
      onNuxtReady(() => {
        const prefixes = prerendered.get(store)
        prerendered.delete(store)
        const auth = nuxtApp.$druxt.auth
        if (!prefixes || !auth?.loggedIn) return
        // A static build has no server to send a token that only a server has, so the browser cannot read as the visitor.
        if (staticBuild && auth.session) return
        for (const prefix of prefixes) store.flush({ prefix })
        store.resetSource()
      })
    }

    useDruxtMenuDevtools(() => ({
      name: props.name,
      prefix: lang.value || '',
      source: owned.value ? 'v-model' : (read.source === 'auto' ? service?.source.value : read.source) ?? (service?.source.value === null ? 'none' : 'unresolved'),
      count: owned.value ? flatten(whole.value).length : stored.value?.length ?? 0,
      trail: trailLinks(whole.value).map((link) => link.title),
    }))

    /**
     * The menu's module contract.
     *
     * It gives the wrapper candidates, the settings each read names, the read of the whole menu, and what the payload
     * holds. The core module runs it, as it ran 1.x's `druxt` option.
     */
    const contract: DruxtModuleContract = {
      /**
       * The wrapper candidates: the menu's name, then `Default`, each with the language first.
       *
       * @example <caption>Wrapper candidates for the main menu in English</caption> @lang js
       * ['DruxtMenuMainEn', 'DruxtMenuDefaultEn', 'DruxtMenuMain', 'DruxtMenuDefault']
       *
       * @example <caption>Wrapper candidates for the footer menu, without a language</caption> @lang js
       * ['DruxtMenuFooter', 'DruxtMenuDefault']
       */
      componentOptions: () => [[props.name], ['default']],

      /**
       * The settings: `druxt.menu`, then the wrapper's own `druxt` settings over it.
       *
       * @param _ctx - The module context, which the settings do not read.
       * @param wrapperSettings - The wrapper component's `druxt` settings, such as `{ query: { requiredOnly: true } }`.
       */
      settings: (_ctx, wrapperSettings): DruxtModuleSettings => {
        const site = (druxtSettings.menu || {}) as Partial<DruxtMenuSettings>
        const wrapper = (wrapperSettings || {}) as Partial<DruxtMenuSettings>
        return { source: wrapper.source ?? site.source ?? 'auto', query: { ...site.query, ...wrapper.query } }
      },

      /**
       * Reads the whole menu through the menu store, under the URL's language.
       *
       * It reads nothing when a `v-model` value gives the items. The menu or the language may change during the read.
       * The answer is then in the store, and the page keeps the items of the newer read.
       *
       * @param ctx - The module context: the language, the client and the model.
       * @param settings - The settings this read names: the source and the query.
       * @param run - Tells whether this read is still the current one.
       */
      async fetchData(ctx, settings, run) {
        module.value = ctx
        if (owned.value) return
        const prefix = ctx.lang.value || ''
        read = { source: (settings.source as DruxtMenuSource | undefined) || 'auto', query: (settings.query as DruxtMenuQuerySettings | undefined) || {} }
        const menu = { name: props.name, prefix, query: read.query, source: read.source }
        keyless = undefined
        const links = await store.get(menu, ctx.client)

        // A flush landed during every attempt, so there is nothing to build. A menu unmounted during the read emits
        // nothing, because Vue drops an unmounted instance's events.
        if (!links || !run.current()) return

        const stored = store.keyFor(menu)
        if (!stored) keyless = prefix
        key.value = stored ? JSON.stringify([prefix, stored]) : undefined
        copy.value = import.meta.prerender && stored ? links : undefined
        noteSource(ctx, read.source)
        publish(ctx)
      },

      /**
       * The props the wrapper receives, beside the language and the model.
       *
       * @example @lang js
       * { items: [{ id: 'standard.front_page', title: 'Home', url: '/en', children: [] }], parentId: undefined, name: 'main' }
       */
      propsData: () => ({ items: items.value, parentId: props.parentId, name: props.name }),

      /**
       * The `default` slot: the items in a `ul.druxt-menu__items`, or nothing for an empty menu.
       *
       * @example <caption>The default slot in a wrapper</caption> @lang vue
       * <template>
       *   <nav><slot /></nav>
       * </template>
       */
      slots: () => ({
        // What a wrapper writes on the slot, such as a class, goes to each of the items, as on 1.x.
        default: (attrs?: Record<string, unknown>) => {
          if (!items.value.length) return []
          const names = classes({ element: 'items', menu: props.name })
          return [element(props.parentWrapperComponent, { class: names }, items.value.map((item) => h(DruxtMenuItem, { ...attrs, key: item.id, item })))]
        },
      }),

      /**
       * Whether the menu is empty.
       *
       * A menu with no links renders nothing: no wrapper and no `nav`, whatever the site set on it.
       */
      empty: () => !items.value.length,

      /** The root's classes, and its accessible name when it has one. Without a site wrapper, they go on a `nav`. */
      wrapperAttrs: () => {
        const names = classes({ element: 'menu', menu: props.name })
        return { ...(names.length ? { class: names } : {}), ...(props.label ? { 'aria-label': props.label } : {}) }
      },
      wrapperTag: 'nav',

      /** What a wrapper starts with, when the development template tool creates it. */
      template: {
        debug: 'items',
        from: '@druxt/menu/runtime',
        props: 'druxtMenuProps',
        composable: { name: 'useDruxtMenu', use: ['items'] },
      },

      /**
       * The state sent in the payload: where the menu is stored. The store's state carries the links.
       *
       * A prerender sends the links too, because a generated site's page payload carries no store.
       */
      // A server render that is not a prerender sends no copy, not even an empty key for one. The browser reads a
      // copy when one is sent.
      state: import.meta.server && !import.meta.prerender ? { key } : { key, copy },

      /**
       * Rebuilds the tree from the store, which hydration filled, and sets it on the model.
       *
       * When the store lacks the key, the prerender's copy is put in the store. With no copy, the restore is a miss,
       * and the menu is read again. Another prerendered page's shared entry gives no copy.
       *
       * When the browser loaded a prerendered page, the links that came in its store are the prerender's too.
       */
      restore(ctx) {
        module.value = ctx
        if (!owned.value && key.value && !stored.value) {
          if (!copy.value) return false
          const [prefix, menu] = JSON.parse(key.value) as [string, string]
          // The store can keep no menus under a prefix such as `__proto__`, so such a copy is not put in it.
          if (isMapKey(prefix)) {
            store.links = { ...store.links, [prefix]: { ...ownValue(store.links, prefix), [menu]: copy.value } }
            notePrerendered(prefix)
          }
        } else if (!owned.value && stored.value && nuxtApp.payload.prerenderedAt && !menuReadHere(stored.value)) {
          notePrerendered((JSON.parse(key.value!) as [string, string])[0])
        }
        if (!owned.value && !key.value) keyless = ctx.lang.value || ''
        noteSource(ctx, read.source)
        publish(ctx)
      },

      /** Every input the items depend on. Core adds the language. */
      watch: () => [props.name, props.depth, props.minDepth, props.maxDepth, props.parentId, given.value, ...(owned.value ? [id] : [])],
    }

    return useDruxtModule(props, contract)
  },
})
