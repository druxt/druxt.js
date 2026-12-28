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

  describe('on a redirect', () => {
    const AWAY = 'https://elsewhere.test/data.json'
    type Asked = [method: string, url: string, visitor: string | undefined]

    /** A fetch that follows a redirect itself with the headers it was given, unless it is told not to. */
    const redirecting = (asked: Asked[], to: string, status = 302): DruxtFetch => async (input, init = {}) => {
      let url = String(input)
      let method = init.method!
      const headers = new Headers(init.headers)
      for (let hop = 0; hop < 3; hop++) {
        asked.push([/^(?:delete|get|head|options|post|put)$/i.test(method) ? method.toUpperCase() : method, url, headers.get('x-visitor-id') ?? undefined])
        if (!url.endsWith('/moved')) return json({ data: [] })
        if (init.redirect === 'manual') return new Response(null, { status, headers: { location: to } })
        if (status === 303) method = 'GET'
        url = to
      }
      throw new Error('Too many redirects.')
    }

    const forwarding = (fetch: DruxtFetch, base = BASE_URL) => {
      const client = new DruxtClient(base, { fetch })
      client.forwardHeaders({ 'X-Visitor-Id': 'visitor-1' })
      return client
    }
    const stream = () => new Blob(['x']).stream() as never

    it('leaves the header off another origin with redirect: follow, as with no redirect option', async () => {
      const asked: Asked[] = []
      await forwarding(redirecting(asked, AWAY)).request('/moved', { redirect: 'follow' })
      expect(asked).toEqual([['GET', `${BASE_URL}/moved`, 'visitor-1'], ['GET', AWAY, undefined]])
    })

    it('hands a redirect back with redirect: manual', async () => {
      const asked: Asked[] = []
      const response = await forwarding(redirecting(asked, AWAY)).request('/moved', { redirect: 'manual', validateStatus: () => true })
      expect(response.status).toBe(302)
      expect(asked).toHaveLength(1)
    })

    it('follows a 303 to a stream as a GET with no body, and leaves the header off another origin', async () => {
      const asked: Asked[] = []
      const inits: RequestInit[] = []
      const fetch = redirecting(asked, AWAY, 303)
      await forwarding((input, init = {}) => {
        inits.push(init)
        return fetch(input, init)
      }).request('/moved', { method: 'POST', body: stream() })
      expect(asked).toEqual([['POST', `${BASE_URL}/moved`, 'visitor-1'], ['GET', AWAY, undefined]])
      expect(inits[0]).toHaveProperty('duplex', 'half')
      expect(inits[1]).not.toHaveProperty('duplex')
      expect(inits[1]!.body).toBeUndefined()
    })

    // Fetch takes these headers off with the body they describe.
    it.each([
      [303, 'stream', stream],
      [302, 'document', () => ({ data: { type: 'node--page' } })],
    ])('takes the headers that describe the body off a %i that turns a %s into a GET', async (status, _kind, body) => {
      const inits: RequestInit[] = []
      const fetch = redirecting([], `${BASE_URL}/here`, status)
      await forwarding((input, init = {}) => {
        inits.push(init)
        return fetch(input, init)
      }).request('/moved', { method: 'POST', body: body() as never, headers: { 'content-type': 'text/plain', 'Content-Encoding': 'gzip', 'Content-Language': 'es', 'Content-Location': '/x', 'content-length': '1', 'X-Kept': 'yes' } })
      const names = inits.map((init) => [...new Headers(init.headers).keys()].filter((name) => name.startsWith('content-') || name === 'x-kept'))
      expect(names).toEqual([['content-encoding', 'content-language', 'content-length', 'content-location', 'content-type', 'x-kept'], ['x-kept']])
    })

    it('keeps the headers that describe the body on a redirect that sends it again', async () => {
      const inits: RequestInit[] = []
      const fetch = redirecting([], `${BASE_URL}/here`, 307)
      await forwarding((input, init = {}) => {
        inits.push(init)
        return fetch(input, init)
      }).request('/moved', { method: 'POST', body: 'x', headers: { 'Content-Type': 'text/plain', 'Content-Language': 'es' } })
      expect(inits[1]).toMatchObject({ method: 'POST', body: 'x' })
      expect(inits.map((init) => new Headers(init.headers).get('content-language'))).toEqual(['es', 'es'])
    })

    // The first send read the stream, so there is nothing to send again. Fetch refuses the same redirects.
    it.each([301, 302, 307, 308])('rejects a %i to a stream, as fetch does', async (status) => {
      const asked: Asked[] = []
      await expect(forwarding(redirecting(asked, `${BASE_URL}/here`, status)).request('/moved', { method: 'POST', body: stream() })).rejects.toThrow(TypeError)
      expect(asked).toHaveLength(1)
    })

    // A browser's fetch tells that a request was redirected, and not where to.
    const hiding = (sent: RequestInit[]): DruxtFetch => async (_input, init = {}) => {
      sent.push(init)
      if (init.redirect !== 'manual') return json({ data: [] })
      return Object.defineProperties(new Response(null), { type: { value: 'opaqueredirect' }, status: { value: 0 } })
    }

    it.each(['POST', 'PATCH', 'DELETE', 'post'])('sends a %s once where fetch hides the redirect, and rejects, as Drupal may have made the write', async (method) => {
      const sent: RequestInit[] = []
      await expect(forwarding(hiding(sent)).request('/moved', { method: method as 'POST' })).rejects.toThrow(/redirect.*may have been made/)
      expect(sent).toHaveLength(1)
    })

    it.each(['GET', 'HEAD', 'get'])('sends a %s again without the header where fetch hides the redirect', async (method) => {
      const sent: RequestInit[] = []
      await forwarding(hiding(sent)).request('/moved', { method: method as 'GET' })
      expect(sent.map((init) => [init.redirect, new Headers(init.headers).get('x-visitor-id')])).toEqual([['manual', 'visitor-1'], ['follow', null]])
    })

    // Fetch reads these methods in any case, and PATCH as it is written.
    it.each([
      ['post', 302, 'GET'],
      ['head', 303, 'HEAD'],
      ['put', 302, 'PUT'],
      ['patch', 303, 'GET'],
    ])('follows a %s through a %i as a %s', async (method, status, followed) => {
      const asked: Asked[] = []
      await forwarding(redirecting(asked, `${BASE_URL}/here`, status)).request('/moved', { method: method as 'POST' })
      expect(asked.map(([sent]) => sent)).toEqual([method === 'patch' ? 'patch' : method.toUpperCase(), followed])
    })

    // A client whose base URL is a path, with a fetch of the site's own that knows the host.
    it.each([
      ['/api/here', '/api/here', 'visitor-1'],
      ['here?page=2', '/api/here?page=2', 'visitor-1'],
      ['https://drupal.test/api/here', 'https://drupal.test/api/here', undefined],
    ])('follows a redirect to %s from a base URL that is a path', async (to, next, visitor) => {
      const asked: Asked[] = []
      await forwarding(redirecting(asked, to), '/api').request('/moved')
      expect(asked).toEqual([['GET', '/api/moved', 'visitor-1'], ['GET', next, visitor]])
    })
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

  // A media type's name is read without case, and a parameter's value can be told apart by it, such as a profile's URL.
  it('keeps two Accept values that differ in the case of a parameter apart', async () => {
    const accept = (profile: string) => `application/vnd.api+json; profile="https://example.com/${profile}"`
    await rendering({ accept: accept('Docs') }).get(page)
    await rendering({ accept: accept('docs') }).get(page)
    await rendering({ accept: accept('Docs') }).get(page)
    expect(reads().map((request) => request.headers.accept)).toEqual([accept('Docs'), accept('docs')])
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
