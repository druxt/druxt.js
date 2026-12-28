// What Druxt 2 removed from Druxt 1.x, and what replaces each.
//
// The compat package shims most of these. Its warnings and the generated "Upgrading from 0.x" table both read this
// list, so they never say different things.
//
// Every code fragment in a subject, a shim or a replacement is in backticks: the docs render them as inline Markdown.
//
// Nothing here imports Vue, Nuxt or h3.

// cspell:ignore druxtstore addresource (the id of a 0.x deprecation)
import type { DruxtDeprecationKind } from '@druxt/client'

/** A 1.x API that Druxt 2 removed. */
export interface DruxtRemoved {
  /** The code: `DRUXT_D12` and three digits. It is permanent and never reused. */
  code: string
  /** What was removed. */
  kind: DruxtDeprecationKind
  /** The thing as a 1.x site wrote it. */
  subject: string
  /** The 1.x package it was part of. */
  from: string
  /** How a warning names it, when that differs from the subject. */
  shim?: string
  /** What 2.x offers in its place. It completes the sentence "On 2.x, …". */
  replacement: string
  /** Whether `@druxt/compat` keeps it working. */
  shimmed: boolean
  /** Whether `@druxt/compat` warns when it is used. */
  warns: boolean
  /** The 0.x deprecation this is the removal of, by its id in that package's deprecations, when 0.x deprecated it. */
  deprecatedAs?: string
}

/**
 * Builds the sentence the compat package prints for a 1.x shim in use.
 *
 * @param shim - The 1.x thing in use, such as `this.$store`.
 * @param replacement - What 2.x offers in its place.
 * @param where - The component or file using it, when known.
 * @returns The sentence.
 */
export const compatSentence = (shim: string, replacement: string, where?: string): string =>
  `${shim}${where ? ` in ${where}` : ''} is 1.x. On 2.x, ${replacement}.`

/**
 * Builds the sentence for an entry of the list.
 *
 * @param entry - The removed API.
 * @param where - The component or file using it, when known.
 * @returns The sentence the warning prints, and the docs page shows.
 */
export const removedSentence = (entry: Pick<DruxtRemoved, 'subject' | 'shim' | 'replacement'>, where?: string): string =>
  compatSentence(entry.shim || entry.subject, entry.replacement, where)

const mixin = (code: string, subject: string, from: string, replacement: string, deprecatedAs?: string): DruxtRemoved =>
  ({ code, kind: 'mixin', subject: `\`${subject}\``, from, replacement, shimmed: true, warns: false, ...(deprecatedAs ? { deprecatedAs } : {}) })

