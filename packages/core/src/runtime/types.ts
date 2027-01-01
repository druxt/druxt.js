import type { VNodeChild } from 'vue'
import type { DruxtClient, DruxtConfig, DruxtPublicAuthOptions, DruxtSettings } from '@druxt/client'
import type { DrupalSettingsTiers } from './utils/drupal-settings'

/** The name parts for wrapper components. There is one array per set, most specific first. */
export type DruxtComponentOptionSets = Array<Array<string | null | undefined | false> | undefined>

/** What a module's `druxt.settings()` returns. `query` is the usual key. */
export interface DruxtModuleSettings {
  query?: Record<string, unknown>
  [key: string]: unknown
}

/** A scoped slot a module renders its wrapper with. */
export type DruxtSlot = (attrs?: Record<string, unknown>) => VNodeChild
/** A module's slots, by name. */
export type DruxtSlots = Record<string, DruxtSlot>

/** A module's `template`: what a wrapper generated in development starts with. */
export interface DruxtTemplateConfig {
  /** The expression the wrapper's DruxtDebug shows, such as `{ entity, schema }`. */
  debug?: string
  /** The module the props object and composable are imported from, such as `@druxt/entity/runtime`. */
  from?: string
  /** The props object the wrapper declares, such as `druxtEntityProps`. */
  props?: string
  /** The composable, and the values the wrapper takes from it. */
  composable?: { name: string, use: string[] }
  /**
   * The `druxt` settings, by dotted path of names, such as `query.fields`.
   *
   * A last part that starts with `//` is written commented out. A path is a value or the parent of others, never
   * both.
   */
  druxt?: Record<string, unknown>
  /** Set to false to write none of the module's slots. */
  slots?: boolean
  /**
   * Slots named by a prefix and an index, one per value, such as DruxtField's `field-0`.
   *
   * They are written as one `<slot>` in a `v-for` over the composable's value `over`. So a wrapper renders every
   * value, however many there are.
   */
  repeat?: { prefix: string, over: string }
}

declare module 'vue' {
  interface ComponentCustomOptions {
    /** A wrapper's Druxt settings, such as `{ query: { fields: ['title'] } }`. Set them with `defineOptions`. */
    druxt?: DruxtModuleSettings
  }
}

/** `druxt.auth` as it reaches the browser, with no secret. */
export type { DruxtPublicAuthOptions }

/**
 * The `druxt.auth` options for where a sign-in sends the visitor, and where the browser asks for its token and user.
 *
 * `home` and `logout` are nuxt/auth's `redirect` keys, and druxt-auth 0.x read them from nuxt.config's top-level
 * `auth.redirect`. Druxt 2 reads them from there too, when `druxt.auth` does not set them.
 */
export interface DruxtAuthAddressOptions {
  /**
   * Where a visitor goes after a sign-in with no return address, `/` by default.
   *
   * A sign-in has a return address when the call gives one, when `DruxtAuthLogin` has a `redirect` prop, or when the
   * page has a `redirect` query, as the `druxt-auth` middleware sets it.
   */
  home?: string
  /** Where a visitor goes after `useDruxtAuth().logout()` with no path, `/` by default. */
  logout?: string
  /** The token endpoint the browser asks, `/oauth/token` by default. The site's own route replaces it where the server holds the session. */
  tokenUrl?: string
  /** The OpenID Connect userinfo endpoint, `/oauth/userinfo` by default. */
  userInfoUrl?: string
}

/**
 * The `druxt.auth` options for a Drupal session beside the tokens. Each is off, or Drupal core's own path, unless
 * set. The names are druxt-auth 0.x's.
 *
 * The session is opened and closed by the site's server. The browser gets Drupal's session cookie, and never the
 * logout token.
 */
