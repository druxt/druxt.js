import { describe, expect, it } from 'vitest'
import { DruxtClient } from '@druxt/client'
import { connectionBlocks } from '../../packages/core/src/runtime/devel/utils/connection'

const auth = { clientId: 'site-client', scope: 'editor' }
const user = { sub: '7', name: 'Ada Editor', preferred_username: 'ada', email: 'ada@example.com' }

/** The section's two lists, for a client and what the app adds. */
const lists = (options: Record<string, unknown> = {}, app: { siteUrl?: string, user?: unknown } = {}, tokens?: { access_token: string, refresh_token?: string }) => {
  const client = new DruxtClient('https://drupal.test', options as never)
  if (tokens) client.auth!.setTokens(tokens)
  const [connection, visitor] = connectionBlocks(client, app).map((block) => block.type === 'pairs' ? block.items : {})
  return { connection, visitor }
}

describe('the development tools\' connection section', () => {
  it('lists the connection a site with no sign-in uses', () => {
    expect(lists()).toEqual({
      connection: { 'baseUrl': 'https://drupal.test', 'siteUrl': 'not set', 'JSON:API endpoint': '/jsonapi', 'proxy.api': 'off' },
      visitor: { 'sign-in': 'off: druxt.auth is not set' },
    })
  })

  it('lists the site\'s own URL, endpoint and proxy', () => {
    expect(lists({ endpoint: '/api', proxy: { api: true } }, { siteUrl: 'https://www.example.com' }).connection)
      .toEqual({ 'baseUrl': 'https://drupal.test', 'siteUrl': 'https://www.example.com', 'JSON:API endpoint': '/api', 'proxy.api': 'on' })
  })

  it('says who is signed in, with tokens in the browser', () => {
    const { connection, visitor } = lists({ auth }, { user }, { access_token: 'the-access-token', refresh_token: 'the-refresh-token' })
    expect(connection!['tokens kept in']).toBe('the browser')
    expect(visitor).toEqual({ 'signed in': true, 'name': 'Ada Editor', 'id': '7', 'mode': 'tokens in the browser' })
  })

  it('says who is signed in, with session cookies', () => {
    const storage = { get: (key: string) => key === 'druxt.auth.session' ? '1700000000000' : undefined, set: () => {}, remove: () => {} }
    const { connection, visitor } = lists({ auth: { ...auth, session: true, storage } }, { user: { sub: '7', preferred_username: 'ada' } })
    expect(connection!['tokens kept in']).toBe('the site\'s server')
    expect(visitor).toEqual({ 'signed in': true, 'name': 'ada', 'id': '7', 'mode': 'session cookies' })
  })

  it('names no one when no one is signed in, whatever the state still holds', () => {
    expect(lists({ auth }, { user }).visitor).toEqual({ 'signed in': false, 'mode': 'tokens in the browser' })
  })

  it('says when the signed-in user has not been read', () => {
    const { visitor } = lists({ auth }, { user: null }, { access_token: 'the-access-token' })
    expect(visitor).toMatchObject({ 'signed in': true, 'name': 'not read yet', 'id': 'not read yet' })
  })

  it('shows no credential: no token, no secret, and no user name or password from a URL', () => {
    const shown = JSON.stringify([
      lists({ baseUrl: 'https://build:pass-word@drupal.test/cms', auth: { ...auth, clientSecret: 'the-secret' } }, { siteUrl: 'https://stage:pass-word@www.example.com', user }, { access_token: 'the-access-token', refresh_token: 'the-refresh-token' }),
    ])
    expect(shown).toContain('https://drupal.test/cms')
    expect(shown).toContain('https://www.example.com')
    for (const value of ['the-access-token', 'the-refresh-token', 'the-secret', 'pass-word', 'build:', 'stage:', 'ada@example.com']) expect(shown).not.toContain(value)
  })
})
