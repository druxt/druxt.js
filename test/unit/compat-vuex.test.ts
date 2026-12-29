import { readFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNamespacedHelpers, mapActions, mapGetters, mapMutations, mapState } from '../../packages/compat/src/runtime/aliases/vuex'

const host = () => ({
  $store: {
    state: { druxt: { resources: { a: 1 } }, druxtRouter: { route: { label: 'Home' } } },
    getters: {},
    dispatch: vi.fn(async (type: string, payload?: unknown) => ({ type, payload })),
    commit: vi.fn((type: string, payload?: unknown) => ({ type, payload })),
  },
})

describe('the vuex helpers over $store', () => {
  it('mapState reads by key, by function and by namespace', () => {
    const vm = host()
    const state = mapState('druxtRouter', ['route'])
    expect(state.route!.call(vm)).toEqual({ label: 'Home' })
    const byObject = mapState({ res: (state: unknown) => (state as { druxt: { resources: unknown } }).druxt.resources, route: 'druxtRouter' })
    expect(byObject.res!.call(vm)).toEqual({ a: 1 })
    expect(byObject.route!.call(vm)).toEqual({ route: { label: 'Home' } })
  })

  it('mapActions dispatches and mapMutations commits with the namespace', async () => {
    const vm = host()
    const actions = mapActions('druxt', { load: 'getResource' })
    await actions.load!.call(vm, { id: 1 })
    expect(vm.$store.dispatch).toHaveBeenCalledWith('druxt/getResource', { id: 1 })
    const mutations = mapMutations(['druxtRouter/setRoute'])
    mutations['druxtRouter/setRoute']!.call(vm, 'r')
    expect(vm.$store.commit).toHaveBeenCalledWith('druxtRouter/setRoute', 'r')
    const scoped = createNamespacedHelpers('druxtViews').mapActions(['getResults'])
    await scoped.getResults!.call(vm)
    expect(vm.$store.dispatch).toHaveBeenCalledWith('druxtViews/getResults', undefined)
  })

  it('calls an entry that is a function with the component as this, a dispatch or a commit in the namespace, and the arguments', async () => {
    const vm = host()
    type Call = (this: unknown, call: (type: string, payload?: unknown, options?: { root?: boolean }) => unknown, ...args: unknown[]) => unknown
    const seen: unknown[] = []
    const load: Call = function (dispatch, id, mode) {
      seen.push(this, mode)
      return dispatch('getResource', { id })
    }
    const actions = mapActions('druxt', { load, root: ((dispatch) => dispatch('druxtMenu/get', 'main', { root: true })) as Call })
    expect(await actions.load!.call(vm, 1, 'full')).toEqual({ type: 'druxt/getResource', payload: { id: 1 } })
    expect(seen).toEqual([vm, 'full'])
    expect(await actions.root!.call(vm)).toEqual({ type: 'druxtMenu/get', payload: 'main' })
    const bare = mapActions({ load: ((dispatch, id) => dispatch('druxt/getResource', id)) as Call })
    expect(await bare.load!.call(vm, 2)).toEqual({ type: 'druxt/getResource', payload: 2 })
    const mutations = mapMutations('druxtRouter', { route: ((commit, path) => commit('setRoute', path)) as Call })
    expect(mutations.route!.call(vm, '/a')).toEqual({ type: 'druxtRouter/setRoute', payload: '/a' })
  })

  it('mapGetters reads the getters object, which 2.x leaves empty', () => {
    const vm = host()
    expect(mapGetters('druxtMenu', ['tree']).tree!.call(vm)).toBeUndefined()
  })
})

// The build writes the runtime file by file, and bundles the list of what 2.x removed under another name. A relative
// path from a runtime file to that list points at a file the package does not have, and a site's development server
// cannot load it.
describe('the runtime files that read the list of what 2.x removed', () => {
  it('import the list by the package\'s own name', () => {
    const runtime = resolve(dirname(fileURLToPath(import.meta.url)), '../../packages/compat/src/runtime')
    for (const file of ['store.ts', 'warn.ts']) {
      const source = readFileSync(resolve(runtime, file), 'utf8')
      expect(source, file).toContain("from '@druxt/compat/removed'")
      expect(source, file).not.toMatch(/from '\.\.\/removed'/)
    }
  })
})

