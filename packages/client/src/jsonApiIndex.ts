import type { JsonApiIndex } from './types'

/** An index as fetched, with the seconds its responses let it be cached. */
export interface FetchedIndex {
  index: JsonApiIndex
  lifetime: number
}

export interface JsonApiIndexCacheOptions {
  /** This site's key: its base URL, endpoint and resource config. Fetches in flight are shared under it. */
  key: string
  /** Fetches the index for a prefix. */
  fetchIndex: (prefix: string) => Promise<FetchedIndex>
}

/**
 * Holds the JSON:API index for each prefix, for one client.
 *
 * - An index is fetched once.
 * - Concurrent callers share one fetch.
 * - `clear()` drops every index.
 *
 * The fetch reads through the server cache, which keeps the index's responses between server requests where that is
 * allowed. This cache is the client's own.
 *
 * A clear while a fetch is in flight gives that fetch's index to its callers and keeps it nowhere. So the next
 * caller fetches again. A failed fetch is dropped the same way, so the next call retries.
 */
export class JsonApiIndexCache {
  /**
   * The index for each prefix. `''` is the index with no prefix.
   *
   * It has no prototype. A site can give a language any prefix, and one such as `constructor` would otherwise read as
   * an index that was never fetched.
   */
  readonly indexes: Record<string, JsonApiIndex> = Object.create(null) as Record<string, JsonApiIndex>

  /** The fetches in flight, by key and prefix. Concurrent callers share them. */
  readonly requests: Record<string, Promise<FetchedIndex> | undefined> = {}

  /** A counter that each clear moves on. An index fetched before a clear is not kept. */
  generation = 0

  private readonly key: string
  private readonly fetchIndex: (prefix: string) => Promise<FetchedIndex>

  /**
   * @param options - The cache's key, and how it fetches an index.
   */
  constructor({ key, fetchIndex }: JsonApiIndexCacheOptions) {
    this.key = key
    this.fetchIndex = fetchIndex
  }

  /**
   * Gets the index for a prefix.
   *
   * @param prefix - The JSON:API endpoint prefix or langcode. Any empty value, such as 1.x's null, means no prefix.
   * @returns The index.
   */
  async get(prefix?: string | null): Promise<JsonApiIndex> {
    const key = prefix || ''
    const held = this.indexes[key]
    if (held) return held

    const requestKey = `${this.key}:${key}`
    const started = this.generation

    let request = this.requests[requestKey]
    if (!request) request = this.requests[requestKey] = this.fetchIndex(key)

    let fetched: FetchedIndex
    try {
      fetched = await request
    } finally {
      if (this.requests[requestKey] === request) delete this.requests[requestKey]
    }

    // An index fetched before a clear answers this call, and is kept nowhere.
    if (started !== this.generation) return fetched.index

    this.indexes[key] = fetched.index
    return fetched.index
  }

  /** Drops every held index and every fetch in flight. */
  clear(): void {
    for (const prefix of Object.keys(this.indexes)) delete this.indexes[prefix]
    for (const key of Object.keys(this.requests)) delete this.requests[key]
    this.generation += 1
  }
}
