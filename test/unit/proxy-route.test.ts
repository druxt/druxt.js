// cspell:ignore jsonapix mathml openxmlformats officedocument wordprocessingml (a path that only starts like a proxied one, and MIME types)
import { PassThrough } from 'node:stream'
import { ServerResponse, createServer } from 'node:http'
import type { Server } from 'node:http'
import { connect } from 'node:net'
import type { AddressInfo } from 'node:net'
import { inspect } from 'node:util'
import { createApp, createEvent, createRouter, eventHandler, toNodeListener, toWebHandler } from 'h3'
import type { EventHandler } from 'h3'
import { afterEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({ config: {} as Record<string, unknown> }))

vi.mock('#imports', () => ({ useRuntimeConfig: () => runtime.config }))
// The proxied routes, as the build wrote them: a test that mounts the proxy elsewhere changes the list in place.
const proxied = vi.hoisted(() => ['/jsonapi/**'])
vi.mock('#druxt/proxy-routes', () => ({ default: proxied }))

/** A request to a route served alone, as Nitro serves it. */
const serve = async (route: string, file: string) => {
  const handler = (await import(file)).default as EventHandler
  const app = createApp().use(createRouter().get(route, handler))
  return toWebHandler(app)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

/** Starts a server on a free port, and resolves to the port. */
const listen = async (server: Server): Promise<number> => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return (server.address() as AddressInfo).port
}

/**
 * The proxy for one language prefix, mounted as a build mounts it: the prefix as the site writes it and as a request
 * writes it, each at the spelling h3 looks up, under the app's base URL.
 */
const serveLanguage = async (prefix: string, base = '/') => {
  const { encodePrefix } = await import('@druxt/client')
  const { proxyMounts } = await import('../../packages/core/src/utils/routes')
  const handler = (await import('../../packages/core/src/runtime/server/routes/proxy')).default as EventHandler
  const below = (await import('../../packages/core/src/runtime/server/routes/proxyBelow')).default as EventHandler
  const written = [...new Set([prefix, encodePrefix(prefix)])].map((spelling) => `/${spelling}/jsonapi/**`)
  proxied.splice(0, proxied.length, '/jsonapi/**', ...written)
  const mounts = proxyMounts(proxied.flatMap((route) => [route.slice(0, -3), route]))
  const router = createRouter()
  for (const route of mounts.routes) router.use(route, handler)
  const app = createApp()
  // As Nitro mounts them: each middleware below its path, then the router, all under the app's base URL.
  for (const route of mounts.below) app.use(`${base}${route}`.replace(/\/+/g, '/'), below)
  app.use(base, router.handler)
  return toWebHandler(app)
}

// 0.26.0's proxy compared the path as the request wrote it. A browser percent-encodes a prefix outside ASCII, and a
// prefix can hold a character a URL reserves.
describe('the proxy route, for a language prefix a URL percent-encodes', () => {
  afterEach(() => {
    proxied.splice(0, proxied.length, '/jsonapi/**')
  })

  /** What Drupal was asked for, and the site's answer, for one request. */
  const ask = async (prefix: string, path: string, base = '/') => {
    runtime.config = { app: { baseURL: base }, public: { druxt: { baseUrl: 'http://drupal.test' } }, druxt: {} }
    const asked: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      asked.push(url)
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/vnd.api+json' } })
    }))
    const handle = await serveLanguage(prefix, base)
    const response = await handle(new Request(`http://site.test${base === '/' ? '' : base.replace(/\/$/, '')}${path}`))
    return { asked, status: response.status }
  }

  it.each([
    ['français', '/fran%C3%A7ais/jsonapi/node/page?page[limit]=1'],
    ['fran%C3%A7ais', '/fran%C3%A7ais/jsonapi/node/page'],
    ['français-%C3%A9', '/fran%C3%A7ais-%C3%A9/jsonapi/node/page'],
    ['a%23b', '/a%23b/jsonapi/node/page'],
    ['50%', '/50%25/jsonapi/node/page'],
    ['a%3Fb', '/a%3Fb/jsonapi/node/page?page[limit]=1'],
    [':es', '/:es/jsonapi/node/page'],
  ])('sends a request under the prefix %s on to Drupal, with the path it came with', async (prefix, path) => {
    expect(await ask(prefix, path)).toEqual({ asked: [`http://drupal.test${path}`], status: 200 })
    // The index itself, which has no path below it.
    const index = path.split('/jsonapi')[0] + '/jsonapi'
    expect(await ask(prefix, index)).toEqual({ asked: [`http://drupal.test${index}`], status: 200 })
  })

  it('does the same on a site below a base path', async () => {
    expect(await ask('français', '/fran%C3%A7ais/jsonapi/node/page', '/app/')).toEqual({ asked: ['http://drupal.test/fran%C3%A7ais/jsonapi/node/page'], status: 200 })
    expect(await ask('a%3Fb', '/a%3Fb/jsonapi/node/page', '/app/')).toEqual({ asked: ['http://drupal.test/a%3Fb/jsonapi/node/page'], status: 200 })
  })

  // Below a path h3's router cannot hold, the proxy is a middleware. It answers what the proxy takes, and no more.
  it('leaves a request that only starts like such a prefix to the site', async () => {
    expect(await ask('a%3Fb', '/a%3Fb/jsonapi-more/node/page')).toEqual({ asked: [], status: 404 })
    expect(await ask(':es', '/:es/jsonapix')).toEqual({ asked: [], status: 404 })
  })
})

