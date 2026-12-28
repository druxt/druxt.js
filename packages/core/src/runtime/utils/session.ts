// This file imports nothing from `#imports`, because the app plugin and the server routes both use it.
import { AUTH_STORAGE_KEYS } from '@druxt/client'
import type { AuthStorage } from '@druxt/client'
import type { DruxtAuthSessionOptions } from '../types'

/**
 * Whether the site's server opens a Drupal session for the browser, beside the tokens.
 *
 * The sign-out route then ends it, so the route is there whoever holds the tokens.
 *
 * @param auth - The `druxt.auth` options.
 *
 * @example @lang ts
 * opensDrupalSession({ passwordSession: true }) // true
 */
export const opensDrupalSession = (auth: DruxtAuthSessionOptions | undefined): boolean => auth?.passwordSession === true || auth?.credentials === true

/**
 * Whether an option's value is a path on Drupal: one that starts with one slash.
 *
 * A URL and a protocol-relative one name a host, and a value with no slash at its start would join the host's name.
 *
 * @param value - The option's value.
 *
 * @example @lang ts
 * isDrupalPath('/user/logout?_format=json') // true
 * isDrupalPath('user/logout?_format=json') // false
 */
export const isDrupalPath = (value: unknown): value is string => typeof value === 'string' && /^\/(?![/\\])/.test(value)

/**
 * Whether the session's cookies are `Secure`.
 *
 * They are when the site is https by its `siteUrl`, or the request came over https. A development server on plain
 * http sets no `Secure` cookie, so its cookies still reach it.
 *
 * @param siteUrl - `druxt.siteUrl`, empty when unset.
 * @param protocol - The request's protocol, `https` or `http`.
 *
 * @example @lang ts
 * secureSite('https://www.example.com', 'http') // true
 */
export const secureSite = (siteUrl: string | undefined, protocol: string | undefined): boolean =>
  /^https:/i.test(siteUrl || '') || /^https:?$/i.test(protocol || '')

/**
 * Decodes a cookie's value.
 *
 * The browser writes its own `Cookie` header. So a value Druxt never wrote, such as a bare `%`, is no value, and
 * never an error.
 *
 * @param value - The value as the header carries it.
 * @returns The decoded value, or undefined for one that does not decode.
 *
 * @example @lang ts
 * decodeCookie('a%20b') // 'a b'
 * decodeCookie('100%') // undefined
 */
export const decodeCookie = (value: string): string | undefined => {
  try {
    return decodeURIComponent(value)
  } catch {
    return undefined
  }
}

/**
 * Decodes a cookie's value as Nuxt's `useCookie()` does: to a number, or to the JSON the value was written as.
 *
 * A value that does not decode is undefined here. Nuxt would keep it as it came.
 *
 * @param value - The value as the header carries it.
 *
 * @example @lang ts
 * decodeStoredCookie('1700000000000') // 1700000000000
 */
export const decodeStoredCookie = (value: string | null | undefined): unknown => {
  if (!value) return value
  const text = decodeCookie(value)
  if (text === undefined || text === 'undefined') return undefined
  try {
    const parsed: unknown = JSON.parse(text)
    // A number that JSON cannot hold exactly stays the text it was.
    return typeof parsed === 'number' && String(parsed) !== text ? text : parsed
  } catch {
    return text
  }
}

/**
 * Reads a cookie's value from a `document.cookie` string, decoded.
 *
 * A corrupted session marker then reads as signed out.
 *
 * @param cookies - The cookies, as `document.cookie` gives them.
 * @param key - The cookie's name.
 * @returns The value, or undefined when the cookie is not set or does not decode.
 *
 * @example @lang ts
 * readDocumentCookie('a=1; druxt.auth.session=1700000000000', 'druxt.auth.session') // '1700000000000'
 */
export const readDocumentCookie = (cookies: string, key: string): string | undefined => {
  const entry = cookies.split('; ').find((part) => part.startsWith(`${encodeURIComponent(key)}=`))
  return entry ? decodeCookie(entry.slice(entry.indexOf('=') + 1)) : undefined
}

/**
 * The browser's token storage when the server holds the session: the marker cookie, read and never written.
 *
 * The document's cookies are not reactive, and only the server's answers change them. So a read also reads `seen`,
 * the marker as the storage last saw it. `sync()` sees it again. With a Vue ref as `seen`, a computed that reads
 * the marker follows it from then on.
 *
 * @param cookies - Gives the document's cookies, as `document.cookie` does.
 * @param seen - Holds the marker as last seen. A Vue ref makes the reads reactive.
 * @param seen.value - The marker's value.
 * @returns The storage, with `sync()`.
 *
 * @example @lang ts
 * const storage = sessionMarkerStorage(() => document.cookie, ref())
 */
export const sessionMarkerStorage = (cookies: () => string, seen: { value: string | undefined }): AuthStorage & { sync: () => void } => {
  // A server render that refreshes the session writes the marker through Nuxt's `useCookie`, which puts a string of
  // digits in quotes. The expiry is read without them. With them it is no number, and the session never expires.
  const read = () => {
    const marker = readDocumentCookie(cookies(), AUTH_STORAGE_KEYS.session)
    return marker === undefined ? undefined : /^"(\d+)"$/.exec(marker)?.[1] ?? marker
  }
  seen.value = read()
  return {
    get: (key) => {
      if (key !== AUTH_STORAGE_KEYS.session) return undefined
      void seen.value
      return read()
    },
    set: () => {},
    remove: () => {},
    sync: () => {
      seen.value = read()
    },
  }
}

