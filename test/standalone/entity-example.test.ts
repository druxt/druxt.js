import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { $fetch, setup } from '@nuxt/test-utils/e2e'
import { page } from './payload'

/**
 * The druxt-entity example: a small site on @druxt/entity alone, with a layout and four wrapper components. Its three
 * pages render Drupal's content through those wrappers, and a page with no wrapper renders from the display alone.
 */
describe('the druxt-entity example', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('../../examples/druxt-entity', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
  })

  const texts = (document: Document, selector: string) => [...document.querySelectorAll(selector)].map((element) => element.textContent?.trim())

  it('renders the front page through the site\'s view route wrapper: recipe and article cards, each a link with an image', async () => {
    const document = page(await $fetch<string>('/en'))
    expect(document.querySelector('.site__header .site__name')?.textContent).toBe('Umami')
    expect(document.querySelector('.front h1')?.textContent).toBe('Home')
    expect(texts(document, '.front h2')).toEqual(['Recipes', 'Articles'])
    const cards = [...document.querySelectorAll('.cards .card')]
    expect(cards).toHaveLength(6)
    for (const card of cards) {
      expect(card.querySelector('.card__title a')?.getAttribute('href')).toMatch(/^\/en\/(?:recipes|articles)\/[\w-]+$/)
      // The card display's image field, through the wrapper's slot named for it.
      expect(card.querySelector('.druxt-field__item--field-media-image img')?.getAttribute('src')).toBeTruthy()
    }
  })

  it('renders a recipe page through its wrapper: the title, and each field where the wrapper puts it', async () => {
    const document = page(await $fetch<string>('/en/recipes/borscht-with-pork-ribs'))
    expect(texts(document, 'h1')).toEqual(['Borscht with pork ribs'])
    expect(document.querySelector('article.recipe.druxt-entity--node--recipe')).not.toBeNull()
    expect(document.querySelector('.recipe__facts .druxt-field__item--field-difficulty')?.textContent).toBe('Medium')
    expect(texts(document, '.recipe__columns .druxt-field__item--field-ingredients')).toContain('400-500g pork ribs')
    expect(document.querySelector('.recipe__columns .druxt-field__item--field-recipe-instruction')?.textContent).toBeTruthy()
  })

  it('renders an article page through its wrapper: the date, then the title and fields from the default slot', async () => {
    const document = page(await $fetch<string>('/en/articles/give-your-oatmeal-the-ultimate-makeover'))
    expect(texts(document, 'h1')).toEqual(['Give your oatmeal the ultimate makeover'])
    expect(document.querySelector('article.article .article__date time')?.getAttribute('datetime')).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(document.querySelector('article.article .druxt-field__item--field-body')?.textContent?.trim()).toBeTruthy()
    expect(document.querySelector('article.article .druxt-field__item--field-tags a')?.getAttribute('href')).toMatch(/^\/en\/tags\//)
  })

  it('renders a page with no wrapper from Drupal\'s display alone, at the header\'s About link', async () => {
    // The header links to the page under its language prefix, where Drupal's canonical URL for it is.
    const about = page(await $fetch<string>('/en')).querySelector('.site__nav a[href$="about-umami"]')?.getAttribute('href')
    expect(about).toBe('/en/about-umami')
    const document = page(await $fetch<string>(about!))
    expect(texts(document, 'h1')).toEqual(['About Umami'])
    expect(document.querySelector('.site__main .druxt-field__item--field-body')?.textContent?.trim()).toBeTruthy()
  })
})
