// cspell:ignore cuser fuser jsonapix Asonapi Fdruxt (encoded paths that try to leave a proxied one, and paths written percent-encoded)
import { describe, expect, it } from 'vitest'
import type { Nuxt } from 'nuxt/schema'
import { addDruxtProxy, druxtProxyMethod, druxtProxyRoutes } from '../../packages/core/src/kit'
import { authProxyPaths } from '../../packages/core/src/utils/auth'
import { forwardedHeaders, hostname, isDruxtRoute, proxyCookie, proxyLocation, proxyTarget, requestPath, sentPath, takesNoToken } from '../../packages/core/src/runtime/server/utils/proxy'

describe('addDruxtProxy()', () => {
  const build = () => ({ options: {} }) as unknown as Nuxt

  it('proxies a path for every method, or for a POST alone when told so', () => {
    const nuxt = build()
    addDruxtProxy(nuxt, '/oauth/authorize')
    addDruxtProxy(nuxt, '/user/login', 'post')
    expect(druxtProxyRoutes(nuxt)).toEqual(['/oauth/authorize', '/user/login'])
    expect(druxtProxyMethod(nuxt, '/oauth/authorize')).toEqual({})
    expect(druxtProxyMethod(nuxt, '/user/login')).toEqual({ method: 'post' })
  })

  it('proxies a path two modules add, one for every method, for every method, in either order', () => {
    const first = build()
    addDruxtProxy(first, '/user/login', 'post')
    addDruxtProxy(first, '/user/login')
    const second = build()
    addDruxtProxy(second, '/user/login')
    addDruxtProxy(second, '/user/login', 'post')
    for (const nuxt of [first, second]) {
      expect(druxtProxyRoutes(nuxt)).toEqual(['/user/login'])
      expect(druxtProxyMethod(nuxt, '/user/login')).toEqual({})
    }
  })
})

describe('authProxyPaths()', () => {
  it('names the token and user paths alone for a site with none of the session options', () => {
    expect(authProxyPaths({})).toEqual([['/oauth/token'], ['/oauth/userinfo']])
  })

  it('adds Drupal\'s authorize step for auth.credentials, which sends the browser there', () => {
    expect(authProxyPaths({ credentials: true })).toEqual([['/oauth/token'], ['/oauth/userinfo'], ['/oauth/authorize']])
  })

  it('adds the five session paths for auth.sessionProxy, each once, the JSON routes for a POST alone', () => {
    const paths = authProxyPaths({ sessionProxy: true, credentials: true })
    expect(paths).toEqual([['/oauth/token'], ['/oauth/userinfo'], ['/oauth/authorize'], ['/user/login', 'post'], ['/user/logout', 'post'], ['/user/password', 'post'], ['/session/token']])
    // Each of them is a path the proxy sends on with Drupal's cookie alone, and never the session's access token.
    expect(paths.filter(([path]) => path !== '/oauth/userinfo').every(([path]) => takesNoToken(`${path}?_format=json`))).toBe(true)
    expect(takesNoToken('/oauth/userinfo')).toBe(false)
    expect(takesNoToken('/jsonapi/user/user')).toBe(false)
  })

  it('gives a path no token when it is one of those routes or below one, and not when it only starts like one', () => {
    for (const path of ['/session/token', '/session/token/', '/session/token?_format=json', '/user/logout/confirm', '/oauth/authorize/?response_type=code']) expect(takesNoToken(path), path).toBe(true)
    for (const path of ['/session/token-data/node/page', '/oauth/tokens', '/user/login-history?a=/user/login']) expect(takesNoToken(path), path).toBe(false)
  })
})

