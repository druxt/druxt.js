import { getCurrentInstance, h, onMounted, ref, toRaw, useId, useModel, watch } from 'vue'
import type { Router } from 'vue-router'
import { onNuxtReady, useNuxtApp, useRoute, useRouter } from '#imports'
import type { DruxtModuleContext, DruxtModuleContract, DruxtModuleRun } from '@druxt/core/runtime'
import type { DruxtModuleSettings } from '@druxt/core/types'
import { isMapKey, ownValue } from '@druxt/core/routes'
import { useDruxtSettings, useDruxtStaticBuild } from '@druxt/core/settings'
import DruxtViewFilters from './components/DruxtViewFilters'
import DruxtViewPager from './components/DruxtViewPager'
import DruxtViewSorts from './components/DruxtViewSorts'
import { displayOption } from './display'
import { exposedFilterKeys, exposedFilters, exposedSorts, pagerLabels } from './exposed'
import { renderRows } from './rows'
import { REJECTS, readHere, useDruxtViewsStore, viewsFlush } from './store'
import { viewRouteGuess, viewRouteQuery, viewRouteState } from './page-state'
import type { DruxtViewRouteKeys } from './page-state'
import { viewQuery } from './query'
import { matchesResultsKey, resultsKey } from './resultsKey'
import { goBack, trackWrite } from './utils/page'
import type { DruxtViewConfig, DruxtViewFilterValue, DruxtViewResults } from './types'

/**
 * The query of each router's newest URL write that has not yet committed.
 *
 * A navigation waits on its guards, so the route still holds the query from before it. A view that writes in that
 * time starts from this query, which keeps the keys another view has just written.
 */
const pendingQueries = new WeakMap<Router, Record<string, unknown>>()

/**
 * Merges one source of settings over another, as 1.x merged them.
 *
 * An object joins the one before it, key by key, so a `query` key that one source sets stays when another sets a
 * different one. Anything else replaces what was there, a list included.
 *
 * @param base - The settings so far.
 * @param over - The settings that take precedence.
 * @returns The merged settings. Neither source is changed.
 */
const mergeSettings = (base: Record<string, unknown>, over: Record<string, unknown> | undefined): Record<string, unknown> => {
  const plain = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
  const merged = { ...base }
  for (const [key, value] of Object.entries(over || {})) {
    // A key is a site's own. One the merged settings can keep no value under, such as `__proto__`, is left out.
    if (!isMapKey(key)) continue
    const current = ownValue(merged, key)
    merged[key] = plain(value) && plain(current) ? mergeSettings(current, value) : value
  }
  return merged
}

/** The props DruxtView declares, as the contract reads them. */
export interface DruxtViewProps {
  viewId: string
  displayId: string
  uuid?: string
  arguments?: Array<string | number>
  filters?: Record<string, DruxtViewFilterValue>
  page?: number
  itemsPerPage?: number
  pageUrl?: (page: number) => string
  sort?: string
  modelValue?: unknown
  settings?: Record<string, unknown>
}

/**
 * Creates the DruxtView module contract.
 *
 * - `fetchConfig` reads the view's configuration entity, so the wrapper candidates can be named from it.
 * - `fetchData` reads the results from `jsonapi_views` through the views store. It then seeds the core store from
 *   the rows, so a fields row of standalone DruxtFields renders without a request for each field.
 *
 * @param options - The component's props.
 * @returns The contract, for `useDruxtModule()`.
 */
