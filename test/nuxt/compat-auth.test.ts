import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MockInstance } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import { clearError, useNuxtApp, useRouter, useState } from '#imports'
import { createLegacyAuth, provideLegacyAuth } from '../../packages/compat/src/runtime/auth'
import type { LegacyAuth } from '../../packages/compat/src/runtime/auth'
import { resetCompatWarnings } from '../../packages/compat/src/runtime/warn'
// Auto-imported only when druxt.auth is set, which the typecheck app does not set.
import { useDruxtAuth } from '../../packages/core/src/runtime/auth'
import { BASE_URL, drupal, index, json } from '../unit/fake-drupal'

// A sign-in and a sign-out reload the app: recorded here instead.
const { reload } = vi.hoisted(() => ({ reload: vi.fn() }))
mockNuxtImport('reloadNuxtApp', () => reload)

const SITE = window.location.origin
const TOKEN_URL = `${SITE}/api/_druxt/auth/token`
const SESSION_URL = `${SITE}/api/_druxt/auth/session`
const RESET_URL = `${SITE}/api/_druxt/auth/password`

/** The `druxt.auth` options the app's client has, which a test sets as a site's config would. */
const settings = () => useNuxtApp().$druxt.options.auth as { credentials?: boolean, passwordReset?: boolean }

/** 1.x's `$auth`, as the compat plugin makes it: over `useDruxtAuth()`. */
const legacyAuth = async (): Promise<LegacyAuth> => {
  let $auth: LegacyAuth | undefined
  await mountSuspended(defineComponent({
    setup() {
      $auth = createLegacyAuth(useDruxtAuth())
      return () => h('p')
    },
  }))
  return $auth!
}

let assign: MockInstance<(url: string | URL) => void>
let warn: MockInstance<(...args: unknown[]) => void>
let calls: ReturnType<typeof drupal>['calls']
const posted = (url: string) => calls.filter((call) => call.method === 'POST' && call.url === url)

