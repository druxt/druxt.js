import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MockInstance } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, resolveComponent } from 'vue'
import { useNuxtApp, useState } from '#imports'
// Auto-imported only when druxt.auth is set, which the typecheck app does not set.
import { DRUXT_AUTH_SIGNED_IN, useDruxtAuth } from '../../packages/core/src/runtime/auth'
import { BASE_URL, drupal, index, json } from '../unit/fake-drupal'
import type { Call } from '../unit/fake-drupal'
import { settle } from './helpers'

enableAutoUnmount(afterEach)

// A sign-in reloads the app on its target, and a signed-in visitor is sent on: recorded here instead.
const { reload, navigate } = vi.hoisted(() => ({ reload: vi.fn(), navigate: vi.fn() }))
mockNuxtImport('reloadNuxtApp', () => reload)
mockNuxtImport('navigateTo', () => navigate)

const SITE = window.location.origin
const SESSION_URL = `${SITE}/api/_druxt/auth/session`
const LOGOUT_URL = `${SITE}/api/_druxt/auth/logout`
// useDruxtAuth()'s own sessionStorage key for the authorize flow in progress.
const FLOW_KEY = 'druxt.auth.flow'

/** The `druxt.auth` options the app's client has, which a test sets as a site's config would. */
const settings = () => useNuxtApp().$druxt.options.auth as { credentials?: boolean, password?: boolean }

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

/** The site's session route, answering as given, with Drupal's token endpoint and the site's sign-out route. */
const serve = (session: (call: Call) => Response = () => new Response(null, { status: 204 }), routes: Record<string, (call: Call) => Response> = {}) => {
  const fake = drupal({ 'GET /jsonapi': index(), [`POST ${SESSION_URL}`]: session, [`POST ${LOGOUT_URL}`]: () => new Response(null, { status: 204 }), ...routes })
  vi.stubGlobal('fetch', fake.fetch)
  return { calls: fake.calls, asked: (url: string) => fake.calls.filter((call) => call.url === url) }
}

let assign: MockInstance<(url: string | URL) => void>
let password: boolean | undefined

beforeEach(() => {
  useNuxtApp().$druxt.auth?.clearTokens()
  useState('druxt-auth-user').value = null
  sessionStorage.clear()
  reload.mockReset()
  navigate.mockReset()
  password = settings().password
  settings().credentials = true
  assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
  delete settings().credentials
  settings().password = password
  delete useNuxtApp().$druxt.auth!.options.logoutUrl
  useNuxtApp().$druxt.auth?.clearTokens()
})

