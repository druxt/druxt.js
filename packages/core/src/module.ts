import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { addComponent, addDevServerHandler, addImports, addPlugin, addRouteMiddleware, addServerHandler, addServerImports, addServerPlugin, addTemplate, addTypeTemplate, createResolver, defineNuxtModule, hasNuxtModule, installModule, resolvePath, runWithNuxtContext, tryUseNuxt, useLogger } from '@nuxt/kit'
import { defineEventHandler, setResponseHeader } from 'h3'
import type { NuxtPage } from '@nuxt/schema'
import { clientOptions, encodePrefix, shownMessage } from '@druxt/client'
import type { DruxtClient, DruxtConfig, DruxtConnectionConfig } from '@druxt/client'
import { defu } from 'defu'
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import { hidesBaseUrl, rootOptionsFirst, splitDruxtConfig } from './utils/config'
import { addDruxtDefaults, addDruxtProxy, addPrebundle, addServerExternals, corePrebundle, DRUXT_DEFAULTS_IMPORT, druxtAnchors, druxtDefaults, druxtProxyMethod, druxtProxyRoutes } from './kit'
import type { DruxtAnchorsSetting, DruxtAnchorsState } from './anchors'
import type { DruxtClassPolicy } from './classes'
import { serverAuthOptions, signedInClient } from './runtime/server/signIn'
import { DRUXT_API_BASE, normalEndpoint, trimEndSlashes } from './routes'
import { authOptionShapes, authProxyPaths, drupalLogoutError, hasPage, legacyAuthOptions, legacyGuardWarning } from './utils/auth'
import { druxtApiConflict, proxyMounts } from './utils/routes'
import { haveSettingsTimedOut, recordSettingsTimeouts, settingsTimedOut } from './utils/settings-timeouts'
import { templateRoute } from './utils/template-route'
import { DRUXT_PRERENDER_MANIFEST, copyFiles, fileCollector, prerenderCollector, prerenderPaths, readPrerenderPages, resolveStatic } from './utils/static'
import type { DruxtStaticFile, DruxtStaticState } from './utils/static'
import type { DruxtAuthAddressOptions, DruxtAuthSessionOptions, DruxtStaticOptions } from './runtime/types'
import { opensDrupalSession } from './runtime/utils/session'
import { forwardHeaderNames, varyHeaderNames } from './runtime/utils/forward-headers'
import { DRUXT_SETTINGS_ASSET_NAMES, DRUXT_SETTINGS_ASSETS_PATH, druxtSettingsFromDecoupled } from './runtime/utils/decoupled-settings'
import { readDecoupledSettings, settingsConsumerId } from './runtime/server/utils/decoupledSettings'
import type { DecoupledSettingsRead } from './runtime/server/utils/decoupledSettings'
import type { DruxtDecoupledSettingsOptions } from './runtime/utils/decoupled-settings'

import { DRUXT_DEVTOOLS_ICON_ROUTE, DRUXT_DEVTOOLS_ROUTE, devtoolsPage, devtoolsTab, loadDruxtTools, missingToolsMessages } from './utils/devtools'

// The hooks are declared in the module's entry file. A site's `nuxt.config.ts` loads these types, and never the kit's.
declare module '@nuxt/schema' {
  interface NuxtHooks {
    /**
     * Called with Druxt's anchors state, once it is final at `modules:done`.
     *
     * The state says whether the default output carries the anchors, and which modules required them. It has
     * `disabledBy: 'site'` when the site turned the anchors off although a module required them.
     *
     * It is called again for a module that requires anchors later.
     */
    'druxt:anchors': (state: DruxtAnchorsState) => void | Promise<void>
    /**
     * Called with the paths a static build prerenders, before Nitro gets them.
     *
     * The set holds Drupal's published pages under each language's prefix when `druxt.static.routes` is on. Otherwise
     * it is empty. A module or the site adds paths to the set, or removes them.
     *
     * Nitro's own `prerender.routes`, and the links it crawls, are added as usual.
     */
    'druxt:prerender': (routes: Set<string>) => void | Promise<void>
  }
}

export type { DruxtPrerenderManifest, DruxtStaticOptions } from './runtime/types'

/**
 * Whether Drupal answered a request and refused it, with a 4xx.
 *
 * Drupal refuses the wrong credentials this way, and a role that may not read. A request with no answer, or a 5xx,
 * means Drupal is away. Another build may not meet that, so it is not a refusal.
 *
 * The status is read from the error, or from one of its causes, up to five errors deep.
 */
const refusedByDrupal = (error: unknown): boolean => {
  for (let at = error as { response?: { status?: number }, cause?: unknown } | undefined, depth = 0; at && depth < 5; at = at.cause as typeof at, depth++) {
    const status = at.response?.status
    if (typeof status === 'number') return status >= 400 && status < 500
  }
  return false
}

/** The credentials for build-time requests. See `createBuildClient()`. */
export interface DruxtBuildAuthOptions {
  clientId?: string
  clientSecret?: string
  username?: string
  password?: string
  scope?: string
}

/** The `druxt.auth` options in nuxt.config. The option names are those of druxt-auth 0.x. */
export interface DruxtAuthModuleOptions extends DruxtAuthSessionOptions, DruxtAuthAddressOptions {
  clientId: string
  passwordClientId?: string
  /**
   * The Consumer's secret. Prefer NUXT_DRUXT_AUTH_CLIENT_SECRET at runtime, because a secret set here is in the config.
   */
  clientSecret?: string
  /** The scopes to ask for, separated by spaces. A list, as druxt-auth 0.x took one, is joined with a space. */
  scope?: string | string[]
  authorizeUrl?: string
  /**
   * The path of the login page Druxt adds, `/user/login` by default. `true` is that path too, as in druxt-auth 0.x.
   *
   * The `druxt-auth` middleware sends a signed-out visitor to it. With `false`, Druxt adds no page, and the middleware
   * sends the visitor to `/login`, as druxt-auth 0.x did. The site provides that page itself.
   */
  login?: string | boolean
  /** The path of the callback page Druxt adds, `/callback` by default. */
  callback?: string
  /**
   * Keeps every page behind sign-in, as nuxt/auth's `router: { middleware: ['auth'] }` did. Off by default.
   *
   * It runs the `druxt-auth` middleware on each page. A page with `auth: false` in its page meta is for everyone, and
   * one with `auth: 'guest'` is for signed-out visitors alone. The login and callback pages stay open.
   */
  guard?: boolean
  /**
   * Keeps the access and refresh tokens in cookies that the browser's scripts can read, as 0.x did.
   *
   * It is for a module that calls Drupal directly from the browser, outside the proxy. It is the weaker setting,
   * because any script on the page can read the tokens.
   *
   * Off by default. When it is off and the proxy is on, the site's server keeps the tokens in httpOnly cookies, and the
   * proxy adds the `Authorization` header.
   */
  exposeToken?: boolean
  /**
   * Whether the password grant, and its `/api/_druxt/auth/token` route, are offered.
   *
   * - Unset: they are offered when `clientSecret` or `passwordClientId` is set at build.
   * - `true`: they are offered. Use it for a secret that arrives only at runtime, or for a public Consumer, which signs
   *   in with no secret.
   * - `false`: neither is offered, and the browser gets no password route. A session the server holds keeps the route
   *   for its code grant and refresh, and the route then refuses the password grant.
   */
  password?: boolean
}

/**
 * The `druxt` options in nuxt.config.
 *
 * Each Druxt module reads its own key, such as `menu`.
 *
 * @example @lang js
 * export default defineNuxtConfig({
 *   modules: ['@druxt/core'],
 *   druxt: {
 *     baseUrl: 'https://api.umami.demo.druxtjs.org',
 *     endpoint: '/jsonapi',
 *     proxy: {
 *       api: true,
 *       files: 'default'
 *     }
 *   }
 * })
 */
