import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MockInstance } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, resolveComponent } from 'vue'
import { useNuxtApp, useState } from '#imports'
import { BASE_URL, drupal, index, json } from '../unit/fake-drupal'
import { settle } from './helpers'

enableAutoUnmount(afterEach)

const { reload } = vi.hoisted(() => ({ reload: vi.fn() }))
mockNuxtImport('reloadNuxtApp', () => reload)

const SITE = window.location.origin
const TOKEN_URL = `${SITE}/api/_druxt/auth/token`
const SESSION_URL = `${SITE}/api/_druxt/auth/session`

/** The `druxt.auth` options the app's client has, which a test sets as a site's config would. */
const settings = () => useNuxtApp().$druxt.options.auth as { credentials?: boolean, password?: boolean }

const mountLogin = (props: Record<string, unknown> = {}) => mountSuspended(defineComponent({
  setup: () => () => h(resolveComponent('DruxtAuthLogin'), props),
}))

let assign: MockInstance<(url: string | URL) => void>
let password: boolean | undefined
let calls: ReturnType<typeof drupal>['calls']

beforeEach(() => {
  useNuxtApp().$druxt.auth?.clearTokens()
  useState('druxt-auth-user').value = null
  sessionStorage.clear()
  reload.mockReset()
  password = settings().password
  assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
  const fake = drupal({
    'GET /jsonapi': index(),
    [`POST ${TOKEN_URL}`]: () => json({ access_token: 'access-one', token_type: 'Bearer' }),
    [`POST ${SESSION_URL}`]: () => new Response(null, { status: 204 }),
    'GET /oauth/userinfo': () => json({ sub: '1', name: 'Editor' }),
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
})
afterEach(() => {
  vi.restoreAllMocks()
  delete settings().credentials
  settings().password = password
  useNuxtApp().$druxt.auth?.clearTokens()
})

/** What the form shows: its fields, and the button for Drupal's own sign-in page. */
const shown = (wrapper: Awaited<ReturnType<typeof mountLogin>>) => ({
  fields: wrapper.findAll('form input').length,
  drupal: wrapper.find('button.druxt-auth-login__drupal').exists(),
})

describe('DruxtAuthLogin\'s strategy prop', () => {
  it('is a prop of the form, as in 0.x', async () => {
    const wrapper = await mountLogin({ strategy: 'drupal-password' })
    await settle()
    expect(wrapper.findComponent({ name: 'DruxtAuthLogin' }).props('strategy')).toBe('drupal-password')
  })

  it('shows the password form alone for drupal-password, and signs in with the password grant', async () => {
    settings().credentials = true
    const wrapper = await mountLogin({ strategy: 'drupal-password' })
    await settle()
    expect(shown(wrapper)).toEqual({ fields: 2, drupal: false })
    await wrapper.find('input[name="name"]').setValue('editor')
    await wrapper.find('input[name="pass"]').setValue('sesame')
    await wrapper.find('form').trigger('submit')
    await vi.waitFor(() => expect(reload).toHaveBeenCalled())
    expect(calls.filter((call) => call.method === 'POST').map((call) => call.url)).toEqual([TOKEN_URL])
  })

  it('shows Drupal\'s own sign-in for drupal-authorization_code, and no fields that would fail', async () => {
    const wrapper = await mountLogin({ strategy: 'drupal-authorization_code' })
    await settle()
    expect(shown(wrapper)).toEqual({ fields: 0, drupal: true })
    await wrapper.find('button.druxt-auth-login__drupal').trigger('click')
    await vi.waitFor(() => expect(assign).toHaveBeenCalled())
    expect(String(assign.mock.calls[0]![0]).startsWith(`${BASE_URL}/oauth/authorize?`)).toBe(true)
  })

  it('signs in through Drupal\'s authorize step for drupal-authorization_code with auth.credentials, though the site has the password grant', async () => {
    settings().credentials = true
    const wrapper = await mountLogin({ strategy: 'drupal-authorization_code' })
    await settle()
    expect(shown(wrapper)).toEqual({ fields: 2, drupal: true })
    await wrapper.find('input[name="name"]').setValue('editor')
    await wrapper.find('input[name="pass"]').setValue('sesame')
    await wrapper.find('form').trigger('submit')
    await vi.waitFor(() => expect(assign).toHaveBeenCalled())
    expect(calls.filter((call) => call.method === 'POST').map((call) => call.url)).toEqual([SESSION_URL])
    expect(String(assign.mock.calls[0]![0]).startsWith(`${SITE}/oauth/authorize?`)).toBe(true)
  })

  it('offers each sign-in the site has when it is unset, or names no strategy of Druxt\'s', async () => {
    for (const props of [{}, { strategy: 'site-own' }]) {
      const wrapper = await mountLogin(props)
      await settle()
      expect(shown(wrapper), JSON.stringify(props)).toEqual({ fields: 2, drupal: true })
      wrapper.unmount()
    }
    settings().password = false
    const wrapper = await mountLogin()
    await settle()
    expect(shown(wrapper)).toEqual({ fields: 0, drupal: true })
  })
})

describe('DruxtAuthLogin\'s wrapper', () => {
  /** Registers a wrapper that says which it is, and returns what the form rendered with it. */
  const rendered = async (names: string[], props: Record<string, unknown> = {}) => {
    const components = useNuxtApp().vueApp._context.components
    for (const name of names) components[name] = defineComponent({ setup: () => () => h('p', { class: 'site-wrapper' }, name) })
    try {
      const wrapper = await mountLogin(props)
      await settle()
      const text = wrapper.find('.site-wrapper').exists() ? wrapper.find('.site-wrapper').text() : undefined
      wrapper.unmount()
      return text
    } finally {
      for (const name of names) delete components[name]
    }
  }
  const all = ['DruxtAuthLoginDrupalAuthorizationCode', 'DruxtAuthLoginDrupalPassword', 'DruxtAuthLoginDefault']

  it('is the one named after the strategy, before the default one', async () => {
    expect(await rendered(all, { strategy: 'drupal-authorization_code' })).toBe('DruxtAuthLoginDrupalAuthorizationCode')
    expect(await rendered(all, { strategy: 'drupal-password' })).toBe('DruxtAuthLoginDrupalPassword')
    expect(await rendered(['DruxtAuthLoginDrupalPassword', 'DruxtAuthLoginDefault'], { strategy: 'drupal-authorization_code' })).toBe('DruxtAuthLoginDefault')
  })

  // A 0.x site themed its form with `DruxtAuthLoginDrupalAuthorizationCode`, and rendered `<DruxtAuthLogin />`.
  it('is the one named after the sign-in the fields make, with no strategy prop', async () => {
    expect(await rendered(all)).toBe('DruxtAuthLoginDrupalPassword')
    settings().password = false
    expect(await rendered(all)).toBe('DruxtAuthLoginDrupalAuthorizationCode')
    expect(await rendered(['DruxtAuthLoginDefault'])).toBe('DruxtAuthLoginDefault')
  })

  it('is the signed-in one for a signed-in visitor, whatever the strategy', async () => {
    useNuxtApp().$druxt.auth!.setTokens({ access_token: 'access-one' }, 'druxt-test')
    expect(await rendered([...all, 'DruxtAuthLoginSignedIn'], { strategy: 'drupal-authorization_code' })).toBe('DruxtAuthLoginSignedIn')
    expect(await rendered(all, { strategy: 'drupal-authorization_code' })).toBeUndefined()
  })
})
