// A site's languages, as the client knows them: the URL prefix Drupal serves each langcode under, and the language a
// request without a langcode asks for. Every conversion between a langcode, a prefix and a path is here.
import { ownValue } from './keys'
import { trimEndSlashes, trimStartSlashes } from './paths'

/** The two options a site's languages are known by. */
export interface DruxtLanguageOptions {
  /** The URL prefix of each langcode, such as `{ en: '', es: 'spanish' }`. */
  prefixes?: Record<string, string>
  /** The langcode a request without one asks for. */
  defaultLangcode?: string
}

// A prefix with no slash at either end, as `es` for `/es/`.
const bare = (prefix: string | null | undefined): string => trimStartSlashes(trimEndSlashes(prefix || ''))

/**
 * Decodes a URL prefix.
 *
 * A URL writes a prefix such as `français` as `fran%C3%A7ais`. A text that is not valid percent-encoding, such as
 * `50%`, is returned as written.
 *
 * @param text - The prefix, or a path segment.
 * @returns The decoded text.
 *
 * @example @lang ts
 * decodePrefix('fran%C3%A7ais') // 'français'
 */
export const decodePrefix = (text: string): string => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/**
 * Writes a URL prefix as one path segment of a URL.
 *
 * The prefix is decoded first, so a prefix written percent-encoded, in whole or in part, is not encoded twice. A
 * character a URL reserves, such as `#` or `?`, is encoded, and cannot end the path.
 *
 * @param prefix - The prefix, as the site or Drupal wrote it.
 * @returns The prefix, percent-encoded.
 *
 * @example @lang ts
 * encodePrefix('français') // 'fran%C3%A7ais'
 * encodePrefix('a#b') // 'a%23b'
 */
export const encodePrefix = (prefix: string): string => {
  try {
    return encodeURIComponent(decodePrefix(prefix))
  } catch {
    return prefix
  }
}

/**
 * Writes a URL prefix as the start of a path: `/spanish` for `spanish`, and nothing for no prefix.
 *
 * The slashes at its ends are taken off, as build code passes `/es`. Each segment is percent-encoded, so a `#` or a
 * `?` in a prefix cannot end the path, and a prefix such as `français` is written as Drupal's own links write it. A
 * prefix that is already percent-encoded is not encoded twice.
 *
 * @param prefix - The URL prefix, such as `spanish`, or none.
 * @returns The start of a path, such as `/spanish`, or an empty string.
 *
 * @example @lang ts
 * prefixPath('a#b') + '/jsonapi' // '/a%23b/jsonapi'
 */
export const prefixPath = (prefix: string | null | undefined): string => {
  const under = bare(prefix)
  return under ? `/${under.split('/').map(encodePrefix).join('/')}` : ''
}

/**
 * Tells whether two texts are one URL prefix, compared decoded.
 *
 * @param a - A prefix, or a path segment.
 * @param b - Another.
 * @returns Whether they are the same prefix.
 *
 * @example @lang ts
 * samePrefix('fran%C3%A7ais', 'français') // true
 */
export const samePrefix = (a: string, b: string): boolean => decodePrefix(a) === decodePrefix(b)

/**
 * Lists the spellings a URL can write a prefix in.
 *
 * They are the prefix as written, decoded, as a browser percent-encodes it, and as one path segment. Each is listed
 * once, the prefix as written first.
 *
 * @param prefix - The prefix.
 * @returns The spellings.
 *
 * @example @lang ts
 * prefixSpellings('français') // ['français', 'fran%C3%A7ais']
 */
export const prefixSpellings = (prefix: string): string[] => {
  const decoded = decodePrefix(prefix)
  let browser = decoded
  try {
    browser = encodeURI(decoded)
  } catch {
    // A text a URL cannot hold keeps the spellings it has.
  }
  return [...new Set([prefix, decoded, browser, encodePrefix(prefix)])]
}

/**
 * Gets the URL prefix a langcode is served under.
 *
 * - A langcode in the `prefixes` map gives its prefix, an empty one included.
 * - A langcode the map lacks is its own prefix. So is a URL prefix given as such.
 * - No langcode gives the prefix of `defaultLangcode`, or none without it.
 * - Without a map, the langcode comes back as it is.
 *
 * @param langcode - A langcode, or a URL prefix. Empty, null or undefined for the default language.
 * @param options - The site's `prefixes` and `defaultLangcode`.
 * @returns The URL prefix, with no slash. It is empty for a language served with none.
 *
 * @example @lang ts
 * prefixOf('es', { prefixes: { en: '', es: 'spanish' } }) // 'spanish'
 * prefixOf(undefined, { prefixes: { en: 'en', es: 'es' }, defaultLangcode: 'en' }) // 'en'
 */
export const prefixOf = (langcode: string | null | undefined, options: DruxtLanguageOptions): string => {
  const prefixes = options.prefixes
  if (!prefixes) return langcode || ''
  // Without a langcode, the default language's.
  const asked = langcode || options.defaultLangcode || ''
  // The map's own value alone: a langcode can be named after a member every object inherits.
  const own = ownValue(prefixes, asked)
  return typeof own === 'string' ? own : asked
}

/**
 * Gets the langcode a URL prefix serves.
 *
 * Prefixes are compared decoded. When two languages share a prefix, the default language is the one given.
 *
 * @param prefix - The URL prefix, as a path or the site writes it. Empty for the language served with none.
 * @param options - The site's `prefixes` and `defaultLangcode`.
 * @returns The langcode, or undefined when no language of the map is served under the prefix.
 *
 * @example @lang ts
 * langcodeOf('spanish', { prefixes: { en: '', es: 'spanish' } }) // 'es'
 * langcodeOf('', { prefixes: { en: '', es: 'spanish' } }) // 'en'
 */
