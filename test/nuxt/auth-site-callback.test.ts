import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import { useNuxtApp, useRouter, useState } from '#imports'
import type { DruxtClient } from '@druxt/client'
// Auto-imported only when druxt.auth is set, which the typecheck app does not set.
import { DRUXT_AUTH_CALLBACK_REFUSED, useDruxtAuth } from '../../packages/core/src/runtime/auth'
import plugin from '../../packages/core/src/runtime/plugins/druxt'
import { drupal, index, json } from '../unit/fake-drupal'
import type { Call } from '../unit/fake-drupal'

// A sign-in reloads the app on its target: recorded here instead.
const { reload } = vi.hoisted(() => ({ reload: vi.fn() }))
mockNuxtImport('reloadNuxtApp', () => reload)

const SITE = window.location.origin
const FLOW_KEY = 'druxt.auth.flow'
// The site's own callback page, at the path its `druxt.auth.callback` names.
const CALLBACK = '/druxt-test-site-callback'

let calls: Call[]
const tokenRequests = () => calls.filter((call) => call.method === 'POST' && call.url.endsWith('/oauth/token'))
const settings = () => useNuxtApp().$druxt.options.auth as unknown as { callback: string }
const startFlow = (flow: Record<string, unknown> = {}) => sessionStorage.setItem(FLOW_KEY, JSON.stringify({ state: 'expected-state', verifier: 'the-verifier', redirect: '/account', redirectUri: `${SITE}${CALLBACK}`, ...flow }))
/** Starts the app again on the page it is on, as a page load does: each plugin's `app:mounted` hook runs. */
const mounted = () => useNuxtApp().callHook('app:mounted', useNuxtApp().vueApp)

let callback: string

