import { useNuxtApp, useRuntimeConfig } from '#imports'
import { DRUXT_REMOVED, compatSentence } from '@druxt/compat/removed'
import type { DruxtRemoved, DruxtRemovedName } from '@druxt/compat/removed'

/**
 * The shims each page load has warned about, by app.
 *
 * In the browser the app is the one app. On the server it is the request's app.
 */
const warned = new WeakMap<object, Set<string>>()

/**
 * Forgets a page load's warnings, so the next page load warns again.
 *
 * @param app - The Nuxt app.
 */
export const resetCompatWarnings = (app: object): void => {
  warned.delete(app)
}

/**
 * Warns that a 1.x shim is in use, and names its 2.x replacement.
 *
 * It warns once for each shim and place on each page load, and only in development. It is silent in production, and
 * when the site sets `compat: { warn: false }`.
 *
 * @param shim - The 1.x thing in use, such as `this.$store`.
 * @param replacement - What 2.x offers in its place.
 * @param where - The component or file using it, when known.
 */
export const warnCompat = (shim: string, replacement: string, where?: string): void => {
  if (!import.meta.dev) return
  const config = useRuntimeConfig().public as { druxtCompat?: { warn?: boolean } }
  if (config.druxtCompat?.warn === false) return

  const app = useNuxtApp() as unknown as object
  let seen = warned.get(app)
  if (!seen) {
    seen = new Set()
    warned.set(app, seen)
  }

  const key = `${shim}:${where || ''}`
  if (seen.has(key)) return
  seen.add(key)
  console.warn(`[druxt/compat] ${compatSentence(shim, replacement, where)}`)
}

/**
 * Warns that a 1.x API on the list of what 2.x removed is in use.
 *
 * The sentence is built from the list's entry, so it is the one the upgrade table shows.
 *
 * @param name - The entry's name in `DRUXT_REMOVED`.
 * @param where - The component or file using it, when known.
 */
export const warnRemoved = (name: DruxtRemovedName, where?: string): void => {
  const entry: DruxtRemoved = DRUXT_REMOVED[name]
  warnCompat(entry.shim || entry.subject, entry.replacement, where)
}
