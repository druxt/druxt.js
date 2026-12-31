import { describe, expect, it } from 'vitest'
import { DruxtClient } from '../../packages/client/src'
import type { UserInfo } from '../../packages/client/src'
import { isSiteCallback, readSignedInUser } from '../../packages/core/src/runtime/utils/sign-in'
import { BASE_URL, drupal, json, requested } from './fake-drupal'

const editor = { sub: '1', name: 'Editor' }

/** A browser's client, signed in by its cookies as a page load finds it, and a Drupal that knows the user. */
const browser = (userinfo: () => Response | Promise<Response> = () => json(editor)) => {
  const fake = drupal({ 'GET /oauth/userinfo': userinfo })
  const client = new DruxtClient(BASE_URL, { fetch: fake.fetch, auth: { clientId: 'druxt' } })
  client.auth!.setTokens({ access_token: 'access-one', refresh_token: 'refresh-one', expires_in: 300 })
  return { auth: client.auth!, calls: fake.calls, user: { value: null as UserInfo | null } }
}

// A page with no server render for this visitor has no user: a static build's page, or an app with `ssr: false`.
describe('readSignedInUser()', () => {
  it('reads the signed-in user in the browser when the page came with none', async () => {
    const { auth, calls, user } = browser()
    expect(await readSignedInUser(auth, user)).toEqual(editor)
    expect(user.value).toEqual(editor)
    expect(requested(calls)).toEqual(['GET /oauth/userinfo'])
  })

  it('asks Drupal nothing when the server render read the user, when nobody is signed in, or on a site with no sign-in', async () => {
    const rendered = browser()
    rendered.user.value = { sub: '1', name: 'Rendered' }
    expect(await readSignedInUser(rendered.auth, rendered.user)).toBeUndefined()
    expect(rendered.user.value).toEqual({ sub: '1', name: 'Rendered' })

    const signedOut = browser()
    signedOut.auth.clearTokens()
    expect(await readSignedInUser(signedOut.auth, signedOut.user)).toBeUndefined()
    expect(await readSignedInUser(undefined, signedOut.user)).toBeUndefined()
    expect([...rendered.calls, ...signedOut.calls]).toEqual([])
  })

  it('leaves no user, and the session as it was, when the read fails', async () => {
    const { auth, user } = browser(() => json({ message: 'The website encountered an unexpected error.' }, 500))
    expect(await readSignedInUser(auth, user)).toBeUndefined()
    expect(user.value).toBeNull()
    expect(auth.loggedIn).toBe(true)
  })

  it('drops the answer for a session that ended, or was replaced, while Drupal was asked', async () => {
    for (const then of ['signed out', 'signed in again'] as const) {
      let answer!: () => void
      const asked = new Promise<void>((resolve) => { answer = resolve })
      const { auth, user } = browser(async () => { await asked; return json(editor) })
      const reading = readSignedInUser(auth, user)
      if (then === 'signed out') auth.clearTokens()
      else auth.setTokens({ access_token: 'access-two' })
      answer()
      expect(await reading, then).toBeUndefined()
      expect(user.value, then).toBeNull()
    }
  })

  // Another tab on the same storage signs in as another account. This client's epoch does not move.
  it('drops the answer when another client stored another session while Drupal was asked', async () => {
    let answer!: () => void
    const asked = new Promise<void>((resolve) => { answer = resolve })
    const { auth, user } = browser(async () => { await asked; return json(editor) })
    const reading = readSignedInUser(auth, user)
    const epoch = auth.epoch
    auth.storage.set('druxt.auth.access_token', 'access-other-tab')
    auth.storage.set('druxt.auth.refresh_token', 'refresh-other-tab')
    expect(auth.epoch).toBe(epoch)
    answer()
    expect(await reading).toBeUndefined()
    expect(user.value).toBeNull()
  })
})

describe('isSiteCallback()', () => {
  const query = { code: 'the-code', state: 'the-state' }

  it('is true for a page of the site\'s own at the callback path, with a code to exchange', () => {
    expect(isSiteCallback({ path: '/callback', name: 'callback', query }, '/callback')).toBe(true)
    expect(isSiteCallback({ path: '/app/auth/callback/', name: 'auth-callback', query }, '/app/auth/callback')).toBe(true)
  })

  it('is false for Druxt\'s own callback page, which exchanges the code itself', () => {
    expect(isSiteCallback({ path: '/callback', name: 'druxt-auth-callback', query }, '/callback')).toBe(false)
  })

  it('is true for Drupal\'s refusal, an error with the sign-in\'s state, for the sign-in to end', () => {
    expect(isSiteCallback({ path: '/callback', name: 'callback', query: { state: 'the-state', error: 'access_denied' } }, '/callback')).toBe(true)
  })

  it('is false for another page, and for a query that is no answer of Drupal\'s', () => {
    expect(isSiteCallback({ path: '/account', name: 'account', query }, '/callback')).toBe(false)
    expect(isSiteCallback({ path: '/callback/more', name: 'more', query }, '/callback')).toBe(false)
    for (const without of [{}, { state: 'the-state' }, { error: 'the page\'s own' }, { state: 'the-state', error: '' }, { state: '', error: 'access_denied' }, { code: '' }, { code: ['a', 'b'] }]) {
      expect(isSiteCallback({ path: '/callback', name: 'callback', query: without }, '/callback'), JSON.stringify(without)).toBe(false)
    }
  })
})