describe('proxyTarget()', () => {
  const routes = ['/jsonapi/**', '/english/jsonapi/**', '/oauth/token']

  it('sends a proxied path and its query to the base URL', () => {
    expect(proxyTarget('/jsonapi/node/page?page[limit]=1', 'https://drupal.test/', routes)).toBe('https://drupal.test/jsonapi/node/page?page[limit]=1')
    expect(proxyTarget('/jsonapi', 'https://drupal.test', routes)).toBe('https://drupal.test/jsonapi')
    expect(proxyTarget('/english/jsonapi/node/page', 'https://drupal.test/sub', routes)).toBe('https://drupal.test/sub/english/jsonapi/node/page')
    expect(proxyTarget('/oauth/token', 'https://drupal.test', routes)).toBe('https://drupal.test/oauth/token')
  })

  it('refuses a path outside the routes, however it is written', () => {
    for (const path of ['/en/jsonapi/node/page', '/oauth/token/x', '/jsonapix', '/jsonapi/../user/login', '/jsonapi/%2e%2e/user/login', '/jsonapi/..%2Fuser/login', '/jsonapi/..%5cuser/login']) {
      expect(proxyTarget(path, 'https://drupal.test', routes), path).toBeUndefined()
    }
  })
})

// A route is written as the site configures it, and a browser writes the same path percent-encoded.
describe('proxyTarget(), for a language prefix a URL encodes', () => {
  const routes = ['/français/jsonapi/**', '/日本/router/translate-path']

  it('sends a request below the prefix to Drupal, however its path is written', () => {
    expect(proxyTarget('/fran%C3%A7ais/jsonapi/node/page', 'https://drupal.test', routes)).toBe('https://drupal.test/fran%C3%A7ais/jsonapi/node/page')
    expect(proxyTarget('/français/jsonapi/node/page', 'https://drupal.test/cms', routes)).toBe('https://drupal.test/cms/français/jsonapi/node/page')
    expect(proxyTarget('/%E6%97%A5%E6%9C%AC/router/translate-path?path=/', 'https://drupal.test', routes)).toBe('https://drupal.test/%E6%97%A5%E6%9C%AC/router/translate-path?path=/')
  })

  it('keeps a path outside the routes out', () => {
    for (const path of ['/fran%C3%A7ais/user/login', '/fran%C3%A7ais/jsonapi/%2e%2e/user/login', '/francais/jsonapi/node/page', '/%E6%97%A5%E6%9C%AC/router/translate-path/more']) {
      expect(proxyTarget(path, 'https://drupal.test', routes), path).toBeUndefined()
    }
  })
})