export interface DruxtAuthSessionOptions {
  /**
   * Opens a Drupal session with the password sign-in, and ends it at the sign-out.
   *
   * It is for a site that proxies Drupal's own pages, such as the admin pages or a preview. Those pages read
   * Drupal's session cookie, and are anonymous under a token alone.
   */
  passwordSession?: boolean
  /**
   * Signs in with a username and password through Drupal's JSON login and the authorization code grant, with no
   * password grant and no secret.
   *
   * The site's server opens a Drupal session, and the browser then takes Drupal's authorize step on the site's own
   * origin, through the proxy. It needs `proxy.api`, or a proxy of the site's own for `/oauth/authorize`, and a
   * Consumer that authorizes automatically.
   */
  credentials?: boolean
  /**
   * Proxies the five paths druxt-auth 0.x proxied for a Drupal session, with `proxy.api`, for a site whose own code
   * asks them.
   *
   * `/user/login`, `/user/logout` and `/user/password` are proxied for a `POST` alone, so a page at one of them
   * still renders. `/oauth/authorize` and `/session/token` are proxied for every method.
   */
  sessionProxy?: boolean
  /**
   * Offers the password reset: the `POST /api/_druxt/auth/password` route, `useDruxtAuth().resetPassword()` and the
   * button of `DruxtAuthLogin`.
   *
   * A string names Drupal's JSON password route, `/user/password?_format=json` by default. A path on Drupal.
   */
  passwordReset?: boolean | string
  /** Drupal's JSON login, `/user/login?_format=json` by default. A path on Drupal. */
  drupalLogin?: string
  /** Drupal's JSON logout, `/user/logout?_format=json` by default. A path on Drupal. */
  drupalLogout?: string
  /**
   * A route of the site's own on Drupal that ends a session Druxt did not open. Drupal core has none.
   *
   * Without it, a sign-in is refused while another Drupal session is open in the browser.
   */
  sessionLogout?: string
  /** The method `sessionLogout` takes, `post` by default. */
  sessionLogoutMethod?: string
  /** The path on Drupal the CSRF token for `sessionLogout` is read from, `/session/token` by default. `false` sends none. */
  csrfToken?: string | false
}

/** A failed resource request, as the store's `getResource()` reports it on its result. */
export interface ResourceError {
  /** The HTTP status, or 500 when no response came back. */
  statusCode: number
  /** The HTTP status text, with no URL or detail. */
  message: string
  /** Set when no response came back, such as a network failure. */
  network?: boolean
}

/**
 * The `druxt` object in the public runtime config.
 *
 * It is the site's flat config with every secret taken out. Modules read it resolved, through
 * `useDruxtSettings()`.
 */
export interface DruxtPublicConfig extends DruxtSettings {
  baseUrl: string
  siteUrl?: string
  endpoint: string
  proxy?: { api?: boolean, files?: boolean | string }
  /** The origin Drupal's files are served from, when not Drupal's own. */
  filesUrl?: string
  /** The site's `prefixes` option: URL prefixes by langcode, which go over the ones the build read. */
  prefixes?: Record<string, string>
  /** The site's `defaultLangcode` option: the langcode a request without one asks for. Empty for the build's own. */
  defaultLangcode?: string
  /**
   * Set at build when nothing in the browser uses Drupal's address, so the pages are written without it.
   *
   * In the browser, `baseUrl` then holds only the path Drupal is served under. On the server it holds the whole
   * address.
   */
  baseUrlHidden?: boolean
  /** Set at build on a static build, as `nuxt generate` makes it. Such a build has no server to proxy Drupal's files. */
  staticBuild?: boolean
  /** Set at build with `druxt.static.files`. A public file's URL stays on the site, where the build copied the file. */
  staticFiles?: boolean
  /**
   * Set at build with `druxt.static.hybrid`, for a static site beside a live Drupal.
   *
   * `@druxt/router` asks Drupal about a page the build did not generate, and `@druxt/views` reads a view with
   * `query.bypassCache` again.
   */
  staticHybrid?: boolean
  cache?: false | { content?: boolean, maxSize?: number, ttl?: number, sessionCookie?: string, vary?: string[] }
  auth?: DruxtPublicAuthOptions
  develMessages?: 'devtools' | 'inline'
}

/**
 * The `druxt` object in the private runtime config, on the server only.
 *
 * Every key exists after the build, and is empty unless set. Nuxt can then set it from the environment:
 * `NUXT_DRUXT_AUTH_CLIENT_SECRET`, `NUXT_DRUXT_CACHE_SECRET` and `NUXT_DRUXT_BUILD_AUTH_*`.
 */
