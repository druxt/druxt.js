import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, resolveComponent } from 'vue'
import { useNuxtApp, useState } from '#imports'
// Auto-imported only when druxt.auth is set, which the typecheck app does not set.
import { useDruxtAuth } from '../../packages/core/src/runtime/auth'
import { drupal, index, json } from '../unit/fake-drupal'
import type { Call } from '../unit/fake-drupal'
import { settle } from './helpers'

enableAutoUnmount(afterEach)

// A sign-in and a sign-out reload the app: recorded here instead.
const { reload } = vi.hoisted(() => ({ reload: vi.fn() }))
mockNuxtImport('reloadNuxtApp', () => reload)

const TOKEN_URL = `${window.location.origin}/api/_druxt/auth/token`
const LOGOUT_URL = `${window.location.origin}/api/_druxt/auth/logout`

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

const mountLogin = (props: Record<string, unknown> = {}) => mountSuspended(defineComponent({
  setup: () => () => h(resolveComponent('DruxtAuthLogin'), props),
}))

/** The answers of the site's own routes, and of Drupal. */
const serve = (routes: Record<string, (call: Call) => Response>) => {
  const fake = drupal({ 'GET /jsonapi': index(), ...routes })
  vi.stubGlobal('fetch', fake.fetch)
  return fake.calls
}

beforeEach(() => {
  useNuxtApp().$druxt.auth?.clearTokens()
  useState('druxt-auth-user').value = null
  reload.mockReset()
})
afterEach(() => {
  vi.restoreAllMocks()
  delete useNuxtApp().$druxt.auth!.options.logoutUrl
  useNuxtApp().$druxt.auth?.clearTokens()
})

// The test app's browser keeps its own tokens. With `auth.passwordSession`, the client options name the site's
// sign-out route for it, as test/unit/core-config.test.ts shows.
describe('useDruxtAuth(), with a Drupal session the site\'s server opened', () => {
  const signedIn = () => {
    const auth = useNuxtApp().$druxt.auth!
    auth.options.logoutUrl = LOGOUT_URL
    auth.setTokens({ access_token: 'access-one', refresh_token: 'refresh-one', expires_in: 300 }, 'druxt-test-password')
    return auth
  }

  it('ends the Drupal session through the site\'s sign-out route, for a browser that keeps its own tokens', async () => {
    const client = signedIn()
    const held: Array<string | undefined> = []
    // The route is asked while the visitor is still signed in, and with no token of theirs.
    const calls = serve({ [`POST ${LOGOUT_URL}`]: () => { held.push(client.accessToken); return new Response(null, { status: 204 }) } })
    await (await composable()).logout('/user/login')
    const asked = calls.filter((call) => call.url === LOGOUT_URL)
    expect(asked).toHaveLength(1)
    expect(Object.keys(asked[0]!.headers).map((name) => name.toLowerCase())).not.toContain('authorization')
    expect(held).toEqual(['access-one'])
    expect(client.loggedIn).toBe(false)
    expect(reload).toHaveBeenCalledWith({ path: '/user/login', force: true })
  })

  it('signs out though the site\'s sign-out route fails, as the tokens are the browser\'s to forget', async () => {
    const client = signedIn()
    serve({ [`POST ${LOGOUT_URL}`]: () => json({ statusCode: 500 }, 500) })
    await (await composable()).logout()
    expect(client.loggedIn).toBe(false)
    expect(reload).toHaveBeenCalledWith({ path: '/', force: true })
  })

  it('asks the site\'s server nothing at the sign-out of a site that opens no Drupal session', async () => {
    const client = useNuxtApp().$druxt.auth!
    client.setTokens({ access_token: 'access-one' }, 'druxt-test-password')
    const calls = serve({})
    await (await composable()).logout()
    expect(calls.filter((call) => call.method === 'POST')).toEqual([])
    expect(client.loggedIn).toBe(false)
  })
})

describe('a sign-in refused for a Drupal session already open in the browser', () => {
  const refusal = { error: 'session_in_use', message: 'A Drupal session is already open in this browser. Sign out of it before signing in with credentials.' }

  it('is flagged with sessionInUse, so a site tells it from a wrong password by the flag', async () => {
    serve({ [`POST ${TOKEN_URL}`]: () => json(refusal, 409) })
    const auth = await composable()
    await expect(auth.loginWithPassword({ username: 'editor', password: 'sesame' })).rejects.toMatchObject({ sessionInUse: true })
    serve({ [`POST ${TOKEN_URL}`]: () => json({ error: 'invalid_grant', message: 'The user credentials were incorrect.' }, 400) })
    const wrong = await auth.loginWithPassword({ username: 'editor', password: 'wrong' }).catch((error: { sessionInUse?: boolean }) => error)
    expect(wrong).not.toHaveProperty('sessionInUse')
    expect(reload).not.toHaveBeenCalled()
  })

  it('reads on the form as a session to sign out of, never as a wrong password', async () => {
    serve({ [`POST ${TOKEN_URL}`]: () => json(refusal, 409) })
    const onError = vi.fn()
    const wrapper = await mountLogin({ onError })
    await settle()
    await wrapper.find('input[name="name"]').setValue('editor')
    await wrapper.find('input[name="pass"]').setValue('sesame')
    await wrapper.find('form').trigger('submit')
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
    const message = 'A Drupal session is already open in this browser. Sign out of it first.'
    expect(wrapper.find('[role="alert"]').text()).toBe(message)
    expect(onError).toHaveBeenCalledWith(message)
  })
})