export interface DruxtOptions {
  /** The base URL of the Drupal JSON:API backend. Required. */
  baseUrl: string
  /**
   * The site's own public origin.
   *
   * It is used for:
   *
   * - The links a page emits about itself, such as the canonical.
   * - Links in content: an absolute URL on its host is a page of the site.
   * - The `Secure` flag of the sign-in's cookies.
   * - The check that a sign-in request came from the site's own pages.
   * - The address Drupal writes a password reset link for.
   *
   * Unset, the request's origin is used, and a password reset link has Drupal's own address. An empty string counts as
   * unset.
   *
   * Set it in production, in nuxt.config or as NUXT_PUBLIC_DRUXT_SITE_URL. The request's origin, with forwarded
   * headers, is the fallback for development and for a proxy the site trusts.
   */
  siteUrl?: string
  /** The JSON:API endpoint path, `/jsonapi` by default. */
  endpoint: string
  /**
   * The proxy settings.
   *
   * - `api` proxies the JSON:API.
   * - `files` proxies Drupal's site files directory. A string names a multi-site's directory.
   * - `trustForwarded` passes on the forwarding headers a front proxy sets. That is safe only behind a proxy that sets
   *   them. It is read on the server only, and NUXT_DRUXT_PROXY_TRUST_FORWARDED sets it at runtime.
   */
  proxy?: { api?: boolean, files?: boolean | string, trustForwarded?: boolean }
  /**
   * The read of Drupal's decoupled settings into Druxt's settings: the site's name, slogan, logo, favicon, theme and
   * regions, for the frontend's Consumer.
   *
   * It is on by default, and the `decoupled_settings` Drupal module is optional: without it, the settings come from
   * this config alone. `false` turns the read off.
   */
  decoupledSettings?: boolean | DruxtDecoupledSettingsOptions
  /**
   * The origin Drupal's files are served from, such as a CDN's, when it is not Drupal's own.
   *
   * The default output makes a file URL absolute when `proxy.files` is off, and on a static build. The URL is made
   * absolute on this origin, or on `baseUrl` when this is unset.
   */
  filesUrl?: string
  /**
   * The server cache. It is on in production unless this is `false`.
   *
   * It keeps the JSON:API index between server requests made without credentials. An entry is kept for as long as
   * Drupal's `Cache-Control` allows, and at most `ttl` seconds.
   *
   * - `content` also keeps every other response: entities, collections, views and route lookups.
   * - `maxSize` bounds each cache area, in bytes. It is 50 MB by default.
   * - `vary` lists request headers that change Drupal's answer when its `Vary` header does not name them.
   * - `secret` turns on `POST /api/_druxt/cache/clear`. Prefer NUXT_DRUXT_CACHE_SECRET at runtime.
   *
   * `false` also leaves out the clear route. The config the modules hold, such as the schema and the date formats, is
   * still held in Nitro's `druxt` storage. In memory, the default, it is held until the server restarts. A persistent
   * storage holds it until the next build.
   */
  cache?: false | { content?: boolean, maxSize?: number, ttl?: number, sessionCookie?: string, vary?: string[], secret?: string }
  /**
   * The headers of a visitor's request that a server render sends on with its requests to Drupal.
   *
   * It forwards nothing by default. `['accept-language']` lets Drupal answer in the language the visitor's browser asks
   * for. `false` or an empty list forwards nothing.
   *
   * - A header the visitor did not send is not sent. A value is sent trimmed. A value longer than 256 characters is
   *   not sent.
   * - The server cache keeps an answer for each value. The rendered page names each header in its `Vary`.
   * - The build, a prerendered page and a read that serves every visitor forward none.
   * - The build stops with `DRUXT_E01010` when the list names a header that is never forwarded, such as `Cookie`.
   */
  forwardHeaders?: string[] | false
  /** Sign-in through Drupal's Simple OAuth. See `DruxtAuthModuleOptions`. */
  auth?: DruxtAuthModuleOptions
  /**
   * Which of Druxt's classes the default output carries.
   *
   * - `true`, the default, keeps every class.
   * - `false` keeps none.
   * - An object names the parts to keep, such as `{ items: false, modifiers: ['field'] }`.
   *
   * A plugin rewrites the classes with `defineDruxtClasses()`.
   */
  classes?: DruxtClassPolicy
  /**
   * Whether the default output names its entities and fields with `data-druxt-*` attributes.
   *
   * An editor, a diff view or the site's tests find the output by them. Unset, it is `'dev'`: on in development only. A
   * module that needs them in production turns them on, unless this is `false`.
   *
   * Read at build.
   */
  anchors?: DruxtAnchorsSetting
  /**
   * Where development tells you a module has no wrapper.
   *
   * - `'devtools'`, the default: the Druxt tab in Nuxt DevTools and Vue DevTools, with a console summary.
   * - `'inline'`: 1.x's inline messages.
   */
  develMessages?: 'devtools' | 'inline'
  /**
   * The static mode, for a site served with no Drupal at run time, as `nuxt generate` makes it.
   *
   * Unset, it follows `nitro.static`. It switches three things together:
   *
   * - File URLs are absolute on `filesUrl` or `baseUrl`, or on the site with `files`.
   * - The build writes the prerender manifest, `/api/_druxt/prerender.json`.
   * - The public config has the static flags, which `useDruxtStaticBuild()` reads.
   *
   * `@druxt/router` reads the manifest. Client navigation then never asks Drupal, and a page that was not built is a
   * 404. With `hybrid`, the router asks Drupal about such a page instead.
   *
   * `hybrid` also has `@druxt/views` read a view with `query.bypassCache` again in the browser.
   *
   * - `routes`, on by default, prerenders Drupal's published pages, through the `druxt:prerender` hook.
   * - `files` keeps a public file's URL on the site, and copies the file into the output.
   */
  static?: boolean | DruxtStaticOptions
  /**
   * The build credentials, read at build only.
   *
   * The server's own routes read theirs at runtime, from NUXT_DRUXT_BUILD_AUTH_* or DRUXT_BUILD_*. The browser never
   * reads them.
   */
  build?: { auth?: DruxtBuildAuthOptions }
  /**
   * The URL prefix of a language, by langcode, such as `{ es: 'spanish' }`, for a prefix the build cannot read.
   *
   * Each entry goes over the prefix the build reads for that langcode, and Drupal is not asked for it. An entry for a
   * langcode Drupal does not list adds the language. The entries are used alone when Drupal cannot be read. Only a
   * string value counts.
   */
  prefixes?: Record<string, string>
  /**
   * The langcode a request without one asks for.
   *
   * Unset, it is the langcode `prefixes` gives an empty prefix, or else the language Drupal answers an unprefixed
   * request in.
   */
  defaultLangcode?: string
  /**
   * Reserved for a later release: other Drupal sites by name.
   *
   * 2.0 uses the flat keys, which are the `default` connection, and warns about any other name.
   */
  connections?: Record<string, DruxtConnectionConfig>
  [module: string]: unknown
}

// One signed-in build client for each backend, endpoint and set of credentials, so a build signs in once.
const buildClients = new Map<string, Promise<DruxtClient>>()

// The reads of the decoupled settings, one for each backend, endpoint and Consumer. In a build, the site module's check
// and the static copy share one read. Outside a build, such as in a test, the process shares one.
const buildSettingsReads = new WeakMap<object, Map<string, Promise<DecoupledSettingsRead>>>()
const processSettingsReads = new Map<string, Promise<DecoupledSettingsRead>>()

/**
 * Reads Drupal's decoupled settings for the build, once.
 *
 * The build's checks and its static copy share the answer, so a build asks Drupal one time. The read goes through the
 * language read's client, signed in when the build has credentials. Each of that client's requests is aborted after
 * `buildRead.timeout`, so a request the build gave up on doesn't keep the process open.
 *
 * It never throws. A build that cannot sign in or reach Drupal is `unreachable`, and so is one that has waited for
 * `buildRead.timeout`. The limit covers the sign-in too, when the read makes the client. An `unreachable` answer is
 * forgotten, so the next call asks again, with a limit of its own.
 *
 * While the build's modules are set up, one wait is enough. After a read of the settings has timed out, core's own read
 * for the languages included, each later call is `unreachable` at once. From `modules:done` a call asks Drupal again.
 *
 * @param options - The module's options.
 * @param client - A client to read through, in place of the language read's. Its requests have no limit of their own.
 * @returns The document, or why there is none: `missing`, `refused` or `unreachable`.
 */
export const readBuildDecoupledSettings = (options: DruxtOptions, client?: DruxtClient): Promise<DecoupledSettingsRead> => {
  const nuxt = tryUseNuxt()
  let reads = processSettingsReads
  if (nuxt) {
    reads = buildSettingsReads.get(nuxt) || new Map()
    buildSettingsReads.set(nuxt, reads)
  }
  const consumerId = settingsConsumerId(options, buildAuth(options))
  const key = JSON.stringify([options.baseUrl, options.endpoint, consumerId])
  let read = reads.get(key)
  if (!read && haveSettingsTimedOut(nuxt, options)) return Promise.resolve({ status: 'unreachable', message: noAnswerMessage() })
  if (!read) {
    const ask = async (): Promise<DecoupledSettingsRead> => {
      try {
        const reader = client || await signedInClient(languageClients, options.baseUrl, languageClientOptions(options), buildAuth(options))
        return await readDecoupledSettings(reader as never, { consumerId, endpoint: options.endpoint })
      } catch (error) {
        return { status: 'unreachable', message: (error as Error)?.message || String(error) }
      }
    }
    // The client gives each request the limit, and this is the limit of the sign-in and the read together.
    read = new Promise<DecoupledSettingsRead>((resolve) => {
      const timer = setTimeout(() => {
        settingsTimedOut(nuxt, options)
        resolve({ status: 'unreachable', message: noAnswerMessage() })
      }, buildRead.timeout)
      void ask().then((answer) => {
        clearTimeout(timer)
        resolve(answer)
      })
    })
    reads.set(key, read)
    void read.then((answer) => { if (answer.status === 'unreachable') reads.delete(key) })
  }
  return read
}

/**
 * Lists the logo and favicon Drupal's decoupled settings name, for a static build to copy.
 *
 * Each is copied from its URL on Drupal to the path the asset route serves it at. A Drupal with no decoupled settings
 * gives none.
 *
 * @param client - A client to read through, or undefined for the one `readBuildDecoupledSettings()` uses.
 * @param options - The module's options.
 * @returns The files, as `copyFiles()` takes them, with each `request` a whole URL.
 * @internal
 */
export const staticSettingsAssets = async (client: DruxtClient | undefined, options: DruxtOptions): Promise<DruxtStaticFile[]> => {
  const answer = await readBuildDecoupledSettings(options, client)
  if (answer.status !== 'read') return []
  const tiers = druxtSettingsFromDecoupled(answer.document, { baseUrl: options.baseUrl })
  return DRUXT_SETTINGS_ASSET_NAMES.flatMap((name) => {
    const request = tiers.assets[name]
    const file = tiers.public.site[name]
    return request && file ? [{ request, file }] : []
  })
}

