// Build-time helpers for Druxt modules, from `@druxt/core/kit`. They are for the Druxt modules that build on core, not
// for a site's own nuxt.config.

import { addPlugin, directoryToURL, installModule, tryResolveModule, useLogger } from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import { prefixSpellings } from '@druxt/client'
import { defu } from 'defu'
import { resolveDruxtAnchors } from './anchors'
import type { DruxtAnchorsState } from './anchors'

export { DRUXT_API_BASE } from './routes'

// Vue Router reads `:` as the start of a parameter and `\\` as an escape, and the rest as syntax after a parameter.
const literal = (text: string): string => text.replace(/[\\:*?+()]/g, '\\$&')

/**
 * Writes the route path of a page under a language's URL prefix, with the other ways a URL writes the prefix as
 * aliases.
 *
 * - The prefix is text in the path, never route syntax, so `fr:ca` names no parameter.
 * - A browser percent-encodes a prefix outside ASCII, and Vue Router matches a path as it is written. So `français`
 *   is also `fran%C3%A7ais`, and a prefix that Drupal wrote percent-encoded is also its decoded text.
 * - The client writes a prefix as one path segment, so `a#b` is also `a%23b`.
 * - A language with no prefix has the path below alone.
 *
 * This is for Druxt modules, not for a site.
 *
 * @param prefix - The language's URL prefix, as the site writes it, or an empty string for none.
 * @param below - The route path below the prefix, starting with `/`, such as `/:pathMatch(.*)*`.
 * @returns The path, and the aliases when the prefix has other spellings.
 *
 * @example @lang ts
 * druxtPrefixPaths('français', '/recipes') // { path: '/français/recipes', alias: ['/fran%C3%A7ais/recipes'] }
 */
export const druxtPrefixPaths = (prefix: string, below: string): { path: string, alias?: string[] } => {
  if (!prefix) return { path: below }
  const [path, ...alias] = prefixSpellings(prefix).map((spelling) => `/${literal(spelling)}${below}`)
  return { path: path!, ...(alias.length ? { alias } : {}) }
}

// The CommonJS packages that core's browser runtime imports. Vite's development server pre-bundles a dependency its
// scan finds. pnpm does not hoist a dependency that only @druxt/core depends on, so the scan never finds it.
const coreCommonJs = ['drupal-jsonapi-params']

// The CommonJS packages `@druxt/client` imports. The client is a dependency of core, so they are reached through it.
// `http-cache-semantics` is loaded on a server only, yet Vite reads the import in the browser's copy of the client.
const clientCommonJs = ['http-cache-semantics']

/**
 * Adds entries to Vite's development pre-bundle, `vite.optimizeDeps.include`, once each.
 *
 * Vite resolves a nested entry from the app's root, starting with its first package. It warns on every start about an
 * entry it cannot resolve. So an entry whose first package the app cannot resolve is left out. `@druxt/core` is such a
 * package in a pnpm app that lists only `@druxt/router`.
 *
 * This is for Druxt modules, not for a site.
 *
 * @param nuxt - The Nuxt instance.
 * @param entries - Package names, or nested names such as `@druxt/core > drupal-jsonapi-params`.
 *
 * @example @lang ts
 * await addPrebundle(nuxt, ['@druxt/schema > drupal-jsonapi-params'])
 */
export const addPrebundle = async (nuxt: Nuxt, entries: string[]): Promise<void> => {
  const optimizeDeps = nuxt.options.vite.optimizeDeps ||= {}
  const include = optimizeDeps.include ||= []
  for (const entry of entries) {
    if (include.includes(entry)) continue
    const first = entry.split('>')[0]!.trim()
    if (await tryResolveModule(first, directoryToURL(nuxt.options.rootDir))) include.push(entry)
  }
}

/**
 * Gets the pre-bundle entries for the CommonJS browser dependencies of core and of its client, reached through
 * `parent`.
 *
 * Under pnpm, an app that lists only a module which installs core, such as `@druxt/router`, cannot resolve
 * `@druxt/core` from its root. That module adds the chain through itself, such as `@druxt/router > @druxt/core >
 * drupal-jsonapi-params`. That chain resolves.
 *
 * This is for Druxt modules, not for a site.
 *
 * @param parent - The module that depends on core, or none for core itself.
 * @returns The entries, for `addPrebundle()`.
 *
 * @example @lang ts
 * await addPrebundle(nuxt, corePrebundle('@druxt/router'))
 */
