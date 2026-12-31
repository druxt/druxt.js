// cspell:ignore cuser fuser jsonapix (encoded paths that try to leave a proxied one)
import { request } from 'node:http'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { fetch, setup, url } from '@nuxt/test-utils/e2e'
import { backend, buildBackend } from './proxy-backends'
import type { Answer, Received } from './proxy-backends'

const build = await buildBackend()

// Every byte value, for a binary response.
const bytes = Buffer.from(Array.from({ length: 256 }, (_, i) => i))
// The Drupal the built app is pointed at, after the build, by NUXT_PUBLIC_DRUXT_BASE_URL, on `localhost` where the site
// is on 127.0.0.1.
const runtime = await backend(({ url, headers }, origin): Answer | undefined => {
  if (url.startsWith('/oauth/token')) return { headers: { 'set-cookie': ['drupal=runtime; Domain=localhost; Path=/; HttpOnly', 'dotted=1; Domain=.LocalHost; Path=/', 'other=1; Domain=elsewhere.test; Path=/'] }, body: { backend: 'runtime' } }
  if (url === '/jsonapi/redirect/internal') return { status: 302, headers: { location: `${origin}/jsonapi/node/page?from=redirect` } }
  // Locations on Drupal whose path would read as a host, were it passed on as it is.
  if (url === '/jsonapi/redirect/slashes') return { status: 302, headers: { location: `${origin}//evil.example/stolen` } }
  if (url === '/jsonapi/redirect/backslash') return { status: 302, headers: { location: `${origin}/\\evil.example` } }
  if (url === '/jsonapi/redirect/external') return { status: 302, headers: { location: 'https://elsewhere.test/away' } }
  if (url === '/sites/default/files/binary.bin') {
    const range = /^bytes=(\d+)-(\d+)$/.exec(String(headers.range || ''))
    if (!range) return { headers: { 'content-type': 'application/octet-stream', 'accept-ranges': 'bytes' }, body: bytes }
    const [start, end] = [Number(range[1]), Number(range[2])]
    return { status: 206, headers: { 'content-type': 'application/octet-stream', 'content-range': `bytes ${start}-${end}/${bytes.length}` }, body: bytes.subarray(start, end + 1) }
  }
  // The router looks up every page path: only /node/1 resolves.
  if (url.startsWith('/router/translate-path') && url !== '/router/translate-path?path=/node/1') return undefined
  return { body: { backend: 'runtime' } }
}, 'localhost')
process.env.DRUXT_PROXY_BUILD_URL = build.origin

afterAll(async () => {
  await Promise.all([build.close(), runtime.close()])
})

