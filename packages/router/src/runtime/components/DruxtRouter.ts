import { computed, defineComponent, h, ref, toRaw, useId, watch } from 'vue'
import { joinURL } from 'ufo'
import { useHead, useNuxtApp, useRoute, useRuntimeConfig, useState } from '#imports'
import { druxtModuleEmits, druxtModuleProps, useDruxtModule } from '@druxt/core/runtime'
import type { DruxtModuleContext, DruxtModuleContract } from '@druxt/core/runtime'
import { useDruxtSettings } from '@druxt/core/settings'
import type { DruxtSlots } from '@druxt/core/types'
import { urlPath } from '../router'
import { druxtRoutePath, useDruxtRouterStore } from '../store'
import type { DruxtStoredRoute } from '../store'
import { ownValue, trimEndSlashes } from '@druxt/core/routes'
import { requestOrigin } from '../utils/origin'

/** Whether this process has warned that siteUrl is unset. */
let warnedSiteUrl = false

/**
 * The DruxtRouter component renders the Drupal route for a path. The Vue router path is used if no path is given.
 *
 * It sets the page title from the route's label. It also sets a canonical link, for the resolved route, or for the
 * home path on the front page. The canonical uses `druxt.siteUrl` when that is set, and the request origin otherwise.
 * `druxt.router.canonical: false` turns it off.
 *
 * Both are the page's, so a router given a `path` that is not the page's own sets neither. It renders that route as
 * a part of the page.
 *
 * @slot default { path, route } - The route's template, used in place of a wrapper component. It receives the wrapper's props.
 *
 * @example <caption>Render using the Vue router path</caption> @lang vue
 * <DruxtRouter />
 *
 * @example <caption>Render a specified path</caption> @lang vue
 * <DruxtRouter path="/node/1" />
 *
 * @example <caption>Render the result of the model, bypasses Drupal backend</caption> @lang vue
 * <DruxtRouter v-model="route" />
 *
 * @example <caption>DruxtRouter wrapper component boilerplate</caption> @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtRouterProps)
 * </script>
 *
 * <template>
 *   <DruxtDebug :json="route" />
 * </template>
 *
 * @example <caption>DruxtRouter default slot (template injection)</caption> @lang vue
 * <DruxtRouter>
 *   <template #default="{ route }">
 *     <DruxtDebug :json="route" open />
 *   </template>
 * </DruxtRouter>
 */
