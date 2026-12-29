import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { fetch, setup, url } from '@nuxt/test-utils/e2e'
import type { DruxtClient as Client } from '@druxt/client'
import { installPackages } from './installed'
import { page } from './payload'

const CODE = 'code-test'

/**
 * The site's Drupal: a stand-in whose token endpoint answers the password grant, a refresh, and one code when its PKCE
 * verifier matches `challenge`, and an empty JSON:API index. It records each token request's form. Anything else is a
 * 404.
 */
const stand = async () => {
  const forms: Array<Record<string, string>> = []
  const drupal = { origin: '', forms, challenge: '', close: async () => {} }
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk as Buffer)
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(body))
    }
    if (request.url === '/jsonapi') return send(200, { data: [], links: { self: { href: '/jsonapi' } } })
    if (request.method !== 'POST' || request.url !== '/oauth/token') return send(404, { errors: [{ status: '404' }] })
    const form = Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')))
    forms.push(form)
    const proven = form.code === CODE && createHash('sha256').update(form.code_verifier || '').digest('base64url') === drupal.challenge
    if (form.grant_type === 'authorization_code' && !proven) return send(400, { error: 'invalid_grant' })
    return send(200, { token_type: 'Bearer', access_token: `${form.grant_type}-access-test`, refresh_token: `${form.grant_type}-refresh-test`, expires_in: 300 })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  drupal.origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  drupal.close = () => new Promise<void>((done) => server.close(() => done()))
  return drupal
}

describe('@druxt/core, one Consumer for a password sign-in and Drupal\'s own, with the tokens in the browser', async () => {
  const drupal = await stand()
  process.env.DRUXT_AUTH_CODE_BACKEND = drupal.origin
  afterAll(() => drupal.close())
  beforeEach(() => { drupal.forms.length = 0 })
  installPackages('auth-code', ['client', 'core'])

  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/auth-code', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
  })

  /**
   * The client a browser on the site's page has, from the installed packages and the config the page sends, and the
   * address of every request it makes.
   */
  const browser = async () => {
    const html = await (await fetch('/', { headers: { accept: 'text/html' } })).text()
    const script = [...page(html).querySelectorAll('script')].map((element) => element.textContent || '').find((text) => text.startsWith('window.__NUXT__=')) || ''
    const window: { __NUXT__?: { config: { public: { druxt: unknown } } } } = {}
    runInNewContext(script, { window })
    const installed = new URL('./fixtures/auth-code/node_modules/@druxt/', import.meta.url)
    const { druxtClientOptions } = await import(new URL('core/dist/runtime/utils/client-options.js', installed).href)
    const { DruxtClient } = await import(new URL('client/dist/index.mjs', installed).href)
    const { baseUrl, ...options } = druxtClientOptions(window.__NUXT__!.config.public.druxt, { server: false, origin: new URL(url('/')).origin })
    const requests: string[] = []
    const client = new DruxtClient(baseUrl, {
      ...options,
      fetch: (input: string | URL, init?: RequestInit) => {
        requests.push(String(input))
        return globalThis.fetch(input, init)
      },
    }) as Client
    return { auth: client.auth!, requests }
  }

  it('exchanges the code at Drupal, signs in, and refreshes through the site\'s route', async () => {
    const { auth, requests } = await browser()
    const redirectUri = url('/callback')
    const { url: authorize, verifier } = await auth.authorize({ redirectUri })
    const sent = new URL(authorize)
    expect(`${sent.origin}${sent.pathname}`).toBe(`${drupal.origin}/oauth/authorize`)
    drupal.challenge = sent.searchParams.get('code_challenge')!

    await auth.exchangeCode({ code: CODE, verifier, redirectUri })
    expect(requests).toEqual([`${drupal.origin}/oauth/token`])
    expect(drupal.forms).toEqual([{ grant_type: 'authorization_code', code: CODE, code_verifier: verifier, redirect_uri: redirectUri, client_id: 'druxt-auth-code-test' }])
    expect(auth.accessToken).toBe('authorization_code-access-test')

    // Its refresh goes through the site's route, as the Consumer's secret would be there.
    await auth.refresh()
    expect(requests.slice(1)).toEqual([url('/api/_druxt/auth/token')])
    expect(drupal.forms.slice(1)).toMatchObject([{ grant_type: 'refresh_token', refresh_token: 'authorization_code-refresh-test' }])
    expect(auth.accessToken).toBe('refresh_token-access-test')
  })

  it('signs in with a password through the site\'s route', async () => {
    const { auth, requests } = await browser()
    await auth.loginWithPassword({ username: 'editor', password: 'unused' })
    expect(requests).toEqual([url('/api/_druxt/auth/token')])
    expect(drupal.forms).toMatchObject([{ grant_type: 'password', client_id: 'druxt-auth-code-test', scope: 'editor' }])
    expect(auth.accessToken).toBe('password-access-test')
  })

  it('refuses a code posted to the site\'s route, and asks Drupal nothing', async () => {
    const response = await fetch('/api/_druxt/auth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ grant_type: 'authorization_code', code: CODE, code_verifier: 'unused', redirect_uri: url('/callback') }),
    })
    expect(response.status).toBe(400)
    expect(drupal.forms).toEqual([])
  })
})
