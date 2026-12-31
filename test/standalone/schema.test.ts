import { expect, it } from 'vitest'
import { $fetch, fetch } from '@nuxt/test-utils/e2e'
import { configGet, drush, hasDrush } from './drush'
import { standalone } from './standalone'

const ID = 'node--recipe--default--view'
// The clear count the server put in the payload: devalue stores each value in a flat array, and an object holds indexes.
const payloadEpoch = (html: string): unknown => {
  const data = JSON.parse(/<script type="application\/json" data-nuxt-data[^>]*>(.*?)<\/script>/s.exec(html)![1]!) as unknown[]
  const state = data.find((x) => x && typeof x === 'object' && '$sdruxt:schema:epoch' in x) as Record<string, number> | undefined
  return state ? data[state['$sdruxt:schema:epoch']!] : undefined
}
const clear = () => fetch('/api/_druxt/cache/clear', { method: 'POST', headers: { 'X-Druxt-Secret': 'standalone-secret' } })

// In order: the build's schemas stand until the first clear.
standalone('schema', '/', ['field_ingredients'], () => {
  it('answers a plain 404 before any clear, so the page renders from the built schema', async () => {
    const res = await fetch(`/api/_druxt/schema/${ID}`)
    expect(res.status).toBe(404)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('x-druxt-schema')).toBeNull()
    const html = await $fetch<string>('/')
    expect(html).toContain('field_ingredients:')
    expect(payloadEpoch(html) ?? 0).toBe(0)
  })

  it('regenerates a schema after a cache clear, never cached, and holds it', async () => {
    expect((await clear()).status).toBe(204)
    for (let i = 0; i < 2; i++) {
      const res = await fetch(`/api/_druxt/schema/${ID}`)
      expect(res.status).toBe(200)
      expect(res.headers.get('cache-control')).toBe('no-store')
      const schema = await res.json() as { id: string, fields: { id: string }[] }
      expect(schema.id).toBe(ID)
      expect(schema.fields.map((f) => f.id)).toContain('field_ingredients')
    }
    // The server tells the browser, through the payload, that this build was cleared.
    expect(payloadEpoch(await $fetch<string>('/'))).toBeGreaterThan(0)
  })

  it('regenerates a language\'s schema under its prefix, in the language, and refuses a prefix the site lacks', async () => {
    const res = await fetch(`/api/_druxt/schema/es/${ID}`)
    expect(res.status).toBe(200)
    const schema = await res.json() as { fields: { id: string, label: { text: string } }[] }
    expect(schema.fields.find((f) => f.id === 'field_tags')!.label.text).toBe('Etiquetas')
    const english = await (await fetch(`/api/_druxt/schema/${ID}`)).json() as typeof schema
    expect(english.fields.find((f) => f.id === 'field_tags')!.label.text).toBe('Tags')
    const unknown = await fetch(`/api/_druxt/schema/fr/${ID}`)
    expect(unknown.status).toBe(404)
    expect(unknown.headers.get('x-druxt-schema')).toBeNull()
  })

  it('refuses an id the index cannot build, and marks a display Drupal does not have', async () => {
    expect((await fetch('/api/_druxt/schema/nothing--here--default--view')).status).toBe(404)
    const missing = await fetch('/api/_druxt/schema/node--recipe--invented--view')
    expect(missing.status).toBe(404)
    expect(missing.headers.get('x-druxt-schema')).toBe('missing')
    expect((await fetch('/api/_druxt/schema/..%2Fetc')).status).toBe(404)
  })

  it('carries the schema in the server payload, so hydration asks for nothing', async () => {
    const html = await $fetch<string>('/')
    // Keyed by the language's prefix. A read with no language is the default language's, English under /en.
    expect(html).toContain(`druxt:schema:en:${ID}`)
    expect(html).toContain('field_ingredients:')
  })

  it.skipIf(!hasDrush)('renders a server page from the regenerated schema after a clear, not from the build', async () => {
    const config = 'core.entity_view_display.node.recipe.default'
    const key = 'content.field_summary.label'
    const built = configGet(config, key)
    const changed = built === 'inline' ? 'above' : 'inline'
    try {
      // Before the change, after the clear two tests ago: the regenerated schema equals the built one.
      expect(await $fetch<string>('/')).toContain(`field_summary:${built}`)
      drush(['config:set', '-y', config, key, changed])
      // The route still serves the hold from before the change.
      expect(await $fetch<string>('/')).toContain(`field_summary:${built}`)
      expect((await clear()).status).toBe(204)
      // A hard load after the clear carries the change.
      const html = await $fetch<string>('/')
      expect(html).toContain(`field_summary:${changed}`)
      expect(html).not.toContain(`field_summary:${built}`)
      const route = await $fetch<{ fields: { id: string, label: { position: string } }[] }>(`/api/_druxt/schema/${ID}`)
      expect(route.fields.find((f) => f.id === 'field_summary')?.label.position).toBe(changed)
    } finally {
      drush(['config:set', '-y', config, key, built])
      await clear()
    }
  })

  // A vocabulary with no stored display of either kind, Drupal's stock state for one made in the UI. The examples backend
  // saves default displays for a new vocabulary, so the test deletes them.
  it.skipIf(!hasDrush)('synthesizes the default display of a vocabulary with none stored, from its fields', async () => {
    const vocabulary = `druxt_synth_${Date.now().toString(36)}`
    const php = (code: string) => drush(['php:eval', code])
    try {
      php(`\\Drupal\\taxonomy\\Entity\\Vocabulary::create(['vid' => '${vocabulary}', 'name' => 'Synthesized'])->save();`)
      php(`foreach (['entity_view_display', 'entity_form_display'] as $type) { foreach (\\Drupal::entityTypeManager()->getStorage($type)->loadByProperties(['bundle' => '${vocabulary}']) as $display) { $display->delete(); } }`)
      drush(['cache:rebuild'])
      expect(php(`echo count(\\Drupal::entityTypeManager()->getStorage('entity_view_display')->loadByProperties(['bundle' => '${vocabulary}'])) + count(\\Drupal::entityTypeManager()->getStorage('entity_form_display')->loadByProperties(['bundle' => '${vocabulary}']));`)).toBe('0')
      expect((await clear()).status).toBe(204)
      const res = await fetch(`/api/_druxt/schema/taxonomy_term--${vocabulary}--default--view`)
      expect(res.status).toBe(200)
      const schema = await res.json() as { synthesized?: boolean, fields: Array<{ id: string, type: string }> }
      expect(schema.synthesized).toBe(true)
      expect(schema.fields.map((field) => [field.id, field.type])).toEqual([['description', 'text_default']])
      // And its form display, with no stored display of either kind.
      const form = await (await fetch(`/api/_druxt/schema/taxonomy_term--${vocabulary}--default--form`)).json() as typeof schema
      expect(form.synthesized).toBe(true)
      expect(form.fields.map((field) => [field.id, field.type])).toEqual([['name', 'string_textfield'], ['description', 'text_textarea']])
    } finally {
      php(`if ($v = \\Drupal\\taxonomy\\Entity\\Vocabulary::load('${vocabulary}')) { $v->delete(); }`)
      drush(['cache:rebuild'])
      await clear()
    }
    // Two cache rebuilds of the backend, which take most of a minute under load.
  }, 180_000)
})
