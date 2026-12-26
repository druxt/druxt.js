import type { JsonApiResource } from '@druxt/client'
import type { useDruxtStore } from '@druxt/core/store'
import { HTML_DATE_FORMATS } from '../date-output'

type DruxtStore = ReturnType<typeof useDruxtStore>

/** The resource type of Drupal's named date formats. */
export const DATE_FORMAT_TYPE = 'date_format--date_format'

// The reasons already noted. Each reason a site's named formats fall back to Intl styles is noted once.
const noted = new Set<string>()
const note = (reason: string, message: string) => {
  if (!import.meta.dev || noted.has(reason)) return
  noted.add(reason)
  console.warn(`[druxt] ${message} Named date formats use their Intl styles: short, medium or long dates and times in the URL's language.`)
}

/**
 * Lists the named date formats a formatter's settings name.
 *
 * Core's locked `html_*` formats are left out, because their patterns are known.
 *
 * @param type - The formatter.
 * @param settings - The formatter's resolved settings.
 * @returns The names to load.
 */
export function namedFormats(type: string | null | undefined, settings: Record<string, unknown>): string[] {
  const names: unknown[] = []
  if (type === 'timestamp') names.push(settings.date_format, (settings.tooltip as { date_format?: unknown } | undefined)?.date_format)
  if (type === 'datetime_default' || type === 'daterange_default') names.push(settings.format_type || 'medium')
  return names.filter((name): name is string => typeof name === 'string' && !!name && name !== 'custom' && !Object.hasOwn(HTML_DATE_FORMATS, name))
}

/** A reader of Drupal's date formats for a language prefix. On the server, it reads the process's hold. */
export type DateFormatReader = (prefix?: string) => Promise<JsonApiResource[]>

/**
 * Puts Drupal's named date formats in the core store, once for each language.
 *
 * A later call reads the store. The payload carries the store, so a hydrated page has the formats too.
 *
 * - On the server, the formats come from the process's hold. The hold reads them through the server's client. With
 *   the build credentials set, that client is signed in as the build, so it sees the patterns Drupal shows only to a
 *   user who may read the configuration.
 * - The browser reads the same hold through the site's `/api/_druxt/date-formats/<prefix>` route, and never reads
 *   Drupal. So a page reached by client navigation renders the server's patterns.
 *
 * A failed read leaves the `Intl` styles. When no format holds a pattern, development notes it once.
 *
 * Call it from a hook, with the hook's `ctx.store`.
 *
 * @param store - The core store.
 * @param prefix - The URL's language prefix.
 * @param read - The reader: the hold through the request's context on the server, its route in the browser.
 */
export async function loadDateFormats(store: DruxtStore, prefix?: string, read?: DateFormatReader): Promise<void> {
  if (!read) return
  // Held under this prefix itself. `peekResources()` answers with another language's copy when it has none of this
  // one's, which is right for a render and wrong here: it would stop every language after the first from being read.
  const held = store.peekResources({ type: DATE_FORMAT_TYPE, prefix }).some((format) => !!store.peekResource({ type: DATE_FORMAT_TYPE, id: format.id, prefix }))
  if (held) return
  try {
    for (const data of await read(prefix)) store.addResource({ prefix, resource: { data } })
  } catch {
    note('request', `Drupal's date formats could not be read.`)
    return
  }
  if (!store.peekResources({ type: DATE_FORMAT_TYPE, prefix }).length) {
    note('index', `Drupal's JSON:API does not list ${DATE_FORMAT_TYPE}.`)
  } else if (!Object.keys(heldDateFormats(store, prefix)).length) {
    note('patterns', 'Drupal serves its date formats without their patterns, which only a user who may read the configuration sees. Set the build credentials so the server reads them.')
  }
}

/**
 * Gets the named date formats the core store holds, as PHP patterns by id.
 *
 * It is synchronous, so a render can read it.
 *
 * @param store - The core store.
 * @param prefix - The URL's language prefix.
 * @returns The patterns, empty when the store holds none for the prefix.
 */
export function heldDateFormats(store: DruxtStore, prefix?: string): Record<string, string> {
  const formats: Record<string, string> = {}
  for (const listed of store.peekResources({ type: DATE_FORMAT_TYPE, prefix })) {
    // Only this prefix's own copy. `peekResources()` answers with another language's when it has none of this one's,
    // and a language whose read failed then keeps its `Intl` styles, as a direct render of its page does.
    const resource = store.peekResource({ type: DATE_FORMAT_TYPE, id: listed.id, prefix })
    const { drupal_internal__id: id, pattern } = resource?.attributes || {}
    if (typeof id === 'string' && typeof pattern === 'string' && pattern) formats[id] = pattern
  }
  return formats
}
