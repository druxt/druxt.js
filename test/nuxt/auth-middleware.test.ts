import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RouteLocationNormalized } from 'vue-router'
import { useNuxtApp } from '#imports'
import type { DruxtPublicAuthOptions } from '@druxt/client'
import middleware from '../../packages/core/src/runtime/middleware/auth'

/** A route as the router gives it, with one matched record for the page and its `auth` page meta. */
const routeTo = (fullPath: string, auth?: unknown, parent?: unknown): RouteLocationNormalized => {
  const url = new URL(fullPath, 'https://site.test')
  const matched = [...(parent === undefined ? [] : [{ meta: { auth: parent } }]), { meta: auth === undefined ? {} : { auth } }]
  return { path: url.pathname, fullPath, query: Object.fromEntries(url.searchParams), matched } as unknown as RouteLocationNormalized
}

const account = routeTo('/account?tab=edits')

/** The middleware's answer for a navigation, as Nuxt runs it: inside a middleware, where `navigateTo()` returns the location. */
const guard = async (to = account) => {
  const nuxtApp = useNuxtApp()
  nuxtApp._processingMiddleware = 'druxt-auth'
  try {
    return await nuxtApp.runWithContext(() => middleware(to, to))
  } finally {
    nuxtApp._processingMiddleware = false
  }
}

describe('the druxt-auth route middleware', () => {
  let login: DruxtPublicAuthOptions['login'] | undefined

  beforeEach(() => {
    useNuxtApp().$druxt.auth?.clearTokens()
    login = (useNuxtApp().$druxt.options.auth as DruxtPublicAuthOptions).login
  })

  afterEach(() => {
    (useNuxtApp().$druxt.options.auth as DruxtPublicAuthOptions).login = login!
    useNuxtApp().$druxt.auth?.clearTokens()
  })

  it('sends a signed-out visitor to the login page, with the page they asked for', async () => {
    expect(await guard()).toEqual({ path: '/user/login', query: { redirect: '/account?tab=edits' } })
  })

  it('sends a signed-out visitor to the login page a site moved with auth.login', async () => {
    (useNuxtApp().$druxt.options.auth as DruxtPublicAuthOptions).login = '/sign-in'
    expect(await guard()).toEqual({ path: '/sign-in', query: { redirect: '/account?tab=edits' } })
  })

  it('lets a signed-in visitor through', async () => {
    useNuxtApp().$druxt.auth!.setTokens({ access_token: 'abc', refresh_token: 'def', expires_in: 300 }, 'druxt')
    expect(await guard()).toBeUndefined()
  })

  it('sends a signed-out visitor to /login, never through, when the site has no login page of Druxt\'s', async () => {
    (useNuxtApp().$druxt.options.auth as DruxtPublicAuthOptions).login = false
    expect(await guard()).toEqual({ path: '/login', query: { redirect: '/account?tab=edits' } })
  })

  // nuxt/auth read `auth` from a page's component. On Nuxt 4 it is page meta.
  it('lets a signed-out visitor see a page with auth: false or auth: \'guest\', on the page or a parent of it', async () => {
    expect(await guard(routeTo('/about', false))).toBeUndefined()
    expect(await guard(routeTo('/about/team', undefined, false))).toBeUndefined()
    expect(await guard(routeTo('/register', 'guest'))).toBeUndefined()
    expect(await guard(routeTo('/members', true))).toEqual({ path: '/user/login', query: { redirect: '/members' } })
  })

  it('sends a signed-in visitor on from a guest page and from the login page, and leaves a page with auth: false', async () => {
    useNuxtApp().$druxt.auth!.setTokens({ access_token: 'abc', refresh_token: 'def', expires_in: 300 }, 'druxt')
    const options = useNuxtApp().$druxt.options.auth as { home?: string }
    expect(await guard(routeTo('/register', 'guest'))).toBe('/')
    options.home = '/dashboard'
    try {
      expect(await guard(routeTo('/register', 'guest'))).toBe('/dashboard')
      expect(await guard(routeTo('/user/login/'))).toBe('/dashboard')
      expect(await guard(routeTo('/user/login?redirect=/account?tab=edits'))).toBe('/account?tab=edits')
      // Another site's address is never where they go.
      expect(await guard(routeTo('/user/login?redirect=//elsewhere.example'))).toBe('/')
      // The page they would go to is the one they are on.
      expect(await guard(routeTo('/dashboard', 'guest'))).toBeUndefined()
      expect(await guard(routeTo('/user/login?redirect=/user/login'))).toBeUndefined()
      expect(await guard(routeTo('/about', false))).toBeUndefined()
    } finally {
      delete options.home
    }
  })

  // With druxt.auth.guard it runs on these pages too.
  it('lets a signed-out visitor see the login page, the callback page and the not found page', async () => {
    expect(await guard(routeTo('/user/login?redirect=/account'))).toBeUndefined()
    expect(await guard(routeTo('/user/login/'))).toBeUndefined()
    expect(await guard(routeTo('/callback?code=abc&state=def'))).toBeUndefined()
    expect(await guard({ ...routeTo('/nowhere'), matched: [] })).toBeUndefined()
    ;(useNuxtApp().$druxt.options.auth as DruxtPublicAuthOptions).login = false
    expect(await guard(routeTo('/login'))).toBeUndefined()
  })
})
