import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { $fetch, fetch, setup, useTestContext } from '@nuxt/test-utils/e2e'
import { withoutComments } from '../html'
import { filesUnder, installPackages } from './installed'

// Installed as a site installs them, so the output's server/node_modules holds what a deployment ships.
installPackages('entity-label', ['client', 'core', 'schema', 'router', 'entity'])

/** A full page with `druxt.entity.label: false` in nuxt.config: the site's setting outranks the module's default. */
describe('@druxt/entity, the page title off in nuxt.config', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('./fixtures/entity-label', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
  })

  it('renders the full page\'s fields without a title', async () => {
    const html = await $fetch<string>('/')
    expect(html).toContain('druxt-field__item')
    expect(html.match(/<h1\b/g)).toBeNull()
  })

  // Umami's full recipe display is one Layout Builder manages, and the site has no Layout Builder renderer.
  it('renders a Layout Builder display through the default display\'s fields', async () => {
    const html = await $fetch<string>('/')
    // The media image is in the default display only, and the default display labels the tags above them.
    expect(html).toContain('druxt-field__item--field-media-image')
    expect(html).toContain('druxt-field__label--above druxt-field__label--field-tags')
  })

  it('renders a Spanish page with Spanish config: the field labels and the number suffix', async () => {
    const html = await $fetch<string>('/')
    const es = withoutComments(html.match(/<section class="es">([\s\S]*?)<\/section>/)?.[1] || '')
    expect(es).toMatch(/druxt-field__label--field-tags">Etiquetas</)
    expect(es).toMatch(/druxt-field__item--field-cooking-time">\d+ minutos</)
    expect(es).not.toContain(' minutes')
    // The English page keeps English config.
    expect(html).toMatch(/druxt-field__label--field-tags">Tags</)
  })

  // proxy.files is off, so the browser reads an image from Drupal: its URL is absolute on the base URL, not the site's.
  it('renders an image with its URL absolute on Drupal\'s base URL, as proxy.files is off', async () => {
    const html = await $fetch<string>('/')
    const base = (process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888').replace(/\/$/, '')
    const sources = [...html.matchAll(/<img [^>]*src="([^"]+)"/g)].map(([, src]) => src!)
    expect(sources.length).toBeGreaterThan(0)
    for (const src of sources) expect(src.startsWith(`${base}/`), src).toBe(true)
  })

  // Production, with no module requiring them: the default output carries no anchors.
  it('renders no anchors in production by default', async () => {
    const html = await $fetch<string>('/')
    expect(html).toContain('druxt-field__item')
    expect(html).not.toContain('data-druxt-')
  })

  it('renders a standalone field of the same entity in the production build', async () => {
    const html = await $fetch<string>('/')
    const aside = html.match(/<aside class="standalone">([\s\S]*?)<\/aside>/)?.[1]
    expect(aside).toMatch(/class="druxt-field__item druxt-field__item--number druxt-field__item--number-integer druxt-field__item--field-cooking-time">\d+/)
  })

  // A production client build that bundles DruxtField, so a build error in its imports fails this setup.
  it('bundles DruxtField into the production client build', () => {
    const output = useTestContext().nuxt!.options.nitro.output!.dir!
    const scripts = readdirSync(join(output, 'public'), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
      .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf8'))
    // DruxtField's date format route, joined to the route base at run time.
    expect(scripts.some((source) => source.includes('/date-formats/'))).toBe(true)
  })

  it('renders nothing for a standalone field the display does not show, with no debug output', async () => {
    const html = await $fetch<string>('/')
    const aside = html.match(/<aside class="missing">([\s\S]*?)<\/aside>/)?.[1]
    expect(aside).toBeDefined()
    expect(withoutComments(aside!).trim()).toBe('')
    expect(html).not.toContain('druxt-debug')
  })

  it('serves no development tab icon in production', async () => {
    const response = await fetch('/__druxt/devtools/icon.svg')
    expect(response.headers.get('content-type')).not.toContain('image/svg+xml')
    expect(await response.text()).not.toContain('prefers-color-scheme:dark')
  })

  // The development tools are development's alone: no custom element, no DevTools tab route, no model, no Vue DevTools
  // plugin, and no module extension, such as the router's Route section or useDruxtDevtools()'s calls. The whole
  // output is read, the server's traced node_modules included, since a deployment ships all of it.
  it('builds none of the development tools into production, anywhere in the output', () => {
    const output = useTestContext().nuxt!.options.nitro.output!.dir!
    const all = filesUnder(output).filter((file) => !/\.(?:png|ico|jpe?g|gif|webp|woff2?|ttf|br|gz)$/.test(file))
    const sources = all.map((file) => [file, readFileSync(file, 'utf8')] as const)
    // Positive controls: the scan reads the server render's field markup and the packages traced into node_modules.
    expect(sources.some(([, source]) => source.includes('druxt-field__item'))).toBe(true)
    expect(all.some((file) => file.includes('/server/node_modules/@druxt/client/'))).toBe(true)
    for (const [file, source] of sources) {
      for (const marker of ['druxt-devtools', '/__druxt/devtools', 'module:missing', 'Druxt requests', '$druxtDevtools', 'druxt:devtools:requests', 'module:note', 'createDruxtDevtools', 'druxt-router-devtools', 'section:removed', 'field-not-fetched', 'did not fetch']) {
        expect(source.includes(marker), `${marker} in ${file}`).toBe(false)
      }
      // The Route section's key, not the words, which the router's documentation comments use too.
      expect(/['"]language prefix['"]\s*:/.test(source), `the Route section in ${file}`).toBe(false)
    }
  })
})
