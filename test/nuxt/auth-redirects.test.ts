import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MockInstance } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, resolveComponent } from 'vue'
import { useNuxtApp, useState } from '#imports'
// Auto-imported only when druxt.auth is set, which the typecheck app does not set.
import { useDruxtAuth } from '../../packages/core/src/runtime/auth'
import DruxtAuthLoginPage from '../../packages/core/src/runtime/pages/DruxtAuthLoginPage'
import { drupal, index, json } from '../unit/fake-drupal'
import { settle } from './helpers'

enableAutoUnmount(afterEach)

// A sign-in and a sign-out reload the app, and the login page sends a signed-in visitor on: recorded here instead.
const { reload, navigate } = vi.hoisted(() => ({ reload: vi.fn(), navigate: vi.fn() }))
mockNuxtImport('reloadNuxtApp', () => reload)
mockNuxtImport('navigateTo', () => navigate)

const SITE = window.location.origin
const FLOW_KEY = 'druxt.auth.flow'
const credentials = { username: 'editor', password: 'sesame' }

/** The `druxt.auth` options the app's client has, which a test sets as a site's config would. */
const settings = () => useNuxtApp().$druxt.options.auth as { home?: string, logout?: string }

/** useDruxtAuth(), as a component's setup gets it. */
const composable = async () => {
  let auth: ReturnType<typeof useDruxtAuth> | undefined
  await mountSuspended(defineComponent({
    setup() {
      auth = useDruxtAuth()
      return () => h('p')
    },
  }))
  return auth!
}

let assign: MockInstance<(url: string | URL) => void>
const flow = () => JSON.parse(sessionStorage.getItem(FLOW_KEY) || '{}') as { redirect?: string }
const signOut = () => {
  useNuxtApp().$druxt.auth!.clearTokens()
  reload.mockClear()
}

beforeEach(() => {
  signOut()
  useState('druxt-auth-user').value = null
  sessionStorage.clear()
  navigate.mockReset()
  settings().home = '/dashboard'
  settings().logout = '/goodbye'
  assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
  const token = () => json({ access_token: 'access-one', token_type: 'Bearer' })
  vi.stubGlobal('fetch', drupal({
    'GET /jsonapi': index(),
    [`POST ${SITE}/api/_druxt/auth/token`]: token,
    'POST /oauth/token': token,
    'GET /oauth/userinfo': () => json({ sub: '1', name: 'Editor' }),
  }).fetch)
})
afterEach(() => {
  vi.restoreAllMocks()
  delete settings().home
  delete settings().logout
  useNuxtApp().$druxt.auth?.clearTokens()
})

// nuxt/auth's `redirect.home` and `redirect.logout`, which a 0.x site set under the top-level `auth` key.
describe('auth.home', () => {
  it('is where a sign-in goes with no return address, and a call that gives one goes there', async () => {
    const auth = await composable()
    await auth.loginWithPassword(credentials)
    expect(reload).toHaveBeenLastCalledWith({ path: '/dashboard', force: true })
    signOut()
    await auth.loginWithPassword(credentials, '/recipes')
    expect(reload).toHaveBeenLastCalledWith({ path: '/recipes', force: true })
  })

  it('is where a sign-in at Drupal returns to, from the callback too', async () => {
    const auth = await composable()
    await auth.loginWithDrupal()
    expect(flow().redirect).toBe('/dashboard')
    // A flow that kept no return address still ends on it.
    const state = new URL(String(assign.mock.calls[0]![0])).searchParams.get('state')
    sessionStorage.setItem(FLOW_KEY, JSON.stringify({ ...JSON.parse(sessionStorage.getItem(FLOW_KEY)!), redirect: undefined }))
    await auth.handleCallback({ code: 'the-code', state })
    expect(reload).toHaveBeenLastCalledWith({ path: '/dashboard', force: true })
  })

  it('is where the form signs in to with no redirect prop and no redirect query, and the prop wins over it', async () => {
    const mountLogin = (props: Record<string, unknown> = {}) => mountSuspended(defineComponent({ setup: () => () => h(resolveComponent('DruxtAuthLogin'), props) }))
    const first = await mountLogin()
    await settle()
    await first.find('button.druxt-auth-login__drupal').trigger('click')
    await vi.waitFor(() => expect(assign).toHaveBeenCalledTimes(1))
    expect(flow().redirect).toBe('/dashboard')
    first.unmount()

    const second = await mountLogin({ redirect: '/account' })
    await settle()
    await second.find('button.druxt-auth-login__drupal').trigger('click')
    await vi.waitFor(() => expect(assign).toHaveBeenCalledTimes(2))
    expect(flow().redirect).toBe('/account')
  })

  it('is where the login page sends a visitor who is already signed in, with no redirect query', async () => {
    useNuxtApp().$druxt.auth!.setTokens({ access_token: 'access-one' }, 'druxt-test')
    await mountSuspended(DruxtAuthLoginPage)
    expect(navigate).toHaveBeenCalledWith('/dashboard', { replace: true })
  })
})

describe('auth.logout', () => {
  it('is where a sign-out goes with no path, and a call that gives one goes there', async () => {
    const auth = await composable()
    useNuxtApp().$druxt.auth!.setTokens({ access_token: 'access-one' }, 'druxt-test')
    await auth.logout()
    expect(reload).toHaveBeenLastCalledWith({ path: '/goodbye', force: true })
    useNuxtApp().$druxt.auth!.setTokens({ access_token: 'access-one' }, 'druxt-test')
    await auth.logout('/user/login')
    expect(reload).toHaveBeenLastCalledWith({ path: '/user/login', force: true })
  })
})

describe('a site with neither', () => {
  it('goes to the front page after a sign-in and after a sign-out, as before', async () => {
    delete settings().home
    delete settings().logout
    const auth = await composable()
    await auth.loginWithPassword(credentials)
    expect(reload).toHaveBeenLastCalledWith({ path: '/', force: true })
    await auth.logout()
    expect(reload).toHaveBeenLastCalledWith({ path: '/', force: true })
  })
})
