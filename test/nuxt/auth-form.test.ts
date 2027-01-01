import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, resolveComponent } from 'vue'
import { useNuxtApp, useState } from '#imports'
import { drupal, index, json } from '../unit/fake-drupal'
import type { Call } from '../unit/fake-drupal'
import { matchAnyPath, settle } from './helpers'

enableAutoUnmount(afterEach)

// A sign-in reloads the app on its target: recorded here instead.
const { reload } = vi.hoisted(() => ({ reload: vi.fn() }))
mockNuxtImport('reloadNuxtApp', () => reload)

const TOKEN_URL = `${window.location.origin}/api/_druxt/auth/token`
const DENIED = 'Check the username and password, then try again. Repeated attempts are blocked for a while.'
const UNAVAILABLE = 'Sign-in is unavailable right now. Try again later.'

/** The `druxt.auth` options the app's client has, which a test sets as a site's config would. */
const settings = () => useNuxtApp().$druxt.options.auth as { password?: boolean }

const mountLogin = (props: Record<string, unknown> = {}, route?: string) => mountSuspended(defineComponent({
  setup: () => () => h(resolveComponent('DruxtAuthLogin'), props),
}), route ? { route } : {})

/** The site's token route, answering as given, and the sign-ins it was asked for, as their form fields. */
const serve = (token: (call: Call) => Response | Promise<Response> = () => json({ access_token: 'access-one', token_type: 'Bearer' })) => {
  const fake = drupal({ 'GET /jsonapi': index(), [`POST ${TOKEN_URL}`]: token, 'GET /oauth/userinfo': () => json({ sub: '1', name: 'Editor' }) })
  vi.stubGlobal('fetch', fake.fetch)
  return () => fake.calls.filter((call) => call.url === TOKEN_URL).map((call) => Object.fromEntries(call.body as URLSearchParams))
}

/** Types a username and password into the form, and submits it. */
const submit = async (wrapper: Awaited<ReturnType<typeof mountLogin>>, name = 'editor', pass = 'sesame') => {
  await wrapper.find('input[name="name"]').setValue(name)
  await wrapper.find('input[name="pass"]').setValue(pass)
  await wrapper.find('form').trigger('submit')
}

let password: boolean | undefined

beforeEach(() => {
  useNuxtApp().$druxt.auth?.clearTokens()
  useState('druxt-auth-user').value = null
  sessionStorage.clear()
  reload.mockReset()
  password = settings().password
})
afterEach(() => {
  vi.restoreAllMocks()
  settings().password = password
  useNuxtApp().$druxt.auth?.clearTokens()
})