/**
 * Gets the client for build-time requests, such as the schemas and the languages.
 *
 * With build credentials it signs in first. A build can then read what an anonymous visitor cannot, such as restricted
 * display configuration.
 *
 * `druxt.build.auth` takes:
 *
 * - `clientId` and `clientSecret`, for Simple OAuth's client credentials grant.
 * - `username` and `password` as well, for the password grant.
 *
 * Each falls back to its variable: DRUXT_BUILD_CLIENT_ID, DRUXT_BUILD_CLIENT_SECRET, DRUXT_BUILD_USERNAME and
 * DRUXT_BUILD_PASSWORD.
 *
 * The credentials stay in the build. The server's own routes read theirs at runtime, from the private runtime config or
 * the same variables.
 *
 * @param options - The druxt options.
 * @returns The client. One client is shared for each backend, endpoint and set of credentials.
 */
export const createBuildClient = (options: DruxtOptions): Promise<DruxtClient> =>
  signedInClient(buildClients, options.baseUrl, clientOptions(options as unknown as DruxtConfig) as Record<string, unknown>, buildAuth(options))

/**
 * How long the build waits for Drupal. `timeout` is the milliseconds given to each request of the language read, and to
 * each read of the decoupled settings. A test shortens it.
 */
export const buildRead = { timeout: 30_000 }

/** Says that Drupal took longer than `buildRead.timeout`. */
const noAnswerMessage = (): string => `Drupal did not answer in ${buildRead.timeout / 1000} seconds.`

/** A request of the language read that took longer than `buildRead.timeout`. */
class NoAnswerError extends Error {
  constructor() {
    super(noAnswerMessage())
  }
}

/**
 * The clients the language read and the read of the decoupled settings ask through, one for each backend, endpoint and
 * set of credentials.
 */
const languageClients = new Map<string, Promise<DruxtClient>>()

/**
 * Gets the client options of the language read and the read of the decoupled settings: the site's, with a request that
 * gives up.
 *
 * The language read comes first in a build, and every module waits on it. A Drupal that takes the connection and
 * never answers would hold the build for good. Each of its requests is aborted after `buildRead.timeout`, and fails
 * as a request that never reached Drupal does. The limit covers the response's body as well as its headers. A caller's
 * own signal is kept.
 *
 * The read of the decoupled settings also has the limit as a whole, in `readBuildDecoupledSettings()`. The build's other
 * reads have none. A schema build asks for many resources at once, and a slow Drupal answers them in turn, each later
 * than the one before.
 */
const languageClientOptions = (options: DruxtOptions): Record<string, unknown> => {
  const given = clientOptions(options as unknown as DruxtConfig) as Record<string, unknown>
  // The read asks Drupal where each language is served. It goes through no map of the site's own, which is partial
  // until the read is done: a default language the map lacks would send the read under its langcode.
  delete given.prefixes
  delete given.defaultLangcode
  const send = (given.fetch as typeof globalThis.fetch | undefined) || ((input, init) => globalThis.fetch(input, init))
  const fetch: typeof globalThis.fetch = async (input, init) => {
    if (init?.signal) return send(input, init)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(new NoAnswerError()), buildRead.timeout)
    try {
      const response = await send(input, { ...init, signal: controller.signal })
      // A status no response can be built with is handed on as it came.
      if (response.status < 200 || response.status > 599) return response
      // The body is read inside the limit. Fetch answers once the headers are in, and a body that stalls after them
      // would hold the build as a silent connection does.
      const body = await response.arrayBuffer()
      return new Response(body.byteLength ? body : null, { status: response.status, statusText: response.statusText, headers: response.headers })
    } finally {
      clearTimeout(timer)
    }
  }
  return { ...given, fetch }
}

/**
 * Gets the build's credentials.
 *
 * They come from `druxt.build.auth`. Each key falls back to its `DRUXT_BUILD_*` variable, read at build.
 *
 * @param options - The druxt options.
 * @returns The credentials. A key with no value is undefined.
 */
export const buildAuth = (options: DruxtOptions): DruxtBuildAuthOptions => {
  const env = process.env
  const given: DruxtBuildAuthOptions = options.build?.auth || {}
  return {
    clientId: given.clientId || env.DRUXT_BUILD_CLIENT_ID,
    clientSecret: given.clientSecret || env.DRUXT_BUILD_CLIENT_SECRET,
    username: given.username || env.DRUXT_BUILD_USERNAME,
    password: given.password || env.DRUXT_BUILD_PASSWORD,
    scope: given.scope || env.DRUXT_BUILD_SCOPE,
  }
}

/**
 * Writes the hint for a site whose build read too little from Drupal.
 *
 * Drupal omits what the build may not read, and names the permissions it needs. The error's message keeps those names.
 *
 * The hint depends on the build's credentials and on the error, if any:
 *
 * - With no credentials, it names them, the scope among them.
 * - With credentials and no scope, it names the scope. A Simple OAuth token carries no roles unless a scope is
 *   requested.
 * - With credentials and a scope, and Drupal omitting resources, it names the scope's roles.
 * - Otherwise it is empty.
 *
 * @param auth - The build's credentials, from `buildAuth()`.
 * @param error - The build's error, when it failed.
 * @returns The hint, or an empty string.
 *
 * @example @lang ts
 * logger.error(`Druxt schemas could not be generated: ${error.message} ${buildCredentialsHint(buildAuth(options), error)}`)
 */
export const buildCredentialsHint = (auth: DruxtBuildAuthOptions, error?: Error): string => {
  // `DruxtPermissionsError`, from @druxt/client, puts Drupal's omission in its message as "Required permissions:" and a
  // list. `DruxtClient.error()` keeps that as the detail of its own message. So matching the text detects the omission
  // in either error.
  const omitted = /Required permissions/.test(error?.message || '')
  if (!serverAuthOptions(auth)) {
    return 'If display configuration is restricted, set build credentials in druxt.build.auth, or DRUXT_BUILD_CLIENT_ID with DRUXT_BUILD_CLIENT_SECRET, or with DRUXT_BUILD_USERNAME and DRUXT_BUILD_PASSWORD. Set DRUXT_BUILD_SCOPE to a scope that grants a role with the permissions Drupal names.'
  }
  if (!auth.scope) {
    return `${omitted ? 'Drupal omitted resources from the build, likely for a missing scope. ' : ''}Build credentials are set with no scope, and a Simple OAuth token carries no roles unless a scope is requested. Set druxt.build.auth.scope or DRUXT_BUILD_SCOPE to a scope that grants a role with the permissions Drupal names.`
  }
  if (omitted) return `Drupal omitted resources from the build: check that the scope '${auth.scope}' grants a role with the permissions Drupal names.`
  return ''
}

/** A Drupal language, and the URL prefix Drupal serves it under. The prefix is empty when it has none. */
export interface DruxtLanguage {
  langcode: string
  prefix: string
  /** Set on the default language, the one Drupal answers in at the unprefixed endpoint. */
  default?: true
  /**
   * The language's label, as Drupal names it in its own language, such as `Spanish`.
   *
   * Drupal's configurable language holds no native name, such as `Español`. A switcher that wants one maps it from the
   * langcode.
   */
  label?: string
}

/**
 * Gets the site's default language: the language a request without a langcode asks for.
 *
 * It is the first of:
 *
 * - The `defaultLangcode` option.
 * - The langcode the `prefixes` option gives an empty prefix. Drupal lets only its default language have none.
 * - The language the build's read marks `default`, which Drupal answers an unprefixed request in.
 *
 * @param options - The druxt options, for `prefixes` and `defaultLangcode`.
 * @param languages - The site's languages, from `getLanguages()`.
 * @returns The langcode, or undefined when nothing names one.
 *
 * @example @lang ts
 * defaultLangcodeOf(options, await getLanguages(options)) // 'en'
 */
export const defaultLangcodeOf = (options: Pick<DruxtOptions, 'prefixes' | 'defaultLangcode'>, languages: DruxtLanguage[]): string | undefined => {
  if (typeof options.defaultLangcode === 'string' && options.defaultLangcode) return options.defaultLangcode
  const unprefixed = Object.entries((options.prefixes as Record<string, unknown> | undefined) || {}).find(([, prefix]) => prefix === '')
  return unprefixed ? unprefixed[0] : languages.find((language) => language.default)?.langcode
}

/**
 * Lists the languages the `prefixes` option names, alone.
 *
 * A build that cannot read Drupal goes on with them, as 1.x did. The default language is the one
 * `defaultLangcodeOf()` gives for the options.
 *
 * @param options - The druxt options, for `prefixes` and `defaultLangcode`.
 * @returns The languages, in the option's order. A value that is not a string is left out.
 *
 * @example @lang ts
 * optionLanguages({ prefixes: { en: '', es: 'spanish' } })
 * // [{ langcode: 'en', prefix: '', default: true }, { langcode: 'es', prefix: 'spanish' }]
 */
export const optionLanguages = (options: Pick<DruxtOptions, 'prefixes' | 'defaultLangcode'>): DruxtLanguage[] => {
  const named = defaultLangcodeOf(options, [])
  return Object.entries((options.prefixes as Record<string, unknown> | undefined) || {})
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([langcode, prefix]) => ({ langcode, prefix, ...(langcode === named ? { default: true as const } : {}) }))
}

// The language reads, one for each backend and endpoint. In a build, core, the router and the entity module share one
// read. Outside a build, such as in a test, the process shares one.
const buildLanguageReads = new WeakMap<object, Map<string, Promise<DruxtLanguage[]>>>()
const processLanguageReads = new Map<string, Promise<DruxtLanguage[]>>()

// The messages already warned. Core, the router and the entity module each read the languages, so each message is
// warned once in a process.
const warned = new Set<string>()
const warnOnce = (message: string): void => {
  if (warned.has(message)) return
  warned.add(message)
  useLogger('@druxt/core').warn(message)
}