export const corePrebundle = (parent?: string): string[] => [
  ...coreCommonJs.map((dependency) => [parent, '@druxt/core', dependency].filter(Boolean).join(' > ')),
  ...clientCommonJs.map((dependency) => [parent, '@druxt/core', '@druxt/client', dependency].filter(Boolean).join(' > ')),
]

/**
 * Keeps the CommonJS packages of Druxt's runtime out of the server bundle, once each.
 *
 * Vite's server build inlines a dependency of a module's runtime that the app cannot resolve from its root, as under
 * pnpm. An inlined CommonJS package keeps its `require()` calls, which fail in the server's ES module. Named in
 * `vite.ssr.external`, the package is imported from `node_modules` instead, by every Druxt module that imports it.
 *
 * This is for Druxt modules, not for a site.
 *
 * @param nuxt - The Nuxt instance.
 */
export const addServerExternals = (nuxt: Nuxt): void => {
  const ssr = nuxt.options.vite.ssr ||= {}
  // `true` already keeps every dependency out of the bundle.
  if (ssr.external === true) return
  const external = ssr.external || []
  ssr.external = external
  for (const dependency of [...coreCommonJs, ...clientCommonJs]) {
    if (!external.includes(dependency)) external.push(dependency)
  }
}

/** The import the app and the server read the modules' default settings from. */
export const DRUXT_DEFAULTS_IMPORT = '#druxt/defaults'

/** Where a build keeps the modules' default settings until core writes them out. */
interface WithDefaults {
  _druxtDefaults?: Record<string, unknown>
}

/**
 * Registers a Druxt module's development tools plugin.
 *
 * The plugin is a client plugin. It adds the module's sections, timeline events and actions with `useDruxtDevtools()`.
 * It is registered in development only, so a production build has none of it. It runs after core's own.
 *
 * This is for Druxt modules, not for a site.
 *
 * @param nuxt - The Nuxt instance.
 * @param src - The plugin's path.
 *
 * @example @lang ts
 * addDruxtDevtoolsPlugin(nuxt, resolve('./runtime/devtools'))
 */
export const addDruxtDevtoolsPlugin = (nuxt: Nuxt, src: string): void => {
  if (nuxt.options.dev) addPlugin({ src, mode: 'client' }, { append: true })
}

/**
 * Registers a Druxt module's default settings, such as `{ entity: { label: true } }`.
 *
 * The defaults are written into the build, and read through `#druxt/defaults`. They are resolved after core's own
 * defaults. They are resolved before the settings Drupal publishes and the site's `druxt` config, so both can change
 * them.
 *
 * They never go into the public runtime config, where they would outrank Drupal. No environment variable changes them.
 * A module still copies the site's own options into the public config.
 *
 * This is for Druxt modules, not for a site.
 *
 * @param nuxt - The Nuxt instance.
 * @param defaults - The defaults, by settings key. A later call fills only what an earlier one left unset.
 *
 * @example @lang ts
 * addDruxtDefaults(nuxt, { entity: { label: true, query: {}, formatters: {} } })
 */
export const addDruxtDefaults = (nuxt: Nuxt, defaults: Record<string, unknown>): void => {
  const options = nuxt.options as unknown as WithDefaults
  options._druxtDefaults = defu(options._druxtDefaults || {}, defaults)
}

// A module's entry in the site's `modules`: its name, or the name with options.
const listedEntry = (nuxt: Nuxt, name: string): unknown =>
  (nuxt.options.modules as unknown[]).find((listed) => (Array.isArray(listed) ? listed[0] : listed) === name)