export default defineComponent({
  name: 'DruxtRouter',

  props: {
    ...druxtModuleProps,
    /**
     * The Decoupled router path. If not set, the Vue router value is used.
     *
     * @example @lang vue
     * <DruxtRouter path="/node/1" />
     */
    path: { type: String, default: undefined },
  },

  // The list is spread, because Vue types `emits` as a mutable array.
  emits: [...druxtModuleEmits],

  setup(props) {
    const vueRoute = useRoute()
    const nuxtApp = useNuxtApp()
    const store = useDruxtRouterStore()

    /** The route object: the v-model value, or the resolved route. */
    const route = ref<DruxtStoredRoute | undefined>(props.modelValue as DruxtStoredRoute | undefined)
    const path = computed(() => props.path || vueRoute.fullPath)

    /** The route module: the route component without its `druxt-` prefix, or undefined. */
    const module = computed(() => {
      const component = route.value?.component
      return component && component.startsWith('druxt-') ? component.substring(6) : undefined
    })

    // The page title and the canonical link. A wrapper adds its own meta with `useHead` or `useSeoMeta`.
    // The canonical names the page on this site. Drupal's own URL has the backend's host.
    const settings = useDruxtSettings()
    const baseURL = useRuntimeConfig().app.baseURL
    const origin = requestOrigin(!!import.meta.server)

    // The request's host comes from a client header, and a cached page keeps what the header named. So production
    // sets `siteUrl`, and a production server warns once while it is unset.
    if (!settings.siteUrl && import.meta.server && !import.meta.dev && !warnedSiteUrl) {
      warnedSiteUrl = true
      nuxtApp.$druxt.log.warn('druxt.siteUrl is not set, so the canonical link follows the request host. Set druxt.siteUrl or NUXT_PUBLIC_DRUXT_SITE_URL in production.')
    }
    // Whether a path is the page's own. A template writes `/café` as text, and the address has it percent-encoded, so
    // the two are compared in one spelling.
    const isPage = (given: string): boolean => urlPath(druxtRoutePath(given)) === urlPath(druxtRoutePath(vueRoute.fullPath))
    // The head is the page's. A router given another path is a part of the page, and sets nothing.
    const own = computed(() => props.path === undefined || isPage(props.path))
    useHead(computed(() => {
      if (!own.value) return {}
      // The front page's resolved path redirects to its home path, so the home path is the canonical one.
      const current = route.value
      const canonicalPath = current?.isHomePath ? nuxtApp.$druxtRouter().homePath(current) : current?.resolvedPath
      const enabled = (settings.router as { canonical?: boolean } | undefined)?.canonical !== false
      const site = settings.siteUrl ? trimEndSlashes(settings.siteUrl) : origin
      return {
        title: route.value?.label || undefined,
        link: enabled && canonicalPath ? [{ key: 'canonical', rel: 'canonical', href: `${site}${joinURL(baseURL, canonicalPath)}` }] : [],
      }
    }))

    // A route the store already holds becomes the active route when the Vue route reaches it.
    watch(() => vueRoute.fullPath, (fullPath) => {
      const held = store.routes[druxtRoutePath(fullPath)]
      if (held && store.route !== held) store.setRoute(fullPath)
    })

    // The route this module last resolved. With it, the module's own v-model update is not read back as a given route.
    //
    // A parent that stores a copy of the route hands back a given route, and a path change then stops refetching. A
    // JSON round trip or a structured clone makes such a copy. So does a bound parent whose own value is a separate
    // deserialized copy, such as `useState()` restored from the payload.
    let fetched: DruxtStoredRoute | undefined

    // This moves on when the parent sets a route through v-model, so the pipeline runs again and renders the route.
    const given = ref(0)
    // Whether the parent gave the route. Its data is then this instance's own, so the key carries the instance's id,
    // and two routers given different routes at one path never share an entry. The id is read in setup, so the server
    // and the browser agree on it.
    //
    // At hydration the server's answer stands, and the payload carries a yes. The parent's model can hold the route
    // that the server's own pipeline set there, as a `useState()` model does. That is not a given route. Read as one,
    // it would change the key, and the browser would find none of the server's data.
    const id = useId()
    const givenOnServer = useState<boolean | undefined>(`druxt:router:given:${id}`)
    if (import.meta.server && props.modelValue) givenOnServer.value = true
    const owned = ref(nuxtApp.isHydrating ? givenOnServer.value === true : !!props.modelValue)

    // Whether a route in the model is the server's own. At hydration it is, unless the server recorded that a parent
    // gave it. The payload restores the parent's model as a copy of the route the server resolved, and that copy is
    // no object this instance has seen. Taken for a given route, it would stop the lookup of every later path.
    //
    // A route the parent sets while hydration is still pending, such as in `onMounted`, is a given route. The watcher
    // below marks it as owned, and the model is then the parent's.
    const serverSet = (): boolean => !!nuxtApp.isHydrating && givenOnServer.value !== true && !owned.value
    // The module's context, from the last read or the last restore. A flush, and a given route, read again through it.
    let context: DruxtModuleContext | undefined

    watch(() => props.modelValue, (value) => {
      if (value && toRaw(value) !== toRaw(fetched)) {
        const sameKey = owned.value
        owned.value = true
        given.value++
        // The data of a new key has a run of its own. For the same key, a run that waits, such as for a wrapper to
        // load, would answer for this route too, with the route before it. A refresh takes that run's place.
        if (sameKey) void context?.refresh()
      }
    })

    // The flushes of the routes this instance has seen. The store keeps no answer that was asked for before a flush,
    // so a lookup that a flush overtook is made again.
    let flushes = 0
    if (import.meta.client) {
      store.$onAction(({ name }) => {
        if (name === 'flushRoutes') flushes++
      })
    }

    const contract: DruxtModuleContract = {
      /**
       * Fetches the decoupled route, unless a v-model value is set.
       *
       * It makes the route the active route when the path is the current Vue route. A lookup that a newer one took over
       * from, such as after the path changed, sets nothing. A lookup that a flush of the routes overtook is made
       * again.
       */
      async fetchConfig(ctx, run) {
        context = ctx
        const model = ctx.model.value as DruxtStoredRoute | undefined
        if (model && toRaw(model) !== toRaw(fetched) && !serverSet()) {
          route.value = model
          return
        }

        // A flush while the route is looked up, such as a sign-out's, leaves the answer out of the store, and Drupal
        // may answer the next visitor otherwise. So the route is looked up again once that lookup answers, as 1.x
        // fetched again after a flush during a fetch. The watcher below sees only a route that was held.
        const requested = path.value
        let resolved: DruxtStoredRoute
        let since: number
        do {
          since = flushes
          resolved = await store.getRoute(requested)
          if (!run.current()) return
        } while (since !== flushes)
        fetched = resolved
        route.value = resolved
        ctx.model.value = resolved

        // A flush while the route was fetched keeps it out of the cache. So the active route is set from the route
        // itself, not by path. The two addresses are compared as the key is: one lookup answers for a path whatever
        // its query or fragment, and the address can gain either while the lookup is out.
        if (isPage(requested)) store.setRoute({ path: requested, route: resolved })
      },

      /**
       * The wrapper component naming options.
       *
       * @example <caption>Wrapper candidates for an entity route</caption> @lang js
       * ['DruxtRouterEntityFrontEn', 'DruxtRouterEntityEn', 'DruxtRouterEntityFront', 'DruxtRouterDefaultEn', 'DruxtRouterEntity', 'DruxtRouterDefault']
       *
       * @example <caption>Wrapper candidates for an error route, without a language</caption> @lang js
       * ['DruxtRouterErrorNotFront', 'DruxtRouterError', 'DruxtRouterDefault']
       */
      componentOptions: () => [
        [module.value || 'error', route.value?.isHomePath ? 'front' : 'not-front'],
        ['default'],
      ],

      /**
       * The wrapper component's props: the route path and the Decoupled Router object.
       *
       * @example @lang js
       * { path: '/node/1', route: { component: 'druxt-entity', isHomePath: false, label: 'Welcome' } }
       */
      // There is no langcode here. The wrapper's langcode is the module's language, which is the URL's prefix, not
      // the entity's langcode.
      propsData: () => ({ path: path.value, route: route.value }),

      /**
       * The wrapper component's scoped slots. `default` renders a route error.
       *
       * @example <caption>A wrapper rendering the error slot</caption> @lang vue
       * <template>
       *   <slot v-if="route.error" />
       *   <DruxtDebug v-else :json="route" />
       * </template>
       */
      slots: () => {
        const slots: DruxtSlots = {}
        const error = route.value?.error
        if (error) {
          slots.default = () => h('div', [h('h1', [`Error ${error.statusCode}`]), h('p', [error.message])])
        }
        return slots
      },

      /** What a wrapper created by the development template tool starts with. */
      template: { debug: '{ path, route }', from: '@druxt/router/runtime', props: 'druxtRouterProps' },

      /** The route, sent in the payload so the browser renders the route the server did. */
      state: { route },

      /**
       * Sets the restored route on the model, as fetchConfig did on the server, unless the parent gave one.
       *
       * The route is recorded as fetched, never as given, so a later path change still fetches.
       *
       * It runs on hydration. It also runs in the browser whenever the data is already held, as another instance's
       * entry or as a generated site's prerendered data.
       */
      restore(ctx) {
        context = ctx
        if (!route.value) return

        // This is decided before `fetched` moves. The model is this module's own when it is empty, when it is the
        // route the module last set, or when the server set it.
        const own = !ctx.model.value || toRaw(ctx.model.value) === toRaw(fetched) || serverSet()
        fetched = route.value
        if (own) ctx.model.value = route.value
      },

      // The key is the path the store holds the route by, without the query, the fragment or a trailing slash. The
      // server never sees a fragment, and a cached or generated page answers for every query, so a key with either
      // would name data the server never wrote, and the page would render twice.
      key: () => `DruxtRouter:${druxtRoutePath(path.value)}${owned.value ? `:${id}` : ''}`,

      /** Runs the pipeline again when the path changes, or when the parent sets a route through v-model. */
      watch: () => [path.value, given.value],
    }

    const instance = useDruxtModule(props, contract)

    // A flush, such as the one a sign-out makes, empties the store under a route that was resolved. The route is
    // then resolved again, since Drupal may answer another visitor otherwise. Only a route that was held and then
    // went counts: one restored from a prerendered page's own copy was never in the store. A route the parent gave
    // is the parent's, and is left alone.
    //
    // The `path` prop can be any text, one named after a member every object inherits too. Such a route is held only
    // once the store has it as its own.
    if (import.meta.client) {
      watch(() => !!ownValue(store.routes, druxtRoutePath(path.value)), (held, was) => {
        const model = props.modelValue as DruxtStoredRoute | undefined
        const given = !!model && toRaw(model) !== toRaw(fetched)
        if (was && !held && !given && context) void context.refresh()
      })
    }

    return instance
  },
})
