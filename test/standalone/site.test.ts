import { expect, it } from 'vitest'
import { $fetch } from '@nuxt/test-utils/e2e'
import { page } from './payload'
import { standalone } from './standalone'

standalone('site', '/en', ['druxt-block--system-menu-block', 'druxt-block--system-main-block'], () => {
  it('renders the pre-header, header and content regions in the default layout, each once', async () => {
    const html = await $fetch<string>('/en')
    // The regions come from the placements, as they appear: the order is the site's to set with druxt.site.regions.
    const document = page(html)
    for (const selector of ['ul.druxt-language-switcher', 'nav.druxt-menu--main', '.druxt-block--system-main-block']) {
      expect(document.querySelectorAll(selector).length, selector).toBe(1)
    }
  })

  it('names the page after the site in the head, after the page\'s own title, and the front page after the site alone', async () => {
    expect(page(await $fetch<string>('/en/recipes/borscht-with-pork-ribs')).querySelector('title')?.textContent).toBe('Borscht with pork ribs | Umami standalone')
    expect(page(await $fetch<string>('/en')).querySelector('title')?.textContent).toBe('Umami standalone')
  })

  it('renders the Spanish regions under /es, with the main menu in Spanish', async () => {
    const html = await $fetch<string>('/es')
    const menu = page(html).querySelector('nav.druxt-menu--main')
    expect(menu?.textContent).toContain('Recetas')
    expect(menu?.textContent).not.toContain('Recipes')
  })
})
