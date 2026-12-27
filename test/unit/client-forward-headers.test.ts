import { beforeEach, describe, expect, it } from 'vitest'
import { DruxtClient, clearHttpCache, forgetHttpCache } from '../../packages/client/src'
import type { DruxtFetch } from '../../packages/client/src'
import { BASE_URL, json } from './fake-drupal'

// A server render sends some of its visitor's request headers on to Drupal, such as `Accept-Language`. The client
// sends them with each request, and the server cache tells answers apart by them.

const PUBLIC = { 'cache-control': 'public, max-age=300' }
const page = '/jsonapi/node/page/4eb8bcc1-3b2e-4663-89cd-b8ca6d4d0cc9'

/** A request that reached the fake Drupal. */
interface Sent { url: string, headers: Record<string, string> }
let sent: Sent[] = []
const reads = (path = page) => sent.filter((request) => new URL(request.url).pathname === path)

/** A Drupal that answers every URL in the language the request asks for, and lets a shared cache keep the answer. */
const drupal: DruxtFetch = async (input, init = {}) => {
  const headers = Object.fromEntries(Object.entries(init.headers as Record<string, string>).map(([name, value]) => [name.toLowerCase(), value]))
  sent.push({ url: String(input), headers })
  const url = new URL(String(input))
  const data = url.pathname.endsWith('/jsonapi')
    ? { links: { 'node--page': { href: `${BASE_URL}/jsonapi/node/page` } } }
    : { data: { id: 'p1', type: 'node--page', attributes: { language: headers['accept-language'] ?? 'none', sent: sent.length } } }
  return json(data, 200, PUBLIC)
}

/** A client for one server render, with the headers of its visitor that the render forwards. */
const rendering = (forwarded?: Record<string, string>, cache: Record<string, unknown> | false = { content: true }) => {
  const client = new DruxtClient(BASE_URL, { fetch: drupal, cache: cache as never })
  if (forwarded) client.forwardHeaders(forwarded)
  return client
}
const languageOf = async (client: DruxtClient) => (await client.get<{ data: { attributes: { language: string } } }>(page)).data.data.attributes.language