beforeEach(async () => {
  useNuxtApp().$druxt.auth?.clearTokens()
  useState('druxt-auth-user').value = null
  sessionStorage.clear()
  reload.mockReset()
  callback = settings().callback
  settings().callback = CALLBACK
  const router = useRouter()
  if (!router.hasRoute('site-callback')) router.addRoute({ name: 'site-callback', path: CALLBACK, component: { render: () => h('p', 'The site\'s own callback page') } })
  const fake = drupal({
    'GET /jsonapi': index(),
    'POST /oauth/token': () => json({ access_token: 'code-access', refresh_token: 'code-refresh', token_type: 'Bearer', expires_in: 300 }),
    'GET /oauth/userinfo': () => json({ sub: '1', name: 'Editor' }),
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
})
afterEach(async () => {
  settings().callback = callback
  await useRouter().push('/')
  useNuxtApp().$druxt.auth?.clearTokens()
  vi.restoreAllMocks()
})

// With druxt-auth 0.x, nuxt/auth exchanged the code for whatever page was at the callback path.
describe('a callback page of the site\'s own', () => {
  it('finishes the sign-in as the app starts on it, with no code of the page\'s own', async () => {
    startFlow()
    await useRouter().push(`${CALLBACK}?code=the-code&state=expected-state`)
    await mounted()
    await vi.waitFor(() => expect(reload).toHaveBeenCalledWith({ path: '/account', force: true }))
    expect(tokenRequests().map((call) => Object.fromEntries(call.body as URLSearchParams))).toEqual([expect.objectContaining({ grant_type: 'authorization_code', code: 'the-code', code_verifier: 'the-verifier' })])
    expect(useNuxtApp().$druxt.auth!.loggedIn).toBe(true)
  })

  it('exchanges the code once when the page calls handleCallback() itself as well, and gives the page the same outcome', async () => {
    startFlow()
    let auth: ReturnType<typeof useDruxtAuth> | undefined
    // Mounting goes to the front page, so the callback page is opened after it.
    await mountSuspended(defineComponent({ setup() { auth = useDruxtAuth(); return () => h('p') } }))
    await useRouter().push(`${CALLBACK}?code=the-code&state=expected-state`)
    // Drupal's answer waits until the plugin has asked too. The plugin logs a callback refused to it.
    const warn = vi.spyOn(useNuxtApp().$druxt.log, 'warn').mockImplementation(() => {})
    const answer = globalThis.fetch
    let release = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
      if (String(args[0]).endsWith('/oauth/token')) await held
      return answer(...args)
    })
    const own = auth!.handleCallback({ code: 'the-code', state: 'expected-state' })
    const started = mounted()
    await new Promise((resolve) => { setTimeout(resolve, 20) })
    release()
    await started
    expect(useRouter().currentRoute.value.path).toBe(CALLBACK)
    await expect(own).resolves.toBeUndefined()
    expect(warn).not.toHaveBeenCalled()
    expect(tokenRequests()).toHaveLength(1)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('logs a callback it refuses for the developer, and leaves the page as the site wrote it', async () => {
    const warn = vi.spyOn(useNuxtApp().$druxt.log, 'warn').mockImplementation(() => {})
    await useRouter().push(`${CALLBACK}?code=the-code&state=forged-state`)
    await mounted()
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1))
    expect(String(warn.mock.calls[0]![0])).toContain('The sign-in did not come from this site, or was already used.')
    expect(tokenRequests()).toEqual([])
    expect(reload).not.toHaveBeenCalled()
    // The page's own call still learns why, by the error's name.
    let auth: ReturnType<typeof useDruxtAuth> | undefined
    await mountSuspended(defineComponent({ setup() { auth = useDruxtAuth(); return () => h('p') } }))
    await expect(auth!.handleCallback({ code: 'the-code', state: 'forged-state' })).rejects.toMatchObject({ name: DRUXT_AUTH_CALLBACK_REFUSED })
  })

  it('ends a sign-in that Drupal refused, with the Drupal session it opened, and logs why for the developer', async () => {
    const warn = vi.spyOn(useNuxtApp().$druxt.log, 'warn').mockImplementation(() => {})
    const logoutUrl = `${SITE}/api/_druxt/auth/logout`
    const fake = drupal({ [`POST ${logoutUrl}`]: () => new Response(null, { status: 204 }) })
    vi.stubGlobal('fetch', fake.fetch)
    useNuxtApp().$druxt.auth!.options.logoutUrl = logoutUrl
    try {
      startFlow({ session: true })
      await useRouter().push(`${CALLBACK}?error=access_denied&state=expected-state`)
      await mounted()
      await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1))
      expect(String(warn.mock.calls[0]![0])).toContain('Drupal refused the sign-in: access_denied')
      expect(fake.calls.map((call) => `${call.method} ${call.url}`)).toEqual([`POST ${logoutUrl}`])
      expect(sessionStorage.getItem(FLOW_KEY)).toBeNull()
      expect(reload).not.toHaveBeenCalled()
    } finally {
      delete useNuxtApp().$druxt.auth!.options.logoutUrl
    }
  })

  it('is left alone on any other page, and with no answer of Drupal\'s in its query', async () => {
    startFlow()
    await useRouter().push('/?code=the-code&state=expected-state')
    await mounted()
    await useRouter().push(`${CALLBACK}?error=mine`)
    await mounted()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(tokenRequests()).toEqual([])
    expect(sessionStorage.getItem(FLOW_KEY)).not.toBeNull()
  })
})

// A page with no server render for this visitor: the browser is signed in by its cookies, and the page has no user.
describe('the core plugin, in a browser signed in by its cookies', () => {
  const start = () => useNuxtApp().runWithContext(() => (plugin as unknown as { setup: (nuxtApp: unknown) => Promise<{ provide: { druxt: DruxtClient } }> }).setup(useNuxtApp()))

  it('reads the signed-in user as the app starts, when the page came with none', async () => {
    document.cookie = 'druxt.auth.access_token=access-one; path=/'
    try {
      const { provide } = await start()
      expect(provide.druxt.auth!.loggedIn).toBe(true)
      await vi.waitFor(() => expect(useState('druxt-auth-user').value).toEqual({ sub: '1', name: 'Editor' }))
      expect(calls.filter((call) => call.url.endsWith('/oauth/userinfo'))).toHaveLength(1)
    } finally {
      document.cookie = 'druxt.auth.access_token=; path=/; max-age=0'
    }
  })

  it('asks Drupal for no user when nobody is signed in', async () => {
    await start()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(calls.filter((call) => call.url.endsWith('/oauth/userinfo'))).toEqual([])
    expect(useState('druxt-auth-user').value).toBeNull()
  })
})