/**
 * Gets the options a site gives a module with its entry in `modules`, as `['@druxt/core', { baseUrl }]`.
 *
 * This is for Druxt modules, not for a site.
 *
 * @param nuxt - The Nuxt instance.
 * @param name - The module's package name, such as `@druxt/core`.
 * @returns The options, or undefined when the site lists the module without any or does not list it.
 *
 * @example @lang ts
 * const proxy = listedOptions(nuxt, '@druxt/core')?.proxy
 */
export const listedOptions = (nuxt: Nuxt, name: string): Record<string, unknown> | undefined => {
  const entry = listedEntry(nuxt, name)
  return Array.isArray(entry) ? entry[1] as Record<string, unknown> | undefined : undefined
}

/**
 * Sets up a Druxt module that another one builds on, such as core, unless it is set up already.
 *
 * A module the site lists later in `modules` is set up here, with the options of its entry, and Nuxt then skips that
 * entry. A module the site does not list is set up with none. Either way, the module's config is ready when this
 * returns, in any order the site lists the modules.
 *
 * This is for Druxt modules, not for a site.
 *
 * @param nuxt - The Nuxt instance.
 * @param name - The module's package name, such as `@druxt/core`.
 *
 * @example @lang ts
 * await installDruxtModule(nuxt, '@druxt/core')
 */
export const installDruxtModule = async (nuxt: Nuxt, name: string): Promise<void> => {
  // Nuxt records each module it has set up by name, and sets none up twice.
  if ((nuxt.options as unknown as { _requiredModules?: Record<string, boolean> })._requiredModules?.[name]) return
  const entry = listedEntry(nuxt, name)
  await installModule(name, listedOptions(nuxt, name), nuxt)
  // Nuxt records the skipped entry as installed too. The list of installed modules keeps the module once.
  if (entry) nuxt.hook('modules:done', () => {
    const installed = nuxt.options._installedModules
    const first = installed.findIndex((module) => module.meta?.name === name)
    nuxt.options._installedModules = installed.filter((module, index) => module.meta?.name !== name || index === first)
  })
}

/**
 * Sets up the modules a Druxt module builds on, then gets that module's own settings.
 *
 * A site can set a module's settings in three places. In order of precedence:
 *
 * - The options of the module's own entry in `modules`, as `['@druxt/menu', { source: 'linkset' }]`.
 * - The module's key in the `druxt` block, such as `druxt.menu`.
 * - The same key in the options of core's entry, as `['@druxt/core', { menu: { source: 'linkset' } }]`.
 *
 * Core merges the last two when it is set up, and it is set up here. So the settings are the same whichever module
 * the site lists first. They are written to the `druxt` block, and hold only what the site set, with no default.
 *
 * A `baseUrl` in the module's own entry is Drupal's, as in 1.x. It is used when neither the `druxt` block nor core's
 * entry has one.
 *
 * This is for Druxt modules, not for a site.
 *
 * @param nuxt - The Nuxt instance.
 * @param key - The module's settings key, such as `menu`.
 * @param inline - The options of the module's own entry, as its `setup()` gets them.
 * @param modules - The modules it builds on, by package name, in the order they are set up.
 * @returns The settings, or undefined when the site set none.
 *
 * @example @lang ts
 * const own = await installWithSettings<DruxtMenuModuleOptions>(nuxt, 'menu', inline)
 */
export const installWithSettings = async <T extends object>(nuxt: Nuxt, key: string, inline: object | undefined, modules: readonly string[] = ['@druxt/core']): Promise<T | undefined> => {
  // Read through a plain type, because Nuxt types `druxt` from whichever app was prepared.
  const options = nuxt.options as unknown as { druxt?: Record<string, unknown> }
  const druxt = options.druxt ||= {}
  const { baseUrl, ...given } = (inline || {}) as Record<string, unknown>
  // Core requires a `baseUrl` when it is set up.
  if (baseUrl && !druxt.baseUrl && !listedOptions(nuxt, '@druxt/core')?.baseUrl) druxt.baseUrl = baseUrl

  for (const name of modules) await installDruxtModule(nuxt, name)

  if (Object.keys(given).length) druxt[key] = { ...druxt[key] as object | undefined, ...given }
  return (druxt[key] || undefined) as T | undefined
}