describe('DruxtAuthLogin\'s password form', () => {
  it('sends the username and the password typed, under the names the grant has for them', async () => {
    const asked = serve()
    const wrapper = await mountLogin()
    await settle()
    await submit(wrapper, 'editor', 'sesame')
    await vi.waitFor(() => expect(reload).toHaveBeenCalled())
    expect(asked()).toEqual([expect.objectContaining({ grant_type: 'password', username: 'editor', password: 'sesame' })])
  })

  // With `method="post"` on the form, a submit the page does not prevent posts the password to the page's own URL.
  it('prevents the browser\'s own submit of the form, which would reload the page', async () => {
    serve()
    const wrapper = await mountLogin()
    await settle()
    const event = new Event('submit', { bubbles: true, cancelable: true })
    wrapper.find('form').element.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  })

  it('makes one sign-in however often the form is submitted while it runs', async () => {
    let answer!: (response: Response) => void
    const asked = serve(() => new Promise<Response>((resolve) => { answer = resolve }))
    const wrapper = await mountLogin()
    await settle()
    await submit(wrapper)
    await wrapper.find('form').trigger('submit')
    await wrapper.find('form').trigger('submit')
    await settle(() => expect(wrapper.find('button[type="submit"]').attributes('disabled')).toBeDefined())
    expect(asked()).toHaveLength(1)
    answer(json({ access_token: 'access-one', token_type: 'Bearer' }))
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
  })

  // A wrapper, or a template in the slot, holds the same object the form does.
  it('empties the password a wrapper was given once the sign-in succeeds, and keeps the name', async () => {
    serve()
    let given: { name: string, pass: string } | undefined
    const components = useNuxtApp().vueApp._context.components
    components.DruxtAuthLoginDefault = defineComponent({
      props: ['credentials', 'submit'],
      setup: (props) => {
        given = props.credentials as { name: string, pass: string }
        return () => h('button', { class: 'site-submit', onClick: () => (props.submit as () => void)() })
      },
    })
    try {
      const onSuccess = vi.fn()
      const wrapper = await mountLogin({ onSuccess })
      await settle()
      Object.assign(given!, { name: 'editor', pass: 'sesame' })
      await wrapper.find('.site-submit').trigger('click')
      await vi.waitFor(() => expect(onSuccess).toHaveBeenCalled())
      expect(given).toEqual({ name: 'editor', pass: '' })
    } finally {
      delete components.DruxtAuthLoginDefault
    }
  })

  // Drupal answers 400 for a name with no account, and another status once an account trips its flood control. A
  // message for each status would say which names are real.
  it('reads an account Drupal does not have and one it has locked the same, and repeats nothing Drupal said', async () => {
    const shown: string[] = []
    for (const refusal of [
      json({ error: 'invalid_grant', message: 'Sorry, unrecognized username or password.' }, 400),
      json({ error: 'too_many_requests', message: 'There have been more than 5 failed login attempts for this account. It is temporarily blocked.' }, 429),
      json({ error: 'invalid_credentials', message: 'The user credentials were incorrect.' }, 401),
    ]) {
      serve(() => refusal)
      const wrapper = await mountLogin()
      await settle()
      await submit(wrapper, 'editor', 'wrong')
      await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
      shown.push(wrapper.find('[role="alert"]').text())
      wrapper.unmount()
    }
    expect(shown).toEqual([DENIED, DENIED, DENIED])
  })

  // Drupal's JSON login answers 403 for a blocked address or account.
  it.each([400, 401, 403, 429])('reads a %i as a refused username or password', async (status) => {
    serve(() => json({ error: 'drupal_login_refused' }, status))
    const wrapper = await mountLogin()
    await settle()
    await submit(wrapper, 'editor', 'wrong')
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
    expect(wrapper.find('[role="alert"]').text()).toBe(DENIED)
  })

  // The password can be right. The site's token route answers 500 when it cannot reach Drupal, and passes on Drupal's own 5xx.
  it.each<[string, () => Response]>([
    ['a 500', () => json({ statusCode: 500, message: 'Server Error' }, 500)],
    ['a 502 with no error', () => json({}, 502)],
    ['a 503', () => json({ message: 'Service unavailable' }, 503)],
    ['a 504 page', () => new Response('<!doctype html><html></html>', { status: 504, headers: { 'Content-Type': 'text/html' } })],
    ['a 503 whose message says access_denied', () => json({ message: 'access_denied' }, 503)],
    ['no answer', () => { throw new TypeError('Failed to fetch') }],
  ])('reads %s as a sign-in that is unavailable, never as a wrong password', async (_name, answer) => {
    serve(answer)
    const onError = vi.fn()
    const wrapper = await mountLogin({ onError })
    await settle()
    await submit(wrapper)
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
    expect(wrapper.find('[role="alert"]').text()).toBe(UNAVAILABLE)
    expect(onError).toHaveBeenCalledWith(UNAVAILABLE)
  })

  it.each([
    { error: 'access_denied', message: 'The resource owner or authorization server denied the request.' },
    { error: 'access_denied' },
    { error: 'invalid_request', message: 'The authorization server denied the request for this account.' },
  ])('reads a refused authorization, $error, as an account that may not sign in here, never as a wrong password', async (body) => {
    serve(() => json(body, 401))
    const onError = vi.fn()
    const wrapper = await mountLogin({ onError })
    await settle()
    await submit(wrapper)
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
    expect(wrapper.find('[role="alert"]').text()).toBe('This account is not permitted to sign in here.')
    expect(onError).toHaveBeenCalledWith('This account is not permitted to sign in here.')
  })

  // Drupal's answer when it has no module for the password grant, or the Consumer does not allow it.
  it.each([
    { error: 'unsupported_grant_type', message: 'The authorization grant type is not supported by the authorization server.' },
    { error: 'unauthorized_client', message: 'The authenticated client is not authorized to use this authorization grant type.' },
  ])('reads $error as a sign-in the site does not offer, never as a wrong password', async (body) => {
    serve(() => json(body, 400))
    const onError = vi.fn()
    const wrapper = await mountLogin({ onError })
    await settle()
    await submit(wrapper)
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
    expect(wrapper.find('[role="alert"]').text()).toBe('Drupal does not take this sign-in from this site, so no password can work here.')
  })

  // The `druxt-auth` middleware sends a signed-out visitor to the login page with the page they asked for.
  it('signs in on the page in the redirect query, where the visitor was going', async () => {
    serve()
    matchAnyPath()
    const wrapper = await mountLogin({}, `/user/login?redirect=${encodeURIComponent('/account?tab=edits')}`)
    await settle()
    await submit(wrapper)
    await vi.waitFor(() => expect(reload).toHaveBeenCalledWith({ path: '/account?tab=edits', force: true }))
  })
})

describe('DruxtAuthLogin, on a site with no username and password sign-in', () => {
  beforeEach(() => {
    settings().password = false
  })

  it('renders no field that would fail, and the way to Drupal\'s own sign-in', async () => {
    serve()
    const wrapper = await mountLogin()
    await settle()
    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.findAll('input')).toHaveLength(0)
    expect(wrapper.find('button.druxt-auth-login__drupal').text()).toBe('Sign in with Drupal')
  })

  it('tells a wrapper that the form takes no credentials', async () => {
    serve()
    const components = useNuxtApp().vueApp._context.components
    components.DruxtAuthLoginDefault = defineComponent({
      props: ['capabilities'],
      setup: (props) => () => h('p', { class: 'site-capabilities' }, JSON.stringify(props.capabilities)),
    })
    try {
      const wrapper = await mountLogin()
      await settle()
      expect(JSON.parse(wrapper.find('.site-capabilities').text())).toEqual({ password: false, drupal: true, credentials: false, resetPassword: false })
    } finally {
      delete components.DruxtAuthLoginDefault
    }
  })
})
