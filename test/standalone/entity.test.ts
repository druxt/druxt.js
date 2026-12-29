import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { $fetch, fetch } from '@nuxt/test-utils/e2e'
import { drush, hasDrush } from './drush'
import { standalone } from './standalone'

const RECIPE = '/en/recipes/borscht-with-pork-ribs'

/** The payload's flat array: devalue stores each value once, and an object holds indexes. */
const payload = (html: string): unknown[] => JSON.parse(/<script type="application\/json" data-nuxt-data[^>]*>(.*?)<\/script>/s.exec(html)![1]!) as unknown[]
/** A payload value, through Nuxt's reducers, such as `["ShallowReactive", index]`. */
const at = (data: unknown[], index: number): unknown => {
  const value = data[index]
  return Array.isArray(value) && typeof value[0] === 'string' && typeof value[1] === 'number' ? at(data, value[1]) : value
}
/** The keys of the payload's data. */
const dataKeys = (html: string): string[] => {
  const data = payload(html)
  return Object.keys(at(data, (at(data, 0) as Record<string, number>).data!) as Record<string, number>)
}

/** The JSON:API requests the server made for resources since the last call: no index, route, config or date format. */
const resourceRequests = async (): Promise<string[]> => (await $fetch<{ requests: string[] }>('/api/requests')).requests
  .filter((url) => /\/jsonapi\/(?!entity_|field_|configurable_language|date_format|base_field)[a-z_]+\/[a-z_]+\/[\w-]+/.test(url))

// The module alone: it installs core, the schema and the router itself, so an entity route renders through
// DruxtRouterEntity with no site code.
standalone('entity', RECIPE, ['Borscht with pork ribs</h1>', 'druxt-field__item--field-ingredients', 'pork ribs'], () => {
  it('renders /, the router\'s front page, with no site code', async () => {
    const response = await fetch('/', { headers: { accept: 'text/html' } })
    expect(response.status).toBe(200)
    // The router rendered the route on the server: its data is in the page's payload, as a recipe's is below.
    expect(dataKeys(await response.text()).some((key) => key.startsWith('druxt:DruxtRouter:'))).toBe(true)
  })

  it('carries the entity and its schemas in the payload, so hydration asks for nothing', async () => {
    const html = await $fetch<string>(RECIPE)
    const keys = dataKeys(html)
    expect(keys.some((key) => key.startsWith('druxt:DruxtRouter:'))).toBe(true)
    expect(keys.some((key) => key.startsWith('druxt:DruxtEntity:') && key.includes('"full"'))).toBe(true)
    // The core store holds the recipe, and the schema store its display.
    expect(html).toContain('druxtSchema')
    expect(html).toContain('node--recipe--full--view')
    expect(payload(html)).toContain('Borscht with pork ribs')
  })

  // Before display-driven includes, a full recipe cost five: the node, its category, its tag, its media and the file.
  it('renders a full recipe page, its references included, from one JSON:API request', async () => {
    await resourceRequests()
    const html = await $fetch<string>(RECIPE)
    expect(html).toContain('druxt-field__item--field-tags')
    expect(html).toMatch(/<img [^>]*src="[^"]+"/)
    const requests = await resourceRequests()
    // The payload's size, for the record of what it carries.
    if (process.env.DRUXT_PAYLOAD_FILE) writeFileSync(process.env.DRUXT_PAYLOAD_FILE, String(/<script type="application\/json" data-nuxt-data[^>]*>(.*?)<\/script>/s.exec(html)![1]!.length))
    expect(requests, requests.join('\n')).toHaveLength(1)
    expect(new URL(requests[0]!).searchParams.get('include')!.split(',').sort()).toEqual(['field_media_image', 'field_media_image.field_media_image', 'field_recipe_category', 'field_tags'])
  })

  // Drupal's own answer to an include the bundle lacks is a 400, and the server remembers it for the type.
  it('reads a recipe again without an include Drupal refuses, and leaves it out of the next render', async () => {
    await resourceRequests()
    await $fetch<string>(RECIPE)
    const uuid = new URL((await resourceRequests())[0]!).pathname.split('/').pop()!
    const render = async () => {
      const html = await $fetch<string>(`/?recipe=${uuid}&include=field_of_another_bundle`)
      expect(html).toContain('druxt-field__item--field-ingredients')
      expect(html).toMatch(/<img [^>]*src="[^"]+"/)
      return (await resourceRequests()).map((url) => new URL(url).searchParams.get('include')!.split(',').includes('field_of_another_bundle'))
    }
    expect(await render()).toEqual([true, false])
    expect(await render()).toEqual([false])
  })

  // A vocabulary with no stored display of either kind, as one made in the UI: its term page renders through the
  // synthesized display, with no site code.
  it.skipIf(!hasDrush)('renders a term of a vocabulary with no stored display, its name and description', async () => {
    const vocabulary = `druxt_page_${Date.now().toString(36)}`
    const php = (code: string) => drush(['php:eval', code])
    const clear = () => fetch('/api/_druxt/cache/clear', { method: 'POST', headers: { 'X-Druxt-Secret': 'standalone-secret' } })
    try {
      php(`\\Drupal\\taxonomy\\Entity\\Vocabulary::create(['vid' => '${vocabulary}', 'name' => 'Synthesized'])->save();`)
      php(`foreach (['entity_view_display', 'entity_form_display'] as $type) { foreach (\\Drupal::entityTypeManager()->getStorage($type)->loadByProperties(['bundle' => '${vocabulary}']) as $display) { $display->delete(); } }`)
      const tid = php(`$t = \\Drupal\\taxonomy\\Entity\\Term::create(['vid' => '${vocabulary}', 'name' => 'Sourdough', 'description' => ['value' => '<p>A slow bread.</p>', 'format' => 'basic_html'], 'langcode' => 'en']); $t->save(); echo $t->id();`)
      drush(['cache:rebuild'])
      expect((await clear()).status).toBe(204)
      const html = await $fetch<string>(`/en/taxonomy/term/${tid}`)
      expect(html).toContain('Sourdough</h1>')
      expect(html).toContain('A slow bread.')
    } finally {
      php(`if ($v = \\Drupal\\taxonomy\\Entity\\Vocabulary::load('${vocabulary}')) { $v->delete(); }`)
      drush(['cache:rebuild'])
      await clear()
    }
  }, 180_000)
})