export const langcodeOf = (prefix: string, options: DruxtLanguageOptions): string | undefined => {
  const wanted = decodePrefix(bare(prefix))
  const served = Object.entries(options.prefixes || {})
    .filter(([, value]) => typeof value === 'string' && decodePrefix(bare(value)) === wanted)
    .map(([langcode]) => langcode)
  return options.defaultLangcode && served.includes(options.defaultLangcode) ? options.defaultLangcode : served[0]
}

/**
 * Gets the language URL prefix a path starts with.
 *
 * The path's first segment is a prefix when, decoded, it is one of the map's prefixes. A query or a hash is not read.
 *
 * @param path - The path, such as `/spanish/recipes`.
 * @param prefixes - The URL prefix of each langcode.
 * @returns The prefix, as the path writes it. It is empty for a path with no known prefix.
 *
 * @example @lang ts
 * pathPrefix('/spanish/recipes', { en: '', es: 'spanish' }) // 'spanish'
 * pathPrefix('/recipes', { en: '', es: 'spanish' }) // ''
 */
export const pathPrefix = (path: string, prefixes?: Record<string, string>): string => {
  const pathname = String(path).split(/[?#]/)[0] || ''
  const segment = pathname.startsWith('/') ? pathname.split('/')[1] || '' : ''
  if (!segment || !prefixes) return ''
  const decoded = decodePrefix(segment)
  const known = Object.values(prefixes).some((value) => typeof value === 'string' && !!bare(value) && decodePrefix(bare(value)) === decoded)
  return known ? segment : ''
}

/**
 * Gets the language served at a path, when a read with no langcode would go to another language.
 *
 * The language of a page is the one served at its URL. A path under a language's prefix is that language's, and a path
 * with none is the language served with no prefix. A read with no langcode goes to the default language, so the
 * langcode is given only where the two differ, as on a site whose `defaultLangcode` names a language under a prefix.
 *
 * @param path - The page's path, such as `/how-to/troubleshooting`.
 * @param options - The site's `prefixes` and `defaultLangcode`.
 * @returns The langcode, or undefined when the path is in the default language or no language is served there.
 *
 * @example @lang ts
 * servedLangcode('/how-to', { prefixes: { en: '', es: 'spanish' }, defaultLangcode: 'es' }) // 'en'
 * servedLangcode('/how-to', { prefixes: { en: '', es: 'spanish' } }) // undefined
 */
export const servedLangcode = (path: string, options: DruxtLanguageOptions): string | undefined => {
  if (!options.prefixes) return undefined
  const prefix = pathPrefix(path, options.prefixes)
  // A default langcode the map lacks is its own prefix, so a path under it is in the default language.
  if (!prefix && options.defaultLangcode && ownValue(options.prefixes, options.defaultLangcode) === undefined
    && samePrefix(firstSegment(path).segment, options.defaultLangcode)) return undefined
  const langcode = langcodeOf(prefix, options)
  if (!langcode) return undefined
  return samePrefix(prefixOf(langcode, options), prefixOf(undefined, options)) ? undefined : langcode
}

// A path's first segment and what follows it: `/es/recipes?page=2` is `es` and `/recipes?page=2`.
const firstSegment = (path: string): { segment: string, rest: string } => {
  const start = path.startsWith('/') ? 1 : 0
  let end = start
  while (end < path.length && !'/?#'.includes(path[end]!)) end++
  return { segment: path.slice(start, end), rest: path.slice(end) }
}

/**
 * Puts a path on the site under a language's URL prefix.
 *
 * - A path that is under the prefix already is left as it is. The prefix is matched as a whole segment, compared
 *   decoded.
 * - The front page, `/`, becomes the prefix itself, such as `/spanish`.
 * - A fragment or a query alone, such as `#details` or `?tab=2`, stays on the current page.
 * - The prefix is written percent-encoded, as `prefixPath()` writes it.
 *
 * @param path - The path, such as `/recipes`.
 * @param prefix - The URL prefix, such as `spanish`, or none.
 * @returns The path under the prefix.
 *
 * @example @lang ts
 * underPrefix('/recipes', 'spanish') // '/spanish/recipes'
 * underPrefix('/spanish/recipes', 'spanish') // '/spanish/recipes'
 */
export const underPrefix = (path: string, prefix?: string): string => {
  const under = bare(prefix)
  if (!under || !path || /^[?#]/.test(path)) return path
  const { segment, rest } = firstSegment(path)
  // The prefix is written percent-encoded, as the client writes it into a request, so a `#` in it is no hash.
  if (!path.startsWith('/')) return `${prefixPath(under)}/${path}`
  if (segment && samePrefix(segment, under)) return path
  // The front page is the prefix itself, with any query or hash it has.
  return `${prefixPath(under)}${segment ? path : rest}`
}

/**
 * Takes a language's URL prefix off the path that starts with it.
 *
 * The prefix is matched as a whole segment, compared decoded. Any other path is left as it is.
 *
 * @param path - The path, such as `/spanish/recipes`.
 * @param prefix - The URL prefix, such as `spanish`, or none.
 * @returns The path without the prefix. The prefix alone gives `/`.
 *
 * @example @lang ts
 * withoutPrefix('/spanish/recipes', 'spanish') // '/recipes'
 * withoutPrefix('/spanish', 'spanish') // '/'
 */
export const withoutPrefix = (path: string, prefix?: string): string => {
  const under = bare(prefix)
  if (!under || !path.startsWith('/')) return path
  const { segment, rest } = firstSegment(path)
  if (!segment || !samePrefix(segment, under)) return path
  return rest.startsWith('/') ? rest : `/${rest}`
}
