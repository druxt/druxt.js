import { describe, expect, it, vi } from 'vitest'
import { JsonApiIndexCache } from '../../packages/client/src/jsonApiIndex'
import type { FetchedIndex } from '../../packages/client/src/jsonApiIndex'
import { DruxtClient, clearHttpCache, forgetHttpCache } from '../../packages/client/src'
import type { DruxtFetch } from '../../packages/client/src'
import { BASE_URL, index as drupalIndex, json } from './fake-drupal'

const fetched = (prefix: string, lifetime = 0): FetchedIndex => ({ index: { 'node--page': { href: `${prefix}/jsonapi/node/page` } }, lifetime })

const cache = (fetchIndex = vi.fn(async (prefix: string) => fetched(prefix))) =>
  ({ fetchIndex, cache: new JsonApiIndexCache({ key: 'site', fetchIndex }) })

describe('JsonApiIndexCache', () => {
  it('fetches once per prefix and holds the result', async () => {
    const { cache: index, fetchIndex } = cache()
    expect(await index.get()).toEqual(fetched('').index)
    expect(await index.get(null)).toEqual(fetched('').index)
    expect(await index.get('')).toEqual(fetched('').index)
    expect((await index.get('/es'))['node--page']!.href).toBe('/es/jsonapi/node/page')
    expect(fetchIndex.mock.calls.map(([prefix]) => prefix)).toEqual(['', '/es'])
  })

  it('shares one fetch between concurrent callers', async () => {
    const { cache: index, fetchIndex } = cache()
    await Promise.all([index.get(), index.get(), index.get()])
    expect(fetchIndex).toHaveBeenCalledTimes(1)
  })

  it('fetches the index for a prefix that every object has a member named after', async () => {
    const { cache: index, fetchIndex } = cache()
    // A site can map a language to any prefix. One such as `constructor` is no index until it is fetched.
    for (const prefix of ['constructor', 'toString', '__proto__']) {
      expect(await index.get(prefix)).toEqual(fetched(prefix).index)
    }
    expect(fetchIndex.mock.calls.map(([prefix]) => prefix)).toEqual(['constructor', 'toString', '__proto__'])
  })

  it('retries after a failed fetch instead of keeping the failure', async () => {
    const fetchIndex = vi.fn<(prefix: string) => Promise<FetchedIndex>>().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(fetched(''))
    const { cache: index } = cache(fetchIndex)
    await expect(index.get()).rejects.toThrow('down')
    expect(await index.get()).toEqual(fetched('').index)
    expect(index.requests).toEqual({})
  })

  it('hands an index fetched before clear() to its callers, and keeps it nowhere', async () => {
    let resolve!: (value: FetchedIndex) => void
    const fetchIndex = vi.fn<(prefix: string) => Promise<FetchedIndex>>().mockImplementationOnce(() => new Promise((r) => { resolve = r })).mockResolvedValue(fetched(''))
    const { cache: index } = cache(fetchIndex)

    const pending = index.get()
    index.clear()
    resolve(fetched('', 300))
    expect(await pending).toEqual(fetched('').index)
    expect(index.indexes).toEqual({})
    expect(index.generation).toBe(1)

    await index.get()
    expect(fetchIndex).toHaveBeenCalledTimes(2)
  })

  describe('with the server cache', () => {
    const PUBLIC = { 'cache-control': 'public, max-age=300' }
    /** A Drupal that answers the index, and counts the requests that reached it. */
    const drupal = () => {
      const sent: string[] = []
      const fetch: DruxtFetch = async (input) => {
        sent.push(new URL(String(input)).pathname)
        return json(drupalIndex(), 200, PUBLIC)
      }
      return { fetch, sent }
    }

    it('keeps the index\'s responses for the next client, without cache.content, and builds the index once', async () => {
      clearHttpCache()
      const { fetch, sent } = drupal()
      const first = await new DruxtClient(BASE_URL, { fetch, cache: {} }).getIndex()
      const asked = sent.length
      expect(asked).toBeGreaterThan(0)
      // The first client's responses were kept as it read them. The second and third read them from the cache.
      const second = await new DruxtClient(BASE_URL, { fetch, cache: {} }).getIndex()
      const third = await new DruxtClient(BASE_URL, { fetch, cache: {} }).getIndex()
      expect(sent).toHaveLength(asked)
      expect(second).toEqual(first)
      // Built once for the same cached responses, so the two share one index.
      expect(third).toBe(second)
    })

    it('keeps nothing when the cache option is not set', async () => {
      clearHttpCache()
      const { fetch, sent } = drupal()
      await new DruxtClient(BASE_URL, { fetch }).getIndex()
      const asked = sent.length
      await new DruxtClient(BASE_URL, { fetch }).getIndex()
      expect(sent).toHaveLength(asked * 2)
    })

    it('builds an index for each client\'s own prefixes, though both read the same kept responses', async () => {
      // Drupal answers with links under /es. A client that knows `es` as a language's prefix takes it off a link.
      const fetch: DruxtFetch = async () => json({ links: { 'node--page': { href: `${BASE_URL}/es/jsonapi/node/page` } } }, 200, PUBLIC)
      const mapped = { prefixes: { en: '', es: 'es' } }
      const href = async (options: object) => (await new DruxtClient(BASE_URL, { fetch, cache: {}, ...options }).getIndex('node--page'))?.href
      clearHttpCache()
      const withMap = await href(mapped)
      clearHttpCache()
      const without = await href({})
      expect(withMap).not.toBe(without)
      // Together, in either order, each gets what it gets alone.
      for (const order of [[mapped, {}], [{}, mapped]]) {
        clearHttpCache()
        const hrefs: Array<string | undefined> = []
        for (const options of order) hrefs.push(await href(options))
        expect(hrefs).toEqual(order.map((options) => (options === mapped ? withMap : without)))
      }
    })

    it('keeps an index under the headers it was read with, whatever the client\'s headers become meanwhile', async () => {
      clearHttpCache()
      let answer = () => {}
      const sent: string[] = []
      const fetch: DruxtFetch = (input) => {
        sent.push(new URL(String(input)).pathname)
        return new Promise<Response>((resolve) => { answer = () => resolve(json(drupalIndex(), 200, PUBLIC)) })
      }
      const client = new DruxtClient(BASE_URL, { fetch, cache: {}, headers: { 'Accept-Language': 'en' } })
      const first = client.getIndex()
      // The request has reached the transport. The index is asked for before the cache's libraries have loaded, so the
      // client's own record of the fetch is there too early to wait on.
      await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0))
      client.addHeaders({ 'Accept-Language': 'es' })
      // A caller who joins the fetch now shares its answer, sent with the headers the client had before.
      const joined = client.getIndex()
      answer()
      await Promise.all([first, joined])
      const asked = sent.length

      // Spanish was never read, so a Spanish client asks Drupal. An English one reads what was kept.
      const quick = drupal()
      await new DruxtClient(BASE_URL, { fetch: quick.fetch, cache: {}, headers: { 'Accept-Language': 'en' } }).getIndex()
      expect(quick.sent).toHaveLength(0)
      await new DruxtClient(BASE_URL, { fetch: quick.fetch, cache: {}, headers: { 'Accept-Language': 'es' } }).getIndex()
      expect(quick.sent.length).toBeGreaterThan(0)
      expect(sent).toHaveLength(asked)
    })

    it('does not keep an index that was in flight when the index area was forgotten', async () => {
      clearHttpCache()
      let answer = () => {}
      let asked = 0
      const fetch: DruxtFetch = () => {
        asked += 1
        return new Promise<Response>((resolve) => { answer = () => resolve(json(drupalIndex(), 200, PUBLIC)) })
      }
      const client = new DruxtClient(BASE_URL, { fetch, cache: {} })
      const first = client.getIndex()
      // Until the request has reached the transport, there is no answer to give it.
      await vi.waitFor(() => expect(asked).toBeGreaterThan(0))
      // A module that adds resource types is enabled, and the site forgets its index, while the fetch is answered.
      forgetHttpCache('index', () => true)
      answer()
      await first

      const next = drupal()
      await new DruxtClient(BASE_URL, { fetch: next.fetch, cache: {} }).getIndex()
      expect(next.sent.length).toBeGreaterThan(0)
    })
  })
})
