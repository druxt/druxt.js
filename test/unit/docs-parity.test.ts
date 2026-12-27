import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { compare, strictFailures } from '../../scripts/docs-parity/compare.mjs'
import { sourceEntries } from '../../scripts/docs-parity/source.mjs'

const root = fileURLToPath(new URL('./fixtures/docs-parity', import.meta.url))
/** An inventory entry or a report row, as far as these tests read it: the scripts' JSDoc types them as plain objects. */
type Entry = { package: string, id: string }

const entries = sourceEntries(root, ['client', 'core', 'router']) as Entry[]
const entry = (pkg: string, id: string) => entries.find((e) => e.package === pkg && e.id === id)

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
})

// A tiny 1.x API reference, in the shape druxt-docgen wrote into llms-full.txt.
const page = (pkg: string, anchors: string[]) => [
  `Source: https://druxtjs.org/api/packages/${pkg}/index`,
  '',
  ...anchors.flatMap((a) => [`<a name="${a}"></a>`, `### ${a}`, 'Described.', '']),
].join('\n')
const baselineText = ['# Docs', '', '# API', '', page('router', ['module_DruxtRouter.props.mode']), page('entity', ['module_DruxtEntity.props.mode'])].join('\n')
const doc = { description: true, arity: 0, params: 0, describedParams: 0, examples: 0 }

describe('compare', () => {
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
