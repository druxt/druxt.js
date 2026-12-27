import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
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