describe('useDruxtAuth().loginWithCredentials()', () => {
  it('has the site\'s server open the Drupal session, then takes the authorize step on the site\'s own origin', async () => {
    // The browser leaves for the authorize step only once the session route has answered.
    const { asked } = serve(() => { expect(assign).not.toHaveBeenCalled(); return new Response(null, { status: 204 }) })
    const auth = await composable()
    expect(auth.credentials).toBe(true)
    await auth.loginWithCredentials({ username: 'editor', password: 'sesame' }, '/account')

    expect(asked(SESSION_URL).map((call) => JSON.parse(String(call.body)))).toEqual([{ username: 'editor', password: 'sesame' }])
    expect(assign).toHaveBeenCalledTimes(1)
    const url = new URL(String(assign.mock.calls[0]![0]))
    // The cookie the server set is the site's, so the authorize request goes through the site's proxy.
    expect(url.origin + url.pathname).toBe(`${SITE}/oauth/authorize`)
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ response_type: 'code', client_id: 'druxt-test', redirect_uri: `${SITE}/callback`, code_challenge_method: 'S256' })
    const flow = JSON.parse(sessionStorage.getItem(FLOW_KEY) || '{}') as Record<string, unknown>
    expect(flow).toMatchObject({ state: url.searchParams.get('state'), redirect: '/account', redirectUri: `${SITE}/callback` })
    // The password is the request's alone: neither the flow nor the address holds it.
    expect([sessionStorage.getItem(FLOW_KEY), String(assign.mock.calls[0]![0])].some((text) => String(text).includes('sesame'))).toBe(false)
  })

  it('sends a later sign-in at Drupal\'s own page to Drupal, whatever the one before chose', async () => {
    serve()
    const auth = await composable()
    await auth.loginWithCredentials({ username: 'editor', password: 'sesame' })
    await auth.loginWithDrupal()
    const [first, second] = assign.mock.calls.map(([url]) => new URL(String(url)))
    expect(first!.origin + first!.pathname).toBe(`${SITE}/oauth/authorize`)
    expect(second!.origin + second!.pathname).toBe(`${BASE_URL}/oauth/authorize`)
  })

  // As druxt-auth 0.x, whose change of strategy ended the Drupal session of the one before it.
  it('has the site close a Drupal session it opened before it sends the visitor to Drupal\'s own page', async () => {
    // The sign-in ignores a sign-out that fails, a failed assertion in the answer included. So the count is read here
    // and checked below.
    let leftBefore: number | undefined
    const { asked } = serve(undefined, { [`POST ${LOGOUT_URL}`]: () => { leftBefore = assign.mock.calls.length; return json({}, 500) } })
    useNuxtApp().$druxt.auth!.options.logoutUrl = LOGOUT_URL
    const auth = await composable()
    await auth.loginWithDrupal()
    expect(asked(LOGOUT_URL)).toHaveLength(1)
    expect(leftBefore).toBe(0)
    // A sign-out that fails keeps no one from signing in.
    expect(assign).toHaveBeenCalledTimes(1)
  })

  it('asks the sign-out route nothing before Drupal\'s own page on a site that opens no Drupal session', async () => {
    delete settings().credentials
    const { asked } = serve()
    useNuxtApp().$druxt.auth!.options.logoutUrl = LOGOUT_URL
    const auth = await composable()
    await auth.loginWithDrupal()
    expect(asked(LOGOUT_URL)).toEqual([])
    expect(assign).toHaveBeenCalledTimes(1)
  })

  it('stops before the authorize step when Drupal refuses the credentials, and starts no flow', async () => {
    serve(() => json({ error: 'drupal_login_refused', message: 'Sorry, unrecognized username or password.' }, 400))
    const auth = await composable()
    await expect(auth.loginWithCredentials({ username: 'editor', password: 'wrong' })).rejects.toMatchObject({ response: { status: 400 } })
    expect(assign).not.toHaveBeenCalled()
    expect(sessionStorage.getItem(FLOW_KEY)).toBeNull()
  })

  it('opens no Drupal session when the browser cannot store the flow', async () => {
    const { asked } = serve()
    const auth = await composable()
    const storage = sessionStorage
    vi.stubGlobal('sessionStorage', { getItem: () => null, removeItem: () => {}, setItem: () => { throw new Error('QuotaExceededError') } })
    try {
      await expect(auth.loginWithCredentials({ username: 'editor', password: 'sesame' })).rejects.toThrow('QuotaExceededError')
    } finally {
      vi.stubGlobal('sessionStorage', storage)
    }
    expect(asked(SESSION_URL)).toEqual([])
    expect(assign).not.toHaveBeenCalled()
  })

  // Two forms on one page have a `busy` each, so one sign-in can start while the other waits on the site's server.
  it.each(['loginWithDrupal', 'loginWithCredentials'] as const)('keeps the flow of the address the visitor goes to when two sign-ins overlap, with %s', async (method) => {
    const answers: Array<() => void> = []
    const waiting = () => new Promise<Response>((resolve) => { answers.push(() => resolve(new Response(null, { status: 204 }))) }) as unknown as Response
    serve(waiting, { [`POST ${LOGOUT_URL}`]: waiting })
    useNuxtApp().$druxt.auth!.options.logoutUrl = LOGOUT_URL
    const auth = await composable()
    const signIn = (redirect: string) => method === 'loginWithDrupal' ? auth.loginWithDrupal(redirect) : auth.loginWithCredentials({ username: 'editor', password: 'sesame' }, redirect)
    /** The flow in the browser's storage, as the callback reads it. */
    const flow = () => JSON.parse(sessionStorage.getItem(FLOW_KEY) || '{}') as { state?: string, redirect?: string }
    const first = signIn('/first')
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    const second = signIn('/second')
    await vi.waitFor(() => expect(answers).toHaveLength(2))
    for (const [index, [done, redirect]] of ([[first, '/first'], [second, '/second']] as const).entries()) {
      answers[index]!()
      await done
      const state = new URL(String(assign.mock.calls[index]![0])).searchParams.get('state')
      expect(flow()).toMatchObject({ state, redirect })
    }
  })

  it('leaves the flow of a sign-in that is on its way to Drupal when an earlier one is refused', async () => {
    let refuse!: () => void
    serve(() => new Promise<Response>((resolve) => { refuse = () => resolve(json({ error: 'drupal_login_refused' }, 400)) }) as unknown as Response)
    const auth = await composable()
    const refused = auth.loginWithCredentials({ username: 'editor', password: 'wrong' })
    await vi.waitFor(() => expect(refuse).toBeDefined())
    await auth.loginWithDrupal('/account')
    const flow = sessionStorage.getItem(FLOW_KEY)
    refuse()
    await expect(refused).rejects.toMatchObject({ response: { status: 400 } })
    expect(sessionStorage.getItem(FLOW_KEY)).toBe(flow)
    expect(JSON.parse(flow!)).toMatchObject({ redirect: '/account' })
  })

  it('flags a Drupal session already open in the browser, and never takes the authorize step as its owner', async () => {
    serve(() => json({ error: 'session_in_use', message: 'A Drupal session is already open in this browser. Sign out of it before signing in with credentials.' }, 409))
    const auth = await composable()
    await expect(auth.loginWithCredentials({ username: 'editor', password: 'sesame' })).rejects.toMatchObject({ sessionInUse: true })
    expect(assign).not.toHaveBeenCalled()
  })

  it('refuses while signed in, with a DRUXT_AUTH_SIGNED_IN error, and sends nothing', async () => {
    const { asked } = serve()
    useNuxtApp().$druxt.auth!.setTokens({ access_token: 'access-one' }, 'druxt-test')
    const auth = await composable()
    await expect(auth.loginWithCredentials({ username: 'other', password: 'sesame' })).rejects.toMatchObject({ name: DRUXT_AUTH_SIGNED_IN })
    expect(asked(SESSION_URL)).toEqual([])
    expect(assign).not.toHaveBeenCalled()
  })

  it('rejects with the option\'s name on a site without auth.credentials, and sends the password nowhere', async () => {
    delete settings().credentials
    const { calls } = serve()
    const auth = await composable()
    expect(auth.credentials).toBe(false)
    await expect(auth.loginWithCredentials({ username: 'editor', password: 'sesame' })).rejects.toThrow('druxt.auth.credentials')
    expect(calls.filter((call) => call.method === 'POST')).toEqual([])
    expect(assign).not.toHaveBeenCalled()
  })
})