/**
 * Gets the default settings the modules registered with `addDruxtDefaults()`.
 *
 * @param nuxt - The Nuxt instance.
 * @returns The defaults, by settings key.
 * @internal
 */
export const druxtDefaults = (nuxt: Nuxt): Record<string, unknown> => (nuxt.options as unknown as WithDefaults)._druxtDefaults || {}

/** Where a build keeps the Drupal paths core proxies until it registers them, and the paths proxied for `POST` alone. */
interface WithProxy {
  _druxtProxy?: string[]
  _druxtProxyPost?: string[]
}

/**
 * Proxies a Drupal path through the site's own origin, for the browser, when the site sets `druxt.proxy.api`.
 *
 * Core serves every path from one Nitro handler. The handler reads `runtimeConfig.public.druxt.baseUrl` at request
 * time, so a runtime `NUXT_PUBLIC_DRUXT_BASE_URL` moves the browser's requests along with the server's.
 *
 * What the proxy passes on:
 *
 * - The method, the streamed body, the headers and the cookies pass through, except `Host`, `Accept` and
 *   `Accept-Encoding`.
 * - Forwarding headers are set from the site's own view of the request, never from the browser's.
 * - A redirect passes to the browser. A location on Drupal's base URL is moved to this site.
 * - A cookie for Drupal's host is set for this site's host.
 * - The response's encoding and length headers are recomputed.
 *
 * Call it before every module is installed, because core registers the paths then.
 *
 * This is for Druxt modules, not for a site.
 *
 * @param nuxt - The Nuxt instance.
 * @param path - The path on both sides, such as `/router/translate-path`. A path ending in `/**` proxies everything
 * below it.
 * @param method - `'post'` proxies the path for a `POST` alone. A request with another method goes on to the site's
 * own page or route at that path. Left out, every method is proxied, and a path added both ways is proxied for every
 * method.
 *
 * @example @lang ts
 * if (options.proxy?.api) addDruxtProxy(nuxt, '/router/translate-path')
 */
export const addDruxtProxy = (nuxt: Nuxt, path: string, method?: 'post'): void => {
  const options = nuxt.options as unknown as WithProxy
  const routes = options._druxtProxy ||= []
  const known = routes.includes(path)
  if (!known) routes.push(path)
  const posts = options._druxtProxyPost ||= []
  if (!method) options._druxtProxyPost = posts.filter((route) => route !== path)
  else if (!known && !posts.includes(path)) posts.push(path)
}

/**
 * Gets the one method a path is proxied for, as a server handler's options take it.
 *
 * @param nuxt - The Nuxt instance.
 * @param path - A path added with `addDruxtProxy()`.
 * @returns `{ method: 'post' }` for a path proxied for a `POST` alone, and `{}` for one proxied for every method.
 * @internal
 */
export const druxtProxyMethod = (nuxt: Nuxt, path: string): { method?: 'post' } =>
  ((nuxt.options as unknown as WithProxy)._druxtProxyPost || []).includes(path) ? { method: 'post' } : {}

/**
 * Gets the paths the modules proxy with `addDruxtProxy()`.
 *
 * @param nuxt - The Nuxt instance.
 * @returns A copy of the paths.
 * @internal
 */
export const druxtProxyRoutes = (nuxt: Nuxt): string[] => [...((nuxt.options as unknown as WithProxy)._druxtProxy || [])]

/** What a module that requires Druxt's anchors says about itself. */
export interface DruxtAnchorsRequirement {
  /** The module's name, such as `@druxt-contrib/fae`. The build's warning and the development tools show it. */
  module: string
  /** Why it needs them, such as `it finds the fields an editor edits`. */
  reason: string
}

/**
 * A build's anchors: what the site set, the modules that required them, and the state.
 *
 * It is one object, kept up to date.
 */
interface DruxtAnchorsRecord {
  setting?: unknown
  requirements: DruxtAnchorsRequirement[]
  warned: string[]
  state: DruxtAnchorsState
  final: boolean
}

/**
 * Where a build keeps its anchors record.
 *
 * It is on the options, as the defaults are, so every copy of core shares it.
 */
