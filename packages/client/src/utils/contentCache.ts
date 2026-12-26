// The options that may use the server cache, its default size, and a response body read as JSON or text.
import type { DruxtReadOptions, DruxtRequestOptions } from '../types'

// The size a cache area keeps when `cache.maxSize` is not set: 50 MB.
export const DEFAULT_MAX_SIZE = 50 * 1024 * 1024

// The request options that never change the response to a URL. A request with only these may use the server cache.
// `params` is one, as it is written into the URL an answer is kept under.
export const CACHE_SAFE_OPTIONS = new Set(['validateStatus', 'params'])

/** Gets the `get()` options a resource read needs: `bypassCache` and `cacheArea` when asked for, and none otherwise. */
export const readOptions = (options?: DruxtReadOptions): DruxtRequestOptions | undefined => {
  const read: DruxtRequestOptions = { ...(options?.bypassCache && { bypassCache: true }), ...(options?.cacheArea && { cacheArea: options.cacheArea }) }
  return Object.keys(read).length ? read : undefined
}

/** Parses a response body as JSON. A body that is not JSON stays text, as Axios left it. An empty body is undefined. */
export const parse = (text: string): unknown => {
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}