export interface DruxtPrivateConfig {
  /** The confidential Consumer's secret, for the password grant and the server's sign-in. */
  auth: { clientSecret: string }
  /** The secret `POST /api/_druxt/cache/clear` checks. */
  cache: { secret: string }
  /**
   * `trustForwarded`: whether the proxy trusts the forwarding headers a front proxy sets.
   *
   * `sessionCookie`: the site's pattern for Drupal's session cookie, from `cache.sessionCookie`. It is empty for
   * Drupal's own name. That cookie is the only one the proxy sends Drupal.
   */
  proxy: { trustForwarded: boolean, sessionCookie: string }
  /** The server's own credentials, for routes that regenerate what the build generated. */
  build: { auth: { clientId: string, clientSecret: string, username: string, password: string, scope: string } }
  /** The headers of a visitor's request that a server render forwards to Drupal, in lower case, from `druxt.forwardHeaders`. */
  forwardHeaders?: string[]
}

/** The build credentials as a config holds them. A key that nothing set is `''` or undefined. */
export interface DruxtServerAuthConfig {
  clientId?: string
  clientSecret?: string
  username?: string
  password?: string
  scope?: string
}

/** The settings modules read, and the flat config a site writes. Both come from `@druxt/client`. */
export type { DruxtConfig, DruxtSettings }

/** The two tiers of a connection's settings from Drupal. */
export type { DrupalSettingsTiers }

/** What a server render refreshes the browser's session with, from the site's server. */
export interface DruxtRenderSession {
  /**
   * Redeems the browser's refresh token, or takes the answer another request was given for it.
   *
   * @param clientId - The Consumer that issued the tokens.
   * @param refreshToken - The refresh token.
   * @param start - Asks Drupal. It is not called for a refresh that is given another's answer.
   */
  refresh: <T>(clientId: string, refreshToken: string, start: () => Promise<T>) => Promise<T>
  /** Whether the browser has another session by now, or none. The render then changes none of its cookies. */
  passed: () => boolean
  /**
   * Ends the session that the render signed out of, once Drupal refused its tokens. The Drupal session beside it ends
   * too, and the page clears the cookies of both.
   *
   * @param ended - Whether another request ended the session meanwhile. The page then clears none of them.
   * @returns Whether the browser has another session by now, or none.
   */
  end: (ended: () => boolean) => Promise<boolean>
}

declare module 'h3' {
  interface H3EventContext {
    /** This request's own tiers of settings from Drupal, by connection, written during the request. */
    druxtSettings?: Record<string, DrupalSettingsTiers>
    /** Reads a connection's stored tiers from Nitro storage, once per request. Set by core's Nitro plugin. */
    druxtStoredSettings?: (connection: string) => Promise<DrupalSettingsTiers | null>
    /** Gives this request's server render what it refreshes the session with. Set by core's Nitro plugin, with `auth`. */
    druxtRenderSession?: () => DruxtRenderSession
  }
}

// The client the core plugin provides, on component instances. Its `NuxtApp` declaration is in `plugins/druxt.ts`,
// because `#app` only resolves for runtime code.
declare module 'vue' {
  interface ComponentCustomProperties {
    $druxt: DruxtClient
  }
}

/** `druxt.static` given as an object. */
export interface DruxtStaticOptions {
  /**
   * Turns the static mode on or off. Unset, the mode follows `nitro.static`, which `nuxt generate` sets. So the other
   * options here apply to a static build only, and one config serves `nuxt build` too.
   */
  enabled?: boolean
  /**
   * Prerenders Drupal's published pages, each under its language's prefix, through the `druxt:prerender` hook.
   *
   * It is on by default, for every node and taxonomy term type. A list names the resource types to prerender, for a
   * site that renders only some of them. Each is a string such as `node--article`, or a RegExp such as `/^node--/`.
   */
  routes?: boolean | Array<string | RegExp>
  /**
   * Keeps a public file's URL on the site, under `app.baseURL`, and copies each file a page names into the output.
   * Off by default.
   */
  files?: boolean
  /**
   * For a static site beside a live Drupal. The router asks Drupal about a page the build did not generate, and a view
   * with `query.bypassCache` reads its results again in the browser.
   *
   * Off by default. The prerender manifest then decides, and a page it does not list is a 404 with no request.
   * `@druxt/router` and `@druxt/views` read this option.
   */
  hybrid?: boolean
}

/**
 * What the build writes as `/api/_druxt/prerender.json`.
 *
 * It lists the pages the build generated, and the redirect pages, by source.
 */
export interface DruxtPrerenderManifest {
  routes: string[]
  redirects: Record<string, string>
}