/**
 * Reads Drupal's languages and their URL prefixes, at build, through the build client.
 *
 * Drupal keeps the prefixes in `language.negotiation`, which no JSON:API resource holds. So they are read from Drupal's
 * own answers. The questions are asked without signing in. No negotiator by user or session then takes part, unless
 * `druxt.headers` holds credentials:
 *
 * - When Drupal publishes `language.negotiation` to a visitor, through decoupled settings, a language's configured
 *   prefix is read from it. Only this reads a prefix that is neither the langcode nor the default language's.
 * - An unprefixed request is answered in the default language, which Drupal names in its `Content-Language` header. The
 *   index's `self` link names that language's prefix. It is used when Drupal answers at that prefix in the default
 *   language, and the language has no prefix otherwise.
 * - Each other language is asked for under its langcode. When the langcode is its prefix, Drupal answers there in
 *   that language. The index's own link decides only when Drupal sends no `Content-Language`.
 *
 * Drupal's Dynamic Page Cache can answer one language's index with the links of another's. So the language Drupal
 * answers in is trusted before an index's links.
 *
 * A language whose prefix cannot be read keeps its langcode as its prefix, with a build warning. That happens when an
 * answer does not match, and when a request fails. 1.x assumed the langcode for every language.
 *
 * One build reads once, for every module. A read that fails is forgotten, so the next call reads again.
 *
 * A language that only `druxt.prefixes` names is added after the ones Drupal lists.
 *
 * @param options - The druxt options.
 * @returns The languages, without `und` and `zxx`.
 *
 * @example @lang ts
 * const languages = await getLanguages(options)
 * // [{ langcode: 'en', prefix: 'english' }, { langcode: 'es', prefix: 'es' }]
 */
export const getLanguages = (options: DruxtOptions): Promise<DruxtLanguage[]> => {
  const nuxt = tryUseNuxt()
  let reads = processLanguageReads
  if (nuxt) {
    reads = buildLanguageReads.get(nuxt) || new Map()
    buildLanguageReads.set(nuxt, reads)
  }
  // The `prefixes` option decides the answer, so it is part of the key, as on 1.x. A caller that gives other
  // prefixes reads for itself.
  const named = Object.entries((options.prefixes as Record<string, unknown> | undefined) || {})
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  const given = [...named].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const key = `${trimEndSlashes(options.baseUrl)} ${normalEndpoint(options.endpoint)} ${JSON.stringify(given)}`
  let read = reads.get(key)
  if (!read) {
    read = readLanguages(options, () => settingsTimedOut(nuxt, options))
    reads.set(key, read)
    read.catch(() => reads.delete(key))
  }
  // A language only the option names is added after the ones Drupal lists, in the option's order, as on 1.x. The
  // client's map has it, so the routes and the proxy need it too.
  return read.then((languages) => {
    const added = named.filter(([langcode]) => !languages.some((language) => language.langcode === langcode))
    return added.length ? [...languages, ...added.map(([langcode, prefix]) => ({ langcode, prefix }))] : languages
  })
}

/**
 * Reads the languages from Drupal. `getLanguages()` shares one call of this between its callers.
 *
 * `onSettingsTimeout` is called when Drupal does not answer for the decoupled settings in time.
 */
const readLanguages = async (options: DruxtOptions, onSettingsTimeout: () => void): Promise<DruxtLanguage[]> => {
  const endpoint = normalEndpoint(options.endpoint)
  const type = 'configurable_language--configurable_language'
  // The probes ask as a visitor, through a client that never signs in.
  const anonymous = await signedInClient(languageClients, options.baseUrl, languageClientOptions(options), {})

  // Asks Drupal for `path` as a visitor. The answer has the language Drupal answered in, the path the index names
  // itself at, under the base URL, and the resource types the index lists. A failed request gives none of them.
  const answer = async (path: string): Promise<{ langcode?: string, self?: string, types?: string[] }> => {
    try {
      const response = await anonymous.request<{ links?: Record<string, { href?: string }> }>(path, { auth: false, validateStatus: () => true })
      if (response.status < 200 || response.status >= 300) return {}
      const href = response.data?.links?.self?.href
      let self: string | undefined
      if (href) {
        const root = `${trimEndSlashes(options.baseUrl)}/`
        const base = new URL(root).pathname
        const pathname = new URL(href, root).pathname
        self = pathname.startsWith(base) ? `/${pathname.slice(base.length)}` : pathname
      }
      return { langcode: response.headers.get('content-language') || undefined, self, types: Object.keys(response.data?.links || {}) }
    } catch {
      return {}
    }
  }

  // The prefix of an index at `/<prefix><endpoint>`. It is empty for the endpoint itself. Any other path is not
  // trusted, and gives undefined.
  const prefixOf = (self?: string): string | undefined => {
    if (!self?.endsWith(endpoint)) return undefined
    const prefix = self.slice(0, -endpoint.length)
    if (!prefix) return ''
    return /^\/[^/]+$/.test(prefix) ? prefix.slice(1) : undefined
  }

  // The unprefixed index is read first, as a visitor. The index lists every resource type, whatever the reader may see.
  //
  // When it does not list the language type, the language module is not installed. The site then has one language and
  // no prefixes, and nothing more is read: no sign-in, and no other request.
  //
  // A residual risk: core's JSON:API lists every resource type to every reader, but a contrib module could change the
  // entry point by role. It could hide the language type from a visitor while the build's account may see it. That site
  // would read as having one language. No known module does so.
  const unprefixed = await answer(endpoint)
  if (unprefixed.types && !unprefixed.types.includes(type)) return []

  // The languages are read through the build's client, which is signed in when it has credentials.
  const druxt = await signedInClient(languageClients, options.baseUrl, languageClientOptions(options), buildAuth(options))
  if (!unprefixed.types) {
    // The anonymous index failed, so the build's own index says whether the language module is installed.
    const entry = await druxt.getIndex(type)
    if (!entry || !entry.href) return []
  }
  const query = new DrupalJsonApiParams().addFields(type, ['drupal_internal__id', 'label'])
  const read = (await druxt.getCollectionAll(type, query)).flatMap((collection) => collection.data)
  // Each language's name, for a language switcher.
  const labels = new Map(read.map((language) => [String(language.attributes?.drupal_internal__id), language.attributes?.label]))
  const langcodes = read.map((language) => String(language.attributes?.drupal_internal__id))
    .filter((langcode) => !['und', 'zxx'].includes(langcode))
  if (!langcodes.length) {
    if (!serverAuthOptions(buildAuth(options))) {
      warnOnce(`Drupal at ${shownMessage(options.baseUrl, options.baseUrl)} lists languages but shows none to an anonymous build, so no language prefixes are proxied or routed. Set build credentials in druxt.build.auth, or the DRUXT_BUILD_* variables, with a scope whose role may view configurable languages.`)
    }
    return []
  }
  const defaultPrefix = unprefixed.langcode ? prefixOf(unprefixed.self) : undefined

  // Drupal's configured prefixes, when the decoupled_settings module publishes `language.negotiation` to a visitor.
  // Only this reads a prefix that is neither the langcode nor the default language's. Undefined otherwise.
  const configured = await (async (): Promise<Record<string, string> | undefined> => {
    try {
      const response = await anonymous.request<{ data?: { attributes?: { settings?: Record<string, { url?: { prefixes?: unknown } } | undefined> } } }>(`${endpoint}/decoupled/settings`, { auth: false, validateStatus: () => true })
      if (response.status !== 200) return undefined
      const prefixes = response.data?.data?.attributes?.settings?.['language.negotiation']?.url?.prefixes
      if (!prefixes || typeof prefixes !== 'object') return undefined
      return Object.fromEntries(Object.entries(prefixes as Record<string, unknown>).filter(([, prefix]) => typeof prefix === 'string')) as Record<string, string>
    } catch (error) {
      if (error instanceof NoAnswerError) onSettingsTimeout()
      return undefined
    }
  })()

  // Whether Drupal answers at the prefix in the language. Drupal names the language of each answer, and that decides
  // alone. An index's own links cannot: with a default language that has no prefix, Drupal's Dynamic Page Cache
  // answers one language's index with the links of another's. Only without the header does the index's link to
  // itself decide.
  const answersIn = async (prefix: string, langcode: string): Promise<boolean> => {
    const answered = await answer(`/${prefix}${endpoint}`)
    return answered.langcode ? answered.langcode === langcode : prefixOf(answered.self) === prefix
  }

  // The other languages are probed at the same time.
  const prefixes = await Promise.all(langcodes.map(async (langcode): Promise<string> => {
    // The site's `prefixes` option gives a prefix the build cannot read, and goes over one it can, as on 1.x. The
    // routes, the proxy and the client then all use it.
    const given = (options.prefixes as Record<string, string> | undefined)?.[langcode]
    if (typeof given === 'string') return given
    // Drupal's own text for a prefix comes before any index's link, for the default language too.
    if (configured && typeof configured[langcode] === 'string') return configured[langcode]
    // The default language has the prefix its index names only when Drupal answers there in it, and none otherwise.
    if (langcode === unprefixed.langcode && defaultPrefix !== undefined) return defaultPrefix && !(await answersIn(defaultPrefix, langcode)) ? '' : defaultPrefix
    if (await answersIn(langcode, langcode)) return langcode
    warnOnce(`The URL prefix of the language '${langcode}' on Drupal at ${shownMessage(options.baseUrl, options.baseUrl)} could not be read, so '/${langcode}' is assumed. Requests under its real prefix are neither proxied nor routed.`)
    return langcode
  }))
  return langcodes.map((langcode, index) => {
    const label = labels.get(langcode)
    const isDefault = langcode === unprefixed.langcode && defaultPrefix !== undefined
    return { langcode, prefix: prefixes[index]!, ...(isDefault ? { default: true as const } : {}), ...(typeof label === 'string' && label ? { label } : {}) }
  })
}

