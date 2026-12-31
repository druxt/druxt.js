import { describe, expect, it, vi } from 'vitest'
import { useNuxtApp } from '#imports'
import { isDeprecationCode } from '../../packages/client/src'
import { DRUXT_REMOVED, compatSentence, removedSentence } from '../../packages/compat/src/removed'
import type { DruxtRemoved } from '../../packages/compat/src/removed'
import * as mixins from '../../packages/compat/src/runtime/mixins'
import { druxtEntityProps, druxtFieldProps } from '../../packages/entity/src/runtime/props'
import DruxtView from '../../packages/views/src/runtime/components/DruxtView'
import { GONE_STORE_CALLS, MOVED_STORE_CALLS } from '../../packages/compat/src/runtime/store'
import { resetCompatWarnings, warnCompat } from '../../packages/compat/src/runtime/warn'

const entries = Object.entries(DRUXT_REMOVED) as Array<[string, DruxtRemoved]>

describe('what Druxt 2 removed from 1.x', () => {
  it('gives each entry a code of its own, in the compat package\'s code space', () => {
    const codes = entries.map(([, entry]) => entry.code)
    for (const code of codes) {
      expect(isDeprecationCode(code)).toBe(true)
      expect(code.startsWith('DRUXT_D12')).toBe(true)
    }
    expect(new Set(codes).size).toBe(codes.length)
  })

  // The list is what the upgrade table is made from. A mixin the package exports with no entry would be left out.
  it('lists every mixin the compat package exports', () => {
    const exported = Object.keys(mixins).filter((name) => /^Druxt[A-Za-z]+Mixin$/.test(name))
    expect(exported.length).toBeGreaterThan(10)
    for (const name of new Set(exported)) expect(DRUXT_REMOVED).toHaveProperty(name)
    expect(entries.filter(([, entry]) => entry.kind === 'mixin').map(([name]) => name).sort()).toEqual([...new Set(exported)].sort())
  })

  // The upgrade table is made from the replacement, so a prop it names must be one a wrapper can declare.
  it('sends a wrapper on DruxtEntityContextMixin to a context prop of its own, as no 2.x props object has one', () => {
    expect(Object.keys({ ...druxtEntityProps, ...druxtFieldProps })).not.toContain('context')
    const { replacement } = DRUXT_REMOVED.DruxtEntityContextMixin
    expect(replacement).not.toMatch(/druxt(Entity|Field)Props/)
    expect(replacement).toBe('declare a `context` prop on the wrapper, and pass `context` on to each child that reads it')
  })

  it('lists the `type` prop that DruxtView no longer has', () => {
    expect(Object.keys((DruxtView as unknown as { props: object }).props)).not.toContain('type')
    expect(entries.map(([, entry]) => entry.subject)).toContain('`DruxtView`\'s `type` prop')
  })

  // 1.x read both again in the browser on every static site.
  it('says what a static page reads again in the browser: a view with druxt.static.hybrid, and no entity', () => {
    const read = Object.fromEntries(entries.filter(([, entry]) => entry.subject.includes('read again in the browser')).map(([, entry]) => [entry.from, entry.replacement]))
    expect(Object.keys(read).sort()).toEqual(['druxt-entity', 'druxt-views'])
    for (const replacement of Object.values(read)) expect(replacement).toContain('`druxt.static.hybrid`')
  })

  // 1.x's `druxt` package exported these names. A site that imports one gets it from the alias, or reads in the upgrade
  // table what took its place: an import the alias lacks fails the build with no word on where it went.
  it('provides or lists every export of 1.x\'s druxt package', async () => {
    const alias = await import('../../packages/compat/src/runtime/aliases/druxt')
    const exported = ['DruxtClient', 'DruxtStore', 'DruxtModule', 'DruxtClass', 'deprecate', 'getLanguages', 'getLinkUrl', 'resolveLink', 'getFrontendUrl']
    const listed = entries.filter(([, entry]) => entry.from === 'druxt' && entry.kind === 'function').map(([, entry]) => entry.subject)
    for (const name of exported) {
      if (name in alias) continue
      expect(listed, name).toContain(`\`${name}()\``)
    }
  })

  // 1.x's link helpers resolved a link item's `uri` for a wrapper. `@druxt/entity/runtime` exports the rule the link
  // field follows, so the list names it.
  it('names linkTarget() from @druxt/entity/runtime in place of 1.x\'s getLinkUrl() and resolveLink()', async () => {
    for (const entry of [DRUXT_REMOVED.getLinkUrl, DRUXT_REMOVED.resolveLink]) {
      expect(entry.replacement, entry.subject).toContain('`linkTarget()` from `@druxt/entity/runtime`')
    }
    const { linkTarget } = await import('../../packages/entity/src/runtime/link')
    expect(linkTarget('internal:/recipes', 'es')).toEqual({ to: '/es/recipes' })
  })

  // The same for 1.x's `druxt-schema` package, whose alias exports three of its four names.
  it('provides or lists every export of 1.x\'s druxt-schema package', async () => {
    const alias = await import('../../packages/compat/src/runtime/aliases/druxt-schema')
    const listed = entries.filter(([, entry]) => entry.from === 'druxt-schema' && entry.kind === 'function').map(([, entry]) => entry.subject)
    for (const name of ['DruxtSchema', 'DruxtSchemaMixin', 'DruxtSchemaStore', 'createSchemaRefresh']) {
      if (name in alias) continue
      expect(listed, name).toContain(`\`${name}()\``)
    }
    expect(listed).toContain('`createSchemaRefresh()`')
    // The alias has `DruxtSchemaStore` as the Pinia store definition. The 1.x call that registered a Vuex module is gone.
    expect(listed).toContain('`DruxtSchemaStore({ store })`')
    expect(DRUXT_REMOVED.schemaStoreState).toMatchObject({ subject: '`state.druxtSchema.schemas[id]`', from: 'druxt-schema', shimmed: false })
  })

  // 1.x's `druxt-menu` exported these names. The alias has the class, the store and the mixin, and the list says
  // where the link helper went.
  it('provides or lists every export of 1.x\'s druxt-menu package', async () => {
    const alias = await import('../../packages/compat/src/runtime/aliases/druxt-menu')
    const exported = ['DruxtMenu', 'DruxtMenuStore', 'DruxtMenuMixin', 'getMenuLinkUrl']
    const listed = entries.filter(([, entry]) => entry.from === 'druxt-menu' && entry.kind === 'function').map(([, entry]) => entry.subject)
    for (const name of exported) {
      if (name in alias) continue
      expect(listed, name).toContain(`\`${name}()\``)
    }
  })

  // 0.26.0 overlaid a schema's labels by langcode. Druxt 2 builds a whole schema for each language, so the label
  // helpers, their route and the router's second route for a language's front page have a replacement each.
  it('lists what the per-language schemas and routes replaced, each with what to use', () => {
    const by = (subject: string) => entries.find(([, entry]) => entry.subject === subject)?.[1]
    expect(by('`DruxtSchema.getLabels()`')).toMatchObject({ from: 'druxt-schema', replacement: expect.stringContaining('`getSchemaById(id, { langcode })`') })
    expect(by('`DruxtSchema.getAllLabels()`')).toMatchObject({ from: 'druxt-schema', replacement: expect.stringContaining('`getSchemaById(id, { langcode })`') })
    expect(by('`DruxtSchema.getPrefixes()`')).toMatchObject({ from: 'druxt-schema', replacement: expect.stringContaining('`getLanguages()` from `@druxt/core`') })
    expect(by('`$druxtSchema.labels()`')).toMatchObject({ from: 'druxt-schema', replacement: expect.stringContaining('`useDruxtSchemaStore().get({ resourceType, langcode })`') })
    expect(by('The route `GET /_druxt/schema/labels/<langcode>`')).toMatchObject({ from: 'druxt-schema', replacement: expect.stringContaining('`/api/_druxt/schema/<prefix>/<id>`') })
    expect(by('The route `druxt-router__<langcode>__home`')).toMatchObject({ from: 'druxt-router', replacement: expect.stringContaining('`druxt-router__<langcode>`') })
    expect(DRUXT_REMOVED.getLanguages.replacement).toBe('call `useDruxtLanguages()` in the app, or `getLanguages()` from `@druxt/core` in a module')
  })

  it('lists every store call that moved or went, with the replacement the store names', () => {
    for (const [call, moved] of Object.entries(MOVED_STORE_CALLS)) {
      const entry = (DRUXT_REMOVED as Record<string, DruxtRemoved>)[call]
      expect(entry, call).toBeDefined()
      expect(entry!.shimmed).toBe(true)
      expect(entry!.replacement).toBe(`call it as \`${moved.to.join('/')}\``)
    }
    for (const [call, instead] of Object.entries(GONE_STORE_CALLS)) {
      const entry = (DRUXT_REMOVED as Record<string, DruxtRemoved>)[call]
      expect(entry, call).toBeDefined()
      expect(entry!.shimmed).toBe(false)
      expect(entry!.replacement).toBe(instead)
    }
  })

  // The docs print the sentence the warning prints.
  it('builds the warning\'s sentence from the entry, naming the place when it is known', () => {
    expect(removedSentence(DRUXT_REMOVED.fetchOption, 'RecipeCard')).toBe('the `fetch()` option in RecipeCard is 1.x. On 2.x, load data with `useAsyncData()` or a Druxt composable.')
    expect(removedSentence(DRUXT_REMOVED.DruxtMenuMixin)).toBe('`DruxtMenuMixin` is 1.x. On 2.x, declare `druxtMenuProps` and call `useDruxtMenu()`.')
    expect(compatSentence('$store.commit()', 'call the action')).toBe('$store.commit() is 1.x. On 2.x, call the action.')
  })

  it('names a 2.x replacement for every entry, and the 1.x package it came from', () => {
    for (const [name, entry] of entries) {
      expect(entry.replacement.length, name).toBeGreaterThan(8)
      expect(entry.from, name).toMatch(/^druxt(-[a-z]+)?$/)
      // A warning that is never printed needs no shim wording of its own.
      if (!entry.warns) expect(entry.shim, name).toBeUndefined()
    }
  })
})