describe('the proxy, with the base URL changed after the build', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/proxy', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
    env: { NUXT_PUBLIC_DRUXT_BASE_URL: runtime.origin },
  })

  // What either backend received for one path, since the server started.
  const reached = (from: Received[], path: string) => from.filter((request) => request.url === path)

  it('sends the browser\'s JSON:API requests to the runtime Drupal, not the build\'s', async () => {
    const before = build.received.length
    const response = await fetch('/jsonapi/node/page?page[limit]=1', { headers: { cookie: 'SESS1=abc' } })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ backend: 'runtime' })
    const [request] = reached(runtime.received, '/jsonapi/node/page?page[limit]=1')
    expect(request).toMatchObject({ method: 'GET' })
    expect(request!.headers.cookie).toBe('SESS1=abc')
    // Drupal sees its own host, as with Nitro's proxy route rules.
    expect(request!.headers.host).toBe(new URL(runtime.origin).host)
    expect(build.received.length).toBe(before)
  })

  it('proxies the index itself', async () => {
    expect((await fetch('/jsonapi')).status).toBe(200)
    expect(reached(runtime.received, '/jsonapi')).toHaveLength(1)
  })

  it('sends translate-path, the files and userinfo to the runtime Drupal', async () => {
    for (const path of ['/router/translate-path?path=/node/1', '/sites/default/files/image.png', '/oauth/userinfo']) {
      expect((await fetch(path)).status, path).toBe(200)
      expect(reached(runtime.received, path), path).toHaveLength(1)
    }
    expect(build.received.filter((request) => /translate-path|files|oauth/.test(request.url))).toHaveLength(0)
  })

  it('passes the token request\'s form body and Drupal\'s cookie through, to the runtime Drupal', async () => {
    const body = 'grant_type=password&client_id=druxt&username=editor&password=secret'
    const response = await fetch('/oauth/token', { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } })
    expect(response.status).toBe(200)
    // Set for the site's host, where Drupal set it for its own.
    expect(response.headers.getSetCookie()).toEqual([
      'drupal=runtime; Domain=127.0.0.1; Path=/; HttpOnly',
      'dotted=1; Domain=127.0.0.1; Path=/',
      // Another domain's cookie is left as Drupal set it.
      'other=1; Domain=elsewhere.test; Path=/',
    ])
    const [request] = reached(runtime.received, '/oauth/token')
    expect(request).toMatchObject({ method: 'POST', body })
    expect(request!.headers['content-type']).toBe('application/x-www-form-urlencoded')
    expect(build.received.filter((received) => received.url.startsWith('/oauth'))).toHaveLength(0)
  })

  it('streams a JSON:API write through with its method and body', async () => {
    const body = JSON.stringify({ data: { type: 'node--page', id: '1', attributes: { title: 'Changed' } } })
    for (const [method, path] of [['PATCH', '/jsonapi/node/page/1'], ['POST', '/jsonapi/node/page']] as const) {
      const response = await fetch(path, { method, body, headers: { 'content-type': 'application/vnd.api+json' } })
      expect(response.status, method).toBe(200)
      const request = reached(runtime.received, path).at(-1)
      expect(request, method).toMatchObject({ method, body })
      expect(request!.headers['content-type'], method).toBe('application/vnd.api+json')
    }
  })

  it('sets the forwarding headers from the site\'s view of the request, never from the browser\'s', async () => {
    await fetch('/jsonapi/node/forwarded', {
      headers: { 'x-forwarded-for': '1.2.3.4', 'x-forwarded-host': 'forged.test', 'x-forwarded-proto': 'https', forwarded: 'for=1.2.3.4;host=forged.test' },
    })
    const [request] = reached(runtime.received, '/jsonapi/node/forwarded')
    expect(request!.headers['x-forwarded-for']).toBeDefined()
    expect(request!.headers['x-forwarded-for']).not.toContain('1.2.3.4')
    expect(request!.headers['x-forwarded-host']).toBe(new URL(url('/')).host)
    expect(request!.headers['x-forwarded-proto']).toBe('http')
    expect(request!.headers.forwarded).toBeUndefined()
    // Untrusted by default: the site's own address, alone.
    expect(String(request!.headers['x-forwarded-for'])).not.toContain(',')
  })

  it('passes a redirect to the browser, moving one on Drupal\'s base URL to the site, and follows neither', async () => {
    const internal = await fetch('/jsonapi/redirect/internal', { redirect: 'manual' })
    expect(internal.status).toBe(302)
    expect(internal.headers.get('location')).toBe('/jsonapi/node/page?from=redirect')
    const external = await fetch('/jsonapi/redirect/external', { redirect: 'manual' })
    expect(external.status).toBe(302)
    expect(external.headers.get('location')).toBe('https://elsewhere.test/away')
    expect(reached(runtime.received, '/jsonapi/node/page?from=redirect')).toHaveLength(0)
  })

  it('keeps a moved location on the site when its path starts with more than one slash', async () => {
    for (const [path, location] of [['/jsonapi/redirect/slashes', '/evil.example/stolen'], ['/jsonapi/redirect/backslash', '/evil.example']]) {
      const response = await fetch(path!, { redirect: 'manual' })
      expect(response.status, path).toBe(302)
      expect(response.headers.get('location'), path).toBe(location)
      expect(response.headers.get('location'), path).not.toMatch(/^[/\\]{2}/)
    }
  })

  it('passes a binary response, and a range of it, through unchanged', async () => {
    const whole = await fetch('/sites/default/files/binary.bin')
    expect(whole.status).toBe(200)
    expect(Buffer.from(await whole.arrayBuffer()).equals(bytes)).toBe(true)
    const part = await fetch('/sites/default/files/binary.bin', { headers: { range: 'bytes=10-19' } })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe('bytes 10-19/256')
    expect(Buffer.from(await part.arrayBuffer()).equals(bytes.subarray(10, 20))).toBe(true)
  })

  it('serves the JSON:API under Drupal\'s configured prefixes, and not under a langcode Drupal does not use', async () => {
    for (const path of ['/english/jsonapi/node/page', '/es/jsonapi/node/page']) {
      expect((await fetch(path)).status, path).toBe(200)
      expect(reached(runtime.received, path), path).toHaveLength(1)
    }
    await fetch('/en/jsonapi/node/page')
    expect(reached(runtime.received, '/en/jsonapi/node/page')).toHaveLength(0)
  })

  it('answers a prefix that is no language\'s with the site\'s 404, without proxying it', async () => {
    expect((await fetch('/xx/jsonapi/node/page')).status).toBe(404)
    expect(reached(runtime.received, '/xx/jsonapi/node/page')).toHaveLength(0)
  })

  it('keeps a path that resolves outside a proxied one from reaching Drupal', async () => {
    // Sent as written: a URL string, to fetch() or to request(), has its dot segments resolved before sending.
    for (const path of ['/jsonapi/%2e%2e/user/login', '/jsonapi/..%2fuser/login', '/jsonapi/.%2e/user/login']) {
      const status = await new Promise<number | undefined>((done, fail) => {
        const { hostname, port } = new URL(url('/'))
        request({ hostname, port, path }, (response) => {
          response.resume()
          done(response.statusCode)
        }).on('error', fail).end()
      })
      expect(status, path).toBe(400)
    }
    // The error page's render looks the path up with translate-path, in its query: no request is made to the path.
    expect(runtime.received.filter((request) => request.url.split('?')[0]!.includes('user/login'))).toHaveLength(0)
  })

  it('keeps a double-encoded path below the proxied one, and a leading // from naming a host', async () => {
    const send = (path: string) => new Promise<number | undefined>((done, fail) => {
      const { hostname, port } = new URL(url('/'))
      request({ hostname, port, path }, (response) => {
        response.resume()
        done(response.statusCode)
      }).on('error', fail).end()
    })
    // Decoded once, by Drupal, it is a segment named %2e%2e, not a step up.
    expect(await send('/jsonapi/%252e%252e/user/login')).toBe(200)
    expect(reached(runtime.received, '/jsonapi/%252e%252e/user/login')).toHaveLength(1)
    await send('//elsewhere.test/jsonapi/node/page')
    // The router looks the page path up, in translate-path's query: no request is made to the path.
    const paths = runtime.received.map((received) => received.url.split('?')[0]!)
    expect(paths.filter((path) => path.startsWith('//') || path.includes('elsewhere.test'))).toHaveLength(0)
  })
})
