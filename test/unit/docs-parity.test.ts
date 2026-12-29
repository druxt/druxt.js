import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { pageEntries } from '../../scripts/docs-parity/baseline.mjs'
import { compare, strictFailures } from '../../scripts/docs-parity/compare.mjs'
import { fileEntries, sourceEntries } from '../../scripts/docs-parity/source.mjs'

const root = fileURLToPath(new URL('./fixtures/docs-parity', import.meta.url))
/** An inventory entry or a report row, as far as these tests read it: the scripts' JSDoc types them as plain objects. */
type Entry = { package: string, id: string }

const entries = sourceEntries(root, ['client', 'core', 'router']) as Entry[]
const entry = (pkg: string, id: string) => entries.find((e) => e.package === pkg && e.id === id)

describe('fileEntries', () => {
  // The script is read as Vue's own parser reads it, whatever the case and the white space of its closing tag.
  it.each([
    ['a script', "<script lang=\"ts\">\n/** Renders a card. */\nexport default defineComponent({ name: 'DruxtCard' })\n</script >\n"],
    ['a setup script', '<script setup lang="ts">\n/** Renders a card. */\nconst card = 1\n</SCRIPT>\n'],
    ['a script beside a setup script', "<script setup>\nconst card = 1\n</script>\n<script>\n/** Renders a card. */\nexport default defineComponent({ name: 'DruxtCard' })\n</script\t>\n"],
  ])('reads the doc of a single-file component with %s', (_, source) => {
    const dir = mkdtempSync(join(tmpdir(), 'druxt-docs-parity-'))
    try {
      const file = join(dir, 'DruxtCard.vue')
      writeFileSync(file, source)
      expect(fileEntries(file, 'core')).toEqual([expect.objectContaining({ id: 'DruxtCard', description: true })])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('sourceEntries', () => {
  it('reads a props object as one entry per key, described by its JSDoc', () => {
    expect(entry('router', 'druxtRouterProps')).toMatchObject({ description: true })
    expect(entry('router', 'druxtRouterProps.route')).toMatchObject({ description: true })
    expect(entry('router', 'druxtRouterProps.path')).toMatchObject({ description: false })
  })

  it('reads a composable with its parameter tags', () => {
    expect(entry('router', 'useDruxtRouterEntity')).toMatchObject({ description: true, arity: 1, params: 1, describedParams: 1 })
    // Nothing is invented from what it returns.
    expect(entries.filter((e) => e.id.startsWith('useDruxtRouterEntity.'))).toEqual([])
  })

  it('reads a component\'s props, resolving a props object spread from another package', () => {
    expect(entry('router', 'DruxtRouter.props.path')).toMatchObject({ description: true })
    expect(entry('router', 'DruxtRouter.props.langcode')).toMatchObject({ description: true })
    expect(entry('router', 'DruxtRouter.props.modelValue')).toMatchObject({ description: true })
  })

  it('reads the contract passed to useDruxtModule() in setup as the druxt hooks', () => {
    expect(entry('router', 'DruxtRouter.druxt.fetchConfig')).toMatchObject({ description: true })
    expect(entry('router', 'DruxtRouter.druxt.propsData')).toMatchObject({ description: true, examples: 1 })
    expect(entry('router', 'DruxtRouter.druxt.key')).toMatchObject({ description: false })
  })

  it('reads an inline contract in an arrow setup', () => {
    expect(entry('core', 'DruxtInline.props.langcode')).toMatchObject({ description: true })
    expect(entry('core', 'DruxtInline.druxt.componentOptions')).toMatchObject({ description: true })
  })

  it('reads a contract another file\'s function returns, with the hooks added to it', () => {
    expect(entry('core', 'DruxtFactory.druxt')).toMatchObject({ description: true })
    // From the function, in an object literal and in a constant it returns by its short name.
    expect(entry('core', 'DruxtFactory.druxt.fetchData')).toMatchObject({ description: true, params: 1, describedParams: 1 })
    expect(entry('core', 'DruxtFactory.druxt.componentOptions')).toMatchObject({ description: true })
    // From the function that returns the contract it is given with more hooks.
    expect(entry('core', 'DruxtFactory.druxt.slots')).toMatchObject({ description: true })
    // From the component.
    expect(entry('core', 'DruxtFactory.druxt.wrapperAttrs')).toMatchObject({ description: true })
  })

  it('reads the props object a component names as its props', () => {
    expect(entry('core', 'DruxtFactory.props.langcode')).toMatchObject({ description: true })
  })

  it('reads a Pinia store\'s state, getters and actions', () => {
    expect(entry('router', 'useDruxtRouterStore')).toMatchObject({ description: true })
    expect(entry('router', 'useDruxtRouterStore.state')).toMatchObject({ description: true })
    expect(entry('router', 'useDruxtRouterStore.getters.count')).toMatchObject({ description: true })
    expect(entry('router', 'useDruxtRouterStore.actions.getRoute')).toMatchObject({ description: true, params: 1, describedParams: 1 })
  })

  it('reads a class\'s methods and accessors', () => {
    expect(entry('client', 'DruxtClient.getResource')).toMatchObject({ description: true, arity: 4, params: 4, describedParams: 4 })
    expect(entry('client', 'DruxtClient.baseUrl')).toMatchObject({ description: true })
  })

  it('reads the parameters of a class field that is a function', () => {
    expect(entry('client', 'DruxtClient.getIndex')).toMatchObject({ description: true, arity: 1, params: 0 })
  })

  it('reads the last definition of a prop or a hook that a component spreads and then defines again', () => {
    for (const id of ['DruxtInline.props.modelValue', 'DruxtInline.druxt.slots']) {
      expect(entries.filter((e) => e.package === 'core' && e.id === id), id).toEqual([expect.objectContaining({ description: false })])
    }
  })

  it('reads a relative import from the file it names, where another file declares the same name', () => {
    expect(entry('router', 'DruxtRouter.druxt.componentOptions')).toMatchObject({ description: true })
    expect(entry('router', 'DruxtRouter.druxt.unrelated')).toBeUndefined()
  })
})

// A tiny 1.x API reference, in the shape druxt-docgen wrote into llms-full.txt.
const page = (pkg: string, anchors: string[]) => [
  `Source: https://druxtjs.org/api/packages/${pkg}/index`,
  '',
  ...anchors.flatMap((a) => [`<a name="${a}"></a>`, `### ${a}`, 'Described.', '']),
].join('\n')
const baselineText = ['# Docs', '', '# API', '', page('router', ['module_DruxtRouter.props.mode']), page('entity', ['module_DruxtEntity.props.mode'])].join('\n')
const doc = { description: true, arity: 0, params: 0, describedParams: 0, examples: 0 }

describe('pageEntries', () => {
  const params = (table: string[]) => pageEntries({
    url: 'https://druxtjs.org/api/packages/router/router',
    body: ['<a name="DruxtRouter+getRoute"></a>', '', '### .getRoute(path)', 'Described.', '', ...table, ''].join('\n'),
  })

  it('reads a described parameter from a table with a Default column', () => {
    expect(params(['| Param | Type | Default | Description |', '| --- | --- | --- | --- |', '| path | <code>string</code> | <code>&quot;/&quot;</code> | The route path. |', '| [other] | <code>string</code> | <code>x</code> |  |']))
      .toEqual([expect.objectContaining({ params: 2, describedParams: 1 })])
  })

  it('reads a described parameter whose type has a pipe in it', () => {
    expect(params(['| Param | Type | Description |', '| --- | --- | --- |', '| context | <code>object</code> \\| <code>string</code> | The context. |']))
      .toEqual([expect.objectContaining({ params: 1, describedParams: 1 })])
  })
})

describe('compare', () => {
  it('counts what a merged entry lost by the best documented of its 1.x entries in each respect, once', () => {
    const row = (name: string, text: string) => `| ${name} | <code>string</code> | ${text} |`
    const entryOf = (name: string, params: number, examples: number) => [
      `<a name="module_${name}"></a>`, `### ${name}`, 'Described.', '',
      ...(params ? ['| Param | Type | Description |', '| --- | --- | --- |', ...Array.from({ length: params }, (_, i) => row(`p${i}`, 'A value.')), ''] : []),
      ...Array.from({ length: examples }, () => '**Example**  \n'),
    ]
    const text = ['# API', '', 'Source: https://druxtjs.org/api/packages/router/index', '', ...entryOf('One', 3, 0), ...entryOf('Two', 0, 1), ...entryOf('Three', 0, 1)].join('\n')
    const report = compare({
      baselineText: text,
      inventory: [{ package: 'router', id: 'target', ...doc, arity: 3 }],
      decisions: { renamed: { 'router:One': 'target', 'router:Two': 'target', 'router:Three': 'target' } },
    })
    expect(report.totals).toMatchObject({ kept: 1, merged: 2, lost: 0, lostParams: 3, lostExamples: 1 })
  })

  it('reports a package not yet ported apart, and --strict ignores it', () => {
    const report = compare({
      baselineText,
      inventory: [{ package: 'router', id: 'DruxtRouter.props.mode', ...doc }],
      decisions: { notPorted: ['entity'] },
    })
    expect(report.totals).toMatchObject({ kept: 1, lost: 0, notPorted: 1 })
    expect((report.rows as Entry[]).find((r) => r.id === 'DruxtEntity.props.mode')).toMatchObject({ status: 'notPorted', package: 'entity' })
    expect(strictFailures(report.totals)).toBe(0)
  })

  it('still fails a ported package\'s lost entry when another package has the same id', () => {
    const report = compare({
      baselineText,
      inventory: [{ package: 'core', id: 'DruxtRouter.props.mode', ...doc }],
      decisions: { notPorted: ['entity'] },
    })
    expect(report.totals).toMatchObject({ kept: 0, lost: 1 })
    expect(strictFailures(report.totals)).toBe(1)
  })

  it('follows a rename into another package when the target names it', () => {
    const report = compare({
      baselineText,
      inventory: [{ package: 'core', id: 'druxtModuleProps.mode', ...doc }],
      decisions: { notPorted: ['entity'], renamed: { 'router:DruxtRouter.props.mode': 'core:druxtModuleProps.mode' } },
    })
    expect(report.totals).toMatchObject({ kept: 1, lost: 0 })
  })

  it('keeps a rename to several targets only when every one exists', () => {
    const renamed = { 'router:DruxtRouter.props.mode': ['druxtRouterProps.mode', 'useDruxtRouter'] }
    const inventory = [{ package: 'router', id: 'druxtRouterProps.mode', ...doc }]
    const missing = compare({ baselineText, inventory, decisions: { notPorted: ['entity'], renamed } })
    expect(missing.totals).toMatchObject({ kept: 0, lost: 1 })
    const both = compare({ baselineText, inventory: [...inventory, { package: 'router', id: 'useDruxtRouter', ...doc }], decisions: { notPorted: ['entity'], renamed } })
    expect(both.totals).toMatchObject({ kept: 1, lost: 0, gained: 0 })
  })

  it('follows a wildcard to a named target in another package', () => {
    const report = compare({
      baselineText,
      inventory: [{ package: 'core', id: 'druxtModuleProps.mode', ...doc }],
      decisions: { notPorted: ['entity'], renamed: { '*.props.mode': 'core:druxtModuleProps.mode' } },
    })
    expect(report.totals).toMatchObject({ kept: 1, lost: 0 })
    expect((report.rows as Entry[]).find((r) => r.id === 'DruxtRouter.props.mode')).toMatchObject({ package: 'core', status: 'kept' })
  })
})