beforeEach(() => {
  useNuxtApp().$druxt.auth?.clearTokens()
  useState('druxt-auth-user').value = null
  sessionStorage.clear()
  reload.mockReset()
  resetCompatWarnings(useNuxtApp() as unknown as object)
  assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const fake = drupal({
    'GET /jsonapi': index(),
    [`POST ${TOKEN_URL}`]: () => json({ access_token: 'access-one', token_type: 'Bearer' }),
    [`POST ${SESSION_URL}`]: () => new Response(null, { status: 204 }),
    [`POST ${RESET_URL}`]: () => new Response(null, { status: 204 }),
    'GET /oauth/userinfo': () => json({ sub: '1', name: 'Editor' }),
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
})
afterEach(() => {
  vi.restoreAllMocks()
  delete settings().credentials
  delete settings().passwordReset
  useNuxtApp().$druxt.auth?.clearTokens()
})

// druxt-auth 0.x signed a site in through nuxt/auth's `$auth`.
describe('the compat $auth', () => {
  it('has loggedIn and user, which follow the session', async () => {
    const $auth = await legacyAuth()
    expect($auth.loggedIn).toBe(false)
    expect($auth.user).toBeNull()
    useNuxtApp().$druxt.auth!.setTokens({ access_token: 'access-one' }, 'druxt-test')
    useState('druxt-auth-user').value = { sub: '1', name: 'Editor' }
    expect($auth.loggedIn).toBe(true)
    expect($auth.user).toEqual({ sub: '1', name: 'Editor' })
  })

  it('signs in with the password grant for loginWith(\'drupal-password\'), with the data 0.x passed', async () => {
    const $auth = await legacyAuth()
    await $auth.loginWith('drupal-password', { data: { username: 'editor', password: 'sesame' } })
    expect(posted(TOKEN_URL).map((call) => Object.fromEntries(call.body as URLSearchParams))).toEqual([expect.objectContaining({ grant_type: 'password', username: 'editor', password: 'sesame' })])
    expect($auth.loggedIn).toBe(true)
    expect(reload).toHaveBeenCalledWith({ path: '/', force: true })
  })

  it('sends the visitor to Drupal\'s own sign-in for loginWith(\'drupal-authorization_code\')', async () => {
    const $auth = await legacyAuth()
    await $auth.loginWith('drupal-authorization_code')
    expect(String(assign.mock.calls[0]![0]).startsWith(`${BASE_URL}/oauth/authorize?`)).toBe(true)
    expect(calls.filter((call) => call.method === 'POST')).toEqual([])
  })

  it('signs in through Drupal\'s authorize step for that strategy with credentials, as 0.x named them', async () => {
    settings().credentials = true
    const $auth = await legacyAuth()
    await $auth.loginWith('drupal-authorization_code', { credentials: { name: 'editor', pass: 'sesame' } })
    expect(posted(SESSION_URL).map((call) => JSON.parse(String(call.body)))).toEqual([{ username: 'editor', password: 'sesame' }])
    expect(String(assign.mock.calls[0]![0]).startsWith(`${SITE}/oauth/authorize?`)).toBe(true)
  })

  it('rejects loginWith() for a strategy of the site\'s own, with the two Druxt 2 has, and sends nothing', async () => {
    const $auth = await legacyAuth()
    await expect($auth.loginWith('own', { data: { username: 'editor', password: 'sesame' } })).rejects.toThrow('\'drupal-password\' and \'drupal-authorization_code\'')
    expect(calls.filter((call) => call.method === 'POST')).toEqual([])
    expect(assign).not.toHaveBeenCalled()
  })

  it('signs out with logout()', async () => {
    const $auth = await legacyAuth()
    useNuxtApp().$druxt.auth!.setTokens({ access_token: 'access-one' }, 'druxt-test')
    await $auth.logout()
    expect($auth.loggedIn).toBe(false)
    expect(reload).toHaveBeenCalledWith({ path: '/', force: true })
  })

  it('asks for a password reset with strategy.resetPassword(), by the field 0.x guessed or the one named', async () => {
    settings().passwordReset = true
    const $auth = await legacyAuth()
    await $auth.strategy.resetPassword('editor@example.com')
    await $auth.strategy.resetPassword('editor@example.com', 'name')
    expect(posted(RESET_URL).map((call) => JSON.parse(String(call.body)))).toEqual([{ mail: 'editor@example.com' }, { name: 'editor@example.com' }])
  })

  it('warns once for a page load in development, with the call Druxt 2 has for it', async () => {
    const $auth = await legacyAuth()
    void $auth.loggedIn
    void $auth.loggedIn
    void $auth.user
    await $auth.loginWith('drupal-authorization_code')
    const lines = warn.mock.calls.map(([line]) => String(line)).filter((line) => line.startsWith('[druxt/compat]'))
    expect(lines).toEqual([
      '[druxt/compat] `$auth` is 1.x. On 2.x, call `useDruxtAuth()`, which has `loggedIn`, `user`, `fetchUser()`, the sign-ins and `logout()`.',
      '[druxt/compat] `$auth.loginWith()` is 1.x. On 2.x, call `useDruxtAuth().loginWithPassword()` for `drupal-password`, and `loginWithDrupal()` or `loginWithCredentials()` for `drupal-authorization_code`.',
    ])
  })
})

describe('provideLegacyAuth()', () => {
  const legacy = { loggedIn: false } as unknown as LegacyAuth

  it('gives the components and the Nuxt app $auth', () => {
    const nuxtApp: Record<string, unknown> = {}
    const globals: Record<string, unknown> = {}
    provideLegacyAuth(nuxtApp, globals, legacy)
    expect(nuxtApp.$auth).toBe(legacy)
    expect(globals.$auth).toBe(legacy)
  })

  it('leaves a site its own $auth, whether its plugin ran before or runs after', () => {
    const own = { own: true }
    const nuxtApp: Record<string, unknown> = { $auth: own }
    const globals: Record<string, unknown> = { $auth: own }
    provideLegacyAuth(nuxtApp, globals, legacy)
    expect([nuxtApp.$auth, globals.$auth]).toEqual([own, own])

    // A plugin of the site's that runs after provides its own, as Nuxt's provide() does: with a getter.
    const later: Record<string, unknown> = {}
    provideLegacyAuth(later, {}, legacy)
    Object.defineProperty(later, '$auth', { get: () => own })
    expect(later.$auth).toBe(own)
  })
})

// A 1.x page named nuxt/auth's `auth` middleware. Without the compat module the app has none of that name.
describe('a page that names a middleware the app does not have', () => {
  it('fails its route with Nuxt\'s own error, and is never rendered unguarded', async () => {
    const router = useRouter()
    const rendered = vi.fn()
    // The app's types list its middleware by name, so a typed page that names another does not compile either.
    const name = 'auth' as never
    router.addRoute({ name: 'druxt-test-guarded', path: '/druxt-test-guarded', component: { render: () => { rendered(); return null } }, meta: { middleware: [name] } })
    try {
      const failure = await router.push('/druxt-test-guarded').then(() => undefined, (error: Error) => error)
      expect(String(failure?.message)).toContain('Unknown route middleware: \'auth\'')
      expect(router.currentRoute.value.path).not.toBe('/druxt-test-guarded')
      expect(rendered).not.toHaveBeenCalled()
    } finally {
      router.removeRoute('druxt-test-guarded')
      await clearError()
    }
  })
})
