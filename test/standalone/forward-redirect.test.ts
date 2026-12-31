import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { fetch, setup } from '@nuxt/test-utils/e2e'
import { drupalFront } from './drupal-front'
import { ENGLISH, QUICHE, recipeLabels } from './languages'

// Two fronts to the example backend, on two origins. The site's Drupal is the first. It redirects a request for the
// quiche under a moved name to the quiche's own path: on its own origin for `quiche-moved`, and on the second front's
// for `quiche-elsewhere`. Drupal also redirects /user to its login page, with no help from the front.
const elsewhere = await drupalFront()
const drupal = await drupalFront(({ method, url }) => {
  if (method !== 'GET') return undefined
  const name = ['quiche-moved', 'quiche-elsewhere'].find((moved) => url.includes(moved))
  if (!name) return undefined
  return { status: 302, headers: { location: `${name === 'quiche-elsewhere' ? elsewhere.origin : drupal.origin}${url.replace(name, QUICHE.en.split('/').pop()!)}` } }
})
process.env.DRUXT_FORWARD_REDIRECT_BACKEND = drupal.origin

afterAll(async () => {
  await Promise.all([drupal.close(), elsewhere.close()])
})

describe('a server render that forwards Accept-Language, against Drupal answers that redirect', async () => {
  await setup({ rootDir: fileURLToPath(new URL('./fixtures/forward-redirect', import.meta.url)), build: true, server: true, setupTimeout: 300_000 })

  const render = (path: string) => fetch(path, { headers: { 'accept': 'text/html', 'accept-language': 'en-AU' } })

  it('follows a redirect on Drupal\'s origin, and keeps the visitor\'s header on it', async () => {
    const before = drupal.received.length
    const response = await render('/en/recipes/quiche-moved')
    expect(response.status).toBe(200)
    expect(recipeLabels(await response.text()).title).toBe(ENGLISH.title)
    const sent = drupal.received.slice(before)
    const redirected = sent.filter((request) => request.url.includes('quiche-moved'))
    expect(redirected.length).toBeGreaterThan(0)
    expect(redirected.every((request) => request.headers['accept-language'] === 'en-AU')).toBe(true)
    // The hop the redirect pointed at.
    const target = sent.slice(sent.indexOf(redirected[0]!) + 1).find((request) => request.url === redirected[0]!.url.replace('quiche-moved', QUICHE.en.split('/').pop()!))
    expect(target?.headers['accept-language']).toBe('en-AU')
  })

  it('follows a redirect Drupal makes itself, from /user to its login page, with the visitor\'s header on both', async () => {
    const before = drupal.received.length
    const response = await render('/drupal-account')
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('<p id="login">true</p>')
    const sent = drupal.received.slice(before).filter((request) => request.url.includes('/user'))
    expect(sent.map((request) => [request.url, request.headers['accept-language']])).toEqual([['/user', 'en-AU'], ['/en/user/login', 'en-AU']])
  })

  it('follows a redirect to another origin, and leaves the visitor\'s header off there', async () => {
    const before = elsewhere.received.length
    const response = await render('/en/recipes/quiche-elsewhere')
    expect(response.status).toBe(200)
    expect(recipeLabels(await response.text()).title).toBe(ENGLISH.title)
    const reached = elsewhere.received.slice(before)
    expect(reached.length).toBeGreaterThan(0)
    // Node's fetch sends `*` for a request that has no Accept-Language of its own.
    for (const request of reached) expect(request.headers['accept-language']).toBe('*')
  })
})
