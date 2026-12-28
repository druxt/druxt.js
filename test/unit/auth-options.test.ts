import type { NuxtPage } from 'nuxt/schema'
import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { DruxtAuthModuleOptions } from '../../packages/core/src/module'
import { authOptionShapes, drupalLogoutError, hasPage } from '../../packages/core/src/utils/auth'

const page = (path: string, children?: NuxtPage[]): NuxtPage => ({ path, file: `${path}.vue`, ...(children ? { children } : {}) })

describe('hasPage()', () => {
  it('finds a page at the path, whatever its case or its last slash, nested or not', () => {
    for (const pages of [[page('/user/login')], [page('/User/Login')], [page('/user/login/')], [page('/user', [page('Login')])], [page('/', [page('user/', [page('login')])])]]) {
      expect(hasPage(pages, '/user/login'), JSON.stringify(pages)).toBe(true)
    }
    expect(hasPage([page('/account', [page('login')]), page('/user')], '/user/login')).toBe(false)
  })

  // pages/[[langcode]]/user/login.vue is `/:langcode?/user/login`.
  it('finds a page under one optional parameter, such as a language prefix, only when asked to', () => {
    for (const pages of [[page('/:langcode?/user/login')], [page('/:langcode?/User/Login/')], [page('/:langcode?', [page('user/login')])], [page('/:lang?', [page('user', [page('login')])])]]) {
      expect(hasPage(pages, '/user/login', { prefixed: true }), JSON.stringify(pages)).toBe(true)
      expect(hasPage(pages, '/user/login'), JSON.stringify(pages)).toBe(false)
    }
  })

  // pages/[langcode]/user/login.vue is `/:langcode()/user/login`, which the router does not answer `/user/login` with.
  it.each(['/:langcode?/user/login', '/:langcode()/user/login', '/:langcode/user/login'])('counts %s as the page only when the router answers /user/login with it', (path) => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path, component: { render: () => null } }] })
    expect(hasPage([page(path)], '/user/login', { prefixed: true })).toBe(router.resolve('/user/login').matched.length > 0)
  })

  it('takes a page that only ends in the same segments for another page', () => {
    for (const pages of [[page('/account/user/login')], [page('/:langcode?/:section/user/login')], [page('/en/user/login')], [page('/:langcode?/user/login/:step')]]) {
      expect(hasPage(pages, '/user/login', { prefixed: true }), JSON.stringify(pages)).toBe(false)
    }
  })

  it('reads the case of a path on a router that does', () => {
    expect(hasPage([page('/User/Login')], '/user/login', { sensitive: true })).toBe(false)
    expect(hasPage([page('/:langcode?/User/Login')], '/user/login', { sensitive: true, prefixed: true })).toBe(false)
    expect(hasPage([page('/:langcode?/user/login/')], '/user/login', { sensitive: true, prefixed: true })).toBe(true)
  })

  it('reads a path with a character a pattern would, as the path it is', () => {
    expect(hasPage([page('/user_login')], '/user.login')).toBe(false)
    expect(hasPage([page('/:langcode?/sign-in(now)')], '/sign-in(now)', { prefixed: true })).toBe(true)
  })
})

describe('drupalLogoutError()', () => {
  it.each([undefined, '/user/logout?_format=json', '/api/user/logout?_format=json'])('takes a drupalLogout of %j', (drupalLogout) => {
    expect(drupalLogoutError({ passwordSession: true, drupalLogout })).toBeUndefined()
  })

  it.each(['user/logout?_format=json', '', 'https://drupal.test/user/logout', '//elsewhere.test/user/logout', '/\\elsewhere.test', false])('refuses a drupalLogout of %j, with the option and the value', (drupalLogout) => {
    for (const auth of [{ passwordSession: true }, { credentials: true }]) {
      expect(drupalLogoutError({ ...auth, drupalLogout })).toBe(`\`druxt.auth.drupalLogout\` is ${JSON.stringify(drupalLogout)}, which is not a path on Drupal. Set a path that starts with one slash, such as \`/user/logout?_format=json\`.`)
    }
  })

  it('leaves the option alone on a site that opens no Drupal session', () => {
    expect(drupalLogoutError({ drupalLogout: 'user/logout' })).toBeUndefined()
  })
})

describe('authOptionShapes()', () => {
  // `yarn typecheck` refuses these when the type of `druxt.auth` takes less than the module reads.
  it('reads each form the type of druxt.auth takes, as a typed nuxt.config.ts writes them', () => {
    const given: DruxtAuthModuleOptions[] = [{ clientId: 'site', login: true }, { clientId: 'site', login: false }, { clientId: 'site', scope: ['editor', 'author'] }]
    expect(given.map((auth) => authOptionShapes(auth))).toEqual([{ login: '/user/login' }, {}, { scope: 'editor author' }])
  })

  it('leaves the options of a site that wrote them as Druxt 2 names them alone', () => {
    expect(authOptionShapes({})).toEqual({})
    expect(authOptionShapes({ login: '/sign-in', scope: 'editor author' })).toEqual({})
    expect(authOptionShapes({ login: false })).toEqual({})
  })

  // 0.x typed `login` as a string or a boolean: anything that is not `false` and no string is `/user/login`.
  it.each([true, 1, {}, ''])('reads a login of %j as /user/login', (login) => {
    expect(authOptionShapes({ login })).toEqual({ login: '/user/login' })
  })

  // 0.x typed `scope` as a list, and nuxt/auth joined it with a space.
  it('joins a scope list with a space, and reads an empty one as no scope', () => {
    expect(authOptionShapes({ scope: ['editor', 'author'] })).toEqual({ scope: 'editor author' })
    expect(authOptionShapes({ scope: ['editor'] })).toEqual({ scope: 'editor' })
    expect(authOptionShapes({ scope: ['editor', '', 7, ' author '] })).toEqual({ scope: 'editor author' })
    expect(authOptionShapes({ scope: [] })).toEqual({ scope: undefined })
  })
})