describe('DruxtAuthLogin, with auth.credentials', () => {
  it('shows the fields with no password grant, and signs in through Drupal\'s authorize step', async () => {
    settings().password = false
    const { asked } = serve()
    const onSubmit = vi.fn()
    const onSuccess = vi.fn()
    const wrapper = await mountLogin({ onSubmit, onSuccess })
    await settle()
    await wrapper.find('input[name="name"]').setValue('editor')
    await wrapper.find('input[name="pass"]').setValue('sesame')
    await wrapper.find('form').trigger('submit')
    await vi.waitFor(() => expect(assign).toHaveBeenCalledTimes(1))

    expect(asked(SESSION_URL).map((call) => JSON.parse(String(call.body)))).toEqual([{ username: 'editor', password: 'sesame' }])
    expect(new URL(String(assign.mock.calls[0]![0])).origin).toBe(SITE)
    expect(onSubmit).toHaveBeenCalledWith({ name: 'editor' })
    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalled())
  })

  it('signs in with the password grant where the site has both, as before', async () => {
    const { asked } = serve(undefined, {
      [`POST ${SITE}/api/_druxt/auth/token`]: () => json({ access_token: 'access-one', token_type: 'Bearer' }),
      'GET /oauth/userinfo': () => json({ sub: '1', name: 'Editor' }),
    })
    const wrapper = await mountLogin()
    await settle()
    await wrapper.find('input[name="name"]').setValue('editor')
    await wrapper.find('input[name="pass"]').setValue('sesame')
    await wrapper.find('form').trigger('submit')
    await vi.waitFor(() => expect(reload).toHaveBeenCalled())
    expect(asked(SESSION_URL)).toEqual([])
    expect(assign).not.toHaveBeenCalled()
  })

  it('tells a wrapper whether the form takes a username and password, by either sign-in', async () => {
    serve()
    const components = useNuxtApp().vueApp._context.components
    components.DruxtAuthLoginDefault = defineComponent({
      props: ['capabilities'],
      setup: (props) => () => h('p', { class: 'site-capabilities' }, JSON.stringify(props.capabilities)),
    })
    const seen = async () => {
      const wrapper = await mountLogin()
      await settle()
      const capabilities = JSON.parse(wrapper.find('.site-capabilities').text()) as Record<string, boolean>
      wrapper.unmount()
      return capabilities
    }
    try {
      settings().password = false
      expect(await seen()).toMatchObject({ credentials: true, password: false, drupal: true })
      settings().password = true
      expect(await seen()).toMatchObject({ credentials: true, password: true, drupal: true })
      delete settings().credentials
      expect(await seen()).toMatchObject({ credentials: true, password: true })
      settings().password = false
      expect(await seen()).toMatchObject({ credentials: false, password: false, drupal: true })
    } finally {
      delete components.DruxtAuthLoginDefault
    }
  })
})

