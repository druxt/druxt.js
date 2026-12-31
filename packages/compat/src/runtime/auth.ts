import type { DruxtAuthComposable } from '@druxt/core/runtime'
import { warnRemoved } from './warn'

/** What 1.x's `loginWith()` took with a strategy: the password grant's `data`, or the code strategy's `credentials`. */
export interface LegacyLoginOptions {
  data?: { username?: string, password?: string }
  credentials?: { name?: string, pass?: string }
}

/** The part of nuxt/auth's `$auth` that druxt-auth 0.x documented, over `useDruxtAuth()`. */
export interface LegacyAuth {
  /** Whether the visitor is signed in. */
  readonly loggedIn: boolean
  /** The signed-in user, or null. */
  readonly user: DruxtAuthComposable['user']['value']
  /** The strategy's own methods. 1.x's strategies had `resetPassword()`. */
  readonly strategy: { resetPassword: (value: string, identifier?: 'mail' | 'name') => Promise<void> }
  /** Signs in with one of 1.x's two strategies. */
  loginWith: (strategy: string, options?: LegacyLoginOptions) => Promise<void>
  /** Signs out. */
  logout: () => Promise<void>
  /** Fetches the signed-in user. */
  fetchUser: () => Promise<unknown>
}

/**
 * Creates 1.x's `$auth` over `useDruxtAuth()`.
 *
 * druxt-auth 0.x was built on nuxt/auth, and a site signed in through its `$auth`. This has what 0.x's README
 * documented of it:
 *
 * - `loggedIn` and `user`.
 * - `loginWith('drupal-password', { data: { username, password } })`, which is `loginWithPassword()`.
 * - `loginWith('drupal-authorization_code')`, which is `loginWithDrupal()`. With `{ credentials: { name, pass } }` it
 *   is `loginWithCredentials()`.
 * - `logout()` and `fetchUser()`.
 * - `strategy.resetPassword()`.
 *
 * A strategy of a site's own has no counterpart, and `loginWith()` rejects for it. Each use warns once for a page
 * load in development, with the 2.x call to make.
 *
 * @param auth - What `useDruxtAuth()` returned.
 * @returns The `$auth` object.
 */
export const createLegacyAuth = (auth: DruxtAuthComposable): LegacyAuth => ({
  get loggedIn() {
    warnRemoved('$auth')
    return auth.loggedIn.value
  },
  get user() {
    warnRemoved('$auth')
    return auth.user.value
  },
  get strategy() {
    return {
      resetPassword: (value: string, identifier?: 'mail' | 'name') => {
        warnRemoved('$auth.strategy.resetPassword')
        return auth.resetPassword(value, identifier)
      },
    }
  },
  loginWith(strategy, options = {}) {
    warnRemoved('$auth.loginWith')
    if (strategy === 'drupal-password') {
      return auth.loginWithPassword({ username: options.data?.username || '', password: options.data?.password || '' })
    }
    if (strategy === 'drupal-authorization_code') {
      const { name, pass } = options.credentials || {}
      return options.credentials ? auth.loginWithCredentials({ username: name || '', password: pass || '' }) : auth.loginWithDrupal()
    }
    return Promise.reject(new Error(`[druxt/compat] $auth.loginWith() was given the strategy ${JSON.stringify(strategy)}, which Druxt 2 does not have. Its sign-ins are 'drupal-password' and 'drupal-authorization_code'.`))
  },
  logout() {
    warnRemoved('$auth')
    return auth.logout()
  },
  fetchUser() {
    warnRemoved('$auth')
    return auth.fetchUser()
  },
})

/**
 * Gives an app 1.x's `$auth`: on its components as `this.$auth`, and on the Nuxt app as `this.$nuxt.$auth`.
 *
 * A site that has its own `$auth` keeps it. So does one whose plugin provides it later, as each is set in a way a
 * later `provide()` replaces.
 *
 * @param nuxtApp - The Nuxt app.
 * @param globals - The Vue app's global properties.
 * @param legacy - The `$auth` object.
 */
export const provideLegacyAuth = (nuxtApp: object, globals: Record<string, unknown>, legacy: LegacyAuth): void => {
  for (const target of [nuxtApp as Record<string, unknown>, globals]) {
    if ('$auth' in target) continue
    Object.defineProperty(target, '$auth', { configurable: true, enumerable: true, writable: true, value: legacy })
  }
}