interface WithAnchors {
  _druxtAnchors?: DruxtAnchorsRecord
}

/** Works the anchors state out again. It changes the state object in place, so every holder of it sees the change. */
const updateAnchors = (nuxt: Nuxt, record: DruxtAnchorsRecord): void => {
  const setting = record.setting ?? (nuxt.options as unknown as { druxt?: { anchors?: unknown } }).druxt?.anchors
  const next = resolveDruxtAnchors({ setting, dev: nuxt.options.dev, requiredBy: record.requirements.map((requirement) => requirement.module) })
  record.state.enabled = next.enabled
  record.state.requiredBy = next.requiredBy
  if (next.disabledBy) record.state.disabledBy = next.disabledBy
  else delete record.state.disabledBy
}

/**
 * Tells the build the anchors state, through the `druxt:anchors` hook.
 *
 * First, when the site's `false` overrules the modules, it warns once for each module that required anchors.
 */
const announceAnchors = async (nuxt: Nuxt, record: DruxtAnchorsRecord): Promise<void> => {
  updateAnchors(nuxt, record)
  if (record.state.disabledBy) {
    for (const { module, reason } of record.requirements) {
      if (record.warned.includes(module)) continue
      record.warned.push(module)
      useLogger('@druxt/core').warn(`${module} requires Druxt anchors, as ${reason}, but \`druxt.anchors\` is false, so the page carries none. Remove the setting to let ${module} work.`)
    }
  }
  await nuxt.callHook('druxt:anchors', { ...record.state, requiredBy: [...record.state.requiredBy] })
}

/**
 * Gets a build's anchors record. It is made on first use, and settles at `modules:done`.
 *
 * @param nuxt - The Nuxt instance.
 * @returns The record.
 * @internal
 */
export const druxtAnchors = (nuxt: Nuxt): DruxtAnchorsRecord => {
  const options = nuxt.options as unknown as WithAnchors
  let record = options._druxtAnchors
  if (!record) {
    const made: DruxtAnchorsRecord = { requirements: [], warned: [], state: { enabled: false, requiredBy: [] }, final: false }
    options._druxtAnchors = record = made
    updateAnchors(nuxt, made)
    nuxt.hook('modules:done', async () => {
      made.final = true
      await announceAnchors(nuxt, made)
    })
  }
  return record
}

/**
 * Turns Druxt's anchors on for a module that needs them, such as an inline editor or a diff view, in production too.
 *
 * The anchors are the `data-druxt-*` attributes the default output names its entities and fields with. `findAnchor()`
 * from `@druxt/core/anchors` finds them again.
 *
 * A site that sets `druxt.anchors: false` keeps them off, because explicit config beats a module. The build then warns
 * once for each requiring module, naming it and its reason.
 *
 * The state returned is the build's own. It is kept up to date until every module is installed, so the order modules
 * run in does not matter. Read it in a `modules:done` hook, or listen for the `druxt:anchors` hook. In the app,
 * `useDruxtAnchors()` gives the same state.
 *
 * This is for Druxt modules, not for a site.
 *
 * @param nuxt - The Nuxt instance.
 * @param requirement - The module's name, and why it needs anchors.
 * @returns The anchors state: `enabled`, the modules that required them, and `disabledBy: 'site'` when the site's
 * `false` overruled them.
 *
 * @example @lang ts
 * const anchors = requireDruxtAnchors(nuxt, { module: '@druxt-contrib/fae', reason: 'it finds the fields an editor edits' })
 * nuxt.hook('modules:done', () => {
 *   if (!anchors.enabled) logger.warn('Front-end editing is off: the site turned Druxt anchors off.')
 * })
 */
export const requireDruxtAnchors = (nuxt: Nuxt, requirement: DruxtAnchorsRequirement): Readonly<DruxtAnchorsState> => {
  const record = druxtAnchors(nuxt)
  if (!record.requirements.some((known) => known.module === requirement.module)) record.requirements.push({ ...requirement })
  updateAnchors(nuxt, record)
  // A module may require anchors after every module is installed. The state changes then, so the build is told again.
  if (record.final) void announceAnchors(nuxt, record)
  return record.state
}