// The mixin asks the build whether it runs on the server, by a constant the bundler writes in. So it is bundled here
// as a server's code, with the Vue and the renderer that it runs under.
describe('Nuxt 2\'s fetch() option, on a server render', () => {
  const site = globalThis as unknown as { compatFetchApp?: { payload: { data: Record<string, unknown> } } }
  afterEach(() => {
    delete site.compatFetchApp
  })

  /** Renders each component on a page, and gives the page's text and what its payload has. */
  const rendered = async (components: Array<{ options: Record<string, unknown>, props?: Record<string, unknown> }>): Promise<{ text: string, data: Record<string, unknown> }> => {
    const file = resolve(dirname(fileURLToPath(import.meta.url)), '../../packages/compat/src/runtime/options.ts')
    const stubs: Record<string, string> = {
      '#imports': 'export const useNuxtApp = () => globalThis.compatFetchApp\nexport const useRoute = () => ({ fullPath: "/page" })\nexport const useHead = () => {}\nexport const useRuntimeConfig = () => ({ public: {} })',
      'compat-page': `export { legacyOptionsMixin } from ${JSON.stringify(file)}\nexport { createSSRApp, h } from 'vue'\nexport { renderToString } from 'vue/server-renderer'`,
    }
    const output = await build({
      configFile: false,
      logLevel: 'silent',
      define: { 'import.meta.server': 'true', 'import.meta.client': 'false', 'import.meta.dev': 'false' },
      plugins: [{
        name: 'app-stubs',
        enforce: 'pre',
        // Vite gives the entry as a path.
        resolveId: (id) => (basename(id) in stubs ? `\0${basename(id)}` : undefined),
        load: (id) => stubs[id.slice(1)],
      }],
      ssr: { noExternal: true },
      build: { ssr: 'compat-page', write: false, minify: false, rollupOptions: { output: { codeSplitting: false } } },
    })
    const { output: [chunk] } = output as unknown as { output: [{ code: string }] }
    const { legacyOptionsMixin, createSSRApp, h, renderToString } = await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(chunk.code).toString('base64')}`) as typeof import('vue') & typeof import('vue/server-renderer') & { legacyOptionsMixin: object }
    site.compatFetchApp = { payload: { data: {} } }
    const app = createSSRApp({ render: () => components.map(({ options, props }) => h('p', [h(options as never, props)])) })
    app.mixin(legacyOptionsMixin)
    const html = await renderToString(app)
    return { text: html.replace(/<[^>]*>/g, ' ').trim().replace(/\s+/g, ' '), data: site.compatFetchApp.payload.data }
  }

  const card = (extra: Record<string, unknown> = {}) => ({
    name: 'Card',
    props: ['id', 'enabled'],
    data: () => ({ text: 'none' }),
    async fetch(this: { id: string, text: string }) {
      this.text = `card ${this.id}`
    },
    render(this: { text: string }) {
      return this.text
    },
    ...extra,
  })

  it('gives each component with the same fetchKey its own entry', async () => {
    const options = card({ fetchKey: 'card' })
    const { text, data } = await rendered([{ options, props: { id: 'a' } }, { options, props: { id: 'b' } }])
    expect(text).toBe('card a card b')
    expect(data).toEqual({ 'druxt:compat:fetch:card:0': { text: 'card a' }, 'druxt:compat:fetch:card:1': { text: 'card b' } })
  })

  it('calls a fetchKey with the component as this, and a counter for each name', async () => {
    const options = card({ fetchKey(this: { id: string }, count: (name?: string) => number) {
      return `${this.id}-${count('card')}-${count()}`
    } })
    const { data } = await rendered([{ options, props: { id: 'a' } }, { options, props: { id: 'b' } }])
    expect(Object.keys(data)).toEqual(['druxt:compat:fetch:a-0-0', 'druxt:compat:fetch:b-1-1'])
  })

  it('calls fetchOnServer with the component as this, and only false keeps fetch() from the server', async () => {
    const options = card({ fetchOnServer(this: { enabled?: boolean }) {
      return this.enabled
    } })
    const { text } = await rendered([{ options, props: { id: 'a', enabled: true } }, { options, props: { id: 'b', enabled: false } }, { options, props: { id: 'c' } }])
    expect(text).toBe('card a none card c')
  })

  it('sends the error of a fetch() that failed, in place of its data', async () => {
    const options = card({ fetchKey: 'failed', fetch: () => Promise.reject(Object.assign(new Error('offline'), { statusCode: 503 })) })
    const { data } = await rendered([{ options, props: { id: 'a' } }])
    expect(data).toEqual({ 'druxt:compat:fetch:failed:0': { _error: { message: 'offline', statusCode: 503 } } })
  })
})
