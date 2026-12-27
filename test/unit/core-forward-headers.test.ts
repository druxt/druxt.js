import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createApp, defineEventHandler, setResponseHeader, toNodeListener } from 'h3'
import type { H3Event } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DruxtClient, clearHttpCache } from '../../packages/client/src'
import type { DruxtFetch } from '../../packages/client/src'
import { DruxtRouter } from '../../packages/router/src/runtime/router'
import { FORWARDED_LENGTH, forwardHeaderNames, forwardRequestHeaders, privateCacheControl, rendersForVisitor, runtimeForwardHeaderNames, visitorHeaders, withVary } from '../../packages/core/src/runtime/utils/forward-headers'
import { BASE_URL, json } from './fake-drupal'

// A server render sends Drupal some of its visitor's request headers, `Accept-Language` by default.

describe('forwardHeaderNames()', () => {
  // Forwarding is off until the site lists the headers to send.
  it('forwards nothing when the site sets nothing', () => {
    expect(forwardHeaderNames(undefined)).toEqual([])
  })

  it('forwards nothing for false or an empty list', () => {
    expect(forwardHeaderNames(false)).toEqual([])
    expect(forwardHeaderNames([])).toEqual([])
  })

  it('takes the site\'s list in place of the default, in lower case, each name once', () => {
    expect(forwardHeaderNames(['X-Site-Region', 'Accept-Language', 'accept-language'])).toEqual(['x-site-region', 'accept-language'])
    expect(forwardHeaderNames(['X-Site-Region'])).toEqual(['x-site-region'])
  })

  const signIn = /Druxt's own sign-in, druxt\.auth/
  it.each([
    ['Cookie', signIn],
    ['Authorization', signIn],
    ['Proxy-Authorization', signIn],
    ['X-CSRF-Token', signIn],
    ['Host', /druxt\.siteUrl/],
    ['Content-Length', /sets it for each request/],
    ['Content-Type', /sets it for each request/],
    ['Connection', /one connection/],
    ['Keep-Alive', /one connection/],
    ['Transfer-Encoding', /one connection/],
    ['TE', /one connection/],
    ['Trailer', /one connection/],
    ['Upgrade', /one connection/],
  ])('stops the build when the list names %s, and says what to use instead', (name, instead) => {
    let message = ''
    try {
      forwardHeaderNames(['accept-language', name])
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).toContain('DRUXT_E01010')
    expect(message).toContain(`\`${name}\``)
    expect(message).toContain('is not forwarded')
    expect(message).toMatch(instead)
  })

  it('stops the build for a list that is not one of header names', () => {
    expect(() => forwardHeaderNames('accept-language')).toThrow(/druxt\.forwardHeaders/)
    expect(() => forwardHeaderNames(['accept language'])).toThrow(/druxt\.forwardHeaders/)
    expect(() => forwardHeaderNames([3])).toThrow(/druxt\.forwardHeaders/)
  })
})

// NUXT_DRUXT_FORWARD_HEADERS sets the list at runtime. Nuxt hands an environment value on as a string, unless it
// reads as JSON.
describe('runtimeForwardHeaderNames(), the list as the runtime config holds it', () => {
  it('reads a comma-separated string as a list, in lower case, each name once', () => {
    const warn = vi.fn()
    expect(runtimeForwardHeaderNames('Accept-Language, x-site-region,accept-language', warn)).toEqual(['accept-language', 'x-site-region'])
    expect(runtimeForwardHeaderNames('accept-language', warn)).toEqual(['accept-language'])
    expect(runtimeForwardHeaderNames(['Accept-Language'], warn)).toEqual(['accept-language'])
    expect(warn).not.toHaveBeenCalled()
  })

  it('forwards none for false, an empty string, an empty list or no value', () => {
    const warn = vi.fn()
    for (const value of [false, '', ' , ', [], undefined]) expect(runtimeForwardHeaderNames(value, warn)).toEqual([])
    expect(warn).not.toHaveBeenCalled()
  })

  it('forwards none, and warns, for any other value', () => {
    for (const value of [true, 3, { name: 'accept-language' }, 'accept language', [3]]) {
      const warn = vi.fn()
      expect(runtimeForwardHeaderNames(value, warn)).toEqual([])
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0]![0]).toContain('NUXT_DRUXT_FORWARD_HEADERS')
    }
  })

  it('keeps refusing a header that is never forwarded, and warns', () => {
    const warn = vi.fn()
    expect(runtimeForwardHeaderNames('accept-language,cookie', warn)).toEqual(['accept-language'])
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toContain('`cookie`')
  })
})