/**
 * Gets the URL prefixes Drupal serves its languages under, from `getLanguages()`.
 *
 * They are Drupal's configured prefixes, such as `/english` for `en`. A language with no prefix is served unprefixed,
 * and is left out. That is usually the default language.
 *
 * @param options - The module options.
 * @returns Prefixes such as `/en`.
 */
export const getLanguagePrefixes = async (options: DruxtOptions): Promise<string[]> =>
  (await getLanguages(options)).filter((language) => language.prefix).map((language) => `/${language.prefix}`)

/**
 * The Druxt core Nuxt module.
 *
 * It provides:
 *
 * - The `$druxt` client.
 * - The Pinia store the Druxt modules share.
 * - The DruxtWrapper and DruxtDebug components.
 * - Global registration of every `Druxt*` component, so a site overrides rendering by naming a component.
 *
 * @example <caption>Installing the Druxt module</caption> @lang js
 * // nuxt.config.ts
 * export default defineNuxtConfig({
 *   modules: ['@druxt/core'],
 *   druxt: {
 *     baseUrl: 'https://api.umami.demo.druxtjs.org'
 *   }
 * })
 *
 * @example <caption>Nuxt configuration with module options</caption> @lang js
 * // nuxt.config.ts
 * export default defineNuxtConfig({
 *   modules: [
 *     ['@druxt/core', { baseUrl: 'https://api.umami.demo.druxtjs.org' }]
 *   ]
 * })
 */