// The proxy reads the request's path as the browser wrote it. A route and a request can each write one path in more
// than one spelling, so the two are compared in one.
describe('proxyTarget(), for a path as the request wrote it', () => {
  it('sends on a prefix with a character a URL reserves, with the path it came with', () => {
    expect(proxyTarget('/a%23b/jsonapi/node/page?page[limit]=1', 'https://drupal.test', ['/a%23b/jsonapi/**'])).toBe('https://drupal.test/a%23b/jsonapi/node/page?page[limit]=1')
    expect(proxyTarget('/a%3Fb/jsonapi/node/page', 'https://drupal.test', ['/a?b/jsonapi/**', '/a%3Fb/jsonapi/**'])).toBe('https://drupal.test/a%3Fb/jsonapi/node/page')
    expect(proxyTarget('/50%25/jsonapi/node/page', 'https://drupal.test', ['/50%/jsonapi/**'])).toBe('https://drupal.test/50%25/jsonapi/node/page')
    expect(proxyTarget('/:es/jsonapi/node/page', 'https://drupal.test', ['/:es/jsonapi/**'])).toBe('https://drupal.test/:es/jsonapi/node/page')
  })

  // A route is a path alone. A prefix Drupal writes with a `?` in it names no path that ends at the `?`.
  it('reads a ? or a # in a route as part of its path', () => {
    const routes = ['/a?b/jsonapi/**', '/c#d/jsonapi/**']
    expect(proxyTarget('/a%3Fb/jsonapi/node/page', 'https://drupal.test', routes)).toBe('https://drupal.test/a%3Fb/jsonapi/node/page')
    expect(proxyTarget('/c%23d/jsonapi/node/page', 'https://drupal.test', routes)).toBe('https://drupal.test/c%23d/jsonapi/node/page')
    for (const path of ['/a', '/a/node/page', '/a?b/jsonapi/node/page', '/c', '/c/node/page']) expect(proxyTarget(path, 'https://drupal.test', routes), path).toBeUndefined()
  })

  it('knows a path whatever the case of its percent-encoding, and however much of it is encoded', () => {
    const routes = ['/français/jsonapi/**', '/es/jsonapi/**']
    expect(proxyTarget('/fran%c3%a7ais/jsonapi/node/page', 'https://drupal.test', routes)).toBe('https://drupal.test/fran%c3%a7ais/jsonapi/node/page')
    expect(proxyTarget('/%65s/jsonapi/node/page', 'https://drupal.test', routes)).toBe('https://drupal.test/%65s/jsonapi/node/page')
    expect(proxyTarget('/es/%6Asonapi/node/page', 'https://drupal.test/cms', routes)).toBe('https://drupal.test/cms/es/%6Asonapi/node/page')
  })

  it('still keeps Druxt\'s own routes, and a path that leaves a proxied one, from Drupal', () => {
    for (const path of ['/api/%5Fdruxt/auth/token', '/api/_dru%78t', '/%61pi/_druxt/cache/clear']) {
      expect(isDruxtRoute(path), path).toBe(true)
      expect(proxyTarget(path, 'https://drupal.test', ['/api/**']), path).toBeUndefined()
    }
    for (const path of ['/jsonapi/%2E%2E/user/login', '/jsonapi/%2e%2e%2fuser/login', '/jsonapi/..%5Cuser/login', '/jsonapi\\..\\user/login']) {
      expect(proxyTarget(path, 'https://drupal.test', ['/jsonapi/**']), path).toBeUndefined()
    }
  })
})

// The URL sent is read by the URL parser. It ends the path at a `#`, and takes out a tab or a line break anywhere and a
// space or control character at the end. The path checked would then not be the one Drupal is asked for.
describe('proxyTarget(), for a character the URL parser reads as its own', () => {
  const routes = ['/jsonapi/**', '/a%23b/jsonapi/**']

  it.each([
    '/jsonapi/../admin#x/../jsonapi/node/page',
    '/jsonapi/node/page#x',
    '/jsonapi/node/page?a=1#x',
    '/a#b/jsonapi/node/page',
    '/jsonapi/.\t./admin',
    '/jsonapi/.\n./admin',
    '/jsonapi/.\r./admin',
    '/jsonapi/node/.. ',
    '/jsonapi/.. ',
    '/jsonapi/..\u0001',
  ])('refuses %j', (path) => {
    expect(proxyTarget(path, 'https://drupal.test', routes)).toBeUndefined()
    expect(proxyTarget(path, 'https://drupal.test/cms', routes)).toBeUndefined()
  })

  it('sends on the same characters percent-encoded, as part of the path or the query', () => {
    for (const path of ['/a%23b/jsonapi/node/page', '/jsonapi/node/page?a=%23x', '/jsonapi/a%20b/c%20', '/jsonapi/%09', '/jsonapi/node/page?a=1?b=2']) {
      expect(proxyTarget(path, 'https://drupal.test', routes), path).toBe(`https://drupal.test${path}`)
    }
  })

  // Every path the proxy takes is one below its route once the URL parser has read it.
  it('takes no path that the URL parser reads as one outside the routes', () => {
    const parts = ['/', '\\', '.', '..', '%2e', '%2E%2e', '%2f', '%5c', '%', '?', '#', ' ', '\t', '\n', 'jsonapi', 'admin', 'é', ':', ';', '@']
    const outside: string[] = []
    const walk = (path: string, depth: number) => {
      const target = proxyTarget(path, 'https://drupal.test', ['/jsonapi/**'])
      if (target && !/^\/jsonapi(?:$|[/?])/.test(sentPath(target, 'https://drupal.test'))) outside.push(path)
      if (depth) for (const part of parts) walk(path + part, depth - 1)
    }
    for (const start of ['/jsonapi/', '/jsonapi/../admin', '/admin/']) walk(start, 3)
    expect(outside).toEqual([])
  })
})

