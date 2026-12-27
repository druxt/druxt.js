import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, resolveComponent } from 'vue'
import { useNuxtApp, useState } from '#imports'
// Auto-imported only when druxt.auth is set, which the typecheck app does not set.
import { useDruxtAuth } from '../../packages/core/src/runtime/auth'
import { drupal, index } from '../unit/fake-drupal'
import type { Call } from '../unit/fake-drupal'
import { settle } from './helpers'

enableAutoUnmount(afterEach)

const RESET_URL = `${window.location.origin}/api/_druxt/auth/password`

/** The `druxt.auth` options the app's client has, which a test sets as a site's config would. */
const settings = () => useNuxtApp().$druxt.options.auth as { passwordReset?: boolean, password?: boolean }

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

/** The site's reset route, answering as given, and what it was asked. */
const serve = (answer: (call: Call) => Response = () => new Response(null, { status: 204 })) => {
  const fake = drupal({ 'GET /jsonapi': index(), [`POST ${RESET_URL}`]: answer })
  vi.stubGlobal('fetch', fake.fetch)
  return { calls: fake.calls, asked: () => fake.calls.filter((call) => call.url === RESET_URL) }
}

beforeEach(() => {
  useNuxtApp().$druxt.auth?.clearTokens()
  useState('druxt-auth-user').value = null
  settings().passwordReset = true
})
afterEach(() => {
  vi.restoreAllMocks()
  delete settings().passwordReset
  useNuxtApp().$druxt.auth?.clearTokens()
})

describe('useDruxtAuth().resetPassword()', () => {
  it('asks the site\'s reset route by mail for an address, and by name for anything else', async () => {
    const { asked } = serve()
    const auth = await composable()
    expect(auth.passwordReset).toBe(true)
    await auth.resetPassword('editor@example.com')
    await auth.resetPassword('editor')
    expect(asked().map((call) => JSON.parse(String(call.body)))).toEqual([{ mail: 'editor@example.com' }, { name: 'editor' }])
    expect(asked().every((call) => call.method === 'POST' && call.headers['Content-Type'] === 'application/json')).toBe(true)
  })

  // A Drupal user name may contain `@`, so the guess is wrong for those accounts.
  it('looks the account up by the field the caller names', async () => {
    const { asked } = serve()
    const auth = await composable()
    await auth.resetPassword('editor@example.com', 'name')
    await auth.resetPassword('editor', 'mail')
    expect(asked().map((call) => JSON.parse(String(call.body)))).toEqual([{ name: 'editor@example.com' }, { mail: 'editor' }])
  })

  it('sends the signed-in visitor\'s token to no reset request', async () => {
    const { asked } = serve()
    useNuxtApp().$druxt.auth!.setTokens({ access_token: 'access-one' }, 'druxt-test')
    await (await composable()).resetPassword('editor')
    expect(Object.keys(asked()[0]!.headers).map((name) => name.toLowerCase())).not.toContain('authorization')
  })

  it('rejects with the option\'s name on a site that offers no reset, and asks nothing', async () => {
    delete settings().passwordReset
    const { asked } = serve()
    const auth = await composable()
    expect(auth.passwordReset).toBe(false)
    await expect(auth.resetPassword('editor')).rejects.toThrow('druxt.auth.passwordReset')
    expect(asked()).toEqual([])
  })
})

