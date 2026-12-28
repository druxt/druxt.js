import type { NuxtPage } from '@nuxt/schema'
import { ownValue, trimEndSlashes } from '../routes'
import type { DruxtAuthSessionOptions } from '../runtime/types'
import { isDrupalPath, opensDrupalSession } from '../runtime/utils/session'

/**
 * Gets the paths the proxy serves on the site's own origin for a sign-in, with `proxy.api`.
 *
 * - `/oauth/token` and `/oauth/userinfo`, for the browser's token and user requests.
 * - `/oauth/authorize`, with `auth.credentials`. The visitor takes Drupal's authorize step on the site's origin,
 *   where the cookie of the Drupal session the site's server opened is.
 * - With `auth.sessionProxy`, the five paths druxt-auth 0.x proxied for a Drupal session: `/user/login`,
 *   `/user/logout` and `/user/password`, `/oauth/authorize` and `/session/token`.
 *
 * Drupal's JSON login, logout and password routes take a `POST`, so those three are proxied for a `POST` alone. A
 * `GET` goes on to the page at the path: the login page Druxt adds, or the site's own. The proxy turns a `POST`
 * without a `_format` query back to that page with a 303, so the login form's post never reaches Drupal.
 *
 * @param auth - The `druxt.auth` options.
 * @returns Each path, with `'post'` for one proxied for that method alone.
 * @internal
 */
export const authProxyPaths = (auth: DruxtAuthSessionOptions): Array<[path: string, method?: 'post']> => {
  const session = auth.sessionProxy === true
  return [
    ['/oauth/token'],
    ['/oauth/userinfo'],
    ...(session || auth.credentials === true ? [['/oauth/authorize'] as [string]] : []),
    ...(session ? [['/user/login', 'post'], ['/user/logout', 'post'], ['/user/password', 'post'], ['/session/token']] as Array<[string, 'post'?]> : []),
  ]
}

/** The strategies druxt-auth 0.x defined. Druxt 2 has the two sign-ins, and no strategy of a site's own. */
const STRATEGIES = ['drupal-authorization_code', 'drupal-password'] as const

/** The endpoints of a Drupal session, which 0.x kept on each strategy. Each is a `druxt.auth` option of its name. */
const SESSION_ENDPOINTS = ['drupalLogin', 'drupalLogout', 'passwordReset', 'sessionLogout', 'sessionLogoutMethod', 'csrfToken']

/** The other endpoints of each strategy that Druxt 2 reads, and the `druxt.auth` option each is. */
const OAUTH_ENDPOINTS: Record<typeof STRATEGIES[number], Record<string, string>> = {
  'drupal-authorization_code': { authorization: 'authorizeUrl', authorizationBackend: 'authorizeUrl', token: 'tokenUrl', userInfo: 'userInfoUrl' },
  'drupal-password': { user: 'userInfoUrl' },
}

/** The other keys of each strategy that Druxt 2 reads, and the `druxt.auth` option each is. */
const STRATEGY_OPTIONS: Record<typeof STRATEGIES[number], Record<string, string>> = {
  'drupal-authorization_code': { credentials: 'credentials', scope: 'scope' },
  'drupal-password': { session: 'passwordSession' },
}

/** nuxt/auth's redirects, and the `druxt.auth` option each is. */
const REDIRECTS: Record<string, string> = { callback: 'callback', login: 'login', logout: 'logout', home: 'home' }

