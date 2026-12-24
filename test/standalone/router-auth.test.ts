import { expect, it } from 'vitest'
import { fetch } from '@nuxt/test-utils/e2e'
import { standalone } from './standalone'

// With no pages directory the router drops the site's own pages, and once dropped these two of core's with them.
standalone('router-auth', '/sign-in', ['druxt-auth-login'], () => {
  it('keeps core\'s callback page', async () => {
    const response = await fetch('/callback', { headers: { accept: 'text/html' } })
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('druxt-auth-callback')
  })

  it('still resolves Drupal\'s own paths through the router', async () => {
    const response = await fetch('/en/recipes/borscht-with-pork-ribs', { headers: { accept: 'text/html' } })
    expect(response.status).toBe(200)
  })
})