describe('requestPath(), the path and query as the request wrote them', () => {
  it('takes the app\'s base URL off the request\'s own URL', () => {
    expect(requestPath('/fran%C3%A7ais/jsonapi/node/page?a=1', '/français/jsonapi/node/page?a=1')).toBe('/fran%C3%A7ais/jsonapi/node/page?a=1')
    expect(requestPath('/app/a%23b/jsonapi/x', '/a#b/jsonapi/x', '/app/')).toBe('/a%23b/jsonapi/x')
    expect(requestPath('/app', '/', '/app/')).toBe('/')
    expect(requestPath('/app?page=2', '/?page=2', '/app/')).toBe('/?page=2')
    expect(requestPath('/jsonapi/x', '/jsonapi/x', '/')).toBe('/jsonapi/x')
  })

  it('falls back to the path the server routed by, without a URL of the request\'s own or one outside the base', () => {
    expect(requestPath(undefined, '/jsonapi/x')).toBe('/jsonapi/x')
    expect(requestPath('', '/jsonapi/x', '/app/')).toBe('/jsonapi/x')
    expect(requestPath('/other/jsonapi/x', '/jsonapi/x', '/app/')).toBe('/jsonapi/x')
    expect(requestPath('/application/jsonapi/x', '/jsonapi/x', '/app/')).toBe('/jsonapi/x')
  })
})

describe('proxyTarget(), for a Drupal below a base path', () => {
  // The route check reads the path with its dot segments resolved, and the URL sent would resolve them after the base.
  it('refuses a path whose dot segments would leave the base path', () => {
    const routes = ['/jsonapi/**']
    expect(proxyTarget('/jsonapi/../../jsonapi/node/page', 'https://drupal.test/cms', routes)).toBeUndefined()
    // An encoded slash between the dot segments reads as a slash.
    expect(proxyTarget(`/jsonapi/${['..', '..', 'jsonapi'].join('%2f')}/node/page`, 'https://drupal.test/cms/', routes)).toBeUndefined()
    expect(proxyTarget('/jsonapi/node/../node/page', 'https://drupal.test/cms', routes)).toBe('https://drupal.test/cms/jsonapi/node/../node/page')
    expect(proxyTarget('/jsonapi/node/page', 'https://drupal.test/cms', routes)).toBe('https://drupal.test/cms/jsonapi/node/page')
  })
})

describe('proxyTarget(), for a Drupal at /api', () => {
  const routes = ['/api/**', '/api']

  it('sends Drupal the namespace around Druxt\'s own routes, and none of them, however a path is written', () => {
    expect(proxyTarget('/api/node/article', 'https://drupal.test', routes)).toBe('https://drupal.test/api/node/article')
    expect(proxyTarget('/api/_druxtjs', 'https://drupal.test', routes)).toBe('https://drupal.test/api/_druxtjs')
    for (const path of ['/api/_druxt', '/api/_druxt/auth/token', '/api/_druxt/nothing?x=1', '/api/x/../_druxt/cache/clear', '/api/x/..%2F_druxt/cache/clear']) {
      expect(isDruxtRoute(path), path).toBe(true)
      expect(proxyTarget(path, 'https://drupal.test', routes), path).toBeUndefined()
    }
    expect(isDruxtRoute('/api/node/article')).toBe(false)
  })
})