describe('the proxy route', () => {
  // Node's own fetch refuses the URL, and names it in its error. Nitro logs an error with its cause in development.
  it('names Drupal without its user name and password when the request fails', async () => {
    runtime.config = { app: { baseURL: '/' }, public: { druxt: { baseUrl: 'http://name:secret@host' } }, druxt: {} }
    const errors: unknown[] = []
    const handler = (await import('../../packages/core/src/runtime/server/routes/proxy')).default as EventHandler
    const app = createApp({ onError: (error) => { errors.push(error) } }).use(createRouter().get('/jsonapi/**', handler))
    const response = await toWebHandler(app)(new Request('http://site.test/jsonapi/node'))
    expect(response.status).toBe(502)
    const logged = inspect(errors, { depth: 10 })
    expect(logged).toContain('http://host/jsonapi/node')
    expect(logged).not.toContain('secret')
  })

  it('answers 502, not 500, for a runtime base URL that is not a URL', async () => {
    runtime.config = { public: { druxt: { baseUrl: 'not a url' } }, druxt: {} }
    const handle = await serve('/jsonapi/**', '../../packages/core/src/runtime/server/routes/proxy')
    const response = await handle(new Request('http://site.test/jsonapi/node/page'))
    expect(response.status).toBe(502)
    expect(await response.json()).toMatchObject({ statusCode: 502, statusMessage: 'Bad Gateway' })
  })

  it('refuses a path outside the proxied routes with a 400', async () => {
    runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test' } }, druxt: {} }
    const handle = await serve('/jsonapi/**', '../../packages/core/src/runtime/server/routes/proxy')
    expect((await handle(new Request('http://site.test/jsonapi/..%2fuser/login'))).status).toBe(400)
  })

  // fetch takes a `#` out of a URL before it sends one, so the request's own line is written to the socket here.
  it('asks Drupal for no path outside the proxied routes when the request line has a raw #', async () => {
    const asked: string[] = []
    const drupal = createServer((req, res) => {
      asked.push(req.url!)
      res.end('{}')
    })
    runtime.config = { public: { druxt: { baseUrl: `http://127.0.0.1:${await listen(drupal)}` } }, druxt: {} }
    const handler = (await import('../../packages/core/src/runtime/server/routes/proxy')).default as EventHandler
    const site = createServer(toNodeListener(createApp({ onError: () => {} }).use(createRouter().use('/jsonapi/**', handler))))
    const port = await listen(site)
    const ask = (target: string) => new Promise<string>((resolve) => {
      let answer = ''
      const socket = connect(port, '127.0.0.1', () => socket.write(`GET ${target} HTTP/1.1\r\nHost: site.test\r\nConnection: close\r\n\r\n`))
      socket.on('data', (data) => { answer += data }).on('close', () => resolve(answer.split(' ')[1]!))
    })
    try {
      expect(await ask('/jsonapi/../admin')).toBe('400')
      expect(await ask('/jsonapi/../admin#x/../jsonapi/node/page')).toBe('400')
      expect(asked).toEqual([])
      expect(await ask('/jsonapi/node/page?page[limit]=1')).toBe('200')
      expect(asked).toEqual(['/jsonapi/node/page?page[limit]=1'])
    } finally {
      site.close()
      drupal.close()
    }
  })

  // The browser writes its own Cookie header: one that does not decode is no token, never an error.
  it.each(['%', '%E0%A4%A', '%ED%A0%80'])('proxies a request whose token cookie is %s anonymously', async (value) => {
    runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test', auth: { session: true } } }, druxt: {} }
    const sent: Headers[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(new Headers(init.headers))
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/vnd.api+json' } })
    }))
    const handle = await serve('/jsonapi/**', '../../packages/core/src/runtime/server/routes/proxy')
    const response = await handle(new Request('http://site.test/jsonapi/node/page', { headers: { cookie: `druxt.auth.access_token=${value}` } }))
    expect(response.status).toBe(200)
    expect(sent).toHaveLength(1)
    expect(sent[0]!.has('authorization')).toBe(false)
  })

  // A signed-in browser can hold a Drupal session beside its token. A read meant to be anonymous carries neither.
  it.each([true, false])('sends Drupal a read made with X-Druxt-Auth: none as an anonymous visitor\'s, with the session held by the server: %s', async (session) => {
    runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test', auth: { session } } }, druxt: {} }
    const sent: Headers[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(new Headers(init.headers))
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/vnd.api+json' } })
    }))
    const handle = await serve('/jsonapi/**', '../../packages/core/src/runtime/server/routes/proxy')
    await handle(new Request('http://site.test/jsonapi/view/view', { headers: { 'cookie': 'druxt.auth.access_token=access-last; SESSabc=session-one', 'x-druxt-auth': 'none' } }))
    expect(sent).toHaveLength(1)
    expect(['cookie', 'authorization', 'x-druxt-auth'].filter((name) => sent[0]!.has(name))).toEqual([])
  })

  // The browser forgot its own tokens after a refresh Drupal refused it. The Drupal session's cookie is still there,
  // beside the logout token.
  it('leaves a Drupal session still open once the tokens are gone off a request that asks for no credentials, with the tokens in the browser', async () => {
    runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test', auth: { session: false, exposeToken: true, passwordSession: true } } }, druxt: {} }
    const sent: Headers[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(new Headers(init.headers))
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/vnd.api+json' } })
    }))
    const handle = await serve('/jsonapi/**', '../../packages/core/src/runtime/server/routes/proxy')
    const cookie = 'druxt.auth.logout_token=logout-one; SESSabc=session-one'
    await handle(new Request('http://site.test/jsonapi/view/view', { headers: { cookie, 'x-druxt-auth': 'none' } }))
    await handle(new Request('http://site.test/jsonapi/view/view', { headers: { cookie } }))
    expect(sent.map((headers) => headers.get('cookie'))).toEqual([null, 'SESSabc=session-one'])
  })

  // `auth.passwordSession` leaves Drupal's session cookie beside the sign-in. Drupal takes a write with a token alone. It
  // asks one that brings a session cookie for a CSRF token, whatever else the request has, and answers 403 without it.
  describe.each(['GET', 'PATCH'])('sends Drupal a signed-in %s, with auth.passwordSession', (method) => {
    const ask = async (auth: Record<string, unknown>, headers: Record<string, string>) => {
      runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test', proxy: { api: true }, auth: { passwordSession: true, ...auth } } }, druxt: {} }
      const sent: Headers[] = []
      vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
        sent.push(new Headers(init.headers))
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/vnd.api+json' } })
      }))
      const handler = (await import('../../packages/core/src/runtime/server/routes/proxy')).default as EventHandler
      const handle = toWebHandler(createApp().use(createRouter().use('/jsonapi/**', handler)))
      await handle(new Request('http://site.test/jsonapi/node/page/1', { method, headers, ...(method === 'GET' ? {} : { body: '{}' }) }))
      expect(sent).toHaveLength(1)
      return ['authorization', 'cookie', 'x-csrf-token'].map((name) => sent[0]!.get(name))
    }

    it('with the token alone when the site\'s server holds it', async () => {
      const cookie = 'druxt.auth.access_token=access-one; druxt.auth.logout_token=logout-one; SESSabc=session-one'
      expect(await ask({ session: true }, { cookie })).toEqual(['Bearer access-one', null, null])
    })

    // The browser's own token says who asks, as the server's does. A request that brings Drupal's CSRF token keeps the cookie.
    it('with the browser\'s own token alone with auth.exposeToken, and with the session cookie when a CSRF token is given', async () => {
      const own = { authorization: 'Bearer access-one', cookie: 'druxt.auth.access_token=access-one; druxt.auth.logout_token=logout-one; SESSabc=session-one' }
      expect(await ask({ session: false, exposeToken: true }, own)).toEqual(['Bearer access-one', null, null])
      expect(await ask({ session: false, exposeToken: true }, { ...own, 'x-csrf-token': 'csrf-one' })).toEqual(['Bearer access-one', 'SESSabc=session-one', 'csrf-one'])
    })

    it('with the session cookie beside a token that is not the browser\'s own', async () => {
      const other = { authorization: 'Bearer access-two', cookie: 'druxt.auth.access_token=access-one; SESSabc=session-one' }
      expect(await ask({ session: false, exposeToken: true }, other)).toEqual(['Bearer access-two', 'SESSabc=session-one', null])
      expect(await ask({ session: false, exposeToken: true }, { ...other, cookie: 'SESSabc=session-one' })).toEqual(['Bearer access-two', 'SESSabc=session-one', null])
    })
  })

  // These routes read the Drupal session, so a site can still get the session's CSRF token with the client.
  it.each(['/session/token', '/user/logout?_format=json', '/oauth/authorize?response_type=code'])('sends %s Drupal\'s session cookie beside the browser\'s own token', async (path) => {
    runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test', proxy: { api: true }, auth: { session: false, exposeToken: true, passwordSession: true } } }, druxt: {} }
    const sent: Headers[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(new Headers(init.headers))
      return new Response('csrf-one')
    }))
    proxied.push('/session/token', '/user/logout', '/oauth/authorize')
    try {
      const handle = await serve('/**', '../../packages/core/src/runtime/server/routes/proxy')
      await handle(new Request(`http://site.test${path}`, { headers: { authorization: 'Bearer access-one', cookie: 'druxt.auth.access_token=access-one; SESSabc=session-one' } }))
    } finally {
      proxied.splice(0, proxied.length, '/jsonapi/**')
    }
    expect(sent.map((headers) => headers.get('cookie'))).toEqual(['SESSabc=session-one'])
  })

  // A server render forwards the visitor's `Accept-Language`. The browser's request through the proxy keeps it too, so
  // Drupal answers both in the same language.
  it('sends Drupal the browser\'s Accept-Language as the browser sent it', async () => {
    runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test' } }, druxt: {} }
    const sent: Headers[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(new Headers(init.headers))
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/vnd.api+json' } })
    }))
    const handle = await serve('/jsonapi/**', '../../packages/core/src/runtime/server/routes/proxy')
    await handle(new Request('http://site.test/jsonapi/node/page', { headers: { 'accept-language': 'es-ES,es;q=0.9' } }))
    expect(sent[0]!.get('accept-language')).toBe('es-ES,es;q=0.9')
  })

  it('sends Drupal neither the Connection header nor a header it names', async () => {
    runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test' } }, druxt: {} }
    const sent: Headers[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(new Headers(init.headers))
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/vnd.api+json' } })
    }))
    const handler = (await import('../../packages/core/src/runtime/server/routes/proxy')).default as EventHandler
    // The request as Node hands it over: a web Request refuses a Connection header.
    const headers = { 'host': 'site.test', 'connection': 'keep-alive, X-Private-Hop', 'x-private-hop': 'secret', 'x-kept': 'yes', 'te': 'trailers' }
    const req = Object.assign(new PassThrough(), { method: 'GET', url: '/jsonapi/node/page', headers, socket: { remoteAddress: '10.0.0.1' } })
    const res = new ServerResponse(req as never)
    await handler(createEvent(req as never, res))
    expect(sent).toHaveLength(1)
    expect([...sent[0]!.keys()].filter((name) => ['connection', 'x-private-hop', 'te'].includes(name))).toEqual([])
    expect(sent[0]!.get('x-kept')).toBe('yes')
  })

  it('sends the browser neither Drupal\'s Connection header nor a header it names', async () => {
    runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test' } }, druxt: {} }
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: {
      'content-type': 'application/vnd.api+json', 'connection': 'keep-alive, X-Backend-Hop', 'x-backend-hop': 'internal', 'keep-alive': 'timeout=5', 'proxy-authenticate': 'Basic', 'x-kept': 'yes',
    } })))
    const handle = await serve('/jsonapi/**', '../../packages/core/src/runtime/server/routes/proxy')
    const response = await handle(new Request('http://site.test/jsonapi/node/page'))
    expect(response.status).toBe(200)
    expect([...response.headers.keys()].filter((name) => ['connection', 'x-backend-hop', 'keep-alive', 'proxy-authenticate'].includes(name))).toEqual([])
    expect(response.headers.get('x-kept')).toBe('yes')
  })

  describe('for a request it adds the session\'s access token to', () => {
    /** The site's answer to a request with the session's cookie, when Drupal answers with these headers. */
    const answer = async (headers: [string, string][], request: Record<string, string> = {}) => {
      runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test', auth: { session: true } } }, druxt: {} }
      vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: [['content-type', 'application/vnd.api+json'], ...headers] })))
      const handle = await serve('/jsonapi/**', '../../packages/core/src/runtime/server/routes/proxy')
      return handle(new Request('http://site.test/jsonapi/node/page', { headers: { cookie: 'druxt.auth.access_token=fake-access-1', ...request } }))
    }

    it('gives the browser no response header, and no cookie, that has the token in it', async () => {
      const response = await answer([['x-request', 'authorization: Bearer fake-access-1'], ['x-kept', 'yes'], ['set-cookie', 'seen=fake-access-1; Path=/'], ['set-cookie', 'theme=dark; Path=/']])
      expect(response.status).toBe(200)
      expect(response.headers.has('x-request')).toBe(false)
      expect(response.headers.get('x-kept')).toBe('yes')
      expect(response.headers.getSetCookie()).toEqual(['theme=dark; Path=/'])
      expect(await response.text()).toBe('{}')
    })

    it('passes each header on when the request sent an Authorization header of its own, or asked for no token', async () => {
      expect((await answer([['x-request', 'Bearer mine']], { authorization: 'Bearer mine' })).headers.get('x-request')).toBe('Bearer mine')
      expect((await answer([['x-request', 'none']], { 'x-druxt-auth': 'none' })).headers.get('x-request')).toBe('none')
    })
  })

  it('rewrites a redirect\'s Location, and leaves out one that Drupal\'s Connection header names', async () => {
    runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test' } }, druxt: {} }
    const handle = await serve('/jsonapi/**', '../../packages/core/src/runtime/server/routes/proxy')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://drupal.test/jsonapi/node/article' } })))
    expect((await handle(new Request('http://site.test/jsonapi/node/page'))).headers.get('location')).toBe('/jsonapi/node/article')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://drupal.test/jsonapi/node/article', connection: 'Location' } })))
    expect((await handle(new Request('http://site.test/jsonapi/node/page'))).headers.has('location')).toBe(false)
  })

  // Nitro serves the routes below `app.baseURL`, and takes it off the path before a handler reads it.
  it('keeps a redirect and a cookie below the app\'s base URL', async () => {
    runtime.config = { app: { baseURL: '/app/' }, public: { druxt: { baseUrl: 'http://drupal.test/cms' } }, druxt: {} }
    const asked: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      asked.push(url)
      return new Response(null, { status: 302, headers: { 'location': 'http://drupal.test/cms/jsonapi/node/article', 'set-cookie': 'SESS1=abc; Path=/cms; HttpOnly' } })
    }))
    const handler = (await import('../../packages/core/src/runtime/server/routes/proxy')).default as EventHandler
    const handle = toWebHandler(createApp().use('/app/', createRouter().get('/jsonapi/**', handler).handler))
    const response = await handle(new Request('http://site.test/app/jsonapi/node/page'))
    expect(asked).toEqual(['http://drupal.test/cms/jsonapi/node/page'])
    expect(response.headers.get('location')).toBe('/app/jsonapi/node/article')
    expect(response.headers.get('set-cookie')).toBe('SESS1=abc; Path=/app; HttpOnly')
  })

  describe('for a browser slower than Drupal', () => {
    /** A file of twenty chunks from Drupal, and a response whose every write says the browser's buffer is full. */
    const download = async () => {
      runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test' } }, druxt: {} }
      const drupal = { read: 0, cancelled: false }
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          drupal.read += 1
          if (drupal.read > 20) controller.close()
          else controller.enqueue(new Uint8Array(1024))
        },
        cancel() {
          drupal.cancelled = true
        },
      }, { highWaterMark: 0 })
      vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 200, headers: { 'content-type': 'application/octet-stream' } })))
      const handler = (await import('../../packages/core/src/runtime/server/routes/proxy')).default as EventHandler
      const req = Object.assign(new PassThrough(), { method: 'GET', url: '/jsonapi/file/file/download', headers: { host: 'site.test' }, socket: { remoteAddress: '10.0.0.1' } })
      const res = new ServerResponse(req as never)
      const browser = { written: 0, full: true }
      res.write = (() => {
        browser.written += 1
        return !browser.full
      }) as never
      const sent = handler(createEvent(req as never, res)) as Promise<unknown>
      await new Promise((resolve) => setTimeout(resolve, 20))
      return { drupal, browser, res, sent }
    }

    // Node queues what a response is written past its buffer, so a large file would be held in memory.
    it('writes no more of Drupal\'s body until the browser has taken what it was sent', async () => {
      const { browser, res, sent } = await download()
      expect(browser.written).toBe(1)
      browser.full = false
      res.emit('drain')
      await sent
      expect(browser.written).toBe(20)
      expect(res.writableEnded).toBe(true)
    })

    it('stops reading Drupal\'s body when the browser goes away', async () => {
      const { drupal, browser, res, sent } = await download()
      res.destroy()
      res.emit('close')
      await sent
      expect(browser.written).toBe(1)
      expect(drupal.cancelled).toBe(true)
    })

    it('cancels Drupal\'s body when the browser goes away while Drupal has paused', async () => {
      runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test' } }, druxt: {} }
      const drupal = { cancelled: false }
      const body = new ReadableStream<Uint8Array>({
        start: (controller) => controller.enqueue(new TextEncoder().encode('first')),
        // Drupal sends nothing more.
        pull: () => new Promise<void>(() => {}),
        cancel: () => { drupal.cancelled = true },
      })
      vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 200 })))
      const handler = (await import('../../packages/core/src/runtime/server/routes/proxy')).default as EventHandler
      const req = Object.assign(new PassThrough(), { method: 'GET', url: '/jsonapi/file/file/download', headers: { host: 'site.test' }, socket: { remoteAddress: '10.0.0.1' } })
      const res = new ServerResponse(req as never)
      res.write = (() => true) as never
      const sent = handler(createEvent(req as never, res)) as Promise<unknown>
      await new Promise((resolve) => setTimeout(resolve, 20))
      res.destroy()
      res.emit('close')
      const settled = await Promise.race([sent.then(() => true), new Promise<false>((resolve) => setTimeout(() => resolve(false), 200))])
      expect(settled, 'the transfer settled after the browser went away').toBe(true)
      expect(drupal.cancelled).toBe(true)
    })
  })

  // With `auth.credentials`, the visitor takes Drupal's authorize step on the site, with the Drupal session the site's
  // server opened. Drupal reads that session's cookie. A token there would be read in its place.
  // The status and the headers have gone by then, so the connection says that the body is not whole.
  it('closes the browser\'s connection when Drupal\'s body stops after its first chunk, and answers an error before it', async () => {
    const later = () => new Promise((resolve) => setTimeout(resolve, 20))
    const failing = (chunks: number) => new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (chunks-- > 0) return controller.enqueue(new TextEncoder().encode('first'))
        await later()
        controller.error(new Error('Drupal went away'))
      },
    }, { highWaterMark: 0 })
    /** The same body as an async iterable alone, as a fetch other than the platform's can give it. */
    const iterated = async function* (chunks: number) {
      while (chunks-- > 0) yield new TextEncoder().encode('first')
      await later()
      throw new Error('Drupal went away')
    }
    const { sendProxyBody } = await import('../../packages/core/src/runtime/server/utils/proxy')
    for (const body of [failing, iterated]) {
      const site = createServer(toNodeListener(createApp({ onError: () => {} }).use(eventHandler((event) => sendProxyBody(event.node.res, body(Number(event.path.slice(1))) as never)))))
      const origin = `http://127.0.0.1:${await listen(site)}`
      try {
        const cut = await fetch(`${origin}/1`, { signal: AbortSignal.timeout(2000) })
        expect(cut.status).toBe(200)
        await expect(cut.text()).rejects.toThrow(TypeError)
        const none = await fetch(`${origin}/0`, { signal: AbortSignal.timeout(2000) })
        expect(none.status).toBe(500)
      } finally {
        site.closeAllConnections()
        site.close()
      }
    }
  })

  it('passes Drupal\'s authorize step on with Drupal\'s session cookie and no access token, and its redirect back to the site as it is', async () => {
    proxied.splice(0, proxied.length, '/oauth/authorize', '/jsonapi/**')
    try {
      runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test', auth: { session: true } } }, druxt: {} }
      const sent: Array<{ url: string, headers: Headers }> = []
      vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        sent.push({ url, headers: new Headers(init.headers) })
        return new Response(null, { status: 302, headers: { location: 'http://site.test/callback?code=the-code&state=the-state' } })
      }))
      const handle = await serve('/oauth/authorize', '../../packages/core/src/runtime/server/routes/proxy')
      const cookie = 'druxt.auth.access_token=access-last; SESSabc=session-one; druxt.auth.logout_token=logout-one'
      const response = await handle(new Request('http://site.test/oauth/authorize?response_type=code&client_id=site', { headers: { cookie } }))
      expect(sent.map(({ url }) => url)).toEqual(['http://drupal.test/oauth/authorize?response_type=code&client_id=site'])
      expect(sent[0]!.headers.get('cookie')).toBe('SESSabc=session-one')
      expect(sent[0]!.headers.has('authorization')).toBe(false)
      expect(response.status).toBe(302)
      expect(response.headers.get('location')).toBe('http://site.test/callback?code=the-code&state=the-state')
      // Any other proxied path still gets the session's token.
      const read = await serve('/jsonapi/**', '../../packages/core/src/runtime/server/routes/proxy')
      await read(new Request('http://site.test/jsonapi/node/page', { headers: { cookie } }))
      expect(sent[1]!.headers.get('authorization')).toBe('Bearer access-last')
    } finally {
      proxied.splice(0, proxied.length, '/jsonapi/**')
    }
  })

  // With `auth.sessionProxy`, a site's own code asks Drupal's session routes on the site, as with druxt-auth 0.x.
  it.each(['/user/login?_format=json', '/user/logout?_format=json&token=logout-one', '/user/password?_format=json', '/session/token'])('passes %s on with Drupal\'s session cookie, and no access token of the session', async (path) => {
    const route = path.split('?')[0]!
    proxied.splice(0, proxied.length, route)
    try {
      runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test', auth: { session: true } } }, druxt: {} }
      const sent: Array<{ url: string, method?: string, headers: Headers }> = []
      vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        sent.push({ url, method: init.method, headers: new Headers(init.headers) })
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/json', 'set-cookie': 'SESSabc=session-two; Domain=.drupal.test; Path=/; HttpOnly' } })
      }))
      const handler = (await import('../../packages/core/src/runtime/server/routes/proxy')).default as EventHandler
      const method = route === '/session/token' ? 'GET' : 'POST'
      const handle = toWebHandler(createApp().use(createRouter().use(route, handler)))
      const response = await handle(new Request(`http://site.test${path}`, {
        method,
        headers: { cookie: 'druxt.auth.access_token=access-last; SESSabc=session-one', host: 'site.test' },
        ...(method === 'POST' ? { body: '{}', duplex: 'half' } : {}),
      } as RequestInit))
      expect(sent.map(({ url, method }) => `${method} ${url}`)).toEqual([`${method} http://drupal.test${path}`])
      expect(sent[0]!.headers.get('cookie')).toBe('SESSabc=session-one')
      expect(sent[0]!.headers.has('authorization')).toBe(false)
      // The session Drupal opens is the browser's, on the site's host.
      expect(response.headers.get('set-cookie')).toBe('SESSabc=session-two; Domain=site.test; Path=/; HttpOnly')
      // The client asks for no credentials while signed out. These routes are about Drupal's session, so its cookie
      // still goes.
      await handle(new Request(`http://site.test${path}`, {
        method,
        headers: { 'cookie': 'SESSabc=session-one', 'host': 'site.test', 'x-druxt-auth': 'none' },
        ...(method === 'POST' ? { body: '{}', duplex: 'half' } : {}),
      } as RequestInit))
      expect(sent[1]!.headers.get('cookie')).toBe('SESSabc=session-one')
      expect(sent[1]!.headers.has('x-druxt-auth')).toBe(false)
    } finally {
      proxied.splice(0, proxied.length, '/jsonapi/**')
    }
  })

  // Druxt's login page is at /user/login, and its form posts there when it is sent before the page's scripts load.
  // Drupal's JSON routes need a `_format`, so a form's post is never one the session proxy is for.
  it.each(['/user/login', '/user/logout', '/user/password', '/user/login?destination=/node/1'])('sends a POST to %s with no _format back to the page with a 303, and never to Drupal', async (path) => {
    const route = path.split('?')[0]!
    proxied.splice(0, proxied.length, route)
    try {
      runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test' } }, druxt: {} }
      const fetch = vi.fn(async () => new Response('{}', { status: 200 }))
      vi.stubGlobal('fetch', fetch)
      const handler = (await import('../../packages/core/src/runtime/server/routes/proxy')).default as EventHandler
      const handle = toWebHandler(createApp().use(createRouter().use(route, handler)))
      const response = await handle(new Request(`http://site.test${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'host': 'site.test' },
        body: 'name=editor&pass=secret',
        duplex: 'half',
      } as RequestInit))
      expect(fetch).not.toHaveBeenCalled()
      expect(response.status).toBe(303)
      expect(response.headers.get('location')).toBe(path)
    } finally {
      proxied.splice(0, proxied.length, '/jsonapi/**')
    }
  })

  // The route matched by the request's raw path, and Drupal is sent the path with its dot segments resolved.
  it('decides on the path Drupal is sent, so a dot segment that leads to /oauth/authorize gets no access token', async () => {
    proxied.splice(0, proxied.length, '/jsonapi/**', '/oauth/authorize')
    try {
      runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test', auth: { session: true } } }, druxt: {} }
      const sent: Array<{ url: string, headers: Headers }> = []
      vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        sent.push({ url, headers: new Headers(init.headers) })
        return new Response(null, { status: 302, headers: { location: 'http://site.test/callback' } })
      }))
      const handler = (await import('../../packages/core/src/runtime/server/routes/proxy')).default as EventHandler
      // A hand-made request: a browser resolves the dot segments before it sends, and a `Request` does too.
      const req = Object.assign(new PassThrough(), { method: 'GET', url: '/jsonapi/../oauth/authorize?response_type=code', headers: { host: 'site.test', cookie: 'druxt.auth.access_token=access-last; SESSabc=one' }, socket: { remoteAddress: '10.0.0.1' } })
      const res = new ServerResponse(req as never)
      await handler(createEvent(req as never, res))
      expect(sent).toHaveLength(1)
      expect(new URL(sent[0]!.url).pathname).toBe('/oauth/authorize')
      expect(sent[0]!.headers.has('authorization')).toBe(false)
    } finally {
      proxied.splice(0, proxied.length, '/jsonapi/**')
    }
  })

  // A JSON:API Drupal serves at /api: the proxy takes /api/**, and a request a Druxt route does not answer, such as a
  // method it does not take, falls through to it.
  it('answers 404, never Drupal, for a path at or under /api/_druxt when mounted at /api/**', async () => {
    proxied.splice(0, proxied.length, '/api/**')
    try {
      runtime.config = { public: { druxt: { baseUrl: 'http://drupal.test', endpoint: '/api' } }, druxt: {} }
      const fetch = vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/vnd.api+json' } }))
      vi.stubGlobal('fetch', fetch)
      const handle = await serve('/api/**', '../../packages/core/src/runtime/server/routes/proxy')
      for (const path of ['/api/_druxt', '/api/_druxt/', '/api/_druxt/auth/token', '/api/_druxt/cache/clear?x=1', '/api/_druxt/unknown', '/api/node/../_druxt/auth/token', '/api/%2e/_druxt/auth/logout']) {
        expect((await handle(new Request(`http://site.test${path}`))).status, path).toBe(404)
      }
      expect(fetch).not.toHaveBeenCalled()
      // Beside them, the rest of /api is Drupal's.
      expect((await handle(new Request('http://site.test/api/node/page'))).status).toBe(200)
      expect(fetch).toHaveBeenCalledTimes(1)
    } finally {
      proxied.splice(0, proxied.length, '/jsonapi/**')
    }
  })

  // An editor's save through the proxy, and a server render's reads from the content cache before and after it.
  describe('after a write', () => {
    const VIEW = '/jsonapi/views/recipes/page_1'
    const PAGE = '/jsonapi/node/page/00000000-0000-4000-8000-000000000001'
    const TAG = '/jsonapi/taxonomy_term/tags/00000000-0000-4000-8000-000000000002'

    const write = async (status: number, endpoint = '/jsonapi') => {
      runtime.config = { public: { druxt: { baseUrl: 'https://drupal.test', endpoint } }, druxt: {} }
      vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status, headers: { 'content-type': 'application/vnd.api+json' } })))
      const handler = (await import('../../packages/core/src/runtime/server/routes/proxy')).default as EventHandler
      const handle = toWebHandler(createApp().use(createRouter().patch('/jsonapi/**', handler)))
      return (await handle(new Request(`http://site.test${TAG}`, { method: 'PATCH', body: '{}', headers: { 'content-type': 'application/vnd.api+json' } }))).status
    }

    /** Reads `path` through a server client with the content cache, and counts the reads that reached Drupal. */
    const reads: string[] = []
    const read = async (path: string) => {
      const { DruxtClient } = await import('@druxt/client')
      const fetch = async (input: string | URL | Request) => {
        reads.push(new URL(String(input)).pathname)
        return new Response(JSON.stringify({ data: [], links: {} }), { status: 200, headers: { 'content-type': 'application/vnd.api+json', 'cache-control': 'public, max-age=300' } })
      }
      await new DruxtClient('https://drupal.test', { fetch, cache: { content: true } } as never).get(path)
    }

    it('reads a cached Views listing afresh after a write Drupal accepts to any resource, and keeps another type\'s entity', async () => {
      const { clearHttpCache } = await import('@druxt/client')
      clearHttpCache()
      reads.length = 0
      await read(VIEW)
      await read(PAGE)
      await read(VIEW)
      expect(reads).toEqual([VIEW, PAGE])
      expect(await write(200)).toBe(200)
      await read(VIEW)
      await read(PAGE)
      expect(reads).toEqual([VIEW, PAGE, VIEW])
    })

    // `NUXT_PUBLIC_DRUXT_ENDPOINT` replaces the endpoint the build wrote, as it is typed.
    it.each(['/jsonapi', 'jsonapi', '/jsonapi/', 'jsonapi/', '//jsonapi//'])('reads the written type\'s collection afresh when the endpoint is set at runtime as %s', async (endpoint) => {
      const TAGS = '/jsonapi/taxonomy_term/tags'
      const { clearHttpCache } = await import('@druxt/client')
      clearHttpCache()
      reads.length = 0
      await read(TAGS)
      await read(TAGS)
      expect(reads).toEqual([TAGS])
      expect(await write(200, endpoint)).toBe(200)
      await read(TAGS)
      expect(reads).toEqual([TAGS, TAGS])
    })

    it('drops nothing for a write Drupal refuses', async () => {
      const { clearHttpCache } = await import('@druxt/client')
      clearHttpCache()
      reads.length = 0
      await read(VIEW)
      expect(await write(422)).toBe(422)
      await read(VIEW)
      expect(reads).toEqual([VIEW])
    })
  })
})