// The docs render a subject, a message and a replacement as inline Markdown, so code is in backticks in all three.
describe('code in the list\'s text', () => {
  it('is in backticks wherever it is a call, a store path or a 1.x name', () => {
    const bare = /(?<!`)(?:\$store|use[A-Z][A-Za-z]*\(|druxt[A-Z][A-Za-z]*\/|Druxt[A-Z][A-Za-z]+Mixin|\b(?:get|getResults|fetch|head)\(\))/
    for (const [name, entry] of entries) {
      for (const text of [entry.subject, entry.shim, entry.replacement]) {
        if (!text) continue
        // Text outside backticks holds no code.
        expect(text.replace(/`[^`]*`/g, ''), `${name}: ${text}`).not.toMatch(bare)
        expect((text.match(/`/g) || []).length % 2, `${name}: ${text}`).toBe(0)
      }
    }
  })
})

// 0.26.0 printed each deprecation once. A shim used in a loop would otherwise fill the console.
describe('a compat warning', () => {
  it('prints once for each shim and place on a page load, and again on the next', () => {
    const app = useNuxtApp() as unknown as object
    resetCompatWarnings(app)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      warnCompat('`this.$store`', 'call the Pinia store', 'DruxtLegacy')
      warnCompat('`this.$store`', 'call the Pinia store', 'DruxtLegacy')
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0]![0]).toBe('[druxt/compat] `this.$store` in DruxtLegacy is 1.x. On 2.x, call the Pinia store.')

      // Another place, or another shim, is another warning.
      warnCompat('`this.$store`', 'call the Pinia store', 'DruxtOther')
      warnCompat('the `head()` option', 'call `useHead()`', 'DruxtLegacy')
      expect(warn).toHaveBeenCalledTimes(3)

      // The next page load warns again.
      resetCompatWarnings(app)
      warnCompat('`this.$store`', 'call the Pinia store', 'DruxtLegacy')
      expect(warn).toHaveBeenCalledTimes(4)
    } finally {
      warn.mockRestore()
      resetCompatWarnings(app)
    }
  })
})
