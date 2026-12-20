/**
 * @jest-environment node
 */
import { getFrontendUrl, getLinkUrl, resolveLink } from '../../src/utils/link'

describe('getLinkUrl', () => {
  test.each([
    ['a resolvable_uri with a language prefix', { uri: 'internal:/acerca-de-umami', resolvable_uri: '/spanish/acerca-de-umami' }, '/spanish/acerca-de-umami'],
    ['a resolvable_uri for an entity', { uri: 'entity:node/33', resolvable_uri: '/tutorials' }, '/tutorials'],
    ['an empty resolvable_uri for <nolink>', { uri: 'route:<nolink>', resolvable_uri: '' }, ''],
    ['an entity URI without a resolvable_uri', { uri: 'entity:node/33' }, '/node/33'],
    ['an internal URI', { uri: 'internal:/api' }, '/api'],
    ['an internal URI with a query and fragment', { uri: 'internal:/search?q=menu#results' }, '/search?q=menu#results'],
    ['a base URI', { uri: 'base:api' }, '/api'],
    ['a <front> route', { uri: 'route:<front>' }, '/'],
    ['a <nolink> route', { uri: 'route:<nolink>' }, ''],
    ['a <none> route', { uri: 'route:<none>' }, ''],
    ['a <button> route', { uri: 'route:<button>' }, ''],
    ['a route the frontend cannot resolve', { uri: 'route:user.login' }, ''],
    ['an external URI', { uri: 'https://github.com/druxt/druxt.js' }, 'https://github.com/druxt/druxt.js'],
    ['a mailto URI', { uri: 'mailto:hello@example.com' }, 'mailto:hello@example.com'],
    ['a link without a URI', { title: 'Heading' }, ''],
    ['no link', undefined, ''],
  ])('reads %s', (_, link, expected) => {
    expect(getLinkUrl(link)).toBe(expected)
  })
})

describe('resolveLink', () => {
  const context = {
    baseUrl: 'https://cms.example.com',
    frontendUrl: 'https://www.example.com',
  }

  test.each([
    ['an unrouted internal path', '/api', { to: { path: '/api' } }],
    ['a path with query and hash', '/search?q=menu&tag=a&tag=b#results', { to: { path: '/search', query: { q: 'menu', tag: ['a', 'b'] }, hash: '#results' } }],
    ['an empty URL', '', {}],
    ['a missing URL', undefined, {}],
    ['a Drupal host URL', 'https://cms.example.com/about', { to: { path: '/about' } }],
    ['a frontend host URL', 'https://www.example.com/about?ref=menu', { to: { path: '/about', query: { ref: 'menu' } } }],
    ['a frontend host URL over http', 'http://www.example.com/about', { to: { path: '/about' } }],
    ['a protocol-relative Drupal host URL', '//cms.example.com/about', { to: { path: '/about' } }],
    ['a Drupal public file', 'https://cms.example.com/sites/default/files/guide.pdf', { href: 'https://cms.example.com/sites/default/files/guide.pdf' }],
    ['a Drupal private file', 'https://cms.example.com/system/files/report.pdf', { href: 'https://cms.example.com/system/files/report.pdf' }],
    ['a relative file path', '/sites/default/files/guide.pdf', { href: '/sites/default/files/guide.pdf' }],
    ['an external URL', 'https://github.com/druxt/druxt.js', { href: 'https://github.com/druxt/druxt.js' }],
    ['a host that only starts with the Drupal host', 'https://cms.example.com.test/about', { href: 'https://cms.example.com.test/about' }],
    ['the Drupal hostname on another port', 'https://cms.example.com:8443/about', { href: 'https://cms.example.com:8443/about' }],
    ['a protocol-relative external URL', '//cdn.example.org/app.js', { href: '//cdn.example.org/app.js' }],
    ['a mailto link', 'mailto:hello@example.com', { href: 'mailto:hello@example.com' }],
    ['an unparsable URL', 'https://[invalid/about', { href: 'https://[invalid/about' }],
  ])('resolves %s', (_, url, expected) => {
    expect(resolveLink(url, context)).toStrictEqual(expected)
  })

  test.each([
    ['a fragment on the current page', '#details', { to: '#details' }],
    ['a query on the current page', '?tab=2', { to: '?tab=2' }],
  ])('resolves %s relative to the current route', (_, url, expected) => {
    expect(resolveLink(url, context)).toStrictEqual(expected)
  })

  test.each([
    ['a public file', 'https://cms.example.com/drupal/sites/default/files/guide.pdf'],
    ['a private file', 'https://cms.example.com/drupal/system/files/report.pdf'],
    ['a root-relative public file', '/drupal/sites/default/files/guide.pdf'],
    ['a root-relative private file', '/drupal/system/files/report.pdf'],
  ])('keeps %s below the Drupal base path as a plain link', (_, url) => {
    expect(resolveLink(url, { baseUrl: 'https://cms.example.com/drupal' })).toStrictEqual({ href: url })
  })

  test('keeps a __proto__ query parameter', () => {
    const { to } = resolveLink('/search?__proto__=filter&q=menu', context)
    expect(Object.keys(to.query)).toStrictEqual(['__proto__', 'q'])
    expect(Object.getOwnPropertyDescriptor(to.query, '__proto__').value).toBe('filter')
    expect(Object.getPrototypeOf(to.query)).toBe(Object.prototype)
  })

  test('treats absolute URLs as external when no host is known', () => {
    expect(resolveLink('https://www.example.com/about')).toStrictEqual({ href: 'https://www.example.com/about' })
  })
})

describe('getFrontendUrl', () => {
  const request = (headers) => ({ req: { headers } })

  test.each([
    ['the forwarded host', request({ 'x-forwarded-host': 'www.example.com', host: 'localhost:3000' }), '//www.example.com'],
    ['the first of several forwarded hosts', request({ 'x-forwarded-host': 'www.example.com, proxy.internal' }), '//www.example.com'],
    ['the Host header', request({ host: 'localhost:3000' }), '//localhost:3000'],
    ['a request without a host', request({}), undefined],
  ])('reads %s during server rendering', (_, ssrContext, expected) => {
    expect(getFrontendUrl(ssrContext)).toBe(expected)
  })

  test('is undefined outside a request and a browser', () => {
    expect(getFrontendUrl()).toBeUndefined()
  })

  test('reads the window location in the browser', () => {
    global.window = { location: { origin: 'https://www.example.com' } }
    try {
      expect(getFrontendUrl()).toBe('https://www.example.com')
    } finally {
      delete global.window
    }
  })
})