/** Every 1.x API the compat package knows Druxt 2 removed, by a name the package's own code uses. */
export const DRUXT_REMOVED = {
  // The wrapper mixins. Each sits on the 2.x props object that replaced it.
  DruxtEntityMixin: mixin('DRUXT_D12001', 'DruxtEntityMixin', 'druxt-entity', 'declare `druxtEntityProps` and call `useDruxtEntity()`'),
  DruxtFieldMixin: mixin('DRUXT_D12002', 'DruxtFieldMixin', 'druxt-entity', 'declare `druxtFieldProps` and call `useDruxtField()`'),
  DruxtEntityContextMixin: mixin('DRUXT_D12003', 'DruxtEntityContextMixin', 'druxt-entity', 'declare a `context` prop on the wrapper, and pass `context` on to each child that reads it', 'druxtentitycontextmixin'),
  DruxtBlocksBlockMixin: mixin('DRUXT_D12004', 'DruxtBlocksBlockMixin', 'druxt-blocks', 'declare `druxtBlockProps` and call `useDruxtBlock()`'),
  DruxtBlocksRegionMixin: mixin('DRUXT_D12005', 'DruxtBlocksRegionMixin', 'druxt-blocks', 'declare `druxtBlockRegionProps` and call `useDruxtBlockRegion()`'),
  DruxtBreadcrumbMixin: mixin('DRUXT_D12006', 'DruxtBreadcrumbMixin', 'druxt-breadcrumb', 'declare `druxtBreadcrumbProps` and call `useDruxtBreadcrumb()`'),
  DruxtMenuMixin: mixin('DRUXT_D12007', 'DruxtMenuMixin', 'druxt-menu', 'declare `druxtMenuProps` and call `useDruxtMenu()`'),
  DruxtRouterMixin: mixin('DRUXT_D12008', 'DruxtRouterMixin', 'druxt-router', 'declare `druxtRouterProps` and call `useDruxtRouter()`'),
  DruxtRouterEntityMixin: mixin('DRUXT_D12009', 'DruxtRouterEntityMixin', 'druxt-router', 'declare `druxtRouterEntityProps` and call `useDruxtRouterEntity()`'),
  DruxtSchemaMixin: mixin('DRUXT_D12010', 'DruxtSchemaMixin', 'druxt-schema', 'call `useDruxtSchema()`'),
  DruxtSiteMixin: mixin('DRUXT_D12011', 'DruxtSiteMixin', 'druxt-site', 'declare `druxtSiteProps` and call `useDruxtSite()`'),
  DruxtViewsViewMixin: mixin('DRUXT_D12012', 'DruxtViewsViewMixin', 'druxt-views', 'declare `druxtViewProps`'),
  DruxtViewsFilterMixin: mixin('DRUXT_D12013', 'DruxtViewsFilterMixin', 'druxt-views', 'render `DruxtViewFilters`, or read `exposedFilters()` and bind `v-model:filters`'),
  DruxtViewsFiltersMixin: mixin('DRUXT_D12014', 'DruxtViewsFiltersMixin', 'druxt-views', 'render `DruxtViewFilters`, or read `exposedFilters()` and bind `v-model:filters`'),
  DruxtViewsPagerMixin: mixin('DRUXT_D12015', 'DruxtViewsPagerMixin', 'druxt-views', 'render `DruxtViewPager`, or bind `v-model:page`'),
  DruxtViewsSortsMixin: mixin('DRUXT_D12016', 'DruxtViewsSortsMixin', 'druxt-views', 'render `DruxtViewSorts`, or read `exposedSorts()` and bind `v-model:sort`'),

  // The Vuex store. 2.x has Pinia stores, with actions where 1.x had mutations and no getters.
  storeDispatch: { code: 'DRUXT_D12017', kind: 'method', subject: '`this.$store.dispatch()`', shim: '`$store.dispatch()`', from: 'druxt', replacement: 'call the Pinia store\'s action, such as `useDruxtStore().getResource()`', shimmed: true, warns: true },
  storeCommit: { code: 'DRUXT_D12018', kind: 'method', subject: '`this.$store.commit()`', shim: '`$store.commit()`', from: 'druxt', replacement: 'call the Pinia store\'s action, such as `useDruxtStore().addResource()`', shimmed: true, warns: true },
  storeGetters: { code: 'DRUXT_D12019', kind: 'behaviour', subject: '`this.$store.getters`', shim: '`$store.getters`', from: 'druxt', replacement: 'read the store\'s state, since 2.x stores have no getters', shimmed: false, warns: true },
  'druxtRouter/addEntity': { code: 'DRUXT_D12020', kind: 'store-mutation', subject: '`druxtRouter/addEntity`', shim: '`$store` call `druxtRouter/addEntity`', from: 'druxt-router', replacement: 'call it as `druxt/addResource`', shimmed: true, warns: true, deprecatedAs: 'druxtrouter-store-addentity' },
  'druxtRouter/getEntity': { code: 'DRUXT_D12021', kind: 'store-action', subject: '`druxtRouter/getEntity`', shim: '`$store` call `druxtRouter/getEntity`', from: 'druxt-router', replacement: 'call it as `druxt/getResource`', shimmed: true, warns: true, deprecatedAs: 'druxtrouter-store-getentity' },
  'druxtRouter/getResources': { code: 'DRUXT_D12022', kind: 'store-action', subject: '`druxtRouter/getResources`', shim: '`$store` call `druxtRouter/getResources`', from: 'druxt-router', replacement: 'call it as `druxt/getCollection`', shimmed: true, warns: true, deprecatedAs: 'druxtrouter-store-getresources' },
  'druxtMenu/flushEntities': { code: 'DRUXT_D12023', kind: 'store-mutation', subject: '`druxtMenu/flushEntities`', shim: '`$store` call `druxtMenu/flushEntities`', from: 'druxt-menu', replacement: 'call it as `druxtMenu/flush`', shimmed: true, warns: true },
  'druxtSchema/addSchema': { code: 'DRUXT_D12024', kind: 'store-mutation', subject: '`druxtSchema/addSchema`', from: 'druxt-schema', replacement: 'the schema store reads schemas on `get()`; there is nothing to add', shimmed: false, warns: false },
  'druxt/views/addResults': { code: 'DRUXT_D12025', kind: 'store-mutation', subject: '`druxt/views/addResults`', from: 'druxt-views', replacement: 'the views store fills results on `getResults()`; there is nothing to add', shimmed: false, warns: false },
  'druxtMenu/addEntities': { code: 'DRUXT_D12026', kind: 'store-mutation', subject: '`druxtMenu/addEntities`', from: 'druxt-menu', replacement: 'the menu store fills links on `get()`; there is nothing to add', shimmed: false, warns: false },

  // The options API hooks Nuxt 2 gave a component.
  fetchOption: { code: 'DRUXT_D12027', kind: 'option', subject: 'The `fetch()` component option', shim: 'the `fetch()` option', from: 'druxt', replacement: 'load data with `useAsyncData()` or a Druxt composable', shimmed: true, warns: true },
  headOption: { code: 'DRUXT_D12028', kind: 'option', subject: 'The `head()` component option', shim: 'the `head()` option', from: 'druxt', replacement: 'call `useHead()`', shimmed: true, warns: true },

  // The functions 1.x's `druxt` package exported. The compat package's `druxt` alias has none of them.
  deprecate: { code: 'DRUXT_D12029', kind: 'function', subject: '`deprecate()`', from: 'druxt', replacement: 'call `createDeprecator()` from `@druxt/client`', shimmed: false, warns: false },
  getLanguages: { code: 'DRUXT_D12030', kind: 'function', subject: '`getLanguages()`', from: 'druxt', replacement: 'call `useDruxtLanguages()` in the app, or `getLanguages()` from `@druxt/core` in a module', shimmed: false, warns: false },
  getLinkUrl: { code: 'DRUXT_D12031', kind: 'function', subject: '`getLinkUrl()`', from: 'druxt', replacement: 'call `linkTarget()` from `@druxt/entity/runtime` with the link\'s `resolvable_uri`, else its `uri`, and the URL prefix of the page\'s language; it gives `{ to }` for a page of the site, `{ href }` for anything else, or `undefined`', shimmed: false, warns: false },
  resolveLink: { code: 'DRUXT_D12032', kind: 'function', subject: '`resolveLink()`', from: 'druxt', replacement: 'call `linkTarget()` from `@druxt/entity/runtime` for a link item\'s URI, as the link field resolves it, or `useDruxtSiteLink()` for a Drupal file and a URL on the site\'s own hosts; a route is a string', shimmed: false, warns: false },
  getFrontendUrl: { code: 'DRUXT_D12033', kind: 'function', subject: '`getFrontendUrl()`', from: 'druxt', replacement: 'name the site\'s own host in the `hosts` option of `resolveSiteLink()`; `useDruxtSiteLink()` reads it for a component', shimmed: false, warns: false },

  // What 1.x's `DruxtClient` did through Axios, and the method 0.26.0 deprecated. The client warns about each Axios
  // request option it is given.
  axiosRequestOptions: { code: 'DRUXT_D12034', kind: 'option', subject: 'An Axios request option of `DruxtClient.get()`, such as `timeout` or `auth`', from: 'druxt', replacement: 'pass `params`, `headers` and `validateStatus` as before, send Basic credentials as an `Authorization` header, and set anything else in the client\'s `fetch` option', shimmed: false, warns: false },
  responseHeaders: { code: 'DRUXT_D12035', kind: 'behaviour', subject: 'A `DruxtClient` response\'s `headers` as a plain object, such as `response.headers[\'content-type\']`', from: 'druxt', replacement: 'read a header with `response.headers.get(\'content-type\')`, as `headers` is a Fetch `Headers`', shimmed: false, warns: false },
  processCache: { code: 'DRUXT_D12036', kind: 'method', subject: '`DruxtClient.processCache()`', from: 'druxt', replacement: 'read with `get()`, which the server cache keeps the response of, and name a `cacheArea` for a module\'s own reads', shimmed: false, warns: false, deprecatedAs: 'druxtclient-processcache' },
  queryListRepeated: { code: 'DRUXT_D12037', kind: 'behaviour', subject: 'An `include` or `sort` list in a `DruxtClient` query, written as a repeated key such as `include=uid&include=field_tags`', from: 'druxt', replacement: 'the list is joined into the one value Drupal reads, `include=uid,field_tags`', shimmed: false, warns: false },
  cacheLifetimeUnkept: { code: 'DRUXT_D12038', kind: 'behaviour', subject: '`DruxtClient.cacheLifetime()` answering `0` for a document the server cache did not keep', from: 'druxt', replacement: 'such a document has the time its own `Cache-Control` gives, and one the cache keeps has the time it is kept for', shimmed: false, warns: false },
  // What 1.x's `druxt-schema` package had, and 2.x has another way for.
  createSchemaRefresh: { code: 'DRUXT_D12060', kind: 'function', subject: '`createSchemaRefresh()`', from: 'druxt-schema', replacement: 'a static site refreshes its schemas with a rebuild; on a server of your own, `createSchemaHold()` from `@druxt/schema/server` stores what `DruxtSchema` from `@druxt/schema/generator` regenerates', shimmed: false, warns: false },
  DruxtSchemaStore: { code: 'DRUXT_D12061', kind: 'function', subject: '`DruxtSchemaStore({ store })`', from: 'druxt-schema', replacement: 'the schema module registers its Pinia store itself; read it with `useDruxtSchemaStore()`', shimmed: false, warns: false },
  schemaStoreState: { code: 'DRUXT_D12062', kind: 'behaviour', subject: '`state.druxtSchema.schemas[id]`', from: 'druxt-schema', replacement: 'read `schemas[prefix][id]`, where the prefix is the URL prefix of the language, and empty for the language served with no prefix', shimmed: false, warns: false },
  // The router: the entities its store kept, the call that registered its Vuex module, and a redirect that changed.
  'druxtRouter/entities': { code: 'DRUXT_D12050', kind: 'behaviour', subject: '`state.druxtRouter.entities`', from: 'druxt-router', replacement: 'read `state.druxt.resources`, which has each resource by its type and id', shimmed: false, warns: false },
  DruxtRouterStore: { code: 'DRUXT_D12051', kind: 'function', subject: '`DruxtRouterStore({ store })`', from: 'druxt-router', replacement: 'remove the call, since the router\'s plugin registers its Pinia store; `DruxtRouterStore` is `useDruxtRouterStore`', shimmed: true, warns: false },
  routeTypeCanonical: { code: 'DRUXT_D12052', kind: 'behaviour', subject: 'A custom route type with no `canonical`, whose routes did not redirect', from: 'druxt-router', replacement: 'such a route redirects to the path Decoupled Router resolved, so give the type a `canonical` to send it elsewhere', shimmed: false, warns: false },
  routePathMatch: { code: 'DRUXT_D12053', kind: 'behaviour', subject: 'The wildcard route\'s `params.pathMatch` as one string', from: 'druxt-router', replacement: 'read `useRoute().path`, since `params.pathMatch` is an array of the path\'s segments', shimmed: false, warns: false },
  // The client's `settings`, which 1.x's plugin set to the module's options.
  druxtSettings: { code: 'DRUXT_D12040', kind: 'behaviour', subject: '`$druxt.settings`', shim: '`$druxt.settings`', from: 'druxt', replacement: 'call `useDruxtSettings()` for a module\'s settings, and read the client\'s own options, such as `baseUrl`, from `$druxt.options`', shimmed: true, warns: true },

  // The 1.x keys of the store. A resource has one record, and a collection's key is no longer the md5 of its query.
  addResourceHash: { code: 'DRUXT_D12041', kind: 'argument', subject: 'The `hash` argument of `druxt/addResource`', shim: 'the `hash` argument of `druxt/addResource`', from: 'druxt', replacement: 'leave it out, since the store has one record for each resource', shimmed: false, warns: true, deprecatedAs: 'druxtstore-addresource-hash' },
  flushCollectionHash: { code: 'DRUXT_D12042', kind: 'argument', subject: 'An md5 `hash` in `druxt/flushCollection`', shim: 'an md5 `hash` in `druxt/flushCollection`', from: 'druxt', replacement: 'pass the `query` the collection was fetched with, since a collection\'s key is no longer the md5 of its query', shimmed: false, warns: true },

  // The stories 1.x's `druxt` registered with Storybook, as its other packages did.
  storybook: { code: 'DRUXT_D12043', kind: 'behaviour', subject: 'The Storybook stories of `druxt`', from: 'druxt', replacement: 'write the site\'s own stories, as for any Vue component; the Druxt tab in Nuxt DevTools lists a page\'s modules and their wrapper candidates', shimmed: false, warns: false },

  // Nuxt 2 registered every component of a site on the app, where a module finds its wrappers by name.
  moduleWrapperNames: { code: 'DRUXT_D12044', kind: 'behaviour', subject: 'Wrappers of a module whose name does not start with `Druxt`, found among the site\'s components', from: 'druxt', replacement: 'name the module `Druxt…`, list its wrappers in its own `components` option, or set `global: true` on their directory, since only a site\'s `Druxt*` components are registered globally', shimmed: false, warns: false },
  // 1.x's views store, the Vuex module `druxt/views`, and what a view hands a wrapper in another shape on 2.x.
  'druxt/views/getResults': { code: 'DRUXT_D12070', kind: 'store-action', subject: '`druxt/views/getResults`', shim: '`$store` call `druxt/views/getResults`', from: 'druxt-views', replacement: 'call it as `druxtViews/getResults`', shimmed: true, warns: true },
  'druxt/views/flushResults': { code: 'DRUXT_D12071', kind: 'store-mutation', subject: '`druxt/views/flushResults`', shim: '`$store` call `druxt/views/flushResults`', from: 'druxt-views', replacement: 'call it as `druxtViews/flushResults`', shimmed: true, warns: true },
  viewWrapperView: { code: 'DRUXT_D12072', kind: 'behaviour', subject: 'A view wrapper\'s `view` as Drupal\'s document, read as `view.data.attributes`', from: 'druxt-views', replacement: 'read the view\'s configuration from `view` itself, such as `view.label`', shimmed: false, warns: false },

  // What 2.x's views module does another way, or no longer has.
  viewsStorybook: { code: 'DRUXT_D12073', kind: 'behaviour', subject: 'The Storybook integration of `druxt-views`', from: 'druxt-views', replacement: 'maintain the site\'s own stories, and read a view\'s wrapper candidates in the Druxt tab of Nuxt DevTools', shimmed: false, warns: false },
  viewRouteQueryNames: { code: 'DRUXT_D12074', kind: 'behaviour', subject: 'A Views page route\'s state under `filter[<identifier>]`, `sort` and the pager\'s place in `page`', from: 'druxt-views', replacement: 'a view\'s own route keeps its state under Drupal\'s names, such as `?difficulty=easy&sort_by=created&page=1`', shimmed: false, warns: false },
  viewModelState: { code: 'DRUXT_D12075', kind: 'prop', subject: '`DruxtView` `v-model` as one object of `filter`, `page` and `sort`', from: 'druxt-views', replacement: 'bind `v-model:filters`, `v-model:sort` and `v-model:page`, since `v-model` is the results', shimmed: false, warns: false },
  viewUuidAlone: { code: 'DRUXT_D12076', kind: 'prop', subject: '`DruxtView` with its `uuid` and no `viewId`', from: 'druxt-views', replacement: 'pass `view-id`, which is required, with or without the `uuid`', shimmed: false, warns: false },
  viewsFlushHash: { code: 'DRUXT_D12077', kind: 'argument', subject: 'The `hash` of `druxt/views/flushResults`', from: 'druxt-views', replacement: '`flushResults()` empties the whole language of a display, and takes no `hash`', shimmed: false, warns: false },
  viewEmptyWrapper: { code: 'DRUXT_D12078', kind: 'behaviour', subject: 'A view with no rows rendering its wrapper', from: 'druxt-views', replacement: 'a view with no rows renders no element, unless its display has an exposed form, an empty area or a pager on a later page', shimmed: false, warns: false },
  viewSortsOrderOption: { code: 'DRUXT_D12079', kind: 'behaviour', subject: 'The sorts rendering only with the exposed form\'s sort order option on, each as a link', from: 'druxt-views', replacement: 'the sorts render whenever the display exposes one, each as a button, and a new sort goes back to the first page', shimmed: false, warns: false },
  viewStaticReadAgain: { code: 'DRUXT_D12130', kind: 'behaviour', subject: 'A view with `query.bypassCache` read again in the browser on every static site', from: 'druxt-views', replacement: 'set `druxt.static.hybrid` for a static site beside a live Drupal; without it the view shows what the build read', shimmed: false, warns: false },
  viewTypeProp: { code: 'DRUXT_D12131', kind: 'prop', subject: '`DruxtView`\'s `type` prop', from: 'druxt-views', replacement: 'drop it; it was the resource type of the view\'s configuration, which is always `view--view`', shimmed: false, warns: false },
  // druxt-auth 0.x, which was built on nuxt/auth. On 2.x the sign-in is in `@druxt/core`, under `druxt.auth`.
  '$auth': { code: 'DRUXT_D12120', kind: 'behaviour', subject: '`this.$auth`', shim: '`$auth`', from: 'druxt-auth', replacement: 'call `useDruxtAuth()`, which has `loggedIn`, `user`, `fetchUser()`, the sign-ins and `logout()`', shimmed: true, warns: true },
  '$auth.loginWith': { code: 'DRUXT_D12121', kind: 'method', subject: '`this.$auth.loginWith()`', shim: '`$auth.loginWith()`', from: 'druxt-auth', replacement: 'call `useDruxtAuth().loginWithPassword()` for `drupal-password`, and `loginWithDrupal()` or `loginWithCredentials()` for `drupal-authorization_code`', shimmed: true, warns: true },
  '$auth.strategy.resetPassword': { code: 'DRUXT_D12122', kind: 'method', subject: '`this.$auth.strategy.resetPassword()`', shim: '`$auth.strategy.resetPassword()`', from: 'druxt-auth', replacement: 'call `useDruxtAuth().resetPassword()`, with `druxt.auth.passwordReset` set', shimmed: true, warns: true },
  authMiddleware: { code: 'DRUXT_D12123', kind: 'option', subject: 'The `auth` route middleware, as `middleware: \'auth\'`', from: 'druxt-auth', replacement: 'name the `druxt-auth` route middleware, with `definePageMeta({ middleware: \'druxt-auth\' })`', shimmed: true, warns: false },
  authRouterMiddleware: { code: 'DRUXT_D12128', kind: 'option', subject: 'nuxt/auth\'s guard on every page, `router: { middleware: [\'auth\'] }` in `nuxt.config`', from: 'druxt-auth', replacement: 'set `druxt.auth.guard: true`; `@druxt/core` warns at build while `router.middleware` has `auth`', shimmed: false, warns: false },
  authPageOption: { code: 'DRUXT_D12129', kind: 'option', subject: 'nuxt/auth\'s `auth: false` and `auth: \'guest\'` on a page\'s component', from: 'druxt-auth', replacement: 'set the same value in the page meta, with `definePageMeta({ auth: false })` or `definePageMeta({ auth: \'guest\' })`', shimmed: false, warns: false },
  authModule: { code: 'DRUXT_D12124', kind: 'option', subject: 'The `druxt-auth` module entry and its options, `[\'druxt-auth\', { clientId }]`', from: 'druxt-auth', replacement: 'set the same options under `druxt.auth`, with `@druxt/core` in `modules`', shimmed: false, warns: false },
  authRedirect: { code: 'DRUXT_D12125', kind: 'option', subject: 'nuxt/auth\'s `auth.redirect` in `nuxt.config`', from: 'druxt-auth', replacement: 'set `druxt.auth.callback`, `login`, `home` and `logout`; `@druxt/core` reads the four from `auth.redirect` when `druxt.auth` sets none', shimmed: false, warns: false },
  authStrategies: { code: 'DRUXT_D12126', kind: 'option', subject: 'nuxt/auth\'s `auth.strategies` in `nuxt.config`', from: 'druxt-auth', replacement: 'set an endpoint as its `druxt.auth` option, such as `druxt.auth.sessionLogout`; `@druxt/core` reads the endpoints of `drupal-authorization_code` and `drupal-password`, and warns at build for any other key or strategy', shimmed: false, warns: false },
  authStrategyProp: { code: 'DRUXT_D12127', kind: 'behaviour', subject: 'A sign-in strategy of the site\'s own, and nuxt/auth\'s `auth.defaultStrategy`', from: 'druxt-auth', replacement: 'pick one of the two sign-ins with the `strategy` prop of `DruxtAuthLogin`, `drupal-password` or `drupal-authorization_code`', shimmed: false, warns: false },

  // 1.x sent a server render's requests through `@nuxtjs/axios`, which forwarded the visitor's request headers.
  proxyHeaders: { code: 'DRUXT_D12045', kind: 'option', subject: '`axios.proxyHeaders` and `axios.proxyHeadersIgnore`, the `@nuxtjs/axios` options that chose the visitor\'s request headers a server render sent Drupal', from: 'druxt', replacement: 'list those headers in `druxt.forwardHeaders`, such as `[\'accept-language\']`, which sends none by default', shimmed: false, warns: false },
  // Output of druxt-entity that 2.x leaves to Drupal's settings.
  entityLinkNewTab: { code: 'DRUXT_D12080', kind: 'behaviour', subject: 'A link field\'s external URL and a file\'s link always opening in a new tab', from: 'druxt-entity', replacement: 'a link opens in a new tab when its formatter in Drupal sets "Open link in new window", and a field wrapper renders a file\'s link with the `target` it wants', shimmed: false, warns: false },
  entityFalsyEmpty: { code: 'DRUXT_D12081', kind: 'behaviour', subject: 'A field whose value is `false` or `0` left out of a view as empty', from: 'druxt-entity', replacement: 'such a field renders, as in Drupal; hide it in Drupal\'s Manage display, or leave it out in a wrapper', shimmed: false, warns: false },
  druxtFieldOptions: { code: 'DRUXT_D12082', kind: 'prop', subject: '`DruxtField`\'s `options` prop', from: 'druxt-entity', replacement: 'drop it; it had no effect, and a wrapper chosen by name changes a field\'s output', shimmed: false, warns: false, deprecatedAs: 'druxtfield-options-prop' },
  druxtEntityFormInstance: { code: 'DRUXT_D12083', kind: 'method', subject: '`onSubmit()`, `onReset()` and `storedEntity` on a `DruxtEntityForm` instance', from: 'druxt-entity', replacement: 'call `submit()` and `reset()` from `useDruxtEntityForm()` in a component inside the form, and read the stored copy with `useDruxtStore().peekResource()`', shimmed: false, warns: false },
  entityFullWrappers: { code: 'DRUXT_D12084', kind: 'wrapper', subject: 'A `…Full` entity wrapper, such as `DruxtEntityNodePageFull`, for a bundle with no `full` display', from: 'druxt-entity', replacement: 'name it for the display that renders, such as `DruxtEntityNodePageDefault`, and declare a `mode` prop to tell a router page from a listed one', shimmed: false, warns: false },
  entityStaticRefetch: { code: 'DRUXT_D12085', kind: 'behaviour', subject: 'An entity read again in the browser when a static page mounts', from: 'druxt-entity', replacement: 'a static build renders the entity the build read, with `druxt.static.hybrid` too; serve the site with Nuxt\'s server for content newer than the build', shimmed: false, warns: false },
  entityMissingSchemaPanel: { code: 'DRUXT_D12086', kind: 'behaviour', subject: 'The development panel that showed a resource with no schema', from: 'druxt-entity', replacement: 'such a resource renders through its wrapper or a template in `DruxtEntity`\'s default slot', shimmed: false, warns: false },
  // What 1.x's `druxt-menu` gave a site, where 2.x gives it another way.
  'druxtMenu/get': { code: 'DRUXT_D12090', kind: 'store-action', subject: 'The entities `druxtMenu/get` answered', from: 'druxt-menu', replacement: 'read a link\'s `title`, `url` and `parent` from what it answers, which is the menu\'s links, each with its `entity` from a JSON:API source', shimmed: false, warns: false },
  menuItemEntity: { code: 'DRUXT_D12091', kind: 'behaviour', subject: 'The `entity` of every menu item', from: 'druxt-menu', replacement: 'read `item.title`, `item.url` and `item.parent`, since a link read from a linkset has no `entity`; `druxt.menu.source: \'jsonapi_menu_items\'` reads the links with one', shimmed: false, warns: false },
  getMenuLinkUrl: { code: 'DRUXT_D12092', kind: 'function', subject: '`getMenuLinkUrl()`', from: 'druxt-menu', replacement: 'read `url` from the menu link, which each source sets', shimmed: false, warns: false },
  menuFailedRead: { code: 'DRUXT_D12093', kind: 'behaviour', subject: 'An empty menu for a read of JSON:API Menu Items that failed', from: 'druxt-menu', replacement: 'handle the error that `readMenu()` and the menu store reject with; a 403 or a 404 still reads as a menu with no links', shimmed: false, warns: false },
  menuActiveTrailClass: { code: 'DRUXT_D12094', kind: 'behaviour', subject: 'The `active-trail` class of a menu item', from: 'druxt-menu', replacement: 'style `druxt-menu__item--active-trail`, which is on each `li` of the active trail', shimmed: false, warns: false },
  blockPlacementsPerVisitor: { code: 'DRUXT_D12095', kind: 'behaviour', subject: 'Block placements read with each visitor\'s own access', from: 'druxt-blocks', replacement: 'render a block that only some visitors may see from the site\'s own code, with a placement given to `DruxtBlock` as `block`: every visitor gets the same placements, and a block with a condition such as `user_role` is hidden', shimmed: false, warns: false },
  blockEmptyPages: { code: 'DRUXT_D12096', kind: 'behaviour', subject: 'A block hidden by an empty Pages setting', from: 'druxt-blocks', replacement: 'list the pages in Drupal: a `request_path` condition that lists no page passes, and a negated one fails, as Drupal decides it', shimmed: false, warns: false },
  blockRegionHiddenSlots: { code: 'DRUXT_D12097', kind: 'behaviour', subject: 'A region wrapper\'s slot and `blocks` entry for a hidden block', from: 'druxt-blocks', replacement: 'set the block\'s Pages setting in Drupal: a region gives its wrapper the visible blocks only, as a hidden one may be limited to a role', shimmed: false, warns: false },
  blockQueryFields: { code: 'DRUXT_D12098', kind: 'behaviour', subject: 'Every attribute of a placement, unless `druxt.blocks.query.fields` limited them', from: 'druxt-blocks', replacement: 'list each attribute a wrapper reads beyond the plugin, region, theme, weight, status, settings, visibility and dependencies in `druxt.blocks.query.fields`, which adds to them', shimmed: false, warns: false },
  breadcrumbHomeRouteLabel: { code: 'DRUXT_D12099', kind: 'behaviour', subject: 'A home crumb labelled with the front page route\'s label', from: 'druxt-breadcrumb', replacement: 'set `druxt.breadcrumb.homeLabel`, a string or a map by langcode; a router trail says `Home` without it', shimmed: false, warns: false },
  sitePendingElement: { code: 'DRUXT_D12100', kind: 'behaviour', subject: 'The empty `div` that `DruxtSite` rendered while its regions were read', from: 'druxt-site', replacement: 'style the page from the regions\' own markup: `DruxtSite` renders nothing until its regions arrive, which a server render already has', shimmed: false, warns: false },
  // The labels a schema had by langcode. Druxt 2 builds a whole schema for each language, under its URL prefix.
  schemaGetLabels: { code: 'DRUXT_D12110', kind: 'method', subject: '`DruxtSchema.getLabels()`', from: 'druxt-schema', replacement: 'call `getSchemaById(id, { langcode })`, which gives the language\'s whole schema', shimmed: false, warns: false },
  schemaGetAllLabels: { code: 'DRUXT_D12111', kind: 'method', subject: '`DruxtSchema.getAllLabels()`', from: 'druxt-schema', replacement: 'call `getSchemaById(id, { langcode })`, which gives the language\'s whole schema', shimmed: false, warns: false },
  schemaGetPrefixes: { code: 'DRUXT_D12112', kind: 'method', subject: '`DruxtSchema.getPrefixes()`', from: 'druxt-schema', replacement: 'call `getLanguages()` from `@druxt/core`, which gives each language\'s URL prefix', shimmed: false, warns: false },
  schemaServiceLabels: { code: 'DRUXT_D12113', kind: 'method', subject: '`$druxtSchema.labels()`', from: 'druxt-schema', replacement: 'call `useDruxtSchemaStore().get({ resourceType, langcode })` for each display, whose schema has the field labels of that language', shimmed: false, warns: false },
  schemaLabelsRoute: { code: 'DRUXT_D12114', kind: 'behaviour', subject: 'The route `GET /_druxt/schema/labels/<langcode>`', from: 'druxt-schema', replacement: 'the refresh route answers `/api/_druxt/schema/<prefix>/<id>` with the language\'s whole schema', shimmed: false, warns: false },
  routerHomeRoute: { code: 'DRUXT_D12115', kind: 'behaviour', subject: 'The route `druxt-router__<langcode>__home`', from: 'druxt-router', replacement: 'link to `druxt-router__<langcode>`, which takes the language\'s front page too', shimmed: false, warns: false },
} as const satisfies Record<string, DruxtRemoved>

/** A name in the list. */
export type DruxtRemovedName = keyof typeof DRUXT_REMOVED