describe('proxyTarget(), on paths written to escape', () => {
  it('reads a leading // as a path, never a host', () => {
    expect(proxyTarget('//elsewhere.test/jsonapi/node/page', 'https://drupal.test', ['/jsonapi/**'])).toBeUndefined()
    expect(proxyTarget('jsonapi/node/page', 'https://drupal.test', ['/jsonapi/**'])).toBeUndefined()
  })

  it('keeps a double-encoded path below the route, as Drupal decodes it once', () => {
    expect(proxyTarget('/jsonapi/%252e%252e/user/login', 'https://drupal.test', ['/jsonapi/**'])).toBe('https://drupal.test/jsonapi/%252e%252e/user/login')
  })
})

describe('proxyLocation()', () => {
  it('moves a location on the base URL to the same path on the site', () => {
    expect(proxyLocation('https://drupal.test/user/1?check_logged_in=1#top', 'https://drupal.test')).toBe('/user/1?check_logged_in=1#top')
    expect(proxyLocation('https://drupal.test/sub/node/1', 'https://drupal.test/sub/')).toBe('/node/1')
    expect(proxyLocation('//drupal.test/node/1', 'https://drupal.test')).toBe('/node/1')
  })

  it('keeps a moved location on the site, however many slashes its path starts with', () => {
    expect(proxyLocation('http://drupal.test//elsewhere.test/x', 'http://drupal.test')).toBe('/elsewhere.test/x')
    expect(proxyLocation('http://drupal.test/\\elsewhere.test', 'http://drupal.test')).toBe('/elsewhere.test')
    expect(proxyLocation('http://drupal.test/sub//elsewhere.test', 'http://drupal.test/sub')).toBe('/elsewhere.test')
  })

  it('leaves a location elsewhere, or relative, as Drupal sent it', () => {
    for (const location of ['https://elsewhere.test/away', 'https://drupal.test:8443/node/1', 'http://drupal.test/node/1', 'https://drupal.test/other', '/node/1', 'node/1']) {
      expect(proxyLocation(location, location === 'https://drupal.test/other' ? 'https://drupal.test/sub' : 'https://drupal.test'), location).toBe(location)
    }
  })
})

describe('proxyLocation(), for a Drupal below a base path', () => {
  it('moves a location written from the root, below the base path, to its path on the site', () => {
    expect(proxyLocation('/cms/jsonapi/node/page?page[limit]=1#top', 'https://drupal.test/cms')).toBe('/jsonapi/node/page?page[limit]=1#top')
    expect(proxyLocation('/cms', 'https://drupal.test/cms/')).toBe('/')
    expect(proxyLocation('/cms//elsewhere.test/x', 'https://drupal.test/cms')).toBe('/elsewhere.test/x')
  })

  it('leaves a location written from the root as it is when it is outside the base path, or names a host', () => {
    for (const location of ['/jsonapi/node/page', '/cmsx/node/1', '/\\drupal.test/cms/node/1', 'cms/node/1']) {
      expect(proxyLocation(location, 'https://drupal.test/cms'), location).toBe(location)
    }
  })
})

describe('proxyLocation(), for a site mounted below a path', () => {
  it('moves a location on Drupal to its path below the mount', () => {
    for (const mount of ['/app/', '/app']) {
      expect(proxyLocation('https://drupal.test/user/1?a=b#top', 'https://drupal.test', mount)).toBe('/app/user/1?a=b#top')
      expect(proxyLocation('https://drupal.test/cms/node/1', 'https://drupal.test/cms', mount)).toBe('/app/node/1')
      expect(proxyLocation('/node/1', 'https://drupal.test', mount)).toBe('/app/node/1')
      expect(proxyLocation('/cms/node/1', 'https://drupal.test/cms', mount)).toBe('/app/node/1')
      expect(proxyLocation('/', 'https://drupal.test', mount)).toBe('/app/')
    }
  })

  it('leaves a location elsewhere, outside Drupal\'s base path, or relative, as Drupal sent it', () => {
    for (const location of ['https://elsewhere.test/away', '//elsewhere.test/away', '/other', 'node/1', '?page=2']) {
      expect(proxyLocation(location, 'https://drupal.test/cms', '/app/'), location).toBe(location)
    }
  })
})