export const viewsContract = ({ props }: { props: DruxtViewProps }): DruxtModuleContract => {
  // The store is read here, in setup. A hook awaits outside the Nuxt context, where a composable throws.
  const store = useDruxtViewsStore()

  // Read in setup, as the store is. `druxt.views` is the site's own options over Drupal's and the module's defaults.
  const druxtSettings = useDruxtSettings()
  const nuxtApp = useNuxtApp()

  // The instance is read in setup too, for the row components' registry read. Global components are registered when
  // the app is created, so a read at setup is stable. A slot runs too late to ask for the instance itself.
  const instance = getCurrentInstance()

  const view = ref<DruxtViewConfig | undefined>()
  // The uuid of the view's configuration entity, which a wrapper can be named for.
  const uuid = ref<string | undefined>()
  // The view that configuration is of. A `view-id` that changes asks for another view's.
  let configured: string | undefined
  const asksFor = (): string => JSON.stringify([props.viewId, props.uuid])
  const results = ref<DruxtViewResults | undefined>()

  // The view's own named models. A page can own and sync them without wiring props and events. Only `modelValue`
  // goes through the module.
  const filters = useModel(props, 'filters')
  const sort = useModel(props, 'sort')
  const page = useModel(props, 'page')

  // The results this instance last fetched. A value the parent sets itself is told apart from them.
  let fetched: unknown
  // The page the rows on screen are from.
  let shownPage = 0
  // The filters, the sort and the page of the last read that started.
  let lastAsked: { filters: string, page: number } | undefined
  // What the rows on screen are the answer to: the listing, the filters and the sort, the page asked for, and the page
  // the model had then, which differs when the read went back to the first page. It is sent in the payload, so a view
  // whose rows another view read knows them as its own.
  const shownFor = ref<{ listing: string, filters: string, page: number, from: number } | undefined>()
  // The page the model holds while a read that goes back to the first page is out.
  let resetFrom: number | undefined

  // A counter that moves on when the parent sets results through `v-model`, so the pipeline runs again.
  const given = ref(0)

  // Whether results given by the parent drive the render.
  const hasResults = (value: unknown): value is DruxtViewResults => Array.isArray((value as Partial<DruxtViewResults> | undefined)?.resources)
  const owned = ref(hasResults(props.modelValue))
  // What the given results are the results of, once the view has rendered them. A change to any of it, such as another
  // filter or page, asks for results the parent has not given. The view then reads its own.
  let givenFor: string | undefined
  // Given results are this instance's own data. So once it has any, the key carries the instance id, and two instances
  // given different results never share an entry.
  const keyed = ref(!!props.modelValue)
  const id = useId()

  watch(() => props.modelValue, (value) => {
    if (value && toRaw(value) !== toRaw(fetched)) {
      owned.value = hasResults(value)
      keyed.value = true
      givenFor = undefined
      given.value++
    } else if (!value && owned.value) {
      // The parent stopped giving results, so the view reads its own.
      owned.value = false
      given.value++
    }
  })

  const displayId = (): string => props.displayId || 'default'
  // The listing the view is of. The filters, the sort and the page are states of one listing, and no part of it.
  const listingNow = (ctx: DruxtModuleContext): string => JSON.stringify([props.viewId, displayId(), props.arguments || [], ctx.lang.value || ''])

  // The status of Drupal's answer to a read that failed, or undefined when there was no answer.
  const statusOf = (error: unknown): number | undefined => (error as { response?: { status?: number } } | undefined)?.response?.status

  // The module's context, from the last read or the last restore. A flush reads again through it.
  let context: DruxtModuleContext | undefined

  // The key the rows on screen are stored under.
  const shownKey = ref<string | undefined>()

  // The language the rows on screen were read in. The page's can have moved on, while the read for it is out.
  let shownLang: string | undefined

  // Whether every view's results were emptied since the rows on screen were read, as when the visitor changes.
  let cleared = false
  // The store has the rows on screen, so they were read after any clear.
  const hold = (): void => { if (shownKey.value && store.results[shownKey.value]) cleared = false }

  // A flush of this view's results, such as the one a sign-out makes, empties the store under rows that are on the
  // page. The view then reads again, and keeps its rows until the answer arrives. Results the parent gave are the
  // parent's, and are left alone.
  if (import.meta.client) {
    // Another view that asks Drupal the same thing can read past the store, and store newer results under this
    // view's key. The view shows those, with no request of its own, as on 1.x.
    watch(() => (shownKey.value ? store.results[shownKey.value] : undefined), (stored) => {
      if (!stored || owned.value || toRaw(stored) === toRaw(results.value)) return
      results.value = stored
      fetched = stored
      if (context) {
        context.model.value = stored
        seed(context, stored, shownLang)
      }
    })
    // Each flush is heard as it is made, so none of several in one tick is missed. The view then reads once for all.
    const flushed = ref(0)
    watch(viewsFlush(store), (flush) => {
      if (!flush.context) cleared = true
      if (!context || (flush.context && !matchesResultsKey(resultsKey(props.viewId, displayId(), context.lang.value || ''), flush.context))) return
      flushed.value++
    }, { flush: 'sync' })
    watch(flushed, () => { if (!owned.value) void context?.refresh() })
  }

  // Whether the view's settings can read past the store. `query.bypassCache` says so, or is a function to ask. It is
  // sent in the payload too.
  const bypasses = ref<boolean | undefined>()
  let bypassSetting: boolean | undefined
  // Whether the rows on screen came with the page, and not from a read in this browser.
  let restored = false
  // A generated page has the results the build read. On a site beside a live Drupal, a view that reads past the store
  // reads them again once the page has hydrated, as on 1.x. Any other static site has no Drupal at run time.
  if (import.meta.client && useDruxtStaticBuild().hybrid) {
    onMounted(() => onNuxtReady(() => {
      const shown = toRaw(results.value)
      if (restored && bypasses.value && !owned.value && !(shown && readHere(shown)) && !instance?.isUnmounted) void context?.refresh()
    }))
  }

  /**
   * The display's pager, from the view config this contract already reads.
   *
   * The pager's type tells a total from a lower bound. `jsonapi_views` reports `meta.count` in two ways:
   *
   * - For a `full` pager, it is a real total.
   * - For a `mini` pager, it is the offset plus the rows, plus one when a next page exists. So it grows with the page.
   *
   * A pager component cannot interpret `count` without knowing which it is, and nothing else in the results says.
   */
  const pager = (): { type?: string, itemsPerPage?: number, exposed?: boolean, id?: number } | undefined => {
    type PagerConfig = { type?: string, options?: { id?: number | string, items_per_page?: number, expose?: { items_per_page?: boolean } } }
    // The row plugin and the field list inherit by the same rule, so it is read in one place: see displayOption().
    const config = displayOption<PagerConfig>(view.value, displayId(), 'pager')
    if (!config) return undefined
    return {
      type: config.type,
      itemsPerPage: config.options?.items_per_page,
      exposed: !!config.options?.expose?.items_per_page,
      // Views stores the ID as a number, and an older export as a string.
      id: Number.parseInt(String(config.options?.id ?? 0), 10) || 0,
    }
  }

  /**
   * Whether the display shows something when it has no rows.
   *
   * It does when it has one of these:
   *
   * - An exposed filter or sort. A visitor needs its form to change the results.
   * - An empty area, which is the text Drupal shows for no results.
   *
   * Each option is read as Drupal reads it: from the display when it overrides the option, and from the default
   * display otherwise.
   */
  const showsWithoutRows = (): boolean => {
    const option = (name: string): unknown => displayOption(view.value, displayId(), name)
    const exposed = (name: string) => Object.values((option(name) || {}) as Record<string, { exposed?: boolean }>).some((handler) => handler?.exposed)
    return exposed('filters') || exposed('sorts') || Object.keys((option('empty') || {}) as object).length > 0
  }

  // A view placed on a page keeps its exposed state in the URL, as 1.x did from 0.26.0: its filters under
  // `filter[<identifier>]`, its sort under `sort`, and its page in its pager's place in `page`. A reload or a shared
  // link then shows the same results.
  //
  // A parent that gives the view one of the three models, or listens for one, owns that state, as a views page does.
  // The view then leaves the URL to it. The `route` setting turns the URL off for a view, or for every view as `druxt.views.route`. A view with
  // it off still opens with what its own keys hold in the URL.
  const route = useRoute()
  const router = useRouter()
  //
  // A parent can start or stop doing so after the view has mounted, so its props are read each time.
  const bound = (): boolean => {
    const passed = Object.keys(instance?.vnode.props || {})
    return ['filters', 'sort', 'page'].some((name) => passed.includes(name) || passed.includes(`onUpdate:${name}`))
  }
  // The `route` setting as the last read resolved it: from `druxt.views`, the wrapper's, then the `settings` prop. It
  // is sent in the payload, because a hydrating view resolves no settings.
  const routeSetting = ref<boolean | undefined>()
  const writesRoute = (): boolean => {
    if (bound()) return false
    const own = (props.settings as { route?: unknown } | undefined)?.route
    if (own !== undefined) return own !== false
    if (routeSetting.value !== undefined) return routeSetting.value
    return (druxtSettings.views as { route?: unknown } | undefined)?.route !== false
  }
  const routeKeys = (): DruxtViewRouteKeys | undefined => {
    if (!view.value) return undefined
    const type = pager()?.type
    return {
      filters: exposedFilterKeys(view.value, displayId()),
      sorts: exposedSorts(view.value, displayId()).map((exposed) => exposed.value),
      pagerId: pager()?.id || 0,
      paged: !!type && type !== 'none' && type !== 'some',
    }
  }
  const sameFilters = (a: unknown, b: unknown): boolean => JSON.stringify(Object.entries(a || {}).filter(([, value]) => value !== undefined && value !== '').sort()) === JSON.stringify(Object.entries(b || {}).filter(([, value]) => value !== undefined && value !== '').sort())

  // The view's state as the URL last set it, or undefined once the view has moved on from it.
  //
  // The URL is not written for a state the view read from it: the URL may spell that state another way, such as a
  // page with a first page after it. Nor does a filter the URL changed go back to the first page: the URL says
  // which page goes with it.
  let fromUrl: string | undefined
  const stateNow = (): string => JSON.stringify([Object.entries(filters.value || {}).filter(([, value]) => value !== undefined && value !== '').sort(), sort.value || '', (page.value as number | undefined) || 0])
  const inputsNow = (ctx: DruxtModuleContext): string => JSON.stringify([props.viewId, displayId(), props.arguments || [], props.itemsPerPage, ctx.lang.value, stateNow()])

  /**
   * Puts the rows in the core store, so a fields row of standalone DruxtFields reads them there.
   *
   * The store takes a resource's partial or full flag from the query of its self link. A views row arrives with a
   * plain self link, but carries only the fields the view selected. Seeded as it comes, it would be marked full. A
   * later read of a field the view did not select would then render empty, and never fetch. So the self link is
   * rewritten with the fields the row carries.
   *
   * A row with no self link is not seeded. A fetch is slower than a store read, and wrong data is worse than both.
   *
   * @param ctx - The module context, for the core store.
   * @param results - The results.
   * @param lang - The language they were read in.
   */
  const seed = (ctx: DruxtModuleContext, { resources, included }: DruxtViewResults, lang = ctx.lang.value): void => {
    for (const data of [...resources, ...(included || [])]) {
      const self = decodeURI(data.links?.self?.href || '').split('?')[0]
      if (!self) continue
      const carries = [...Object.keys(data.attributes || {}), ...Object.keys(data.relationships || {})]
      ctx.store.addResource({
        prefix: lang,
        resource: { data, links: { self: { href: `${self}?fields[${data.type}]=${carries.join(',')}` } } },
      })
    }
  }

  /** Sets the models to what the URL holds of the view's own keys. */
  const fromRoute = (): void => {
    const keys = routeKeys()
    if (!keys || bound()) return
    const state = viewRouteState(route.query as never, keys)
    if (!sameFilters(state.filters, filters.value)) filters.value = state.filters
    if ((state.sort || undefined) !== (sort.value || undefined)) sort.value = state.sort
    if (state.page !== ((page.value as number | undefined) || 0)) page.value = state.page
    fromUrl = stateNow()
  }
  // The view starts with what the URL names, before its configuration is read. Its first read and its key then carry
  // the URL's state, on the server and at hydration alike, and `open()` only has to drop what is not the view's own.
  const guess = bound() ? undefined : viewRouteGuess(route.query as never)
  if (guess) {
    if (Object.keys(guess.filters).length) filters.value = guess.filters
    if (guess.sort) sort.value = guess.sort
    if (guess.page) page.value = guess.page
  }
  // A server render reads once, and Nuxt does not follow a key that changes during that read: the view would render
  // nothing. Opening drops what is not the view's own of the URL's guess, such as another view's filter or another
  // pager's page, which changes the models. So on the server the key keeps the state the view started with. The
  // browser starts with the same state, and finds the server's data under it.
  const started = import.meta.server ? { filters: filters.value, sort: sort.value, page: page.value } : undefined
  // Whether the view has opened: read its keys from the URL once, before its first results.
  let opened = false
  const open = (): void => {
    if (opened) return
    // The view's configuration could not be read, as for a reader who may read its results and not the view itself.
    // Nothing in the URL is then known to be the view's own, so none of the guess is sent to Drupal, as on 1.x.
    if (!view.value) {
      if (guess && Object.keys(guess.filters).length && toRaw(filters.value) === guess.filters) filters.value = undefined
      if (guess?.sort && sort.value === guess.sort) sort.value = undefined
      if (guess?.page && page.value === guess.page) page.value = undefined
      return
    }
    opened = true
    fromRoute()
  }
  // Notes the view the configuration is of. Another view has other keys in the URL, so it opens at its own.
  const configuredFor = (asked: string): void => {
    if (configured !== undefined && configured !== asked) opened = false
    configured = asked
  }
  // This view's own URL writes that have not committed. Until they have, the URL is behind the view, and is not
  // followed.
  let writing = 0
  // The query of the view's newest write, as text.
  let written: string | undefined
  const flat = (query: Record<string, unknown>): string => JSON.stringify(Object.entries(query).sort(([a], [b]) => a.localeCompare(b)))
  // Whether the next write adds a history entry. A filter change replaces the entry, and a pager or a sort link
  // adds one, so the back button returns to the page of results before.
  let pushes = false
  /** The URL for another page of this view, for the pager's links. */
  const pageUrl = (to: number): string | undefined => {
    const keys = routeKeys()
    if (!keys) return undefined
    return router.resolve({ path: route.path, hash: route.hash, query: viewRouteQuery(route.query as never, keys, { filters: filters.value as Record<string, unknown> | undefined, sort: sort.value as string | undefined, page: to }) as never }).href
  }

  if (import.meta.client) {
    // The view's state, written to the URL as it changes.
    watch([() => JSON.stringify(filters.value ?? {}), () => sort.value, () => page.value], () => {
      const add = pushes
      pushes = false
      // A state the view read from the URL is the URL's already.
      if (stateNow() === fromUrl) return
      fromUrl = undefined
      const keys = routeKeys()
      if (!keys || !opened || !writesRoute()) return
      const current = (pendingQueries.get(router) || route.query) as Record<string, string>
      const next = viewRouteQuery(current as never, keys, { filters: filters.value as Record<string, unknown> | undefined, sort: sort.value as string | undefined, page: (page.value as number | undefined) || 0 }) as Record<string, string>
      if (flat(next) === flat(current)) return
      pendingQueries.set(router, next)
      writing++
      written = flat(next)
      const to = { path: route.path, hash: route.hash, query: next }
      void trackWrite(router, add ? router.push(to) : router.replace(to)).finally(() => {
        writing--
        if (pendingQueries.get(router) === next) pendingQueries.delete(router)
        // Another navigation committed in place of this write, such as the back button's. No write is held now, and
        // the URL is not the one the view wrote, so the view follows it.
        if (!writing && !pendingQueries.has(router) && opened && writesRoute() && flat(route.query) !== written) fromRoute()
      })
    })
    // The URL, followed when something else changes it: the back button, a link, or another view with the same key.
    watch(() => route.query, (to) => {
      // A navigation that commits another query replaces a write still held. That write will not commit now, so
      // the next one starts from this query.
      const pending = pendingQueries.get(router)
      if (pending && flat(pending) !== flat(to)) pendingQueries.delete(router)
      if (opened && writesRoute() && !writing) fromRoute()
    })
    // Another display of the view can own other parts of the URL, such as another pager's place in `page`. So a view
    // takes what its new display owns of the URL, as on 1.x, before it reads that display's results. A view with the
    // `route` setting off takes its page alone, and keeps the filters and the sort it has.
    watch(displayId, () => {
      const keys = routeKeys()
      if (!opened || !keys || bound()) return
      if (writesRoute()) return fromRoute()
      const own = viewRouteState(route.query as never, keys).page
      if (own !== ((page.value as number | undefined) || 0)) page.value = own
    }, { flush: 'sync' })
  }

  return {
    /**
     * Reads the view's configuration entity: by uuid when the caller knows it, and by machine name otherwise.
     *
     * A signed-in visitor's token can allow fewer reads than the anonymous role, as a scope with fewer roles does, and
     * Drupal then answers with no entity. The configuration is then read again as the anonymous visitor, so a
     * signed-in visitor's view renders as an anonymous one's does.
     *
     * Drupal refuses some of those reads in place of an empty answer, as it does a view asked for by its uuid. A
     * refusal is an answer with no entity too, so the results are still read.
     *
     * @param ctx - The module context: the language and the client.
     * @param run - This run of the module, which tells whether a newer one has started.
     */
    async fetchConfig(ctx: DruxtModuleContext, run: DruxtModuleRun) {
      type ViewEntity = { id?: string, attributes?: unknown } | undefined
      const query = { 'filter[drupal_internal__id]': props.viewId, 'page[limit]': 1 }
      const read = async (): Promise<ViewEntity> => props.uuid
        ? (await ctx.client.getResource('view--view', props.uuid, undefined, ctx.lang.value))?.data
        : (await ctx.client.getCollection('view--view', query, ctx.lang.value))?.data?.[0]
      // The same read with no credentials. It goes to the URL the index lists, as the read above does.
      const readAnonymously = async (): Promise<ViewEntity> => {
        const href = (await ctx.client.getIndex('view--view', ctx.lang.value))?.href
        if (!href) return undefined
        const url = props.uuid ? `${href}/${encodeURIComponent(props.uuid)}` : ctx.client.buildQueryUrl(href, query)
        const { data } = await ctx.client.get<{ data?: ViewEntity | ViewEntity[] }>(url, { auth: false })
        return Array.isArray(data?.data) ? data.data[0] : data?.data
      }
      const asked = asksFor()
      let entity: ViewEntity
      let failed: unknown
      try {
        entity = await read()
      } catch (error) {
        failed = error
      }
      const refused = [401, 403, 404].includes(statusOf(failed) || 0)
      if (!entity && (!failed || refused) && ctx.client.auth?.loggedIn) entity = await readAnonymously().catch(() => undefined)
      // A newer read has started, as for another view. Its configuration is this view's, whichever answers last.
      if (!run.current()) return
      // A view on screen keeps the config it has when Drupal cannot be asked again, as on a static site.
      if (failed && !entity && view.value && configured === asked) return
      if (failed && !entity && !refused) {
        // The configuration of the view before this one is not this one's.
        view.value = undefined
        uuid.value = undefined
        throw failed
      }
      configuredFor(asked)
      // Without its configuration the view still reads its results, as 1.x did, and its rows render in the default
      // view mode. Development says why.
      if (!entity && import.meta.dev) console.warn(`[druxt] DruxtView could not read the configuration of the ${props.viewId || props.uuid} view, so its rows render in the default view mode and its exposed controls are left out. Drupal answered with no view, as it does to a role that may not read the view's configuration: grant the anonymous role, or the role the reader has, access to it.`)
      view.value = entity?.attributes as DruxtViewConfig | undefined
      uuid.value = entity?.id
    },

    /**
     * The wrapper candidates, as 1.x named them: the view with its display, the view's uuid with its display, then
     * the view, its uuid, and the display alone.
     *
     * In a language, each name also has a form with the langcode at its end. That form is tried first.
     *
     * @example <caption>The order, with no langcode</caption> @lang js
     * [
     *   'DruxtView[ViewId][DisplayId]',
     *   'DruxtView[UUID][DisplayId]',
     *   'DruxtView[ViewId]',
     *   'DruxtView[UUID]',
     *   'DruxtView[DisplayId]',
     * ]
     *
     * @example <caption>The page_1 display of the frontpage view</caption> @lang js
     * [
     *   'DruxtViewFrontpagePage1',
     *   'DruxtViewC3b2c1a0000040008000000000000001Page1',
     *   'DruxtViewFrontpage',
     *   'DruxtViewC3b2c1a0000040008000000000000001',
     *   'DruxtViewPage1',
     * ]
     */
    componentOptions: () => [
      [props.viewId, displayId()],
      [props.uuid || uuid.value, displayId()],
      [displayId()],
    ],

    /**
     * The settings: `druxt.views`, then the wrapper's own `druxt` settings, then the `settings` prop over both.
     *
     * They are merged deeply, as on 1.x: each source replaces the lists of the one before, and joins its objects. A
     * `query.bypassCache` function is called here, and the settings have its answer.
     *
     * @param _ctx - The module context, which the settings do not read.
     * @param wrapperSettings - The wrapper component's `druxt` settings, such as `{ query: { include: ['uid'] } }`.
     */
    settings: (_ctx: DruxtModuleContext, wrapperSettings: Record<string, unknown>): DruxtModuleSettings => {
      const merged = [wrapperSettings, props.settings].reduce(mergeSettings, { ...(druxtSettings.views as Record<string, unknown> | undefined) })
      // A `bypassCache` function is called with the Nuxt app, as entity's is. 1.x called it with the component.
      const bypassCache = (merged.query as { bypassCache?: unknown } | undefined)?.bypassCache
      bypassSetting = bypassCache === true || typeof bypassCache === 'function' || undefined
      return typeof bypassCache === 'function' ? { ...merged, query: { ...(merged.query as object), bypassCache: !!bypassCache(nuxtApp) } } : merged
    },

    /**
     * Reads the results, and seeds the rows into the core store.
     *
     * @param ctx - The module context: the language, the client and the model.
     * @param settings - The merged settings, whose `query` names the includes and fields to ask for.
     * @param run - This run of the module, which tells whether a newer one has started.
     */
    async fetchData(ctx: DruxtModuleContext, settings: DruxtModuleSettings, run: DruxtModuleRun) {
      context = ctx
      // The configuration read was overtaken, so the view has none to open with. The newer read asks for the results.
      if (!run.current()) return
      bypasses.value = bypassSetting
      restored = false
      const setting = (settings as { route?: unknown } | undefined)?.route
      routeSetting.value = setting === undefined ? undefined : setting !== false
      // The view opens at what the URL holds, before its first results are asked for.
      open()
      const listing = listingNow(ctx)
      const asking = JSON.stringify([filters.value ?? {}, sort.value ?? ''])
      const current = (page.value as number | undefined) || 0
      // Results the parent gives are rendered as they are, with no read, until the view asks for others.
      if (owned.value && hasResults(props.modelValue) && (givenFor ??= inputsNow(ctx)) === inputsNow(ctx)) {
        results.value = props.modelValue
        fetched = props.modelValue
        shownKey.value = undefined
        shownPage = current
        lastAsked = { filters: asking, page: current }
        shownFor.value = { listing, filters: asking, page: current, from: current }
        resetFrom = undefined
        seed(ctx, props.modelValue)
        return
      }
      owned.value = false
      // Drupal is asked only for the filters the display exposes, with their exposed operators and groups. A page's
      // query can hold other keys, such as a campaign's, and they are nobody's filter. A view whose configuration was
      // not read has no filter it knows of, so it sends none, as on 1.x.
      const exposedOnly = (given: DruxtViewProps['filters']): DruxtViewProps['filters'] => {
        if (!given) return given
        const names = new Set(exposedFilterKeys(view.value, displayId()))
        return Object.fromEntries(Object.entries(given).filter(([name]) => names.has(name)))
      }
      // A change to the filters or the sort goes back to the first page, whichever control made it: the page of one
      // filter is no page of another. A parent that changes the page in the same change keeps the page it set. The
      // first page is asked for here, and the page model is told once the rows are in, so one request is made.
      // A filter the URL changed keeps the page the URL names with it.
      const urls = stateNow() === fromUrl
      // Until those rows are in, the model still has the page from before. A second change in that time goes to the
      // first page too, as on 1.x, unless the page has changed as well.
      if (urls || resetFrom !== current) resetFrom = undefined
      const firstPage = resetFrom !== undefined || (!!lastAsked && lastAsked.filters !== asking && lastAsked.page === current && current !== 0 && !urls)
      if (firstPage) resetFrom = current
      const asked = firstPage ? 0 : current
      lastAsked = { filters: asking, page: asked }
      const query: Record<string, unknown> = viewQuery(props.viewId, displayId(), {
        arguments: props.arguments,
        filters: exposedOnly(filters.value as DruxtViewProps['filters']),
        page: firstPage ? undefined : page.value as number | undefined,
        pagerId: pager()?.id,
        itemsPerPage: props.itemsPerPage,
        // A sort is sent when the display exposes it, as a filter is.
        sort: exposedSorts(view.value, displayId()).some((exposed) => exposed.value === sort.value) ? sort.value as string | undefined : undefined,
      })

      // `jsonapi_views` serves a view as JSON:API, so it honours an include. A listing needs one: a row's taxonomy
      // terms and its body are in the document only as includes. The view's own parameters cannot express an include.
      // So it comes from the settings, under the name the entity module uses.
      const include = (settings?.query as { include?: unknown } | undefined)?.include
      if (Array.isArray(include) && include.length) query.include = include.join(',')

      // 1.x's field settings. `query.resourceTypes` lists the rows' resource types, and `query.bundleFilter` adds the
      // types of the display's bundle filter. Drupal is asked for the fields `query.fields` lists alone of each type,
      // with the row's id. The rows are seeded below by the fields they carry, so a field left out is read when needed.
      const limits = (settings?.query || {}) as { resourceTypes?: unknown, bundleFilter?: unknown, fields?: unknown }
      const types = Array.isArray(limits.resourceTypes) ? [...limits.resourceTypes as string[]] : []
      if (limits.bundleFilter === true) {
        type BundleFilter = { plugin_id?: string, entity_type?: string, value?: Record<string, unknown> }
        for (const filter of Object.values(displayOption<Record<string, BundleFilter>>(view.value, displayId(), 'filters') || {})) {
          if (filter?.plugin_id === 'bundle' && filter.value) types.push(...Object.keys(filter.value).map((bundle) => `${filter.entity_type}--${bundle}`))
        }
      }
      for (const type of types) query[`fields[${type}]`] = ['uuid', ...(Array.isArray(limits.fields) ? limits.fields as string[] : [])].join(',')

      // Renders the view with no rows, as 1.x did when Drupal gave it none to show.
      const showNone = (why: string): void => {
        if (import.meta.dev) console.warn(`[druxt] DruxtView could not read ${props.viewId}/${displayId()}${why}, so it renders no rows.`)
        const none: DruxtViewResults = { resources: [] }
        shownPage = asked
        shownFor.value = { listing, filters: asking, page: asked, from: current }
        shownKey.value = undefined
        cleared = false
        results.value = none
        fetched = none
        ctx.model.value = none
        // The view is at the first page now, as after a read that brought rows.
        resetFrom = undefined
        if (firstPage) page.value = 0
      }

      let read: Awaited<ReturnType<typeof store.getResults>>
      try {
        read = await store.getResults({
          viewId: props.viewId,
          displayId: displayId(),
          query,
          prefix: ctx.lang.value || '',
          // Read as the entity module reads it: `druxt.views.query.bypassCache`, or the wrapper's. It reads past the
          // store's copy.
          bypassCache: (settings?.query as { bypassCache?: unknown } | undefined)?.bypassCache === true,
          // The view reads a failure's status below, so its own read rejects.
          [REJECTS]: true,
        })
      } catch (error) {
        // A newer read has started, as for a second filter change. This one's failure is not the view's.
        if (!run.current()) return
        // Drupal refused this reader. Rows on screen were read for another visitor, as before a sign-out, so they go:
        // kept, they would show the next visitor what only the last one could read. After a clear of every view's
        // results they go for any failure, as on 1.x: nothing says that this reader may have them. They go for any
        // failure of another listing too, as on 1.x: another view, display, language or set of arguments has rows of
        // its own. Any other failure keeps them, below.
        //
        // A view with nothing on screen yet has no rows to keep. Either way it renders as a view with no rows, as on
        // 1.x, where its wrapper got no results. It reads again at the next flush, as a sign-in makes.
        const status = statusOf(error)
        if (status === 401 || status === 403 || !fetched || cleared || shownFor.value?.listing !== listing) {
          showNone(status ? ` (${status})` : '')
          return
        }
        // Another page of a view that is on screen could not be read, as on a static build that generated only the
        // first page, or with Drupal down. The rows stay, and the pager goes back to the page they are from.
        // Going back to the page on screen reads again, and with no Drupal that read fails too. The rows on screen
        // are that page's, so they stay.
        if (asked === shownPage) return
        if (import.meta.dev) console.warn(`[druxt] DruxtView could not read page ${asked} of ${props.viewId}, so it keeps page ${shownPage}.`)
        // The click's navigation can still be out. The run is still the current one unless something else has changed.
        await goBack(router, () => { if (run.current()) page.value = shownPage })
        return
      }
      // A newer read has started, as for a second filter change. Its rows are the view's, whichever answer arrives
      // last, so this one's are set on nothing: not the rows, not the model, not the page they are for.
      if (!run.current()) return
      // Drupal, or something in front of it, answered with no data. That is a view with no rows, as on 1.x: rows on
      // screen may be from before a clear, and another visitor's.
      if (!read) {
        showNone(' (its answer has no data)')
        return
      }
      shownPage = asked
      shownFor.value = { listing, filters: asking, page: asked, from: current }
      resetFrom = undefined
      if (firstPage) page.value = 0
      shownKey.value = resultsKey(props.viewId, displayId(), ctx.lang.value || '', query)
      shownLang = ctx.lang.value
      hold()

      results.value = read
      fetched = read
      ctx.model.value = read

      seed(ctx, read)
    },

    /**
     * The props the wrapper receives, beside the language and the model.
     *
     * @example @lang js
     * {
     *   view: { id: 'promoted_items', label: 'Promoted items', display: {} },
     *   resources: [{ type: 'node--article', id: 'd8dfd355-7f2f-4fc3-a149-288e4e293bdd', attributes: {} }],
     *   included: [],
     *   count: 8,
     *   links: { next: { href: '/jsonapi/views/promoted_items/block_1?page=1' } },
     *   model: {},
     *   pager: { type: 'mini', itemsPerPage: 4, exposed: false, id: 0 },
     * }
     */
    propsData: () => ({
      view: view.value,
      resources: results.value?.resources || [],
      // 1.x's name for the rows, for a template of a 1.x page: `<template #default="{ results }">`.
      results: results.value?.resources || [],
      // Everything the rows reference, as the document carried it. The store holds it, and the request has already
      // paid for it. A wrapper may have to compute across a row's references, as a listing does to resolve its rows'
      // taxonomy terms. It then works from the document, and does not read the store back one resource at a time.
      included: results.value?.included || [],
      count: results.value?.count,
      links: results.value?.links,
      model: filters.value,
      pager: pager(),
    }),

    /**
     * Renders the rows as the display says to render them.
     *
     * This is what a view renders with no wrapper of its own. DruxtWrapper renders the module's default slot, so the
     * rows appear where an empty fragment would.
     *
     * - A wrapper that renders its own listing does not render the slot.
     * - A template passed to the module replaces the slot. Core treats every module's default slot this way.
     *
     * The rows render through `DruxtEntity` or `DruxtField` when they are registered. So nothing in a consumer's code
     * changes when `@druxt/entity` is installed: see renderRows().
     *
     * `filters`, `sorts`, `results` and `pager` each render one part. `default` renders them all, in that order.
     *
     * @param ctx - The module context: the language, the client and the model.
     *
     * @example <caption>A wrapper with the pager on both sides of the rows</caption> @lang vue
     * <template>
     *   <section>
     *     <slot name="pager" />
     *     <slot name="results" />
     *     <slot name="pager" />
     *   </section>
     * </template>
     *
     * @example <caption>A wrapper with the whole view under a heading</caption> @lang vue
     * <template>
     *   <section>
     *     <h2>Latest</h2>
     *     <slot />
     *   </section>
     * </template>
     */
    slots: (ctx: DruxtModuleContext) => {
      // What a wrapper writes on a slot, such as a class, goes to what the slot renders, as on 1.x.
      type SlotAttrs = Record<string, unknown>
      // A display with no rows shows the custom text of its empty area in their place, as Drupal does and 1.x did.
      // A text area with a text format is Drupal's to process, and is not rendered.
      const emptyText = () => Object.entries(displayOption<Record<string, { plugin_id?: string, content?: unknown }>>(view.value, displayId(), 'empty') || {})
        .filter(([, area]) => area?.plugin_id === 'text_custom' && typeof area.content === 'string')
        .map(([key, area]) => h('div', { key, innerHTML: area.content }))
      const rows = (attrs?: SlotAttrs) => results.value && !results.value.resources?.length
        ? emptyText()
        : renderRows({
            instance,
            view: view.value,
            displayId: displayId(),
            resources: results.value?.resources || [],
            langcode: ctx.lang.value,
            attrs,
          })
      // The default controls of the display's exposed state. Each writes its model, which reads the results again
      // and tells a parent that binds it. A new filter or sort goes back to the first page, as Drupal's own form does.
      const filterControls = (attrs?: SlotAttrs) => {
        const exposed = exposedFilters(view.value, displayId())
        return exposed.length
          ? h(DruxtViewFilters, { ...attrs, 'filters': exposed, 'modelValue': filters.value, 'onUpdate:modelValue': (value: typeof filters.value) => { page.value = 0; filters.value = value } })
          : undefined
      }
      const sortControls = (attrs?: SlotAttrs) => {
        const exposed = exposedSorts(view.value, displayId())
        // The label the display's exposed form gives its sorts, which 1.x rendered. Without one the list has its own.
        const label = displayOption<{ options?: { exposed_sorts_label?: string } }>(view.value, displayId(), 'exposed_form')?.options?.exposed_sorts_label
        return exposed.length
          ? h(DruxtViewSorts, { ...attrs, 'sorts': exposed, 'modelValue': sort.value, ...(label ? { label } : {}), 'onUpdate:modelValue': (value: string) => { pushes = true; page.value = 0; sort.value = value } })
          : undefined
      }
      const pagerControls = (attrs?: SlotAttrs) => {
        const type = pager()?.type
        if (!type || type === 'none' || type === 'some') return undefined
        // A view that keeps its state in the URL links its pager to its own pages there.
        // The server renders the links too, so the browser hydrates the markup it was sent.
        const links = props.pageUrl || (opened && writesRoute() ? (to: number) => pageUrl(to) || '' : undefined)
        return h(DruxtViewPager, { ...attrs, 'modelValue': page.value || 0, 'hasNext': !!results.value?.links?.next, 'labels': pagerLabels(view.value, displayId()), 'pageUrl': links, 'onUpdate:modelValue': (value: number) => { pushes = true; page.value = value } })
      }
      // `results` is 1.x's name for the rows slot. A 1.x wrapper renders it as `<slot name="results" />`. The default
      // slot is the whole view: the controls around the rows. `filters`, `sorts` and `pager` are 1.x's names too.
      return {
        default: (attrs?: SlotAttrs) => [filterControls(attrs), sortControls(attrs), rows(attrs), pagerControls(attrs)],
        results: rows,
        filters: filterControls,
        sorts: sortControls,
        pager: pagerControls,
      }
    },

    /**
     * Whether the view renders nothing.
     *
     * A view with no rows renders nothing, as Drupal hides an empty block display. The exception is a display that
     * has an exposed form or an empty area to show. So is a later page of a display with a pager: a page past the
     * last keeps its pager, for a reader to go back with.
     */
    empty: () => !!results.value && !results.value.resources?.length && !showsWithoutRows() && !(((page.value as number | undefined) || 0) > 0 && routeKeys()?.paged),

    /** What a wrapper created by the development template tool starts with. */
    template: {
      debug: '{ view, resources }',
      from: '@druxt/views/runtime',
      props: 'druxtViewProps',
    },

    /** The state sent in the payload, so the browser renders what the server did. */
    state: { view, uuid, results, shownKey, shownFor, routeSetting, bypasses },

    /** Sets the restored results on the model, unless the parent gave their own. */
    restore(ctx: DruxtModuleContext) {
      context = ctx
      configuredFor(asksFor())
      restored = true
      // A hydrating view opens at what the URL holds too, as the server's render did.
      open()
      // The payload says what its rows were asked for. The view then knows the filters and the page of its rows, as
      // after a read of its own, and its next filter change goes back to the first page. The models are not read for
      // this: one can have changed since, and its own read is still to come.
      if (shownFor.value) {
        const { filters: asked, page: shown, from } = shownFor.value
        shownPage = shown
        lastAsked = { filters: asked, page: shown }
        resetFrom = undefined
        // The read went back to the first page for a filter change. The view that made it told its page model so, and
        // this one does too, unless its models have moved on.
        if (shown !== from && ((page.value as number | undefined) || 0) === from && asked === JSON.stringify([filters.value ?? {}, sort.value ?? ''])) page.value = shown
      }
      if (owned.value) givenFor ??= inputsNow(ctx)
      // The payload has a copy of the rows, and the store has the rows themselves, or newer ones another view has read
      // since. The view shows the store's, as on 1.x, and follows them from there. Newer rows go to the core store too.
      const stored = shownKey.value ? store.results[shownKey.value] : undefined
      shownLang = ctx.lang.value
      if (stored) {
        const newer = !!results.value && JSON.stringify(stored) !== JSON.stringify(results.value)
        results.value = stored
        if (newer) seed(ctx, stored)
      }
      hold()
      const own = !ctx.model.value || toRaw(ctx.model.value) === toRaw(fetched)
      fetched = results.value
      if (own && results.value) ctx.model.value = results.value
    },

    /**
     * Every input the results depend on.
     *
     * The three named models are inputs, so a change to the filters, the sort or the page fetches again. Core adds
     * the language.
     */
    watch: () => {
      const state = started || { filters: filters.value, sort: sort.value, page: page.value }
      return [
        props.viewId,
        displayId(),
        props.uuid,
        props.arguments,
        state.filters,
        state.page,
        props.itemsPerPage,
        state.sort,
        props.settings,
        given.value,
        ...(keyed.value ? [id] : []),
      ]
    },
  }
}