describe('visitorHeaders()', () => {
  it('takes each listed header the visitor sent, trimmed, and no other', () => {
    const sent = { 'accept-language': '  es-ES,es;q=0.9 ', 'cookie': 'SESS1=x', 'x-other': 'y' }
    expect(visitorHeaders(sent, ['accept-language'])).toEqual({ 'accept-language': 'es-ES,es;q=0.9' })
  })

  it('sends no header the visitor did not send, or sent empty', () => {
    expect(visitorHeaders({ 'x-other': 'y' }, ['accept-language', 'x-site-region'])).toEqual({})
    expect(visitorHeaders({ 'accept-language': '  ' }, ['accept-language'])).toEqual({})
  })

  it(`forwards a value of ${FORWARDED_LENGTH} characters, and not a longer one`, () => {
    expect(visitorHeaders({ 'accept-language': 'a'.repeat(FORWARDED_LENGTH) }, ['accept-language'])).toEqual({ 'accept-language': 'a'.repeat(FORWARDED_LENGTH) })
    expect(visitorHeaders({ 'accept-language': 'a'.repeat(FORWARDED_LENGTH + 1) }, ['accept-language'])).toEqual({})
  })

  // The list in the runtime config can be changed after the build. A name the build refuses is still not forwarded.
  it('never forwards a credential, whatever the list says', () => {
    expect(visitorHeaders({ cookie: 'SESS1=x', authorization: 'Bearer x' }, ['cookie', 'authorization'])).toEqual({})
  })
})

describe('withVary()', () => {
  it('adds each name to the response\'s Vary, after what is there', () => {
    expect(withVary(undefined, ['accept-language'])).toBe('accept-language')
    expect(withVary('Origin', ['accept-language'])).toBe('Origin, accept-language')
    expect(withVary(['Origin', 'X-Site'], ['accept-language', 'x-site-region'])).toBe('Origin, X-Site, accept-language, x-site-region')
  })

  it('names a header once, in any case', () => {
    expect(withVary('Accept-Language', ['accept-language'])).toBe('Accept-Language')
    expect(withVary('*', ['accept-language'])).toBe('*')
  })
})

/** A request that reached the fake Drupal. */
interface Sent { url: string, headers: Record<string, string> }
let sent: Sent[] = []

/** A Drupal that answers in the language the request asks for, and lets a shared cache keep the answer. */
const drupal: DruxtFetch = async (input, init = {}) => {
  const headers = Object.fromEntries(Object.entries(init.headers as Record<string, string>).map(([name, value]) => [name.toLowerCase(), value]))
  sent.push({ url: String(input), headers })
  const language = headers['accept-language']?.slice(0, 2) || 'en'
  const path = new URL(String(input)).pathname
  if (path === '/router/translate-path') {
    return json({ resolved: `${BASE_URL}/${language}/about`, isHomePath: false, entity: { canonical: `${BASE_URL}/${language}/about`, type: 'node', bundle: 'page', id: '1', uuid: 'u1', langcode: language }, label: `About ${language}`, jsonapi: { individual: `${BASE_URL}/jsonapi/node/page/u1`, resourceName: 'node--page' } }, 200, { 'cache-control': 'public, max-age=300' })
  }
  return json({ data: { id: 'u1', type: 'node--page', attributes: { langcode: language } } }, 200, { 'cache-control': 'public, max-age=300' })
}

/**
 * Serves one server render's work for each request: the app's client, given the request's headers as the app plugin
 * gives them, and the router's lookup through it.
 */
const site = async (names: string[], vary?: string) => {
  const app = createApp()
  app.use(defineEventHandler(async (event: H3Event) => {
    if (vary) setResponseHeader(event, 'vary', vary)
    const client = new DruxtClient(BASE_URL, { fetch: drupal, cache: { content: true } })
    forwardRequestHeaders(event, client, names)
    const route = await new DruxtRouter(BASE_URL, { druxtClient: client }).getRoute('/about')
    return { label: route.label }
  }))
  const server = createServer(toNodeListener(app))
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { origin, close: () => new Promise<void>((done) => server.close(() => done())) }
}

describe('rendersForVisitor()', () => {
  // A render is one visitor's when the browser sends the cookies of a session Druxt keeps, or Drupal's session cookie.
  it('reads a token cookie of Druxt\'s, or Drupal\'s session cookie, as a visitor\'s', () => {
    expect(rendersForVisitor('theme=dark; druxt.auth.access_token=a')).toBe(true)
    expect(rendersForVisitor('druxt.auth.session=1700000000000')).toBe(true)
    expect(rendersForVisitor('SSESS0a1b=x')).toBe(true)
    expect(rendersForVisitor('site_session=x', 'site_session')).toBe(true)
  })

  it('reads a page with neither as anyone\'s', () => {
    expect(rendersForVisitor(undefined)).toBe(false)
    expect(rendersForVisitor('')).toBe(false)
    expect(rendersForVisitor('theme=dark; druxt_auth=1; my-druxt.auth.access_token=a')).toBe(false)
    expect(rendersForVisitor('SESSION=x')).toBe(false)
  })
})

