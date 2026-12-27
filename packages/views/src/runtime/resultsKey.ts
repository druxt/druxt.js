import { digest } from 'ohash'

import type { DruxtViewQuery } from './query'

/**
 * Builds the key a view's results are stored under.
 *
 * The key is `<view>:<display>:<prefix>:<hash>`. An empty prefix is written `_none`.
 *
 * - The hash is of the query, not of the model. Two models that ask Drupal the same thing share one entry, as they
 *   did in 1.x, which hashed the built query URL.
 * - The query's keys are sorted before hashing, so the same query written in another order gives the same key.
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
    ? digest(JSON.stringify(Object.fromEntries(Object.entries(query).sort(([a], [b]) => a.localeCompare(b)))))
    : '_default'

  return [viewId, displayId, prefix || '_none', hash].join(':')
}