// Drupal's files are on the site's own origin through the proxy. A file can be a page, or an image with a script in it.
describe('the proxy route, for Drupal\'s files', () => {
  afterEach(() => {
    proxied.splice(0, proxied.length, '/jsonapi/**')
  })

  const POLICY = 'sandbox; default-src \'none\'; style-src \'unsafe-inline\''

  /** The site's answer for a path Drupal answers with these headers, after the headers the site sets on each answer. */
  const ask = async (path: string, headers: Record<string, string>, { status = 200, site = {}, baseUrl = 'http://drupal.test' }: { status?: number, site?: Record<string, string>, baseUrl?: string } = {}) => {
    proxied.splice(0, proxied.length, '/jsonapi/**', '/sites/default/files/**')
    runtime.config = { public: { druxt: { baseUrl } }, druxt: {} }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(status === 304 ? null : 'the file', { status, headers })))
    const handler = (await import('../../packages/core/src/runtime/server/routes/proxy')).default as EventHandler
    const own = eventHandler((event) => { for (const [name, value] of Object.entries(site)) event.node.res.setHeader(name, value) })
    const handle = toWebHandler(createApp().use(own).use(createRouter().get('/jsonapi/**', handler).get('/sites/default/files/**', handler)))
    return handle(new Request(`http://site.test${path}`))
  }

  it.each([
    'text/html', 'text/html; charset=UTF-8', 'TEXT/HTML;charset=utf-8', 'application/xhtml+xml', 'image/svg+xml', 'image/svg+xml; charset=utf-8',
    'text/xml', 'application/xml', 'text/xsl', 'application/rss+xml', 'application/mathml+xml', 'image/png, text/html',
  ])('answers a file of type %s in a sandbox, with its type as Drupal gave it', async (type) => {
    const response = await ask('/sites/default/files/upload', { 'content-type': type, 'etag': '"1"' })
    expect(response.status).toBe(200)
    // The body and its headers are the file's own, so an image in a page is drawn from it as before.
    expect(await response.text()).toBe('the file')
    expect(response.headers.get('content-type')).toBe(type)
    expect(response.headers.get('etag')).toBe('"1"')
    expect(response.headers.get('content-security-policy')).toBe(POLICY)
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it.each([
    'image/png', 'image/jpeg', 'image/webp', 'image/x-icon', 'font/woff2', 'application/pdf', 'video/mp4', 'audio/mpeg', 'text/css', 'text/javascript', 'text/plain',
    'application/zip', 'application/octet-stream', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ])('answers a file of type %s with its type fixed, and no policy', async (type) => {
    const headers = { 'content-type': type, 'content-disposition': 'attachment', 'accept-ranges': 'bytes', 'cache-control': 'max-age=1209600' }
    const response = await ask('/sites/default/files/2026-12/upload', headers)
    expect(await response.text()).toBe('the file')
    expect(Object.fromEntries(response.headers)).toEqual({ ...headers, 'x-content-type-options': 'nosniff' })
  })

  it('keeps a policy the answer has already, from Drupal or the site, beside the sandbox', async () => {
    const svg = { 'content-type': 'image/svg+xml' }
    expect((await ask('/sites/default/files/a.svg', { ...svg, 'content-security-policy': 'img-src *' })).headers.get('content-security-policy')).toBe(`img-src *, ${POLICY}`)
    expect((await ask('/sites/default/files/a.svg', svg, { site: { 'content-security-policy': 'frame-ancestors \'self\'' } })).headers.get('content-security-policy')).toBe(`frame-ancestors 'self', ${POLICY}`)
  })

  it('does the same for an error page, for a Drupal under a path, and however the path is spelled', async () => {
    const html = { 'content-type': 'text/html' }
    expect((await ask('/sites/default/files/gone.html', html, { status: 404 })).headers.get('content-security-policy')).toBe(POLICY)
    expect((await ask('/sites/default/files/a.html', html, { baseUrl: 'http://drupal.test/cms' })).headers.get('content-security-policy')).toBe(POLICY)
    expect((await ask('/sites/default/f%69les/a.html', html)).headers.get('content-security-policy')).toBe(POLICY)
  })

  it('leaves the answer to any other proxied path as Drupal sent it', async () => {
    const response = await ask('/jsonapi/node/page', { 'content-type': 'text/html' })
    expect(response.headers.get('content-security-policy')).toBeNull()
    expect(response.headers.get('x-content-type-options')).toBeNull()
  })
})