describe('forwardedHeaders()', () => {
  it('drops the browser\'s forwarding headers and sets the site\'s own', () => {
    const headers = forwardedHeaders(
      { 'X-Forwarded-For': '1.2.3.4', 'x-forwarded-host': 'forged.test', 'x-forwarded-proto': 'https', Forwarded: 'for=1.2.3.4', cookie: 'SESS1=abc', skipped: undefined },
      { ip: '10.0.0.1', host: 'site.test', protocol: 'http' },
    )
    expect(headers).toEqual({ cookie: 'SESS1=abc', 'x-forwarded-for': '10.0.0.1', 'x-forwarded-host': 'site.test', 'x-forwarded-proto': 'http' })
  })

  it('drops the other forwarding headers unless the front proxy is trusted', () => {
    const inbound = { 'x-forwarded-port': '443', 'X-Real-IP': '1.2.3.4', 'x-forwarded-server': 'proxy', 'X-Forwarded-Prefix': '/forged', 'x-forwarded-ssl': 'on' }
    expect(Object.keys(forwardedHeaders(inbound, { ip: '10.0.0.1', host: 'site.test', protocol: 'http' }))).toEqual(['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto'])
    expect(forwardedHeaders(inbound, { ip: '10.0.0.1', host: 'site.test', protocol: 'http' }, true)).toMatchObject({ 'x-forwarded-port': '443', 'x-real-ip': '1.2.3.4', 'x-forwarded-server': 'proxy', 'x-forwarded-prefix': '/forged', 'x-forwarded-ssl': 'on' })
  })

  it('adds the client to a trusted X-Forwarded-For chain', () => {
    const client = { ip: '10.0.0.1', host: 'www.site.test', protocol: 'https' }
    expect(forwardedHeaders({ 'x-forwarded-for': '203.0.113.7, 198.51.100.1' }, client, true)).toEqual({
      'x-forwarded-for': '203.0.113.7, 198.51.100.1, 10.0.0.1', 'x-forwarded-host': 'www.site.test', 'x-forwarded-proto': 'https',
    })
    expect(forwardedHeaders({}, client, true)['x-forwarded-for']).toBe('10.0.0.1')
    expect(forwardedHeaders({ 'x-forwarded-for': '203.0.113.7' }, client)['x-forwarded-for']).toBe('10.0.0.1')
  })

  it('drops the headers the Connection header names, and the hop-by-hop ones, which are for the site alone', () => {
    const client = { ip: '10.0.0.1', host: 'site.test', protocol: 'http' }
    const inbound = { 'X-Private-Hop': 'a', 'x-other': 'b', 'TE': 'trailers', 'trailer': 'Expires', 'proxy-authorization': 'Basic abc', 'proxy-connection': 'keep-alive', 'cookie': 'SESS1=abc' }
    expect(forwardedHeaders(inbound, client, false, 'close, x-private-hop , X-Other')).toEqual({ 'cookie': 'SESS1=abc', 'x-forwarded-for': '10.0.0.1', 'x-forwarded-host': 'site.test', 'x-forwarded-proto': 'http' })
    // With no Connection header, a header no one named passes.
    expect(forwardedHeaders(inbound, client)).toMatchObject({ 'x-private-hop': 'a', 'x-other': 'b' })
    // The headers the proxy sets are its own, whatever Connection names.
    expect(forwardedHeaders({}, client, false, 'x-forwarded-host, x-forwarded-for')).toMatchObject({ 'x-forwarded-for': '10.0.0.1', 'x-forwarded-host': 'site.test' })
  })

  it('sends no X-Forwarded-For without an address', () => {
    expect(forwardedHeaders({ 'x-forwarded-for': '1.2.3.4' }, { host: 'site.test', protocol: 'https' })).not.toHaveProperty('x-forwarded-for')
  })
})

