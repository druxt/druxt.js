import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { $fetch, setup, useTestContext } from '@nuxt/test-utils/e2e'
import { installPackages } from './installed'

// Installed as a site installs them, so the components register as a site's build registers them.
installPackages('instances', ['client', 'core', 'schema', 'router', 'entity'])

/** A full entity page, its nested references included, rendered by a production build. */
describe('Druxt\'s component instances, in a production server render', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/instances', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
  })

  /** The page's HTML, and the instances its server render created, by name and their parent's name. */
  const page = async () => {
    const html = await $fetch<string>('/')
    const instances = await $fetch<Array<[string, string]>>('/api/instances', { query: { path: '/' } })
    return { html, instances }
  }

  it('renders DruxtEntity and DruxtField resolved by name in the site\'s own components', async () => {
    const { html } = await page()
    expect(html).toMatch(/<div class="druxt-entity druxt-entity--full druxt-entity--node--recipe"/)
    expect(html).toMatch(/<aside class="standalone"><div class="druxt-field druxt-field--standalone[^"]*">(?:<!--\[-->)?<span class="druxt-field__label[^"]*">Cooking time<\/span><div class="druxt-field__item[^"]*druxt-field__item--field-cooking-time">\d+/)
  })

  it('wraps none of Druxt\'s components in an async wrapper', async () => {
    const { instances } = await page()
    // Positive control: the render held nested entities and their fields.
    expect(instances.filter(([name]) => name === 'DruxtEntity').length).toBeGreaterThan(1)
    expect(instances.filter(([name]) => name === 'DruxtField').length).toBeGreaterThan(3)
    expect(instances.filter(([name, parent]) => parent === 'AsyncComponentWrapper' && name.startsWith('Druxt'))).toEqual([])
  })

  it('renders one instance per field with no site wrapper, where four rendered before', async () => {
    const { instances } = await page()
    // A field's module renders its default output itself: no DruxtWrapper below it.
    // The one left is the standalone field's, whose root carries its classes.
    expect(instances.filter(([name, parent]) => name === 'DruxtWrapper' && parent === 'DruxtField')).toHaveLength(1)
  })

  /** The entry chunk's source, and every other client chunk's. */
  const chunks = async () => {
    const { html } = await page()
    const entry = html.match(/"#entry":"\/_nuxt\/([^"]+\.js)"/)![1]!
    const dir = join(useTestContext().nuxt!.options.nitro.output!.dir!, 'public', '_nuxt')
    const others = readdirSync(dir).filter((file) => file.endsWith('.js') && file !== entry)
    return { entry: readFileSync(join(dir, entry), 'utf8'), others: others.map((file) => readFileSync(join(dir, file), 'utf8')) }
  }
  // The minifier writes a component's name as any string literal.
  const definition = (name: string) => new RegExp(`name:([\`'"])${name}\\1`)

  // Registered sync, Druxt's components load with the entry, so none waits for a chunk of its own at hydration.
  it('loads Druxt\'s components with the entry chunk', async () => {
    const { entry } = await chunks()
    for (const name of ['DruxtEntity', 'DruxtField', 'DruxtWrapper', 'DruxtRouter']) expect(entry, name).toMatch(definition(name))
  })

  // Registered lazily, the components few pages render load with the page that uses them.
  it('keeps the components few pages render out of the entry chunk', async () => {
    const { entry, others } = await chunks()
    for (const name of ['DruxtDebug', 'DruxtEntityForm', 'DruxtEntityFormButtons', 'DruxtAuthLogin']) {
      expect(entry, name).not.toMatch(definition(name))
      // Positive control: the component is built, in a chunk of its own.
      expect(others.filter((source) => definition(name).test(source)), name).toHaveLength(1)
    }
  })
})
