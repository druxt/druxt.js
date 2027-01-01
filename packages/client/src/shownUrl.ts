// A URL as a log, a message or the development tools show it: with no user name or password.
import { trimEndSlashes } from './paths'

// Where a path or a host with no scheme is read from.
const BASE = 'https://druxt.invalid'
const NO_ADDRESS = 'not a web address'

/**
 * Gets a URL as it is shown to a person. Its user name and password are left out.
 *
 * It is parsed as a browser parses it, so `//name:password@host` and a URL after a space have theirs left out too.
 * Text that is no web address could hold them anywhere, so it isn't shown.
 *
 * @param given - The URL, as the site set it.
 * @returns The URL to show, or a fixed text for one that is unset or no web address.
 *
 * @example @lang ts
 * shownUrl('https://name:password@drupal.example/cms') // 'https://drupal.example/cms'
 */
export const shownUrl = (given: string | undefined): string => {
  if (!given) return 'not set'
  try {
    const url = new URL(given, BASE)
    if (!/^https?:$/.test(url.protocol)) return NO_ADDRESS
    // A path keeps its `@`. In a host with no scheme, it ends a user name.
    if (url.origin === BASE && !given.trim().startsWith('/') && given.includes('@')) return NO_ADDRESS
    if (!url.username && !url.password) return given
    url.username = ''
    url.password = ''
    return trimEndSlashes(/^\s*[\\/]/.test(given) ? url.href.slice(url.protocol.length) : url.href)
  } catch {
    return NO_ADDRESS
  }
}

/**
 * Gets a message with a URL in it as `shownUrl()` shows that URL.
 *
 * A URL with no `@` has no user name or password, so the message is then returned as it is.
 *
 * @param message - The message, or the URL itself.
 * @param url - The URL the message can hold, or the start of it, such as the Drupal base URL.
 * @returns The message to log or to throw.
 *
 * @example @lang ts
 * shownMessage(`Drupal at ${baseUrl} did not answer.`, baseUrl)
 */
export const shownMessage = (message: string, url: string | undefined): string => {
  const held = trimEndSlashes(url || '')
  return held.includes('@') ? message.split(held).join(shownUrl(held)) : message
}

/**
 * Leaves the user name and password of a URL out of an error that fetch threw for it.
 *
 * Node's fetch refuses such a URL, and names it in the error's message and stack, or in its cause.
 *
 * @param error - What fetch threw. It is changed in place, so it is still the same error.
 * @param url - The URL fetch was given.
 * @returns The error.
 *
 * @example @lang ts
 * const answer = await fetch(url).catch((error) => { throw shownError(error, url) })
 */
export const shownError = <T>(error: T, url: string): T => {
  if (error instanceof Error && url.includes('@')) {
    for (const key of Object.getOwnPropertyNames(error)) {
      const value: unknown = Reflect.get(error, key)
      if (typeof value === 'string') Reflect.set(error, key, shownMessage(value, url))
    }
    shownError(error.cause, url)
  }
  return error
}