export default defineNuxtModule<DruxtOptions>({
  meta: {
    name: '@druxt/core',
    configKey: 'druxt',
  },

  defaults: {
    baseUrl: '',
    // The key is present so NUXT_PUBLIC_DRUXT_SITE_URL can set it. Nuxt applies the environment only to keys that
    // exist.
    siteUrl: '',
    // The key is present so NUXT_PUBLIC_DRUXT_FILES_URL can set it.
    filesUrl: '',
    // The key is present so NUXT_PUBLIC_DRUXT_PREFIXES can set it, as a JSON object.
    prefixes: {},
    // The key is present so NUXT_PUBLIC_DRUXT_DEFAULT_LANGCODE can set it.
    defaultLangcode: '',
    endpoint: '/jsonapi',
    proxy: { api: false },
  },

  async setup(options, nuxt) {
    const { resolve } = createResolver(import.meta.url)
    const logger = useLogger('@druxt/core')

    // Options given with the module's entry in `modules` go under the root `druxt` block, as in 1.x.
    rootOptionsFirst(options, (nuxt.options as unknown as { druxt?: DruxtOptions }).druxt)
    // The other Druxt modules read the root block, so it gets the merged options, as 1.x's core module wrote them. A
    // copy is written: what core changes in its own options later stays out of it.
    const rootBlock = ((nuxt.options as unknown as { druxt?: DruxtOptions }).druxt ||= {} as DruxtOptions)
    Object.assign(rootBlock, defu({}, options))

    if (!options.baseUrl) {
      throw new Error('[druxt] The `druxt.baseUrl` option is required.')
    }
    options.baseUrl = options.baseUrl.replace(/\/$/, '')
    // The public config holds the base URL, and every page contains that config. Node and browsers refuse to request
    // such a URL, so no site works with one.
    if (shownMessage(options.baseUrl, options.baseUrl) !== options.baseUrl) {
      throw new Error('[druxt] DRUXT_E01012: druxt.baseUrl has a user name and password in it, which every page would contain. No request to Drupal works with such a URL either, as Node and browsers refuse it. Take them out of the URL. For a Drupal behind HTTP authentication, such as a staging site, set an Authorization header in druxt.headers, which every page contains too.')
    }
    if (options.siteUrl) options.siteUrl = trimEndSlashes(options.siteUrl)

    // One spelling of the endpoint, for the proxy's paths, the language read and the app's runtime config.
    options.endpoint = normalEndpoint(options.endpoint)

    // A read of the decoupled settings that times out is not waited for again until every module is installed.
    recordSettingsTimeouts(nuxt)

    // Drupal's paths on the site must stay clear of Druxt's own routes. Each language's prefix is checked later, once
    // it is read.
    const filesPath = options.proxy?.files ? `/sites/${typeof options.proxy.files === 'string' ? options.proxy.files : 'default'}/files` : undefined
    const conflict = druxtApiConflict({ endpoints: [options.endpoint], files: filesPath ? [filesPath] : [] })
    if (conflict) throw new Error(`[druxt] ${conflict}`)

    // An unknown value, such as 1.x's removed 'indicator', falls back to the development tools. The warning names it
    // once.
    const develMessages: unknown = options.develMessages
    if (develMessages !== undefined && develMessages !== 'devtools' && develMessages !== 'inline') {
      logger.warn(`\`druxt.develMessages\` is ${JSON.stringify(develMessages)}, which is not a valid value: use 'devtools' or 'inline'. The development tools are used.`)
    }

    // The site's anchors setting. Modules that require anchors are settled against it once every module is installed.
    const anchorsSetting: unknown = options.anchors
    if (anchorsSetting !== undefined && anchorsSetting !== true && anchorsSetting !== false && anchorsSetting !== 'dev') {
      logger.warn(`\`druxt.anchors\` is ${JSON.stringify(anchorsSetting)}, which is not a valid value: use true, false or 'dev'. 'dev' is used.`)
    }
    const anchors = druxtAnchors(nuxt)
    const siteAnchors = anchorsSetting === true || anchorsSetting === false || anchorsSetting === 'dev'
    anchors.setting = siteAnchors ? anchorsSetting : 'dev'

    // The server cache keeps the JSON:API index between server requests that carry no credentials. It is on in
    // production only. The session cookie's pattern is read first, because the proxy still reads it in development.
    const sessionCookie = (options.cache || undefined)?.sessionCookie
    // The headers the cache varies by reach Drupal on a server render, in development too, as on 0.26.0.
    const varied = varyHeaderNames((options.cache || undefined)?.vary, (message) => logger.warn(message))
    if (options.cache !== false) {
      options.cache = nuxt.options.dev ? false : { ...options.cache }
    }

    // Auth, which druxt-auth 0.x built on @nuxtjs/auth-next.
    const guardWarning = legacyGuardWarning(nuxt.options.router, options.auth?.guard)
    if (guardWarning) logger.warn(guardWarning)
    if (options.auth) {
      if (!options.auth.clientId) throw new Error('[druxt] `druxt.auth` requires a clientId.')
      // What a 1.x site wrote for nuxt/auth, under the top-level `auth` key. A `druxt.auth` option wins over it.
      const legacy = legacyAuthOptions((nuxt.options as unknown as { auth?: unknown }).auth)
      for (const warning of legacy.warnings) logger.warn(warning)
      options.auth = {
        login: '/user/login',
        callback: '/callback',
        ...legacy.options,
        ...options.auth,
        // `login: true` and a `scope` list, as druxt-auth 0.x typed the two.
        ...authOptionShapes({ ...legacy.options, ...options.auth }),
        // Whether the password grant is offered. An explicit `true` or `false` wins. `true` is for a secret that
        // arrives only at runtime, or for a public Consumer with no secret. Unset, the grant is offered when the build
        // has a secret, or the grant has a Consumer of its own.
        password: options.auth.password ?? !!(options.auth.clientSecret || options.auth.passwordClientId),
        // The site's server holds the session wherever the proxy carries the browser's requests to Drupal. The tokens
        // are then out of the browser's reach.
        session: !!options.proxy?.api && !options.auth.exposeToken,
      } as typeof options.auth

      const logoutError = drupalLogoutError(options.auth)
      if (logoutError) throw new Error(`[druxt] ${logoutError}`)

      // Without the proxy, the browser calls Drupal itself, so it holds the tokens. `exposeToken` is a site that asked
      // for that.
      if (!options.proxy?.api && !options.auth.exposeToken) {
        logger.info('druxt.auth keeps a signed-in visitor\'s tokens in cookies that the page\'s scripts can read, because druxt.proxy.api is off and the browser calls Drupal itself. Set druxt.proxy.api to true to keep the tokens on the site\'s server, or druxt.auth.exposeToken to true to keep them in the browser without this notice.')
      }

      // On Simple OAuth 6, a token holds the roles its scopes name. With no scope it holds none.
      if (!options.auth.scope) {
        logger.warn('DRUXT_E01004: druxt.auth signs visitors in with no druxt.auth.scope. On Simple OAuth 6 a token holds only the roles its scopes name, so a signed-in editor reads less than an anonymous visitor, and Drupal refuses what anonymous may read. Set druxt.auth.scope to the scopes of the roles your editors need, separated by spaces.')
      }
    }

    // `druxt.headers` is a client option: both sides' clients send it, so it is in the public runtime config, and
    // every page holds it. A credential set there is one every visitor is given.
    const credentialHeaders = Object.keys((options as { headers?: Record<string, unknown> }).headers || {})
      .filter((name) => ['authorization', 'proxy-authorization', 'cookie'].includes(name.toLowerCase()))
    if (credentialHeaders.length) {
      logger.warn(`DRUXT_E01009: ${credentialHeaders.map((name) => `druxt.headers.${name}`).join(' and ')} ${credentialHeaders.length > 1 ? 'are' : 'is'} sent by the browser as well as the server, so every page contains ${credentialHeaders.length > 1 ? 'them' : 'it'}. Set a header there only when every visitor may hold it, such as the password of a staging site. For the build's own reads, use druxt.build.auth.`)
    }

    // The visitor's request headers a server render forwards. Only the server reads them, so they stay out of the
    // public config.
    const forwardHeaders = [...new Set([...forwardHeaderNames(options.forwardHeaders), ...varied])]
    delete options.forwardHeaders

    // The options are split once. The secrets go into the private runtime config, on the server only. Everything else
    // goes into the public one, which reaches the browser.
    //
    // Each private key exists, and is empty unless set. So NUXT_DRUXT_AUTH_CLIENT_SECRET, NUXT_DRUXT_CACHE_SECRET and
    // NUXT_DRUXT_BUILD_AUTH_* set them at runtime. A secret is never read from the build's environment, because that
    // would bake it into the output.
    const split = splitDruxtConfig(options, sessionCookie)

    // The secrets are also taken out of the options, which other modules and the devtools read. The build's own
    // credentials stay, for modules that read Drupal at build time.
    const given = (nuxt.options as unknown as { druxt?: DruxtOptions }).druxt
    if (given?.auth?.clientSecret) {
      const { clientSecret, ...auth } = given.auth
      void clientSecret
      given.auth = auth
    }
    if (given?.cache && given.cache.secret) {
      const { secret, ...cache } = given.cache
      void secret
      given.cache = cache
    }

    // The ignored connections carry credentials too. They are not read, and they are not left in the options either.
    const connections = (given as { connections?: Record<string, Record<string, Record<string, unknown> | undefined>> } | undefined)?.connections
    // `connections.default` is the flat keys, so an entry for it is not read either.
    const stripped = [...split.ignored, ...(connections && 'default' in connections ? ['default'] : [])]
    for (const name of stripped) {
      const { consumer, browser } = connections?.[name] || {}
      if (consumer) {
        delete consumer.secret
        if (typeof consumer.password === 'string') delete consumer.password
      }
      if (browser) delete browser.secret
    }
    if (stripped.includes('default')) logger.warn('`druxt.connections.default` is ignored: use the flat `druxt` keys for the default connection.')
    for (const name of split.ignored) {
      logger.warn(`\`druxt.connections.${name}\` is ignored: named connections are reserved for a later release, and the flat \`druxt\` keys are the default connection.`)
    }
    // The site's list is used whole. `defu` would join it to a list already there.
    nuxt.options.runtimeConfig.druxt = { ...defu(nuxt.options.runtimeConfig.druxt as object | undefined, split.private), forwardHeaders }

    // The public config is written through a plain record, because Nuxt types it from whichever app was prepared.
    const publicConfig = nuxt.options.runtimeConfig.public as Record<string, unknown>
    publicConfig.druxt = defu(publicConfig.druxt as object | undefined, split.public)

    // The modules' default settings are written into the build. The app and the server resolve them below Drupal's
    // settings and the site's config.
    //
    // They are not put in the public runtime config, because that outranks Drupal, and environment variables change it.
    //
    // The template reads the defaults when it is written, after every module has registered its own.
    const defaults = addTemplate({
      filename: 'druxt/defaults.mjs',
      write: true,
      getContents: () => `export default ${JSON.stringify(druxtDefaults(nuxt))}\n`,
    })
    nuxt.options.alias[DRUXT_DEFAULTS_IMPORT] = defaults.dst
    nuxt.hook('nitro:config', (nitroConfig) => {
      nitroConfig.alias = { ...nitroConfig.alias, [DRUXT_DEFAULTS_IMPORT]: defaults.dst }
    })
    addTypeTemplate({
      filename: 'types/druxt-defaults.d.ts',
      getContents: () => [
        `declare module '${DRUXT_DEFAULTS_IMPORT}' {`,
        '  const defaults: Record<string, unknown>',
        '  export default defaults',
        '}',
        '',
      ].join('\n'),
    }, { nuxt: true, nitro: true })

    // The site's languages are read once, for the app's map and the proxy's prefixes, so the two agree.
    //
    // - A read that Drupal refuses, as with the wrong build credentials, stops a production build. Otherwise the site
    //   would be built with one language and only a warning to say so, from a mistake a rebuild does not mend.
    // - A read with no answer, as when the build cannot reach Drupal, warns once. The build goes on with the languages
    //   `druxt.prefixes` names, alone, as on 1.x, or with none.
    // - Any failure in development does the same.
    //
    // With no languages, no default language is known, and the proxy serves only the unprefixed endpoint.
    let siteLanguages: Promise<DruxtLanguage[]> | undefined
    const readSiteLanguages = () => siteLanguages ||= getLanguages(options).catch((error: unknown) => {
      const proxied = options.proxy?.api ? `, and the proxy serves only the unprefixed ${options.endpoint}, not its language-prefixed paths, until a build reads them` : ''
      const reason = (error as Error)?.message || error
      if (!nuxt.options.dev && refusedByDrupal(error)) throw new Error(`[druxt] DRUXT_E01008: Drupal at ${shownMessage(options.baseUrl, options.baseUrl)} refused the read of the site's languages, so the build stops: it would route and proxy no language prefix. Check the build's credentials and what their role may read: ${reason}`, { cause: error })
      const given = optionLanguages(options)
      useLogger('@druxt/core').warn(given.length
        ? `The site's languages could not be read, so the build goes on with those druxt.prefixes sets, ${given.map((language) => language.langcode).join(', ')}, until a build reads them: ${reason}`
        : `The site's languages could not be read, so no default language is known${proxied}: ${reason}`)
      return given
    })

    // A production build reads now. A refusal then stops the build here, with its own message, and not as a template
    // that could not be written.
    if (!nuxt.options._prepare && !nuxt.options.dev) await readSiteLanguages()

    // The site's languages and their prefixes, as read at build, for the app and the server. The default language is
    // marked: it is the language of a request without a langcode, and it has a prefix when every language has one.
    const languages = addTemplate({
      filename: 'druxt/languages.mjs',
      write: true,
      getContents: async () => {
        const read = nuxt.options._prepare ? [] : await readSiteLanguages()
        return `export const languages = ${JSON.stringify(read.map(({ langcode, prefix, label, default: marked }) => ({ langcode, prefix, ...(marked ? { default: true } : {}), ...(label ? { label } : {}) })))}\n`
      },
    })
    nuxt.options.alias['#druxt/languages'] = languages.dst
    nuxt.hook('nitro:config', (nitroConfig) => {
      nitroConfig.alias = { ...nitroConfig.alias, '#druxt/languages': languages.dst }
    })
    addTypeTemplate({
      filename: 'types/druxt-languages.d.ts',
      getContents: () => [
        `declare module '#druxt/languages' {`,
        '  export const languages: Array<{ langcode: string, prefix: string, default?: true, label?: string }>',
        '}',
        '',
      ].join('\n'),
    }, { nuxt: true, nitro: true })

    if (options.cache) {
      addServerHandler({ route: `${DRUXT_API_BASE}/cache/clear`, handler: resolve('./runtime/server/routes/cacheClear') })
    }

    // Where Druxt's server routes keep what they hold between requests. It is memory by default. A site shares it
    // across instances by mounting a driver of its own.
    nuxt.options.nitro.storage = defu(nuxt.options.nitro.storage, { druxt: { driver: 'memory' } })

    // Settings from Drupal, as a decoupled-settings fetcher stores them. They are read once for each request, on
    // demand.
    addServerPlugin(await resolvePath(resolve('./runtime/server/plugins/druxt')))
    addServerPlugin(await resolvePath(resolve('./runtime/server/plugins/origin')))

    // Drupal's decoupled settings, read at server start and on a cache clear, and the two files they name.
    const settingsAssets = options.decoupledSettings !== false && (typeof options.decoupledSettings !== 'object' || options.decoupledSettings.assets !== false)
    // With the read off, what an earlier build stored is dropped.
    addServerPlugin(await resolvePath(resolve(options.decoupledSettings === false ? './runtime/server/plugins/decoupledSettingsOff' : './runtime/server/plugins/decoupledSettings')))
    // With `assets` off there is no route, so a URL an earlier run stored is never read through the site.
    if (settingsAssets) {
      addServerHandler({ route: `${DRUXT_SETTINGS_ASSETS_PATH}/:name`, method: 'get', handler: resolve('./runtime/server/routes/settingsAsset') })
    }
    addServerImports([
      { name: 'useDruxtServerSettings', from: resolve('./runtime/server/settings') },
      { name: 'storeDrupalSettings', from: resolve('./runtime/server/storage') },
    ])

    // Drupal is proxied through Nitro, which replaces @nuxtjs/proxy. The JSON:API is proxied under each language's
    // configured prefix. The files directory is `sites/default/files` unless a site is named.
    //
    // Druxt's own routes, under DRUXT_API_BASE, answer before the proxy. So a JSON:API at `/api` leaves them in place.
    if (options.proxy?.api) {
      const read = nuxt.options._prepare ? [] : await readSiteLanguages()
      // Each prefix as the site writes it, and as a request writes it: a browser percent-encodes a prefix such as
      // `français`, and so does the client. A prefix already written percent-encoded is not encoded twice.
      const prefixes = ['', ...new Set(read.filter((language) => language.prefix).flatMap((language) => [`/${language.prefix}`, `/${encodePrefix(language.prefix)}`]))]
      const prefixed = druxtApiConflict({ endpoints: prefixes.map((prefix) => `${prefix}${options.endpoint}`) })
      if (prefixed) throw new Error(`[druxt] ${prefixed}`)
      for (const prefix of prefixes) addDruxtProxy(nuxt, `${prefix}${options.endpoint}/**`)
    }
    if (filesPath) addDruxtProxy(nuxt, `${filesPath}/**`)

    // A module installed after core can turn the file proxy on, as `@druxt/site` does when another module installed
    // core first. Core read its options before then, so the setting is read again once every module is installed. This
    // hook is registered before the one that registers the proxy's routes.
    nuxt.hook('modules:done', () => {
      if (options.proxy?.files) return
      const late = (nuxt.options as unknown as { druxt?: { proxy?: { files?: boolean | string } } }).druxt?.proxy?.files
      if (!late) return
      const path = `/sites/${typeof late === 'string' ? late : 'default'}/files`
      const lateConflict = druxtApiConflict({ endpoints: [options.endpoint], files: [path] })
      if (lateConflict) throw new Error(`[druxt] ${lateConflict}`)
      options.proxy = { ...options.proxy, files: late }
      const published = publicConfig.druxt as { proxy?: Record<string, unknown> }
      published.proxy = { ...published.proxy, files: late }
      addDruxtProxy(nuxt, `${path}/**`)
    })

    // One handler serves every proxied path. It reads the base URL at request time, so a runtime
    // NUXT_PUBLIC_DRUXT_BASE_URL moves the browser's requests along with the server's.
    //
    // The handler is registered once every module is installed, because the router adds a path of its own.
    const proxyRoutes = addTemplate({
      filename: 'druxt/proxy-routes.mjs',
      write: true,
      getContents: () => `export default ${JSON.stringify(druxtProxyRoutes(nuxt))}\n`,
    })
    nuxt.hook('nitro:config', (nitroConfig) => {
      nitroConfig.alias = { ...nitroConfig.alias, '#druxt/proxy-routes': proxyRoutes.dst }
    })
    addTypeTemplate({
      filename: 'types/druxt-proxy-routes.d.ts',
      getContents: () => [
        `declare module '#druxt/proxy-routes' {`,
        '  const routes: string[]',
        '  export default routes',
        '}',
        '',
      ].join('\n'),
    }, { nuxt: true, nitro: true })
    const proxyHandler = resolve('./runtime/server/routes/proxy')

    // A static build, as `nuxt generate` makes it, has no server to proxy Drupal's files. So the default output makes
    // their URLs absolute. The browser reads the static flag from the public config, so hydration renders the same
    // URLs.
    let staticState: DruxtStaticState = { enabled: false, routes: false, files: false, hybrid: false }
    nuxt.hook('modules:done', () => {
      staticState = resolveStatic(options.static, !!((nuxt.options as { _generate?: boolean })._generate || nuxt.options.nitro?.static))
      // Drupal's address stays out of the pages when nothing in the browser uses it.
      if (hidesBaseUrl(options, staticState)) (publicConfig.druxt as Record<string, unknown>).baseUrlHidden = true
      if (!staticState.enabled) return
      ;(publicConfig.druxt as Record<string, unknown>).staticBuild = true
      // With `static.files`, a public file's URL stays on the site, where the build copies the file.
      if (staticState.files) (publicConfig.druxt as Record<string, unknown>).staticFiles = true
      // With `static.hybrid`, a page the build did not generate is still asked of Drupal.
      if (staticState.hybrid) (publicConfig.druxt as Record<string, unknown>).staticHybrid = true
      if (options.proxy?.files && !staticState.files) {
        const origin = options.filesUrl || options.baseUrl
        logger.warn(`DRUXT_E01002: druxt.proxy.files applies only to a server deployment. A static build has no proxy, so Drupal's file URLs are absolute on ${shownMessage(origin, origin)}. Set druxt.static.files to copy the files into the build.`)
      }
    })

    // The pages a static build prerenders. They are Drupal's published pages under each language's prefix, and then
    // whatever the `druxt:prerender` hook adds or removes. Nitro's own routes, and the links it crawls, are added as
    // usual.
    nuxt.hook('nitro:config', async (nitroConfig) => {
      if (!staticState.enabled || nuxt.options._prepare) return
      const routes = new Set<string>()
      // A read of the pages that fails stops the build, and names what it could not list. A static site that is missing
      // those pages is worse. The languages are the ones the app and the proxy read, so the three agree.
      if (staticState.routes) {
        const languages = await readSiteLanguages()
        for (const path of prerenderPaths(languages, await readPrerenderPages(await createBuildClient(options), languages, staticState.types))) routes.add(path)
      }
      await nuxt.callHook('druxt:prerender', routes)
      if (!routes.size) return
      nitroConfig.prerender ||= {}
      nitroConfig.prerender.routes = [...new Set([...(nitroConfig.prerender.routes || []), ...routes])]
    })

    // The prerender manifest lists the pages the build generated and the redirect pages it wrote. It is for the
    // browser. There, @druxt/router follows a redirect page from it, and answers a page that was not built with a 404.
    //
    // With `static.files`, the files the pages name are found in each page's HTML and payload, as they are written.
    // They are copied into the output once the prerender is done.
    nuxt.hook('nitro:init', (nitro) => {
      if (!staticState.enabled) return
      const collect = prerenderCollector()
      const files = fileCollector(nuxt.options.app.baseURL)
      nitro.hooks.hook('prerender:generate', (route) => {
        collect.add(route)
        if (staticState.files && !route.error && /\.(?:html|json)$/.test(route.fileName || '')) {
          const contents = route.contents
          if (typeof contents === 'string') files.scan(contents)
        }
      })
      nitro.hooks.hook('prerender:done', async () => {
        if (staticState.files) {
          const copied = await copyFiles(files.files, { origin: options.filesUrl || options.baseUrl, publicDir: nitro.options.output.publicDir, warn: (message) => logger.warn(message) })
          logger.info(`Copied ${copied} of ${files.files.length} files the pages name from Drupal into the static build.`)
          // The logo and favicon the decoupled settings name. No page's HTML holds their paths on Drupal, so they are
          // read from the settings and copied to the paths the asset route serves them at.
          if (settingsAssets) {
            // The hook runs outside the Nuxt context, which holds the read the build has already made.
            const assets = await runWithNuxtContext(nuxt, () => staticSettingsAssets(undefined, options))
            if (assets.length) {
              // As with the asset route, a redirect is not followed. The settings picked this host, and not the next.
              const done = await copyFiles(assets, { origin: '', publicDir: nitro.options.output.publicDir, redirect: 'manual', warn: (message) => logger.warn(message) })
              logger.info(`Copied ${done} of ${assets.length} files the decoupled settings name from Drupal into the static build.`)
            }
          }
        }
        const file = join(nitro.options.output.publicDir, DRUXT_PRERENDER_MANIFEST)
        await mkdir(dirname(file), { recursive: true })
        await writeFile(file, `${JSON.stringify(collect.manifest())}\n`)
      })
    })
    nuxt.hook('modules:done', () => {
      // A route ending in `/**` matches the paths below it. So the path itself, such as the JSON:API index, is added as
      // a route too.
      const routes = druxtProxyRoutes(nuxt).flatMap((route) => route.endsWith('/**') ? [route.slice(0, -3), route] : [route])
      // h3 looks a route up by the request's decoded path, so each path is mounted in that spelling. Below a path its
      // router cannot hold, the proxy is a middleware, which passes on what it does not take.
      const mounts = proxyMounts(routes)
      for (const route of mounts.routes) addServerHandler({ route, handler: proxyHandler, ...druxtProxyMethod(nuxt, route) })
      for (const route of mounts.below) addServerHandler({ route, middleware: true, handler: resolve('./runtime/server/routes/proxyBelow') })
    })

    await addPrebundle(nuxt, corePrebundle())
    addServerExternals(nuxt)

    if (!hasNuxtModule('@pinia/nuxt')) {
      await installModule('@pinia/nuxt')
    }

    addPlugin(resolve('./runtime/plugins/druxt'))
    addPlugin({ src: resolve('./runtime/plugins/origin.server'), mode: 'server' })
    addImports({ name: 'useDruxtClient', from: resolve('./runtime/composables') })
    addImports({ name: 'useDruxtStore', from: resolve('./runtime/store') })

    // Editing: the drafts every editor shares, and whether the session may edit. It is on unless the site turns it off.
    addImports({ name: 'useDruxtEditStore', from: resolve('./runtime/edit-store') })
    addImports({ name: 'useDruxtEditing', from: resolve('./runtime/editing') })
    addDruxtDefaults(nuxt, { editing: { enabled: true, destination: 'jsonapi', persistDrafts: true } })
    for (const name of ['useDruxtSettings', 'setDrupalSettings']) {
      addImports({ name, from: resolve('./runtime/settings') })
    }

    // The class policy: every class, unless the site or Drupal says otherwise. A plugin rewrites the classes with a
    // hook.
    addDruxtDefaults(nuxt, { classes: true })
    for (const name of ['defineDruxtClasses', 'useDruxtClasses']) {
      addImports({ name, from: resolve('./runtime/classes') })
    }
    addImports({ name: 'useDruxtAnchors', from: resolve('./runtime/anchors') })
    addImports({ name: 'useDruxtFileUrl', from: resolve('./runtime/files') })
    addImports({ name: 'useDruxtSiteLink', from: resolve('./runtime/files') })

    // What a site's own modules and wrappers are built from, and the languages the build read.
    for (const name of ['useDruxtModule', 'useDruxtModuleContext', 'druxtModuleProps', 'druxtModuleEmits', 'useDruxtDevtools', 'useDruxtPageTitle', 'useDruxtLanguages', 'useDruxtPageLangcode']) {
      addImports({ name, from: resolve('./runtime/index') })
    }
    addPlugin(resolve('./runtime/plugins/pinia'))

    const auth = options.auth
    if (auth) {
      // A server render refreshes the browser's session together with the token route.
      addServerPlugin(await resolvePath(resolve('./runtime/server/plugins/session')))
      // The browser's token and userinfo requests, proxied on this origin.
      if (options.proxy?.api) {
        for (const [path, method] of authProxyPaths(auth)) addDruxtProxy(nuxt, path, method)
      }

      // The token route is registered when the password grant is offered, or when the server holds the session. A
      // session's sign-in, refresh and sign-out run through it. The secret, if any, is read at runtime.
      const session = (auth as { session?: boolean }).session
      if (auth.password || session) {
        addServerHandler({ route: `${DRUXT_API_BASE}/auth/token`, method: 'post', handler: resolve('./runtime/server/routes/token') })
      }
      if (session || opensDrupalSession(auth)) addServerHandler({ route: `${DRUXT_API_BASE}/auth/logout`, method: 'post', handler: resolve('./runtime/server/routes/logout') })
      if (auth.passwordReset) addServerHandler({ route: `${DRUXT_API_BASE}/auth/password`, method: 'post', handler: resolve('./runtime/server/routes/password') })
      if (auth.credentials) addServerHandler({ route: `${DRUXT_API_BASE}/auth/session`, method: 'post', handler: resolve('./runtime/server/routes/session') })

      // `DRUXT_AUTH_SIGNED_IN` is the name of the error a sign-in rejects with while signed in. A site tells that
      // refusal apart by it.
      for (const name of ['useDruxtAuth', 'DRUXT_AUTH_SIGNED_IN']) addImports({ name, from: resolve('./runtime/auth') })
      addRouteMiddleware({ name: 'druxt-auth', path: resolve('./runtime/middleware/auth') })
      // A global middleware has no name a page can use, so the one on every page is beside the named one.
      if (auth.guard) addRouteMiddleware({ name: 'druxt-auth-guard', path: resolve('./runtime/middleware/auth'), global: true })
      addComponent({ name: 'DruxtAuthLogin', filePath: await resolvePath(resolve('./runtime/components/DruxtAuthLogin')), global: true })

      // The callback and login routes, unless the site has its own. They are added after every module extended the
      // pages, since a module can drop a page of the site's, as `druxt.router.pages: false` does.
      nuxt.options.pages = true
      nuxt.hook('modules:done', () => void nuxt.hook('pages:extend', async (pages) => {
        const routes: NuxtPage[] = [
          { name: 'druxt-auth-callback', path: auth.callback || '/callback', file: await resolvePath(resolve('./runtime/pages/DruxtAuthCallback')) },
        ]
        // The setup read `login: true` as its path, so what is left is a path, or `false` for no page.
        if (typeof auth.login === 'string') routes.push({ name: 'druxt-auth-login', path: auth.login, file: await resolvePath(resolve('./runtime/pages/DruxtAuthLoginPage')) })
        // A site's page may be a child, such as pages/user/login.vue beside pages/user.vue, and its login page may be
        // under a language prefix. A router that reads a path's case is asked about the path as written.
        const sensitive = nuxt.options.router?.options?.sensitive === true
        for (const route of routes) {
          if (!hasPage(pages, route.path, { sensitive, prefixed: route.name === 'druxt-auth-login' })) pages.unshift(route)
        }
      }))
    }

    // DruxtWrapper is registered sync. It renders on nearly every page, so loading it lazily gains nothing, and wraps
    // each one in an async wrapper instance. DruxtDebug renders on few pages, so it stays lazy and out of the entry.
    addComponent({ name: 'DruxtWrapper', filePath: resolve('./runtime/components/DruxtWrapper.vue'), global: 'sync' })
    addComponent({ name: 'DruxtDebug', filePath: resolve('./runtime/components/DruxtDebug.vue'), global: true })

    // The development template tool creates a wrapper component file from the module a developer is looking at. It is
    // for development only, and only for this machine: the connection must come from this machine, and the Host must be loopback, which a tunnel's public host is not.
    if (nuxt.options.dev) {
      const componentsDir = join(nuxt.options.srcDir, 'components')
      addDevServerHandler({ route: `${DRUXT_API_BASE}/template`, handler: templateRoute(componentsDir) })
    }

    // A production build gets a DruxtDevelTemplate that renders nothing, so none of the tool's markup ships.
    addComponent({
      name: 'DruxtDevelTemplate',
      filePath: nuxt.options.dev ? resolve('./runtime/components/DruxtDevelTemplate.vue') : await resolvePath(resolve('./runtime/components/DruxtDevelTemplateProduction')),
      global: true,
    })

    // The development tools come from optional packages, in development only:
    //
    // - @druxt/devtools, for the model, the element and the console summary.
    // - @nuxt/devtools-kit, for the Nuxt DevTools tab.
    // - @vue/devtools-api, for Vue DevTools.
    //
    // Each is imported here, and never by a file a production build reads. A missing one is skipped.
    const tools = nuxt.options.dev ? await loadDruxtTools((name) => import(name), logger) : undefined
    const hasNuxtDevtools = () => hasNuxtModule('@nuxt/devtools', nuxt) || hasNuxtModule('@nuxt/devtools-nightly', nuxt)
    if (tools) nuxt.hook('modules:done', () => { for (const message of missingToolsMessages(tools, hasNuxtDevtools())) logger.info(message) })

    // What development may load: Nuxt DevTools in the app, Vue DevTools' API, and the Druxt tools. Whether the app has
    // Nuxt DevTools is read once every module is installed.
    addTemplate({
      filename: 'druxt/devtools.mjs',
      getContents: () => [
        `export const nuxtDevtools = ${!!tools?.kit && hasNuxtDevtools()}`,
        `export const vueDevtools = ${!!tools?.vue}`,
        `export const druxtDevtools = ${!!tools?.druxt}`,
        '',
      ].join('\n'),
    })

    // Whether the default output carries the anchors, and the modules that required them. Both are settled once every
    // module is installed.
    addTemplate({
      filename: 'druxt/anchors.mjs',
      // `site`, for the development tools: whether the site set `druxt.anchors` itself.
      getContents: () => `export default ${JSON.stringify(anchors.state)}\nexport const site = ${siteAnchors}\n`,
    })
    addTypeTemplate({
      filename: 'types/druxt-anchors.d.ts',
      getContents: () => [
        `declare module '#build/druxt/anchors.mjs' {`,
        '  const anchors: { enabled: boolean, requiredBy: string[], disabledBy?: \'site\' }',
        '  export default anchors',
        '  export const site: boolean',
        '}',
        '',
      ].join('\n'),
    }, { nuxt: true })
    addTypeTemplate({
      filename: 'types/druxt-devtools.d.ts',
      getContents: () => [
        `declare module '#build/druxt/devtools.mjs' {`,
        '  export const nuxtDevtools: boolean',
        '  export const vueDevtools: boolean',
        '  export const druxtDevtools: boolean',
        '}',
        '',
      ].join('\n'),
    }, { nuxt: true })
    if (nuxt.options.dev) {
      if (tools?.druxt) {
        // A Druxt tab in Nuxt DevTools, an inspector and a timeline in Vue DevTools, and a console summary. Nothing
        // floats over the page, and a production build has none of it.
        addPlugin({ src: resolve('./runtime/plugins/devel'), mode: 'client' })
        addPlugin({ src: resolve('./runtime/plugins/devel-requests'), mode: 'server' })
        if (tools.kit) tools.kit.addCustomTab(devtoolsTab(), nuxt as never)

        // The icon's route is registered first. A dev server handler's route is a prefix, so the page's handler would
        // answer for the icon too.
        const icon = tools.druxt.druxtTabIconSvg()
        addDevServerHandler({
          route: DRUXT_DEVTOOLS_ICON_ROUTE,
          handler: defineEventHandler((event) => {
            setResponseHeader(event, 'content-type', 'image/svg+xml')
            return icon
          }),
        })
        addDevServerHandler({
          route: DRUXT_DEVTOOLS_ROUTE,
          handler: defineEventHandler((event) => {
            setResponseHeader(event, 'content-type', 'text/html; charset=utf-8')
            return devtoolsPage()
          }),
        })
      }

      // The tokens and the tools' styles. They go through the app's CSS in development only, so a production build has
      // none.
      nuxt.options.css.push(resolve('./runtime/assets/druxt.css'))
    }

    for (const name of ['Druxt']) {
      addComponent({ name, filePath: await resolvePath(resolve(`./runtime/components/${name}`)), global: 'sync' })
    }

    // Where an editing module renders its controls, on entities and fields with `editing` set. It is lazy, because few
    // pages edit. Its priority is below a module's own: an editing module registers DruxtEditControls with a higher
    // priority to replace it.
    addComponent({ name: 'DruxtEditControls', filePath: await resolvePath(resolve('./runtime/components/DruxtEditControls')), global: true })

    // Wrapper resolution looks components up by name at runtime. So every `Druxt*` component, the site's own included,
    // must be registered globally.
    //
    // A site's own stay lazy, so each loads with the page that uses it. Druxt's own, registered sync, stay sync.
    nuxt.hook('components:extend', (components) => {
      for (const component of components) {
        if (component.pascalName.startsWith('Druxt') && component.global !== 'sync') component.global = true
      }
    })
  },
})
