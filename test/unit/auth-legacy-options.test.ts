import { describe, expect, it } from 'vitest'
import { legacyAuthOptions } from '../../packages/core/src/utils/auth'

// A 1.x site wrote nuxt/auth's options under nuxt.config's top-level `auth` key, and druxt-auth 0.x passed them on.
describe('legacyAuthOptions()', () => {
  it('reads nothing, and warns of nothing, for a site with no top-level auth key', () => {
    for (const legacy of [undefined, null, {}, 'auth', []]) expect(legacyAuthOptions(legacy)).toEqual({ options: {}, warnings: [] })
  })

  it('reads the four redirects as the paths of druxt.auth', () => {
    const { options, warnings } = legacyAuthOptions({ redirect: { callback: '/auth/callback', login: '/sign-in', logout: '/goodbye', home: '/account' } })
    expect(options).toEqual({ callback: '/auth/callback', login: '/sign-in', logout: '/goodbye', home: '/account' })
    expect(warnings).toEqual([])
  })

  it('warns of a redirect it cannot read, by its name, and reads the others', () => {
    const { options, warnings } = legacyAuthOptions({ redirect: { login: false, home: '/account', elsewhere: '/x' } })
    expect(options).toEqual({ home: '/account' })
    expect(warnings).toHaveLength(2)
    expect(warnings[0]).toContain('`auth.redirect.login`')
    expect(warnings[0]).toContain('druxt.auth.login')
    expect(warnings[1]).toContain('`auth.redirect.elsewhere`')
  })

  // The 0.x README's own snippet, for a route of the site's that ends a session the module did not open.
  it('reads the session endpoints of a built-in strategy as the druxt.auth options of the same name', () => {
    const endpoints = { sessionLogout: '/your/route', sessionLogoutMethod: 'post', csrfToken: '/session/token' }
    expect(legacyAuthOptions({ strategies: { 'drupal-authorization_code': { endpoints } } })).toEqual({ options: endpoints, warnings: [] })
    expect(legacyAuthOptions({ strategies: { 'drupal-password': { endpoints: { drupalLogin: '/api/user/login?_format=json', drupalLogout: '/api/user/logout?_format=json', passwordReset: '/api/user/password?_format=json' } } } }).options)
      .toEqual({ drupalLogin: '/api/user/login?_format=json', drupalLogout: '/api/user/logout?_format=json', passwordReset: '/api/user/password?_format=json' })
  })

  it('reads a CSRF token endpoint of null as none, which 0.x turned the token off with', () => {
    expect(legacyAuthOptions({ strategies: { 'drupal-authorization_code': { endpoints: { sessionLogout: '/site/end-session', csrfToken: null } } } }).options)
      .toEqual({ sessionLogout: '/site/end-session', csrfToken: false })
  })

  // A site on subdomains pointed the endpoints at Drupal's absolute URLs this way.
  it('reads the OAuth endpoints of the code strategy as the client\'s, and the user endpoint of the password strategy', () => {
    const code = { endpoints: { authorization: 'https://cms.example.com/oauth/authorize', token: 'https://cms.example.com/oauth/token', userInfo: 'https://cms.example.com/oauth/userinfo' } }
    expect(legacyAuthOptions({ strategies: { 'drupal-authorization_code': code } })).toEqual({
      options: { authorizeUrl: 'https://cms.example.com/oauth/authorize', tokenUrl: 'https://cms.example.com/oauth/token', userInfoUrl: 'https://cms.example.com/oauth/userinfo' },
      warnings: [],
    })
    expect(legacyAuthOptions({ strategies: { 'drupal-password': { endpoints: { user: { url: 'https://cms.example.com/oauth/userinfo' } } } } }).options)
      .toEqual({ userInfoUrl: 'https://cms.example.com/oauth/userinfo' })
  })

  it('reads the flags and the scope 0.x kept on a strategy', () => {
    const { options, warnings } = legacyAuthOptions({ strategies: {
      'drupal-authorization_code': { credentials: true, scope: ['editor', 'author'] },
      'drupal-password': { session: true },
    } })
    expect(options).toEqual({ credentials: true, scope: ['editor', 'author'], passwordSession: true })
    expect(warnings).toEqual([])
  })

  it('takes the code strategy\'s endpoint where the two strategies name one differently', () => {
    const { options } = legacyAuthOptions({ strategies: {
      'drupal-password': { endpoints: { drupalLogin: '/second' } },
      'drupal-authorization_code': { endpoints: { drupalLogin: '/first' } },
    } })
    expect(options).toEqual({ drupalLogin: '/first' })
  })

  it('warns of each key of a built-in strategy that nothing in Druxt 2 reads, by its whole name', () => {
    const { options, warnings } = legacyAuthOptions({ strategies: { 'drupal-password': {
      token: { maxAge: 60 },
      endpoints: { logout: { url: '/site/logout' }, login: { url: '/site/login' }, token: 'https://cms.example.com/oauth/token', sessionLogout: '/site/end-session' },
    } } })
    expect(options).toEqual({ sessionLogout: '/site/end-session' })
    expect(warnings.map((warning) => /`([^`]+)`/.exec(warning)?.[1])).toEqual([
      'auth.strategies.drupal-password.token',
      'auth.strategies.drupal-password.endpoints.logout',
      'auth.strategies.drupal-password.endpoints.login',
      'auth.strategies.drupal-password.endpoints.token',
    ])
    expect(warnings.every((warning) => warning.includes('druxt.auth'))).toBe(true)
  })

  it('warns of a strategy that is not one of the two built in, and reads nothing of it', () => {
    const { options, warnings } = legacyAuthOptions({ strategies: { own: { scheme: 'local', endpoints: { login: '/api/login', sessionLogout: '/site/end-session' } } } })
    expect(options).toEqual({})
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('`auth.strategies.own`')
    expect(warnings[0]).toContain('drupal-authorization_code')
  })

  it('reads a strategy and an endpoint as the site\'s own entries alone, never an inherited name', () => {
    const strategies = Object.create({ 'drupal-password': { session: true } }) as Record<string, unknown>
    Object.defineProperty(strategies, 'constructor', { value: { endpoints: { sessionLogout: '/x' } }, enumerable: true })
    const endpoints = Object.create({ sessionLogout: '/inherited' }) as Record<string, unknown>
    strategies['drupal-authorization_code'] = { endpoints }
    const { options, warnings } = legacyAuthOptions({ strategies })
    expect(options).toEqual({})
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('`auth.strategies.constructor`')
  })

  it('warns of nuxt/auth\'s other options, which nothing reads, and of no key that is another module\'s', () => {
    const { options, warnings } = legacyAuthOptions({ cookie: { prefix: 'auth.' }, localStorage: false, defaultStrategy: 'drupal-password', plugins: ['~/plugins/auth.js'], provider: { type: 'local' }, baseURL: '/api/auth' })
    expect(options).toEqual({})
    expect(warnings.map((warning) => /`([^`]+)`/.exec(warning)?.[1])).toEqual(['auth.cookie', 'auth.localStorage', 'auth.defaultStrategy', 'auth.plugins'])
    expect(warnings[2]).toContain('strategy')
  })
})
