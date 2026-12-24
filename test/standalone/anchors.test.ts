import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { $fetch, setup } from '@nuxt/test-utils/e2e'
import { installPackages } from './installed'

// Installed as a site installs them, so the modules and the site's nuxt.config share one @druxt/core.
installPackages('anchors', ['client', 'core', 'schema', 'router', 'entity'])

/** A production build in which two modules require Druxt's anchors: the default output carries them. */
describe('Druxt\'s anchors in production, required by a module', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/anchors', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
  })

  it('names each requiring module at run time, wherever it ran', async () => {
    const html = await $fetch<string>('/')
    const state = JSON.parse(html.match(/<pre id="anchors">([^<]*)<\/pre>/)![1]!.replace(/&quot;/g, '"'))
    expect(state).toEqual({ enabled: true, requiredBy: ['fixture-editor', 'fixture-diff'] })
  })

  it('names the entity on its root, and the field on its items and on a standalone field\'s root', async () => {
    const html = await $fetch<string>('/')
    const root = html.match(/<div class="druxt-entity [^"]*"[^>]*>/)![0]
    expect(root).toMatch(/data-druxt-entity="[\w-]{36}"/)
    expect(root).toContain('data-druxt-type="node--recipe"')
    expect(html).toMatch(/<div class="druxt-field__item [^"]*druxt-field__item--field-cooking-time" data-druxt-field="field_cooking_time">/)
    expect(html).toMatch(/<div class="druxt-field druxt-field--standalone druxt-field--node--recipe druxt-field--field-cooking-time" data-druxt-entity="[\w-]{36}" data-druxt-type="node--recipe" data-druxt-langcode="en" data-druxt-field="field_cooking_time">/)
  })
})