describe('DruxtClient.forwardHeaders()', () => {
  beforeEach(() => {
    clearHttpCache()
    sent = []
  })

  it('sends each header with every request to Drupal, as it was given', async () => {
    const client = rendering({ 'Accept-Language': 'es-ES,es;q=0.9' }, false)
    await client.get(page)
    await client.getIndex()
    expect(sent.length).toBeGreaterThan(1)
    expect(sent.map((request) => request.headers['accept-language'])).toEqual(sent.map(() => 'es-ES,es;q=0.9'))
  })

  it('sends none of them to another origin', async () => {
    const client = rendering({ 'Accept-Language': 'es' }, false)
    await client.get('https://elsewhere.test/data.json')
    expect(sent.at(-1)!.url).toBe('https://elsewhere.test/data.json')
    expect(sent.at(-1)!.headers).not.toHaveProperty('accept-language')
  })

  // Fetch follows a redirect itself, and keeps a header such as `X-Visitor-Id` on one to another origin.
  it('sends a forwarded header on a redirect within Drupal\'s origin, and never on one to another origin', async () => {
    const asked: Sent[] = []
    const following: DruxtFetch = async (input, init = {}) => {
      let url = String(input)
      for (let hop = 0; hop < 5; hop++) {
        const headers = Object.fromEntries(Object.entries(init.headers as Record<string, string>).map(([name, value]) => [name.toLowerCase(), value]))
        asked.push({ url, headers })
        const path = new URL(url).pathname
        const location = path === '/jsonapi/moved' ? `${BASE_URL}/jsonapi/here` : path === '/jsonapi/away' ? 'https://elsewhere.test/data.json' : undefined
        if (!location) return json({ data: [] }, 200)
        // Fetch with `redirect: 'manual'` hands the redirect back. Otherwise it follows it with the same headers.
        if (init.redirect === 'manual') return new Response(null, { status: 302, headers: { location } })
        url = location
      }
      throw new Error('Too many redirects.')
    }
    const client = new DruxtClient(BASE_URL, { fetch: following })
    client.forwardHeaders({ 'X-Visitor-Id': 'visitor-1' })
    await client.get('/jsonapi/moved')
    await client.get('/jsonapi/away')
    expect(asked.map((request) => [request.url, request.headers['x-visitor-id']])).toEqual([
      [`${BASE_URL}/jsonapi/moved`, 'visitor-1'],
      [`${BASE_URL}/jsonapi/here`, 'visitor-1'],
      [`${BASE_URL}/jsonapi/away`, 'visitor-1'],
      ['https://elsewhere.test/data.json', undefined],
    ])
  })

  it('gives each value its own answer in the server cache, and shares one read between clients with the same value', async () => {
    expect(await languageOf(rendering({ 'accept-language': 'es' }))).toBe('es')
    expect(await languageOf(rendering({ 'accept-language': 'en' }))).toBe('en')
    expect(reads()).toHaveLength(2)
    // The next render for each language is answered with its own language's document, and Drupal is not asked.
    expect(await languageOf(rendering({ 'accept-language': 'es' }))).toBe('es')
    expect(await languageOf(rendering({ 'accept-language': 'en' }))).toBe('en')
    expect(reads()).toHaveLength(2)
  })

  // The key is the header's name and its value in lower case, with each run of white space as one space.
  it('takes two values that differ only in case or white space as one', async () => {
    expect(await languageOf(rendering({ 'accept-language': 'en-US,en;q=0.9' }))).toBe('en-US,en;q=0.9')
    expect(await languageOf(rendering({ 'Accept-Language': 'en-us,en;q=0.9' }))).toBe('en-US,en;q=0.9')
    expect(await languageOf(rendering({ 'accept-language': 'en-US, en;q=0.9' }))).toBe('en-US, en;q=0.9')
    expect(await languageOf(rendering({ 'accept-language': 'EN-US,   en;q=0.9' }))).toBe('en-US, en;q=0.9')
    expect(reads()).toHaveLength(2)
  })

  // Only a header whose value HTTP reads without case, such as Accept-Language, is folded. Another is a value of the
  // site's own, which Drupal may read in its case.
  it('keeps two values of another header that differ in case apart', async () => {
    await rendering({ 'x-site': 'Docs' }).get(page)
    await rendering({ 'x-site': 'docs' }).get(page)
    await rendering({ 'x-site': 'Docs' }).get(page)
    expect(reads().map((request) => request.headers['x-site'])).toEqual(['Docs', 'docs'])
  })

  it('keeps a render that forwards a header and one that forwards none apart, both ways', async () => {
    expect(await languageOf(rendering())).toBe('none')
    expect(await languageOf(rendering({ 'accept-language': 'es' }))).toBe('es')
    expect(await languageOf(rendering())).toBe('none')
    expect(await languageOf(rendering({ 'accept-language': 'es' }))).toBe('es')
    expect(reads()).toHaveLength(2)
  })

  // The cache leaves a request's own Cache-Control out of what it tells answers apart by. One that a render forwards
  // counts, and is read as the request's own.
  it('asks Drupal for each read with a forwarded no-cache, and answers a render without one from the cache', async () => {
    await rendering({ 'cache-control': 'no-cache' }).get(page)
    await rendering({ 'cache-control': 'no-cache' }).get(page)
    expect(reads()).toHaveLength(2)
    await rendering().get(page)
    await rendering().get(page)
    expect(reads()).toHaveLength(3)
  })

  it('drops the answers for every forwarded value when a URL is removed, or the cache is cleared', async () => {
    await languageOf(rendering({ 'accept-language': 'es' }))
    await languageOf(rendering({ 'accept-language': 'en' }))
    expect(forgetHttpCache('content', (url) => url.endsWith(page))).toBe(1)
    await languageOf(rendering({ 'accept-language': 'es' }))
    await languageOf(rendering({ 'accept-language': 'en' }))
    expect(reads()).toHaveLength(4)
    clearHttpCache()
    await languageOf(rendering({ 'accept-language': 'es' }))
    expect(reads()).toHaveLength(5)
  })

  it('leaves the cache as it was for clients that forward nothing', async () => {
    const client = rendering()
    const first = await client.get(page)
    const second = await rendering().get(page)
    expect(reads()).toHaveLength(1)
    expect(second.data).toStrictEqual(first.data)
    // The answer is told apart by the same request headers as before.
    expect(client.cacheEntry(first.data)?.names).toEqual(['x-consumer-id'])
    // A header the client was given as its own is compared as it was written, as before.
    const own = (value: string) => new DruxtClient(BASE_URL, { fetch: drupal, cache: { content: true }, headers: { 'X-Site': value } })
    await own('Docs').get(page)
    await own('docs').get(page)
    expect(reads()).toHaveLength(3)
  })
})
