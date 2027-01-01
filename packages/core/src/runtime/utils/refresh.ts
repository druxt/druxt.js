// This file imports nothing from `#imports`, because the app plugin, the server's routes and the unit tests all use it.

/**
 * The refreshes running or just ended in this server process.
 *
 * They are keyed by a digest of the session that spends them, never by the session's tokens themselves.
 */
const shared = new Map<string, { promise: Promise<unknown>, settledAt: number }>()

/** A SHA-256 digest of a session's key, in hex. */
const digest = async (session: string): Promise<string> => [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(session)))]
  .map((byte) => byte.toString(16).padStart(2, '0')).join('')

/**
 * Shares one refresh between the server renders of one browser. It is the client's `auth.refresh.share`.
 *
 * The problem: Nuxt builds the app, and its client, once per server render. So a client's own shared refresh and
 * grace period cover one render. Several renders for one browser, such as tabs opening at once after Drupal revoked
 * the access token, hold the same refresh token. Simple OAuth accepts that token once. One render's refresh
 * succeeds, and the rest are refused.
 *
 * Here a refresh lives for the server process:
 *
 * - Every render of the same session takes its answer, while it runs and for `grace` after it ends.
 * - A refused refresh is shared the same way.
 * - Entries past their grace period are removed on the next refresh.
 *
 * Sharing in memory covers one server process. A site that runs several still sees the race across them.
 *
 * @param session - The session's key, from the client, which holds its tokens.
 * @param start - Starts the refresh.
 * @param grace - How long, in milliseconds, a refresh that ended is still shared.
 * @returns The answer of the refresh this render started or joined.
 */
export const shareRefresh = async <T>(session: string, start: () => Promise<T>, grace: number): Promise<T> => {
  const key = await digest(session)
  const now = Date.now()
  for (const [name, entry] of shared) {
    if (entry.settledAt && now - entry.settledAt > grace) shared.delete(name)
  }
  const found = shared.get(key)
  if (found) return found.promise as Promise<T>

  const entry = { promise: Promise.resolve() as Promise<unknown>, settledAt: 0 }
  const settle = () => { entry.settledAt = Date.now() }
  const promise = start().then(
    (data) => {
      settle()
      return data
    },
    (error: unknown) => {
      settle()
      throw error
    },
  )
  entry.promise = promise
  shared.set(key, entry)
  return promise
}

/** The key the sessions being followed are held under, on `globalThis`. */
const WATCHES = Symbol.for('druxt.sessionWatches')

/** What follows each session, by its refresh token, with whether the session has ended since. */
type Watches = Map<string, Set<{ ended: boolean }>>

// A server render is in the app's bundle, and the routes that sign in and out are in the server's. Each bundle has a copy
// of this module, so the map is held on globalThis for both. It covers this process only: with several, a sign-in or a
// sign-out that reaches another one is not seen.
const watches = ((globalThis as unknown as Record<symbol, Watches | undefined>)[WATCHES] ||= new Map())

/** The key the sign-ins that wait on Drupal are held under, on `globalThis`. */
const WAITING = Symbol.for('druxt.waitingSignIns')

/** A sign-in that waits on Drupal: the keys of its browser's session, and whether that session has passed on since. */
interface Waiting { keys: Set<string>, passed: boolean }

// Held on globalThis as `watches` is: the routes add to it, and a server render that refreshes the session reads it.
const waiting = ((globalThis as unknown as Record<symbol, Set<Waiting> | undefined>)[WAITING] ||= new Set())

/**
 * Follows a browser's session while a sign-in waits on Drupal.
 *
 * @param key - What tells the browser's session from every other's, such as its refresh token.
 * @returns A function to call once, when Drupal has answered. It says whether the session is still the sign-in's.
 */
export const watchSession = (key: string): (() => boolean) => {
  const watch = { keys: new Set([key]), passed: false }
  waiting.add(watch)
  return () => {
    waiting.delete(watch)
    return !watch.passed
  }
}

/**
 * Tells the sign-ins that wait on Drupal that a browser's session is no longer theirs to end.
 *
 * @param key - The session's key. Undefined for a browser with no session.
 */
export const passSession = (key: string | undefined): void => {
  for (const watch of waiting) if (key && watch.keys.has(key)) watch.passed = true
}

/**
 * Has the sign-ins that wait on Drupal follow a session that was refreshed, under its new key too.
 *
 * @param key - The key the browser's request had. Undefined for a browser with no session.
 * @param next - The key its next request has.
 */
export const renewSession = (key: string | undefined, next: string): void => {
  for (const watch of waiting) if (key && watch.keys.has(key)) watch.keys.add(next)
}

/**
 * Follows a session while it is refreshed.
 *
 * A sign-in or a sign-out in the browser can finish before Drupal answers the refresh, or before the page of the server
 * render that made it is written. The browser's cookies are then not this session's, and the late answer must change
 * none of them.
 *
 * @param token - The session's refresh token, as the browser's cookie has it.
 * @returns A function to call when the answer's cookies are about to be written. It says whether the session has ended
 *   since, and stops following it.
 */
export const watchRefresh = (token: string): (() => boolean) => {
  const watch = { ended: false }
  const watched = watches.get(token) || new Set()
  watches.set(token, watched.add(watch))
  return () => {
    watched.delete(watch)
    if (!watched.size && watches.get(token) === watched) watches.delete(token)
    return watch.ended
  }
}

/**
 * Says that a session has ended, to everything that follows it with `watchRefresh()`.
 *
 * @param token - The session's refresh token, as the browser's cookie has it. Undefined for a browser with none.
 */
export const endRefreshes = (token: string | undefined): void => {
  for (const watch of watches.get(token || '') || []) watch.ended = true
}