describe('privateCacheControl()', () => {
  it('says private and no-store for a response that set no Cache-Control', () => {
    expect(privateCacheControl(undefined)).toBe('private, no-store')
    expect(privateCacheControl('')).toBe('private, no-store')
  })

  // A value the site or Nitro set keeps every directive that asks a cache for less.
  it('keeps a stricter directive, and adds private and no-store to it', () => {
    expect(privateCacheControl('no-cache')).toBe('private, no-store, no-cache')
    expect(privateCacheControl('no-store, must-revalidate')).toBe('private, no-store, must-revalidate')
    expect(privateCacheControl('private, no-store')).toBe('private, no-store')
  })

  it('drops each directive that lets a shared cache keep the page', () => {
    expect(privateCacheControl('public, max-age=60, s-maxage=600, stale-while-revalidate=30, stale-if-error=60, immutable, no-transform'))
      .toBe('private, no-store, no-transform')
    expect(privateCacheControl(['Public', 'Max-Age=60'])).toBe('private, no-store')
  })
})

describe('forwardRequestHeaders(), on a server render', () => {
  let served: Awaited<ReturnType<typeof site>> | undefined
  beforeEach(() => {
    clearHttpCache()
    sent = []
  })
  afterEach(async () => {
    await served?.close()
    served = undefined
  })
  const lookups = () => sent.filter((request) => request.url.includes('/router/translate-path'))

  it('sends the visitor\'s Accept-Language with the router\'s lookup, and no other header of the visitor\'s', async () => {
    served = await site(['accept-language'])
    const response = await fetch(`${served.origin}/about`, { headers: { 'accept-language': 'es-ES,es;q=0.9', 'cookie': 'theme=dark', 'x-visitor': 'one' } })
    expect(await response.json()).toEqual({ label: 'About es' })
    const [lookup] = lookups()
    expect(lookup!.headers['accept-language']).toBe('es-ES,es;q=0.9')
    expect(lookup!.headers).not.toHaveProperty('cookie')
    expect(lookup!.headers).not.toHaveProperty('x-visitor')
  })

  // Drupal would read its session cookie as a sign-in, so a server's anonymous read would not be anonymous.
  it('sends Drupal no cookie of a visitor with a Drupal session, even when the list names it', async () => {
    served = await site(['accept-language', 'cookie'])
    await fetch(`${served.origin}/about`, { headers: { 'accept-language': 'es', 'cookie': 'SESSabc=session-one; druxt.auth.access_token=access-one' } })
    expect(sent.length).toBeGreaterThan(0)
    for (const { headers } of sent) {
      expect(headers).not.toHaveProperty('cookie')
      expect(headers).not.toHaveProperty('authorization')
    }
  })

  it('answers each visitor with the lookup Drupal made for their own language, and shares one read for the same', async () => {
    served = await site(['accept-language'])
    const label = async (language: string) => (await (await fetch(`${served!.origin}/about`, { headers: { 'accept-language': language } })).json() as { label: string }).label
    expect(await label('es')).toBe('About es')
    expect(await label('fr')).toBe('About fr')
    expect(await label('es')).toBe('About es')
    expect(await label('ES')).toBe('About es')
    expect(await label('fr')).toBe('About fr')
    expect(lookups()).toHaveLength(2)
  })

  it('says with Vary that the page depends on each forwarded header, after the Vary already set', async () => {
    served = await site(['accept-language', 'x-site-region'], 'Origin')
    const response = await fetch(`${served.origin}/about`, { headers: { 'accept-language': 'es' } })
    expect(response.headers.get('vary')).toBe('Origin, accept-language, x-site-region')
  })

  it('forwards nothing and adds no Vary when forwarding is off', async () => {
    served = await site([])
    const response = await fetch(`${served.origin}/about`, { headers: { 'accept-language': 'es' } })
    expect(await response.json()).toEqual({ label: 'About en' })
    expect(response.headers.get('vary')).toBeNull()
    expect(lookups()[0]!.headers).not.toHaveProperty('accept-language')
  })

  // With no `druxt.forwardHeaders`, the cache keeps one answer for every visitor, as with forwarding off.
  it('forwards nothing, adds no Vary and keeps one cached answer when the site sets nothing', async () => {
    served = await site(forwardHeaderNames(undefined))
    const response = await fetch(`${served.origin}/about`, { headers: { 'accept-language': 'es' } })
    expect(await response.json()).toEqual({ label: 'About en' })
    expect(response.headers.get('vary')).toBeNull()
    expect(await (await fetch(`${served.origin}/about`, { headers: { 'accept-language': 'fr' } })).json()).toEqual({ label: 'About en' })
    expect(lookups()).toHaveLength(1)
    expect(lookups()[0]!.headers).not.toHaveProperty('accept-language')
  })

  // Nitro sends this header with the requests it prerenders, and any visitor can send it too. The build says whether a
  // page is prerendered, and the plugin forwards nothing then.
  it('forwards a visitor\'s header, and says so with Vary, when they send X-Nitro-Prerender', async () => {
    served = await site(['accept-language'])
    const response = await fetch(`${served.origin}/about`, { headers: { 'accept-language': 'es', 'x-nitro-prerender': '/about' } })
    expect(await response.json()).toEqual({ label: 'About es' })
    expect(response.headers.get('vary')).toBe('accept-language')
  })
})
