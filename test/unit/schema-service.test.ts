import { readFileSync } from 'fs'
import { resolve } from 'path'
import template from 'lodash/template'
import Vuex from 'vuex'
import { createLocalVue } from '@vue/test-utils'

import { DruxtSchemaStore } from '../../src/stores/schema'

const source = readFileSync(
  resolve(__dirname, '../../templates/plugin.js'),
  'utf8',
)

// Renders the plugin as Nuxt does, then runs it with the given globals in place of webpack's.
const plugin = ({ refresh, server, files = {}, fetch, hook, refreshes }) => {
  const rendered = template(source, { interpolate: /<%=([\s\S]+?)%>/g })({
    options: { baseUrl: 'https://example.com', schema: { refresh } },
  })
    .replace('export default ', 'return ')
    .split('import(`./schemas/${id}.json`)')
    .join('__file(id)')
  const process = { server: !!server }
  // The module registers its refresh under the site's base URL.
  if (hook)
    process[Symbol.for('druxt.schemaRefresh')] = new Map([
      ['https://example.com', hook],
      ['https://other.example.com', async () => ({ v: 'other site' })],
    ])
  if (refreshes) process[Symbol.for('druxt.schemaRefresh')] = refreshes
  const file = (id) =>
    id in files
      ? Promise.resolve({ default: files[id] })
      : Promise.reject(new Error(`No file ${id}`))
  const create = new Function('process', 'fetch', '__file', rendered)
  const install = create(process, fetch, file)
  let injected
  install(
    { app: { router: { options: { base: '/site' } } } },
    (name, value) => {
      injected = value
    },
  )
  return injected
}

