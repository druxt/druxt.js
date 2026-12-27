// What the core plugin does for a sign-in in the browser, kept apart from Nuxt so each rule has a test of its own.
// This file imports nothing from `#imports`.
import type { DruxtAuth, UserInfo } from '@druxt/client'
import { trimEndSlashes } from '@druxt/core/routes'

/**
 * Reads the signed-in user in the browser, when the page came with none.
 *
 * A server render reads the user for the page it renders. A page with no server render for this visitor has none:
 * a static build's page, a prerendered one, or an app with `ssr: false`. The browser is signed in by its cookies
 * there, and druxt-auth 0.x read the user as the app started.
 *
 * - Nothing is asked when nobody is signed in, or when the page came with its user.
 * - A read that fails leaves no user, and the session as it was.
 * - An answer for a session that has ended, or been replaced, is no one's, and is dropped. So is one read while another
 *   client on the same storage, such as another tab, stored another session.
 *
 * @param auth - The client's auth, if the site has sign-in.
 * @param user - The state that holds the user, null for none.
 * @param user.value - The user.
 * @returns The user it read and kept, or undefined.
 */
export const readSignedInUser = async (auth: DruxtAuth | undefined, user: { value: UserInfo | null }): Promise<UserInfo | undefined> => {
  if (!auth?.loggedIn || user.value) return undefined
  const epoch = auth.epoch
  // Another client on the same storage, such as another tab, can store another session and move no epoch here.
  const held = auth.held()
  const fetched = await auth.getUser().catch(() => undefined)
  if (!fetched || auth.epoch !== epoch || !auth.heldSince(held) || !auth.loggedIn || user.value) return undefined
  user.value = fetched
  return fetched
}

/** A route, as far as the callback check reads it. */
export interface CallbackRoute {
  path: string
  name?: unknown
  query: Record<string, unknown>
}

/**
 * Whether a page load is Drupal's return to a callback page of the site's own, to finish the sign-in with.
 *
 * Drupal comes back with a code to exchange, or with an `error` and the sign-in's `state` when it refused. An `error`
 * with no `state` is not Drupal's: the page may use the name for itself.
 *
 * Druxt's own callback page exchanges the code itself. A site that has a page of its own at the callback path keeps
 * it, and with druxt-auth 0.x the sign-in still finished there, as nuxt/auth exchanged the code for whatever page
 * was at that path.
 *
 * @param route - The route the app started on.
 * @param callback - The callback page's path, as the router resolves it.
 * @returns Whether the page is the site's own, at the callback path, and the query has Drupal's answer.
 *
 * @example @lang ts
 * isSiteCallback({ path: '/callback', name: 'callback', query: { code: 'abc', state: 'xyz' } }, '/callback') // true
 */
export const isSiteCallback = (route: CallbackRoute, callback: string): boolean => {
  const has = (name: string) => typeof route.query[name] === 'string' && !!route.query[name]
  return route.name !== 'druxt-auth-callback' && trimEndSlashes(route.path) === trimEndSlashes(callback) && (has('code') || (has('error') && has('state')))
}
