import { digest } from 'ohash'

import type { DruxtViewQuery } from './query'

// A value with the keys of every object in it in one order. A list keeps its own. The order is by code unit, which is
// the same on the server and in every visitor's browser.
const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, one]) => [key, sorted(one)]))
}

/**
 * Builds the key a view's results are stored under.
 *
 * The key is `<view>:<display>:<prefix>:<hash>`. The prefix is percent-encoded, and empty for the default language.
 *
 * - The hash is of the query, not of the model. Two models that ask Drupal the same thing share one entry, as they
 *   did in 1.x, which hashed the built query URL.
 * - The query's keys are sorted at every level before hashing. So the same query written in another order gives the
 *   same key, such as the same filters set in another order.
 * - A request with no query keeps 1.x's `_default` sentinel. An empty object is not hashed.
 *
 * @param viewId - The view's machine name.
 * @param displayId - The display's machine name.
 * @param prefix - The JSON:API language prefix, empty for the default language.
 * @param query - The query, from `viewQuery()`.
 * @returns The storage key.
 * @throws When `viewId` or `displayId` is empty.
 */
export const resultsKey = (viewId: string, displayId: string, prefix = '', query?: DruxtViewQuery): string => {
  if (!viewId) throw new TypeError('resultsKey() needs a view id')
  if (!displayId) throw new TypeError('resultsKey() needs a display id')

  const hash = query && Object.keys(query).length
    ? digest(JSON.stringify(sorted(JSON.parse(JSON.stringify(query)))))
    : '_default'

  return [viewId, displayId, encodeURIComponent(prefix), hash].join(':')
}

/**
 * Whether a key is for the results a flush specifies.
 *
 * Each argument is compared with its own part of the key, and one that is not given matches every key.
 *
 * @param key - The key, from `resultsKey()`.
 * @param context - The view, display and language prefix.
 * @param context.viewId - The view's machine name.
 * @param context.displayId - The display's machine name.
 * @param context.prefix - The JSON:API language prefix, empty for the default language.
 * @returns `true` when every argument given matches.
 */
export const matchesResultsKey = (key: string, { viewId, displayId, prefix }: { viewId?: string, displayId?: string, prefix?: string }): boolean => {
  const parts = key.split(':')
  return [viewId, displayId, prefix === undefined ? undefined : encodeURIComponent(prefix)]
    .every((part, index) => part === undefined || part === parts[index])
}
