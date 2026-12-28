import { defineNuxtRouteMiddleware, navigateTo, useNuxtApp } from '#app'
import type { DruxtPublicAuthOptions } from '@druxt/client'
import { trimEndSlashes } from '@druxt/core/routes'
import type { DruxtAuthAddressOptions } from '../types'
import { sitePath } from '../utils/site-path'

/**
 * Where a signed-out visitor goes when the site has no login page of Druxt's, with `auth.login: false`.
 *
 * It is auth-next's own default, which druxt-auth 0.x left in place. A site's own page there signs them in.
 */
const SITE_LOGIN = '/login'

// The `druxt-auth` route middleware, used as `definePageMeta({ middleware: 'druxt-auth' })`, or on every page with
// `druxt.auth.guard`.
//
// It answers as auth-next's `auth` middleware did:
//
// - A signed-in visitor is let through, and a signed-out one goes to the login route, with the page they asked for in
//   the `redirect` query.
// - A page with `auth: false` in its page meta, or in a parent's, is let through for everyone.
// - A page with `auth: 'guest'`, and the login page, are for a signed-out visitor. A signed-in one goes on to the
//   page in the `redirect` query, or to `auth.home`.
// - The callback page, and a path no page answers, are let through.
export default defineNuxtRouteMiddleware((to) => {
  const has = (value: unknown) => to.matched.some((record) => record.meta.auth === value)
  if (!to.matched.length || has(false)) return

  const druxt = useNuxtApp().$druxt
  // The client's auth options carry the public config's routes.
  const options = druxt.options.auth as Partial<DruxtPublicAuthOptions & DruxtAuthAddressOptions> | undefined
  const login = options?.login || SITE_LOGIN
  const isAt = (path: string | undefined) => !!path && trimEndSlashes(to.path) === trimEndSlashes(path)
  const guest = has('guest') || isAt(login)

  if (druxt.auth?.loggedIn) {
    if (!guest) return
    const { redirect } = to.query
    const home = sitePath(typeof redirect === 'string' ? redirect : options?.home || '/')
    // A visitor already on the page they would go to stays there.
    return isAt(home.replace(/[?#].*$/, '')) ? undefined : navigateTo(home)
  }
  if (guest || isAt(options?.callback)) return
  return navigateTo({ path: login, query: { redirect: to.fullPath } })
})