describe('DruxtAuthLogin, with the password reset', () => {
  it('offers the reset only on a site that has it', async () => {
    serve()
    const offered = await mountLogin()
    await settle()
    expect(offered.find('button.druxt-auth-login__reset').text()).toBe('Reset password')
    offered.unmount()

    delete settings().passwordReset
    const without = await mountLogin()
    await settle()
    expect(without.find('form').exists()).toBe(true)
    expect(without.find('button.druxt-auth-login__reset').exists()).toBe(false)
  })

  it('offers the reset with a username field of its own on a site that takes no username and password', async () => {
    const { asked } = serve()
    const password = settings().password
    settings().password = false
    try {
      const onReset = vi.fn()
      const wrapper = await mountLogin({ onReset })
      await settle()
      expect(wrapper.findAll('input').map((input) => input.attributes('name'))).toEqual(['name'])
      expect(wrapper.find('form').attributes('method')).toBe('post')
      expect(wrapper.find('button.druxt-auth-login__reset').attributes('type')).toBe('submit')
      expect(wrapper.find('button.druxt-auth-login__drupal').exists()).toBe(true)
      await wrapper.find('input[name="name"]').setValue('editor')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(wrapper.find('.druxt-auth-login__reset-sent').exists()).toBe(true))
      // The Enter key submits the form with its button gone. It asks for no second link.
      await wrapper.find('form').trigger('submit')
      expect(asked().map((call) => JSON.parse(String(call.body)))).toEqual([{ name: 'editor' }])
      expect(onReset).toHaveBeenCalledTimes(1)
      wrapper.unmount()

      delete settings().passwordReset
      const without = await mountLogin()
      await settle()
      expect(without.find('form').exists()).toBe(false)
    } finally {
      settings().password = password
    }
  })

  it('asks for a link for the name typed, then says one is on its way, and emits reset', async () => {
    const { asked } = serve()
    const onReset = vi.fn()
    const wrapper = await mountLogin({ onReset })
    await settle()
    await wrapper.find('input[name="name"]').setValue('editor@example.com')
    await wrapper.find('button.druxt-auth-login__reset').trigger('click')
    await settle(() => expect(wrapper.find('.druxt-auth-login__reset-sent').exists()).toBe(true))

    expect(asked().map((call) => JSON.parse(String(call.body)))).toEqual([{ mail: 'editor@example.com' }])
    expect(wrapper.find('.druxt-auth-login__reset-sent').text()).toBe('If that account exists, a reset link is on its way.')
    expect(wrapper.find('button.druxt-auth-login__reset').exists()).toBe(false)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(onReset).toHaveBeenCalledTimes(1)
  })

  it('reports a site it could not reach, and leaves the button for another try', async () => {
    const { asked } = serve(() => { throw new TypeError('Failed to fetch') })
    const onReset = vi.fn()
    const onError = vi.fn()
    const wrapper = await mountLogin({ onReset, onError })
    await settle()
    await wrapper.find('input[name="name"]').setValue('editor')
    await wrapper.find('button.druxt-auth-login__reset').trigger('click')
    await settle(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))

    expect(asked()).toHaveLength(1)
    expect(wrapper.find('[role="alert"]').text()).toBe('Could not reach the site. Try again.')
    expect(onError).toHaveBeenCalledWith('Could not reach the site. Try again.')
    // "A link is on its way" would contradict the message, and strand a visitor who cannot try again.
    expect(wrapper.find('.druxt-auth-login__reset-sent').exists()).toBe(false)
    expect(wrapper.find('button.druxt-auth-login__reset').attributes('disabled')).toBeUndefined()
    expect(onReset).not.toHaveBeenCalled()
  })

  it('asks the site nothing with no name typed, and says what to type', async () => {
    const { asked } = serve()
    const wrapper = await mountLogin()
    await settle()
    await wrapper.find('button.druxt-auth-login__reset').trigger('click')
    await settle(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true))
    expect(wrapper.find('[role="alert"]').text()).toBe('Enter your username or email address, then try again.')
    expect(asked()).toEqual([])
  })

  it('makes one request however often the button is clicked while it runs', async () => {
    let answer!: (response: Response) => void
    const fake = drupal({ 'GET /jsonapi': index(), [`POST ${RESET_URL}`]: () => new Promise<Response>((resolve) => { answer = resolve }) })
    vi.stubGlobal('fetch', fake.fetch)
    const wrapper = await mountLogin()
    await settle()
    await wrapper.find('input[name="name"]').setValue('editor')
    const button = wrapper.find('button.druxt-auth-login__reset').element as HTMLButtonElement
    button.click()
    button.click()
    await settle(() => expect(wrapper.find('button.druxt-auth-login__reset').attributes('disabled')).toBeDefined())
    expect(fake.calls.filter((call) => call.url === RESET_URL)).toHaveLength(1)
    answer(new Response(null, { status: 204 }))
    await settle(() => expect(wrapper.find('.druxt-auth-login__reset-sent').exists()).toBe(true))
  })

  it('gives a wrapper the reset\'s state and its action, and says whether a reset is offered', async () => {
    const { asked } = serve()
    const components = useNuxtApp().vueApp._context.components
    components.DruxtAuthLoginDefault = defineComponent({
      props: ['capabilities', 'credentials', 'reset', 'resetPassword'],
      setup: (props) => () => h('div', { class: 'site-form' }, [
        h('span', { class: 'site-offered' }, String((props.capabilities as { resetPassword?: boolean }).resetPassword)),
        h('span', { class: 'site-reset' }, String(props.reset)),
        h('button', { class: 'site-ask', onClick: () => { (props.credentials as { name: string }).name = 'editor'; (props.resetPassword as () => void)() } }),
      ]),
    })
    try {
      const wrapper = await mountLogin()
      await settle()
      expect(wrapper.find('.site-offered').text()).toBe('true')
      expect(wrapper.find('.site-reset').text()).toBe('false')
      await wrapper.find('.site-ask').trigger('click')
      await settle(() => expect(wrapper.find('.site-reset').text()).toBe('true'))
      expect(asked()).toHaveLength(1)
    } finally {
      delete components.DruxtAuthLoginDefault
    }
  })
})