describe('useDruxtAuth().handleCallback(), after a sign-in that opened a Drupal session', () => {
  const startFlow = (flow: Record<string, unknown> = {}) => sessionStorage.setItem(FLOW_KEY, JSON.stringify({ state: 'expected-state', verifier: 'the-verifier', redirect: '/account', redirectUri: `${SITE}/callback`, ...flow }))
  const refusing = { 'POST /oauth/token': () => json({ error: 'invalid_grant', error_description: 'The authorization code is invalid.' }, 400) }

  it('ends the Drupal session when Drupal refuses the code, as the sign-in has failed', async () => {
    const { asked } = serve(undefined, refusing)
    // The client options name the sign-out route for a site that opens a Drupal session.
    useNuxtApp().$druxt.auth!.options.logoutUrl = LOGOUT_URL
    startFlow({ session: true })
    const auth = await composable()
    await expect(auth.handleCallback({ code: 'the-code', state: 'expected-state' })).rejects.toMatchObject({ response: { status: 400 } })
    expect(asked(LOGOUT_URL)).toHaveLength(1)
    expect(reload).not.toHaveBeenCalled()
  })

  // Simple OAuth answers the authorize step this way when the visitor's role may not grant codes, or the visitor denied.
  it('ends the Drupal session when Drupal sends the visitor back with an error, and says that Drupal refused', async () => {
    const { asked, calls } = serve()
    useNuxtApp().$druxt.auth!.options.logoutUrl = LOGOUT_URL
    startFlow({ session: true })
    const auth = await composable()
    const refused = auth.handleCallback({ state: 'expected-state', error: 'access_denied', error_description: 'The resource owner or authorization server denied the request.' })
    await expect(refused).rejects.toThrow('Drupal refused the sign-in: The resource owner or authorization server denied the request.')
    await expect(refused).rejects.toMatchObject({ error: 'access_denied' })
    await expect(refused).rejects.not.toMatchObject({ name: 'DruxtAuthCallbackRefused' })
    expect(asked(LOGOUT_URL)).toHaveLength(1)
    expect(calls.filter((call) => call.url.endsWith('/oauth/token'))).toEqual([])
    expect(reload).not.toHaveBeenCalled()
  })

  // Drupal answers with a code or an error. A filter on the way can take the code out, and a repeated one is a list.
  it('ends the Drupal session when the callback has the sign-in\'s own state and no code', async () => {
    for (const query of [{ state: 'expected-state' }, { state: 'expected-state', code: ['one', 'two'] }]) {
      const { asked } = serve()
      useNuxtApp().$druxt.auth!.options.logoutUrl = LOGOUT_URL
      startFlow({ session: true })
      const auth = await composable()
      await expect(auth.handleCallback(query)).rejects.toMatchObject({ name: 'DruxtAuthCallbackRefused' })
      expect(asked(LOGOUT_URL), JSON.stringify(query)).toHaveLength(1)
    }
  })

  it('ends no session for a callback this browser did not start, with an error or with nothing', async () => {
    for (const query of [{ state: 'another-state', error: 'access_denied' }, { state: 'another-state' }, {}]) {
      const { asked } = serve()
      useNuxtApp().$druxt.auth!.options.logoutUrl = LOGOUT_URL
      startFlow({ session: true })
      const auth = await composable()
      await expect(auth.handleCallback(query)).rejects.toMatchObject({ name: 'DruxtAuthCallbackRefused' })
      expect(asked(LOGOUT_URL), JSON.stringify(query)).toEqual([])
    }
  })

  it('asks the sign-out route nothing for a sign-in made on Drupal\'s own page', async () => {
    const { asked } = serve(undefined, refusing)
    useNuxtApp().$druxt.auth!.options.logoutUrl = LOGOUT_URL
    startFlow()
    const auth = await composable()
    await expect(auth.handleCallback({ code: 'the-code', state: 'expected-state' })).rejects.toMatchObject({ response: { status: 400 } })
    expect(asked(LOGOUT_URL)).toEqual([])
  })
})
