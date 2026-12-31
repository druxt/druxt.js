import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'
import { drush, hasDrush } from './drush'
import { ENGLISH, QUICHE, SPANISH, recipeLabels } from './languages'

describe('@druxt/entity on the example backend, in English and Spanish', async () => {
  await setup({ rootDir: fileURLToPath(new URL('./fixtures/languages-drupal', import.meta.url)), build: true, server: true, setupTimeout: 300_000 })

  it('renders a recipe in each language with that language\'s field labels', async () => {
    expect(recipeLabels(await $fetch<string>(`/en${QUICHE.en}`))).toEqual(ENGLISH)
    expect(recipeLabels(await $fetch<string>(`/es${QUICHE.es}`))).toEqual(SPANISH)
  })

  // Drupal negotiates the language of a path with no prefix from the browser's Accept-Language, only for this test.
  it.skipIf(!hasDrush)('resolves a path with no prefix in the visitor\'s language, on the server and through the proxy', async () => {
    const read = (type: string) => JSON.parse(drush(['php:eval', `print json_encode(\\Drupal::config('language.types')->get('negotiation.${type}.enabled'));`])) as Record<string, number>
    const write = (type: string, enabled: Record<string, number>) => drush(['php:eval', `\\Drupal::configFactory()->getEditable('language.types')->set('negotiation.${type}.enabled', json_decode('${JSON.stringify(enabled)}', TRUE))->save();`])
    const types = ['language_interface', 'language_content']
    const before = Object.fromEntries(types.map((type) => [type, read(type)]))
    // Each request has a connection of its own. Drush blocks this process for longer than the site keeps an idle
    // connection, so a kept one can be reused as the site closes it, and the request fails with no answer.
    const render = (path: string, language: string) => fetch(path, { headers: { 'accept': 'text/html', 'accept-language': language, 'connection': 'close' } })
    const lookup = async (path: string, language: string) => (await fetch(`/router/translate-path?path=${path}`, { headers: { 'accept-language': language, 'connection': 'close' } })).status
    try {
      // Off, Drupal's own default: a path with no prefix is English, whatever the visitor asks for.
      expect((await render(QUICHE.es, 'es')).status).toBe(404)
      for (const type of types) write(type, { ...before[type], 'language-browser': type === 'language_content' ? -2 : -16 })
      drush(['cache:rebuild'])
      const spanish = await render(QUICHE.es, 'es')
      expect(spanish.status).toBe(200)
      expect(recipeLabels(await spanish.text()).title).toBe(SPANISH.title)
      const english = await render(QUICHE.en, 'en')
      expect(english.status).toBe(200)
      expect(recipeLabels(await english.text()).title).toBe(ENGLISH.title)
      // The browser's lookup, through the proxy, resolves the same way.
      expect(await lookup(QUICHE.es, 'es')).toBe(200)
      expect(await lookup(QUICHE.es, 'en')).toBe(404)
    } finally {
      for (const type of types) write(type, before[type]!)
      drush(['cache:rebuild'])
    }
  }, 180_000)
})