/** nuxt/auth's own options. Nothing in Druxt 2 reads them, and each has a line that says what to use. */
const UNREAD: Record<string, string> = {
  cookie: 'Druxt keeps a sign-in in its own `druxt.auth.*` cookies',
  localStorage: 'Druxt keeps a sign-in in cookies alone',
  defaultStrategy: 'give `DruxtAuthLogin` its `strategy` prop, or turn a sign-in on with `druxt.auth.password` or `druxt.auth.credentials`',
  plugins: 'a plugin of the site\'s own calls `useDruxtAuth()`',
  resetOnError: 'a sign-in that fails leaves no session',
  rewriteRedirects: 'the `druxt-auth` middleware sends a visitor back to the page they asked for',
  fullPathRedirect: 'the `druxt-auth` middleware sends a visitor back to the page they asked for, with its query',
  watchLoggedIn: 'a sign-in and a sign-out reload the app',
  scopeKey: 'set `druxt.auth.scope`',
  vuex: '`useDruxtAuth()` has the signed-in state and the user',
  ignoreExceptions: 'a sign-in rejects with its own error',
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/**
 * Reads what a 1.x site wrote under nuxt.config's top-level `auth` key, which druxt-auth 0.x passed on to nuxt/auth.
 *
 * Druxt 2 has no nuxt/auth. What it has a `druxt.auth` option for is read as that option:
 *
 * - `auth.redirect`: `callback`, `login`, `logout` and `home`.
 * - `auth.strategies`, for the two strategies 0.x defined: the session endpoints, the OAuth endpoints, the code
 *   strategy's `credentials` and `scope`, and the password strategy's `session`. The code strategy's value is taken
 *   where both name an endpoint.
 *
 * Each other key of those two, each strategy of the site's own and each of nuxt/auth's own options gets a warning
 * with its whole name. A key nuxt/auth never had is another module's, and gets none.
 *
 * The site's own `druxt.auth` options are put over these, so an option set in both places is the `druxt.auth` one.
 *
 * @param legacy - The top-level `auth` key of nuxt.config, as the site wrote it.
 * @returns The `druxt.auth` options it stands for, and the warnings.
 * @internal
 */
export const legacyAuthOptions = (legacy: unknown): { options: Record<string, unknown>, warnings: string[] } => {
  const options: Record<string, unknown> = {}
  const warnings: string[] = []
  if (!isRecord(legacy)) return { options, warnings }
  const unread = (name: string, instead: string) => warnings.push(`\`${name}\` in nuxt.config is not read: Druxt 2 signs in without nuxt/auth, and ${instead}.`)
  // The first value for an option is kept: the code strategy is read before the password strategy.
  const read = (option: string, value: unknown) => {
    if (!Object.hasOwn(options, option)) options[option] = value
  }

  for (const [name, value] of Object.entries(isRecord(legacy.redirect) ? legacy.redirect : {})) {
    const option = ownValue(REDIRECTS, name)
    if (option && typeof value === 'string' && value) read(option, value)
    else unread(`auth.redirect.${name}`, option ? `\`druxt.auth.${option}\` takes a path` : 'the redirects it has are `druxt.auth.callback`, `login`, `logout` and `home`')
  }

  const strategies = isRecord(legacy.strategies) ? legacy.strategies : {}
  for (const strategy of STRATEGIES) {
    const given = ownValue(strategies, strategy)
    if (!isRecord(given)) continue
    for (const [key, value] of Object.entries(given)) {
      if (key === 'endpoints' && isRecord(value)) {
        for (const [endpoint, target] of Object.entries(value)) {
          const oauth = ownValue(OAUTH_ENDPOINTS[strategy], endpoint)
          // 0.x wrote the user endpoint of the password strategy as `{ url }`.
          const url = isRecord(target) ? target.url : target
          if (SESSION_ENDPOINTS.includes(endpoint)) read(endpoint, target === null ? false : target)
          else if (oauth && typeof url === 'string' && url) read(oauth, url)
          else unread(`auth.strategies.${strategy}.endpoints.${endpoint}`, 'the endpoints it has are options of `druxt.auth`, such as `druxt.auth.authorizeUrl` and `druxt.auth.sessionLogout`')
        }
        continue
      }
      const option = ownValue(STRATEGY_OPTIONS[strategy], key)
      if (option) read(option, value)
      else unread(`auth.strategies.${strategy}.${key}`, 'the sign-in\'s options are those of `druxt.auth`')
    }
  }
  for (const name of Object.keys(strategies).filter((name) => !(STRATEGIES as readonly string[]).includes(name))) {
    unread(`auth.strategies.${name}`, 'it has the two sign-ins of `drupal-authorization_code` and `drupal-password` alone, which `druxt.auth` configures')
  }

  for (const name of Object.keys(legacy)) {
    const instead = ownValue(UNREAD, name)
    if (instead) unread(`auth.${name}`, instead)
  }
  return { options, warnings }
}

/**
 * Gets the warning for nuxt/auth's guard on every page, `router: { middleware: ['auth'] }`, which Nuxt 4 does not read.
 *
 * @param router - The `router` key of nuxt.config, as the site wrote it.
 * @param guard - The site's `druxt.auth.guard`. A site that set it has moved, and gets no warning.
 * @returns The warning, or undefined when there is nothing to say.
 * @internal
 */
export const legacyGuardWarning = (router: unknown, guard?: boolean): string | undefined => {
  const middleware = isRecord(router) ? router.middleware : undefined
  if (guard || !(Array.isArray(middleware) ? middleware : [middleware]).includes('auth')) return
  return '`router.middleware` in nuxt.config is not read by Nuxt 4, so its `auth` keeps no page behind sign-in. Set `druxt.auth.guard: true` to keep every page behind it, as nuxt/auth did. A page opts out with `definePageMeta({ auth: false })`, or is for signed-out visitors alone with `auth: \'guest\'`.'
}

/**
 * Reads the two `druxt.auth` options that druxt-auth 0.x typed another way.
 *
 * - `login` was a string or a boolean. Any value but `false` and a path is `/user/login`, as in 0.x.
 * - `scope` was a list, which nuxt/auth joined with a space. Joined with a comma, as a list is written out, it is one
 *   scope that Drupal does not have.
 *
 * @param auth - The `druxt.auth` options, as the site wrote them.
 * @returns The options to put over them: `login` and `scope`, each only when it was written 0.x's way.
 * @internal
 */
export const authOptionShapes = (auth: { login?: unknown, scope?: unknown }): { login?: string, scope?: string } => {
  const shapes: { login?: string, scope?: string } = {}
  if ('login' in auth && auth.login !== undefined && auth.login !== false && !(typeof auth.login === 'string' && auth.login)) shapes.login = '/user/login'
  if (Array.isArray(auth.scope)) {
    shapes.scope = auth.scope.filter((scope): scope is string => typeof scope === 'string').map((scope) => scope.trim()).filter(Boolean).join(' ') || undefined
  }
  return shapes
}

/**
 * Says what is wrong with a `druxt.auth.drupalLogout` that is not a path on Drupal.
 *
 * The first sign-in would work with it, and no later sign-out could close the Drupal session. So the build stops.
 *
 * @param auth - The `druxt.auth` options.
 * @returns The message, or undefined when the option is right, unset, or not read on this site.
 * @internal
 */
export const drupalLogoutError = (auth: Omit<DruxtAuthSessionOptions, 'drupalLogout'> & { drupalLogout?: unknown }): string | undefined => {
  const { drupalLogout, ...rest } = auth
  if (!opensDrupalSession(rest) || drupalLogout === undefined || isDrupalPath(drupalLogout)) return
  return `\`druxt.auth.drupalLogout\` is ${JSON.stringify(drupalLogout)}, which is not a path on Drupal. Set a path that starts with one slash, such as \`/user/logout?_format=json\`.`
}

/**
 * Whether a site has a page at a path, so Druxt adds none of its own there.
 *
 * - A page's path is read whole: a child's path is under its parent's, unless it starts with a slash.
 * - A slash at the path's end makes no difference, as the router matches either.
 * - Nor does its case, unless the router reads it, with `router.options.sensitive`.
 * - With `prefixed`, a page under one optional parameter is the page too, such as the `/:langcode?/user/login` of
 *   `pages/[[langcode]]/user/login.vue`. Beside it, a page of Druxt's at `/user/login` would answer in its place. A
 *   page under any other path is another page, such as one under a required parameter: the router doesn't answer
 *   `/user/login` with the `/:langcode()/user/login` of `pages/[langcode]/user/login.vue`.
 *
 * @param pages - The site's pages, as `pages:extend` gives them.
 * @param path - The path of the page Druxt would add.
 * @param options - How the paths are compared.
 * @param options.sensitive - Whether the router reads a path's case.
 * @param options.prefixed - Whether a page under one optional parameter counts.
 * @returns Whether the site has the page.
 * @internal
 */
export const hasPage = (pages: NuxtPage[], path: string, options: { sensitive?: boolean, prefixed?: boolean } = {}): boolean => {
  const normal = (value: string) => {
    const trimmed = trimEndSlashes(value)
    return options.sensitive ? trimmed : trimmed.toLowerCase()
  }
  const wanted = normal(path)
  // One optional parameter before the path, as Nuxt writes it: `/:langcode?`.
  const underParameter = (whole: string) => /^\/:\w+(?:\(\))?\?(?=\/)/.exec(whole)?.[0]
  const has = (among: NuxtPage[], parent: string): boolean => among.some((page) => {
    const whole = trimEndSlashes(page.path.startsWith('/') ? page.path : `${parent}/${page.path}`)
    const prefix = options.prefixed ? underParameter(whole) : undefined
    return normal(whole) === wanted || (!!prefix && normal(whole.slice(prefix.length)) === wanted) || has(page.children || [], whole)
  })
  return has(pages, '')
}