describe('hostname()', () => {
  it('drops the port, keeping an IPv6 address whole', () => {
    expect(hostname('site.test:3000')).toBe('site.test')
    expect(hostname('site.test')).toBe('site.test')
    expect(hostname('[::1]:3000')).toBe('[::1]')
    expect(hostname('[::1]')).toBe('[::1]')
    expect(hostname('::1')).toBe('::1')
  })
})

describe('proxyCookie()', () => {
  it('sets a cookie for Drupal\'s host, in any case and with a leading dot, for the site\'s', () => {
    expect(proxyCookie('s=1; Domain=.Drupal.test; Path=/', 'drupal.test', 'site.test')).toBe('s=1; Domain=site.test; Path=/')
    expect(proxyCookie('s=1; path=/; domain=DRUPAL.TEST', 'drupal.test', 'site.test')).toBe('s=1; path=/; domain=site.test')
  })

  it('leaves a cookie for another domain, or none, as it is', () => {
    expect(proxyCookie('s=1; Domain=.elsewhere.test; Path=/', 'drupal.test', 'site.test')).toBe('s=1; Domain=.elsewhere.test; Path=/')
    expect(proxyCookie('s=1; Domain=sub.drupal.test', 'drupal.test', 'site.test')).toBe('s=1; Domain=sub.drupal.test')
    expect(proxyCookie('s=1; Path=/', 'drupal.test', 'site.test')).toBe('s=1; Path=/')
  })

  // The browser asks the site for `/jsonapi`, so a cookie for `/cms` would never come back.
  it('moves a path below Drupal\'s base path to the same path on the site', () => {
    expect(proxyCookie('s=1; Domain=drupal.test; Path=/cms; HttpOnly', 'drupal.test', 'site.test', '/cms')).toBe('s=1; Domain=site.test; Path=/; HttpOnly')
    expect(proxyCookie('s=1; path=/cms/', 'drupal.test', 'site.test', '/cms')).toBe('s=1; path=/')
    expect(proxyCookie('s=1; Path=/cms/jsonapi', 'drupal.test', 'site.test', '/cms')).toBe('s=1; Path=/jsonapi')
  })

  it('leaves a path outside the base path, or with no base path, as it is', () => {
    for (const cookie of ['s=1; Path=/', 's=1; Path=/cmsx', 's=1; Path=/other/cms', 's=1']) {
      expect(proxyCookie(cookie, 'drupal.test', 'site.test', '/cms'), cookie).toBe(cookie)
    }
    expect(proxyCookie('s=1; Path=/cms', 'drupal.test', 'site.test')).toBe('s=1; Path=/cms')
    expect(proxyCookie('s=1; Path=/cms', 'drupal.test', 'site.test', '')).toBe('s=1; Path=/cms')
  })

  // A site mounted at `/app/` is asked for `/app/jsonapi`, so a cookie for `/jsonapi` would never come back.
  it('moves a path to the same path below the site\'s mount', () => {
    for (const mount of ['/app/', '/app']) {
      expect(proxyCookie('s=1; Path=/', 'drupal.test', 'site.test', '', mount)).toBe('s=1; Path=/app')
      expect(proxyCookie('s=1; Path=/jsonapi', 'drupal.test', 'site.test', '/', mount)).toBe('s=1; Path=/app/jsonapi')
      expect(proxyCookie('s=1; Path=/cms; Secure', 'drupal.test', 'site.test', '/cms', mount)).toBe('s=1; Path=/app; Secure')
      expect(proxyCookie('s=1; Path=/cms/jsonapi', 'drupal.test', 'site.test', '/cms', mount)).toBe('s=1; Path=/app/jsonapi')
    }
    for (const cookie of ['s=1; Path=/other', 's=1', 's=1; Path=', 's=1; Path=relative']) {
      expect(proxyCookie(cookie, 'drupal.test', 'site.test', '/cms', '/app/'), cookie).toBe(cookie)
    }
    expect(proxyCookie('s=1; Path=', 'drupal.test', 'site.test', '', '/app/')).toBe('s=1; Path=')
  })
})
