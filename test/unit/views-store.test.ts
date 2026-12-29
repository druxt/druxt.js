import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, markRaw } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useDruxtStore } from '../../packages/core/src/runtime/store'
import { useDruxtViewsStore } from '../../packages/views/src/runtime/store'
import { viewQuery } from '../../packages/views/src/runtime/query'
import { resultsKey } from '../../packages/views/src/runtime/resultsKey'
import { viewResults } from './fake-drupal'

let get: ReturnType<typeof vi.fn>
let clearClientCache: ReturnType<typeof vi.fn>

beforeEach(() => {
  const pinia = createPinia()
  get = vi.fn(async () => ({ data: viewResults() }))
  clearClientCache = vi.fn()
  pinia.use(() => ({
    $druxt: markRaw<object>({
      get,
      clearCache: clearClientCache,
      options: { endpoint: '/jsonapi' },
      // The real client's: a langcode the site maps gives its prefix, and anything else is the prefix.
      urlPrefix: (prefix = '') => ({ es: 'spanish' } as Record<string, string>)[prefix] ?? prefix,
      // The real client's, narrowed to what the store asks of it.
      buildQueryUrl: (href: string, query?: Record<string, unknown>) =>
        query && Object.keys(query).length ? `${href}?${new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString()}` : href,
    }) as never,
  }))
  createApp({}).use(pinia)
  setActivePinia(pinia)
})