describe('druxt-schema plugin template', () => {
  test('without refresh, the built file', async () => {
    const fetch = jest.fn()
    const druxtSchema = plugin({
      refresh: false,
      files: { 'node--page--default--view': { v: 'built' } },
      fetch,
    })
    expect(await druxtSchema.import('node--page--default--view')).toStrictEqual(
      { v: 'built' },
    )
    expect(fetch).not.toHaveBeenCalled()
  })

  test('on the server, the held schema, else the built file', async () => {
    const hook = jest.fn(async (id) =>
      id === 'node--page--default--view' ? { v: 'held' } : null,
    )
    const files = {
      'node--page--default--view': { v: 'built' },
      'node--article--default--view': { v: 'built article' },
    }
    const druxtSchema = plugin({ refresh: true, server: true, files, hook })

    expect(await druxtSchema.import('node--page--default--view')).toStrictEqual(
      { v: 'held' },
    )
    expect(
      await druxtSchema.import('node--article--default--view'),
    ).toStrictEqual({ v: 'built article' })
  })

  test('a server started with another base URL than the build still refreshes', async () => {
    const files = { 'node--page--default--view': { v: 'built' } }
    // Built against https://example.com, started against a service name.
    const started = new Map([
      ['http://drupal:8080', async () => ({ v: 'held' })],
    ])
    expect(
      await plugin({
        refresh: true,
        server: true,
        files,
        refreshes: started,
      }).import('node--page--default--view'),
    ).toStrictEqual({ v: 'held' })

    // With several sites in the process and none on the built base URL, none is guessed.
    const several = new Map([
      ['http://a.example', async () => ({ v: 'a' })],
      ['http://b.example', async () => ({ v: 'b' })],
    ])
    expect(
      await plugin({
        refresh: true,
        server: true,
        files,
        refreshes: several,
      }).import('node--page--default--view'),
    ).toStrictEqual({ v: 'built' })
  })

  test('in the browser, the server route under the router base, else the built file', async () => {
    const fetch = jest.fn(async (url) =>
      url === '/site/_druxt/schema/node--page--default--view'
        ? { ok: true, json: async () => ({ v: 'route' }) }
        : // A host without the route, such as a static site, answers a plain 404.
          { ok: false, status: 404, headers: { get: () => null } },
    )
    const files = { 'node--article--default--view': { v: 'built article' } }
    const druxtSchema = plugin({ refresh: true, files, fetch })

    expect(await druxtSchema.import('node--page--default--view')).toStrictEqual(
      { v: 'route' },
    )
    expect(
      await druxtSchema.import('node--article--default--view'),
    ).toStrictEqual({ v: 'built article' })
  })

  test('a missing mode falls back to the default mode, refreshed first', async () => {
    const hook = jest.fn(async (id) =>
      id === 'node--page--default--view' ? { v: 'held default' } : false,
    )
    const druxtSchema = plugin({ refresh: true, server: true, hook })

    expect(await druxtSchema.import('node--page--teaser--view')).toStrictEqual({
      v: 'held default',
    })
  })

  test('a mode with no built file falls back to the built default mode', async () => {
    const files = { 'node--page--default--view': { v: 'built default' } }
    const druxtSchema = plugin({ refresh: false, files })

    expect(await druxtSchema.import('node--page--teaser--view')).toStrictEqual({
      v: 'built default',
    })
    // The form displays have their own default.
    await expect(
      druxtSchema.import('node--page--teaser--form'),
    ).rejects.toThrow('No file node--page--default--form')
  })

  test('a mode that fails to load falls back to the default mode', async () => {
    const fetch = jest.fn(async (url) => {
      if (url.endsWith('node--page--teaser--view'))
        throw new Error('Network error')
      return { ok: true, json: async () => ({ v: 'route default' }) }
    })
    const druxtSchema = plugin({ refresh: true, fetch })

    // The request fails and the build has no file for the mode either.
    expect(await druxtSchema.import('node--page--teaser--view')).toStrictEqual({
      v: 'route default',
    })
  })

  test('the default mode has no fallback, and fails with its own error', async () => {
    const files = { 'node--page--teaser--view': { v: 'built teaser' } }
    const druxtSchema = plugin({ refresh: false, files })

    await expect(
      druxtSchema.import('node--page--default--view'),
    ).rejects.toThrow('No file node--page--default--view')
    // A mode whose default is missing too fails with the default's error.
    await expect(druxtSchema.import('node--page--card--view')).rejects.toThrow(
      'No file node--page--default--view',
    )
  })
  test('a schema Drupal no longer has is not served from the build', async () => {
    const files = {
      'node--page--teaser--view': { v: 'built teaser' },
      'node--page--default--view': { v: 'built default' },
    }

    // On the server.
    const hook = jest.fn(async (id) =>
      id === 'node--page--default--view' ? { v: 'held default' } : false,
    )
    expect(
      await plugin({ refresh: true, server: true, files, hook }).import(
        'node--page--teaser--view',
      ),
    ).toStrictEqual({ v: 'held default' })

    // In the browser, where the route marks the 404.
    const fetch = jest.fn(async (url) =>
      url.endsWith('node--page--default--view')
        ? { ok: true, json: async () => ({ v: 'route default' }) }
        : {
            ok: false,
            status: 404,
            headers: {
              get: (name) => (name === 'X-Druxt-Schema' ? 'missing' : null),
            },
          },
    )
    expect(
      await plugin({ refresh: true, files, fetch }).import(
        'node--page--teaser--view',
      ),
    ).toStrictEqual({ v: 'route default' })

    // With no default either, the load fails as a missing built file does.
    await expect(
      plugin({
        refresh: true,
        server: true,
        files,
        hook: async () => false,
      }).import('node--page--default--view'),
    ).rejects.toThrow('No Druxt schema')
    // Marked, so a component can tell a missing display from a failed load.
    await expect(
      plugin({
        refresh: true,
        server: true,
        files,
        hook: async () => false,
      }).import('node--page--default--view'),
    ).rejects.toMatchObject({ code: 'DRUXT_SCHEMA_MISSING' })
  })
  describe('labels', () => {
    const spanish = {
      'node--recipe': {
        field_difficulty: { label: 'Dificultad', description: null },
      },
    }

    test('without refresh, the built labels file', async () => {
      const druxtSchema = plugin({
        refresh: false,
        files: { 'labels/es': spanish },
        fetch: jest.fn(),
      })
      expect(await druxtSchema.labels('es')).toStrictEqual(spanish)
    })

    test('none for a language without a labels file', async () => {
      const druxtSchema = plugin({
        refresh: false,
        files: {},
        fetch: jest.fn(),
      })
      expect(await druxtSchema.labels('en')).toStrictEqual({})
    })

    test('on the server, the held labels', async () => {
      const hook = jest.fn(async (id) =>
        id === 'labels/es' ? { held: true } : null,
      )
      const druxtSchema = plugin({
        refresh: true,
        server: true,
        files: { 'labels/es': spanish },
        hook,
      })
      expect(await druxtSchema.labels('es')).toStrictEqual({ held: true })
    })

    test('on the server, the built labels when they cannot be regenerated', async () => {
      const hook = jest.fn(async () => {
        throw new Error('The languages could not be read.')
      })
      const druxtSchema = plugin({
        refresh: true,
        server: true,
        files: { 'labels/es': spanish },
        hook,
      })
      expect(await druxtSchema.labels('es')).toStrictEqual(spanish)
    })

    test('in one store, the built labels while they cannot be regenerated, and the regenerated ones after a flush', async () => {
      createLocalVue().use(Vuex)
      const regenerated = {
        'node--recipe': {
          field_difficulty: { label: 'Dificultad', description: 'Regenerated' },
        },
      }
      const hook = jest.fn(async () => {
        throw new Error('The languages could not be read.')
      })
      const store = new Vuex.Store()
      store.$druxtSchema = plugin({
        refresh: true,
        server: true,
        files: { 'labels/es': spanish },
        hook,
      })
      DruxtSchemaStore({ store })

      expect(await store.dispatch('druxtSchema/getLabels', 'es')).toStrictEqual(
        spanish,
      )
      expect(hook).toHaveBeenCalledTimes(1)

      // Drupal answers again. The store keeps the built labels until its next flush, as it does a built schema.
      hook.mockImplementation(async (id) =>
        id === 'labels/es' ? regenerated : null,
      )
      expect(await store.dispatch('druxtSchema/getLabels', 'es')).toStrictEqual(
        spanish,
      )
      expect(hook).toHaveBeenCalledTimes(1)

      store.commit('druxtSchema/flushSchemas')
      expect(await store.dispatch('druxtSchema/getLabels', 'es')).toStrictEqual(
        regenerated,
      )
      expect(hook).toHaveBeenCalledTimes(2)
    })

    test('in the browser, the built labels when the server route fails', async () => {
      const fetch = jest.fn(async () => ({
        ok: false,
        status: 502,
        headers: { get: () => null },
      }))
      const druxtSchema = plugin({
        refresh: true,
        files: { 'labels/es': spanish },
        fetch,
      })
      expect(await druxtSchema.labels('es')).toStrictEqual(spanish)
    })

    test('in the browser, the server route', async () => {
      const fetch = jest.fn(async (url) =>
        url === '/site/_druxt/schema/labels%2Fes'
          ? { ok: true, json: async () => ({ route: true }) }
          : { ok: false, status: 404, headers: { get: () => null } },
      )
      const druxtSchema = plugin({
        refresh: true,
        files: { 'labels/es': spanish },
        fetch,
      })
      expect(await druxtSchema.labels('es')).toStrictEqual({ route: true })
    })
  })
})