describe('useDruxtViewsStore()', () => {
  it('starts empty', () => {
    expect(useDruxtViewsStore().results).toEqual({})
  })

  it('reads a view from Drupal and stores it', async () => {
    const store = useDruxtViewsStore()
    const results = await store.getResults({ viewId: 'frontpage', displayId: 'page_1' })
    expect(get).toHaveBeenCalledTimes(1)
    expect(get.mock.calls[0]![0]).toBe('/jsonapi/views/frontpage/page_1')
    expect(results?.resources).toHaveLength(2)
    expect(results?.count).toBe(2)
    expect(results?.included).toHaveLength(1)
    expect(Object.keys(store.results)).toHaveLength(1)
  })

  it('puts the language prefix and the query into the URL', async () => {
    await useDruxtViewsStore().getResults({
      viewId: 'frontpage',
      displayId: 'page_1',
      prefix: '/es',
      query: viewQuery('frontpage', 'page_1', { page: 2 }),
    })
    expect(get.mock.calls[0]![0]).toBe('/es/jsonapi/views/frontpage/page_1?page=2')
  })

  it('asks under the prefix the site serves a language at, which is not always its langcode', async () => {
    await useDruxtViewsStore().getResults({ viewId: 'frontpage', displayId: 'page_1', prefix: 'es' })
    expect(get.mock.calls[0]![0]).toBe('/spanish/jsonapi/views/frontpage/page_1')
  })

  // As the client writes a prefix into its own requests, so a `#` or a `?` in it cannot end the path.
  it('writes the prefix as one percent-encoded path segment', async () => {
    await useDruxtViewsStore().getResults({ viewId: 'frontpage', displayId: 'page_1', prefix: 'a#b' })
    expect(get.mock.calls[0]![0]).toBe('/a%23b/jsonapi/views/frontpage/page_1')
  })

  // The request is a path under the client's endpoint, and the client sends it. So it goes where the client's
  // other requests go: to Drupal, or through the site's own API proxy.
  it('asks through the client, at a path under the endpoint the client has', async () => {
    const store = useDruxtViewsStore()
    ;(store.$druxt.options as { endpoint: string }).endpoint = '/api/jsonapi'
    await store.getResults({ viewId: 'frontpage', displayId: 'page_1', prefix: 'es', query: viewQuery('frontpage', 'page_1', { page: 2 }) })
    expect(get).toHaveBeenCalledTimes(1)
    expect(get.mock.calls[0]![0]).toBe('/spanish/api/jsonapi/views/frontpage/page_1?page=2')
  })

  it('answers a second read from the store without asking Drupal again', async () => {
    const store = useDruxtViewsStore()
    await store.getResults({ viewId: 'frontpage', displayId: 'page_1' })
    await store.getResults({ viewId: 'frontpage', displayId: 'page_1' })
    expect(get).toHaveBeenCalledTimes(1)
  })

  // Two reads of one result that start together, as a view's filter and page do when they change at once.
  it('shares one request between reads of the same results that overlap', async () => {
    const answers: Array<(value: unknown) => void> = []
    get.mockImplementation(() => new Promise((resolve) => { answers.push(resolve) }))
    const store = useDruxtViewsStore()
    const query = viewQuery('frontpage', 'page_1', { filters: { title: 'soup' } })
    const first = store.getResults({ viewId: 'frontpage', displayId: 'page_1', query })
    const second = store.getResults({ viewId: 'frontpage', displayId: 'page_1', query })
    const other = store.getResults({ viewId: 'frontpage', displayId: 'page_1' })
    expect(get).toHaveBeenCalledTimes(2)
    for (const answer of answers) answer({ data: viewResults() })
    expect(await first).toBe(await second)
    await other
    // A read after they end asks the store, not the request that is over.
    await store.getResults({ viewId: 'frontpage', displayId: 'page_1', query })
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('starts a request of its own for a bypass, and for a read after a flush', async () => {
    const answers: Array<(value: unknown) => void> = []
    get.mockImplementation(() => new Promise((resolve) => { answers.push(resolve) }))
    const store = useDruxtViewsStore()
    const context = { viewId: 'frontpage', displayId: 'page_1' }
    const plain = store.getResults(context)
    const bypass = store.getResults({ ...context, bypassCache: true })
    expect(get).toHaveBeenCalledTimes(2)
    store.flushResults()
    const later = store.getResults(context)
    expect(get).toHaveBeenCalledTimes(3)
    for (const answer of answers) answer({ data: viewResults() })
    await Promise.all([plain, bypass, later])
  })

  describe('two reads of the same results that overlap', () => {
    const context = { viewId: 'frontpage', displayId: 'page_1' }
    let answers: Array<{ resolve: (title: string) => void, reject: (error: unknown) => void }>
    beforeEach(() => {
      answers = []
      get.mockImplementation(() => new Promise((resolve, reject) => {
        answers.push({ resolve: (title) => resolve({ data: { data: [{ type: 'node--article', id: '1', attributes: { title } }] } }), reject })
      }))
    })
    const title = async (read: ReturnType<ReturnType<typeof useDruxtViewsStore>['getResults']>) => (await read)?.resources[0]?.attributes?.title

    it('keep the later read\'s results when the earlier one answers last, and give both callers those', async () => {
      const store = useDruxtViewsStore()
      const older = store.getResults(context)
      const newer = store.getResults({ ...context, bypassCache: true })
      answers[1]!.resolve('New')
      expect(await title(newer)).toBe('New')
      answers[0]!.resolve('Old')
      expect(await title(older)).toBe('New')
      expect(await title(store.getResults(context))).toBe('New')
    })

    it('keep the later read\'s results when it answers last', async () => {
      const store = useDruxtViewsStore()
      const older = store.getResults(context)
      const newer = store.getResults({ ...context, bypassCache: true })
      answers[0]!.resolve('Old')
      expect(await title(older)).toBe('Old')
      answers[1]!.resolve('New')
      await newer
      expect(await title(store.getResults(context))).toBe('New')
    })

    it('keep the earlier read\'s results when the later one fails', async () => {
      const store = useDruxtViewsStore()
      const older = store.getResults(context)
      const newer = store.getResults({ ...context, bypassCache: true })
      answers[1]!.reject(new Error('Away'))
      expect(await newer).toBeUndefined()
      answers[0]!.resolve('Old')
      expect(await title(older)).toBe('Old')
      expect(await title(store.getResults(context))).toBe('Old')
    })

    it('give the newer results to a read that a flush overtook, once a read after the flush has answered', async () => {
      const store = useDruxtViewsStore()
      const older = store.getResults(context)
      store.flushResults({})
      const newer = store.getResults(context)
      answers[1]!.resolve('New')
      expect(await title(newer)).toBe('New')
      answers[0]!.resolve('Old')
      expect(await title(older)).toBe('New')
      expect(await title(store.getResults(context))).toBe('New')
    })
  })

  it('reads past the store when told to bypass it', async () => {
    const store = useDruxtViewsStore()
    await store.getResults({ viewId: 'frontpage', displayId: 'page_1' })
    await store.getResults({ viewId: 'frontpage', displayId: 'page_1', bypassCache: true })
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('hands a bypass to the client, so the server process cache is skipped too', async () => {
    const store = useDruxtViewsStore()
    await store.getResults({ viewId: 'frontpage', displayId: 'page_1' })
    await store.getResults({ viewId: 'frontpage', displayId: 'page_1', bypassCache: true })
    expect(get.mock.calls[0]![1]).toBeUndefined()
    expect(get.mock.calls[1]![1]).toEqual({ bypassCache: true })
  })

  // 1.x's action never rejected for a request that failed: it answered the results it had stored, or `false`.
  it('answers the stored results when a read past the store fails, and nothing when the store has none', async () => {
    const store = useDruxtViewsStore()
    const stored = await store.getResults({ viewId: 'frontpage', displayId: 'page_1' })
    get.mockRejectedValue(Object.assign(new Error('Not found'), { response: { status: 404 } }))

    expect(await store.getResults({ viewId: 'frontpage', displayId: 'page_1', bypassCache: true })).toStrictEqual(stored)
    expect(await store.getResults({ viewId: 'frontpage', displayId: 'page_2' })).toBeUndefined()
    // Both asked Drupal, and the failed read stored nothing.
    expect(get).toHaveBeenCalledTimes(3)
    expect(Object.keys(store.results)).toHaveLength(1)
  })

  it('answers every caller of a shared request that fails, each with nothing', async () => {
    let fail: (error: unknown) => void = () => {}
    get.mockImplementation(() => new Promise((_resolve, reject) => { fail = reject }))
    const store = useDruxtViewsStore()
    const first = store.getResults({ viewId: 'frontpage', displayId: 'page_1' })
    const second = store.getResults({ viewId: 'frontpage', displayId: 'page_1' })
    fail(new Error('Drupal is away'))
    expect(await Promise.all([first, second])).toEqual([undefined, undefined])
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('answers undefined when the response carries no rows, and stores nothing', async () => {
    get.mockResolvedValueOnce({ data: { meta: {} } })
    const store = useDruxtViewsStore()
    expect(await store.getResults({ viewId: 'frontpage', displayId: 'page_1' })).toBeUndefined()
    expect(store.results).toEqual({})
  })

  it('throws a TypeError naming the argument for an empty id', async () => {
    const store = useDruxtViewsStore()
    await expect(store.getResults({ viewId: '', displayId: 'page_1' })).rejects.toThrow(/view id/)
    await expect(store.getResults({ viewId: 'frontpage', displayId: '' })).rejects.toThrow(/display id/)
    expect(get).not.toHaveBeenCalled()
  })
})

describe('flushResults()', () => {
  async function filled() {
    const store = useDruxtViewsStore()
    await store.getResults({ viewId: 'frontpage', displayId: 'page_1' })
    await store.getResults({ viewId: 'frontpage', displayId: 'page_2' })
    await store.getResults({ viewId: 'frontpage', displayId: 'page_1', prefix: '/es' })
    await store.getResults({ viewId: 'other', displayId: 'page_1' })
    expect(Object.keys(store.results)).toHaveLength(4)
    return store
  }

  it('empties everything when it names nothing', async () => {
    const store = await filled()
    store.flushResults({})
    expect(store.results).toEqual({})
  })

  it('empties one view, leaving the others', async () => {
    const store = await filled()
    store.flushResults({ viewId: 'frontpage' })
    expect(Object.keys(store.results).every((key) => key.startsWith('other:'))).toBe(true)
    expect(Object.keys(store.results)).toHaveLength(1)
  })

  it('empties one display of one view', async () => {
    const store = await filled()
    store.flushResults({ viewId: 'frontpage', displayId: 'page_1' })
    // page_1 in both languages goes; page_2 and the other view stay.
    expect(Object.keys(store.results)).toHaveLength(2)
  })

  it('empties one language of one display', async () => {
    const store = await filled()
    store.flushResults({ viewId: 'frontpage', displayId: 'page_1', prefix: '/es' })
    expect(Object.keys(store.results)).toHaveLength(3)
    expect(Object.keys(store.results)).not.toContain(resultsKey('frontpage', 'page_1', '/es'))
  })

  it('empties one language of every display of a view', async () => {
    const store = await filled()
    await store.getResults({ viewId: 'frontpage', displayId: 'page_2', prefix: '/es' })
    store.flushResults({ viewId: 'frontpage', prefix: '/es' })
    expect(Object.keys(store.results).sort()).toEqual([resultsKey('frontpage', 'page_1'), resultsKey('frontpage', 'page_2'), resultsKey('other', 'page_1')])
    // The default language has the empty prefix.
    store.flushResults({ viewId: 'frontpage', prefix: '' })
    expect(Object.keys(store.results)).toEqual([resultsKey('other', 'page_1')])
  })

  it('drops a response that arrives after a flush, rather than storing it stale', async () => {
    const store = useDruxtViewsStore()
    let release: (value: unknown) => void = () => {}
    get.mockImplementationOnce(() => new Promise((resolve) => { release = resolve }))

    const pending = store.getResults({ viewId: 'frontpage', displayId: 'page_1' })
    store.flushResults({})
    release({ data: viewResults() })
    const results = await pending

    // The caller still gets its answer; the store does not keep it.
    expect(results?.resources).toHaveLength(2)
    expect(store.results).toEqual({})
  })
})

describe('the core store clears the views store', () => {
  it('flushes results through clearCache(), which names druxtViews itself', async () => {
    const views = useDruxtViewsStore()
    await views.getResults({ viewId: 'frontpage', displayId: 'page_1' })
    expect(Object.keys(views.results)).toHaveLength(1)

    useDruxtStore().clearCache()

    expect(views.results).toEqual({})
    expect(clearClientCache).toHaveBeenCalled()
  })
})
