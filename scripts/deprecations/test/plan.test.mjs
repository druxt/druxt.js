import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plan } from '../plan.mjs'

const registry = (deprecations = {}) => ({ dir: 'example', package: 'druxt-example', module: 'example', deprecations })
const source = (text, file = 'packages/example/src/example.js') => ({ dir: 'example', file, text })

const method = `class Example {
  /**
   * Loads a thing.
   *
   * @deprecated in druxt-example:0.3.0 and is removed from druxt-example:2.0.0.
   *   Use client.load(id) instead.
   * @see https://druxtjs.org/modules/example/deprecations#example-load
   */
  async load (id) {
    deprecated('example-load')
  }
}
`

test('a tag whose record is missing gets a record written from the tag', () => {
  const { registries, sources, changes } = plan([registry()], [source(method)])
  assert.deepEqual(registries[0].deprecations, {
    'example-load': {
      kind: 'method',
      subject: '`load()`',
      since: '0.3.0',
      removal: '2.0.0',
      message: '`load()` is deprecated.',
      replacement: 'Use client.load(id) instead.',
    },
  })
  assert.equal(sources[0].text, method)
  assert.deepEqual(changes, ['druxt-example: added the record example-load, from packages/example/src/example.js'])
})

test('a tag with no link gets an ID from what it is on, a link and a record', () => {
  const unlinked = method.replace('#example-load', '').replace("deprecated('example-load')", '')
  const { registries, sources, changes } = plan([registry()], [source(unlinked)])
  assert.deepEqual(Object.keys(registries[0].deprecations), ['example-load'])
  assert.match(sources[0].text, /@see https:\/\/druxtjs\.org\/modules\/example\/deprecations#example-load\n/)
  assert.equal(changes.length, 2)
})

test('a tag with no @see line gets one', () => {
  const bare = method.replace('   * @see https://druxtjs.org/modules/example/deprecations#example-load\n', '')
  const { sources } = plan([registry()], [source(bare)])
  assert.match(sources[0].text, /instead\.\n {3}\* @see https:\/\/druxtjs\.org\/modules\/example\/deprecations#example-load\n {3}\*\//)
})

test('a record that exists is left alone, whatever the tag says', () => {
  const existing = { kind: 'method', subject: '`Example.load()`', since: '0.3.0', removal: '2.0.0', message: 'Stop it.', replacement: 'Use the client.' }
  const { registries, changes } = plan([registry({ 'example-load': existing })], [source(method)])
  assert.deepEqual(registries[0].deprecations['example-load'], existing)
  assert.deepEqual(changes, [])
})

test('the kind and the subject come from what the tag is on', () => {
  const tag = (id, code) => `/**\n * @deprecated in druxt-example:0.1.0 and is removed from druxt-example:2.0.0.\n *   Use something else instead.\n * @see https://druxtjs.org/modules/example/deprecations#${id}\n */\n${code}\n`
  const { registries } = plan([registry()], [
    source(tag('a', 'class ExampleClass {'), 'packages/example/src/a.js'),
    source(tag('b', 'const ExampleMixin = {'), 'packages/example/src/b.js'),
    source(tag('c', "export { ExampleThing } from './thing'"), 'packages/example/src/c.js'),
    source(tag('d', 'export default {'), 'packages/example/src/components/ExampleWidget.vue'),
    source(tag('e', '    items: ({ model }) => model,'), 'packages/example/src/components/ExampleMenu.vue'),
    source(tag('f', ''), 'packages/example/src/f.js'),
  ])
  const got = Object.fromEntries(Object.entries(registries[0].deprecations).map(([id, o]) => [id, [o.kind, o.subject]]))
  assert.deepEqual(got, {
    a: ['class', '`ExampleClass`'],
    b: ['mixin', '`ExampleMixin`'],
    c: ['class', '`ExampleThing`'],
    d: ['component', '`ExampleWidget`'],
    e: ['prop', '`ExampleMenu` `items`'],
    f: ['argument', '`f`'],
  })
})

test('a record is written without a message when nothing warns for it yet', () => {
  const silent = method.replace("deprecated('example-load')", '')
  const { registries } = plan([registry()], [source(silent)])
  assert.equal(registries[0].deprecations['example-load'].message, null)
})

test('two methods with one name in different files get IDs of their own', () => {
  const tag = (use) => `export default {\n  methods: {\n    /**\n     * @deprecated in druxt-example:0.1.0 and is removed from druxt-example:2.0.0.\n     *   ${use}\n     */\n    load () {},\n  },\n}\n`
  const { registries } = plan([registry()], [
    source(tag('Use the view query instead.'), 'packages/example/src/components/View.vue'),
    source(tag('Use the pager query instead.'), 'packages/example/src/components/Pager.vue'),
  ])
  assert.deepEqual(Object.entries(registries[0].deprecations).map(([id, o]) => [id, o.replacement]), [
    ['example-components-view-load', 'Use the view query instead.'],
    ['example-components-pager-load', 'Use the pager query instead.'],
  ])
})

test('two files with one name in different directories get IDs of their own', () => {
  const tag = (use) => `const thing = {\n  /**\n   * @deprecated in druxt-example:0.1.0 and is removed from druxt-example:2.0.0.\n   *   ${use}\n   */\n  load () {},\n}\n`
  const { registries } = plan([registry()], [
    source(tag('Use the client instead.'), 'packages/example/src/example.js'),
    source(tag('Use the store instead.'), 'packages/example/src/stores/example.js'),
  ])
  assert.deepEqual(Object.entries(registries[0].deprecations).map(([id, o]) => [id, o.replacement]), [
    ['example-load', 'Use the client instead.'],
    ['example-stores-example-load', 'Use the store instead.'],
  ])
})

test('two methods with one name in one file get IDs of their own', () => {
  const tag = (use) => `  /**\n   * @deprecated in druxt-example:0.1.0 and is removed from druxt-example:2.0.0.\n   *   ${use}\n   */\n  load () {},\n`
  const { registries, sources } = plan([registry()], [source(`const actions = {\n${tag('Use the action instead.')}}\nconst getters = {\n${tag('Use the getter instead.')}}\n`)])
  assert.deepEqual(Object.entries(registries[0].deprecations).map(([id, o]) => [id, o.replacement]), [
    ['example-load', 'Use the action instead.'],
    ['example-load-2', 'Use the getter instead.'],
  ])
  assert.match(sources[0].text, /deprecations#example-load\n[\s\S]*deprecations#example-load-2\n/)
})

test('a tag with no link takes the record written for it by hand', () => {
  const existing = { kind: 'method', subject: '`Example.load()`', since: '0.3.0', removal: '2.0.0', message: null, replacement: 'Use the client.' }
  const { registries, sources } = plan([registry({ 'example-load': existing })], [source(method.replace('#example-load', ''))])
  assert.deepEqual(registries[0].deprecations, { 'example-load': existing })
  assert.match(sources[0].text, /deprecations#example-load\n/)
})

test('a tag that is not in the standard format is left for a person', () => {
  const odd = method.replace('in druxt-example:0.3.0 and is removed from druxt-example:2.0.0.', 'since 0.3.0')
  const { registries, changes } = plan([registry()], [source(odd)])
  assert.deepEqual(registries[0].deprecations, {})
  assert.deepEqual(changes, [])
})

test('a package with no records file yet gets one', () => {
  const { registries } = plan([], [source(method)], { example: 'druxt-example' })
  assert.deepEqual(registries.map((o) => [o.dir, o.package, o.module, Object.keys(o.deprecations)]), [['example', 'druxt-example', 'example', ['example-load']]])
})

test('the @see line goes straight after the tag, before any other tag', () => {
  const tagged = `/**
 * Loads a thing.
 *
 * @deprecated in druxt-example:0.3.0 and is removed from druxt-example:2.0.0.
 *   Use client.load(id) instead.
 *
 * @param {string} id - The ID.
 * @example
 * load('a')
 */
export const load = (id) => id
`
  const { sources } = plan([registry()], [source(tagged)])
  assert.match(sources[0].text, /instead\.\n \* @see https:\/\/druxtjs\.org\/modules\/example\/deprecations#example-load\n \*\n \* @param/)
})

test('a link above the tag is not the tag\'s own, so the tag gets one', () => {
  const above = `/**
 * Loads a thing.
 *
 * @see https://druxtjs.org/modules/example/deprecations#example-other
 * @deprecated in druxt-example:0.3.0 and is removed from druxt-example:2.0.0.
 *   Use client.load(id) instead.
 */
export const load = (id) => id
`
  const { registries, sources } = plan([registry()], [source(above)])
  assert.match(sources[0].text, /instead\.\n \* @see https:\/\/druxtjs\.org\/modules\/example\/deprecations#example-load\n \*\//)
  assert.deepEqual(Object.keys(registries[0].deprecations), ['example-load'])
})

test('a new tag on a class that has a record takes that record', () => {
  const existing = { kind: 'class', subject: '`ExampleClass`', since: '0.3.0', removal: '2.0.0', message: null, replacement: null }
  const exported = `/**
 * @deprecated in druxt-example:0.3.0 and is removed from druxt-example:2.0.0.
 *   Use ExampleModule instead.
 */
export { ExampleClass } from './class'
`
  const { registries, sources } = plan([registry({ old: existing })], [source(exported, 'packages/example/src/index.js')])
  assert.deepEqual(Object.keys(registries[0].deprecations), ['old'])
  assert.match(sources[0].text, /deprecations#old\n/)
})

test('a tag on the line that opens the docblock gets a link on a line of its own', () => {
  const opener = `/** @deprecated in druxt-example:0.3.0 and is removed from druxt-example:2.0.0.
 *   Use client.load(id) instead.
 */
export const load = (id) => id
`
  const { sources } = plan([registry()], [source(opener)])
  assert.match(sources[0].text, /instead\.\n \* @see https:\/\/druxtjs\.org\/modules\/example\/deprecations#example-load\n \*\//)
})

const block = (code, link = '') => `/**
 * @deprecated in druxt-example:0.3.0 and is removed from druxt-example:2.0.0.
 *   Use something else instead.
${link ? ` * @see https://druxtjs.org/modules/example/deprecations#${link}\n` : ''} */
${code}
`

test('an exported class declaration is a class', () => {
  for (const code of ['export class ExampleClass {}', 'export default class ExampleClass {}', 'class ExampleClass {}']) {
    const { registries } = plan([registry()], [source(block(code, 'old'))])
    assert.deepEqual([registries[0].deprecations.old.kind, registries[0].deprecations.old.subject], ['class', '`ExampleClass`'], code)
  }
})

test('a docblock straight after another docblock is still read', () => {
  const two = `/**\n * The module.\n */\n${block('export const load = (id) => id')}`
  const { registries, sources } = plan([registry()], [source(two)])
  assert.deepEqual(Object.keys(registries[0].deprecations), ['example-load'])
  assert.match(sources[0].text, /deprecations#example-load\n/)
})

test('an unlinked method tag takes the one record written for its subject', () => {
  const existing = { kind: 'method', subject: '`load()`', since: '0.3.0', removal: '2.0.0', message: null, replacement: null }
  const code = `class Example {\n${block('load (id) {}')}}\n`
  const { registries, sources } = plan([registry({ 'legacy-load': existing })], [source(code)])
  assert.deepEqual(Object.keys(registries[0].deprecations), ['legacy-load'])
  assert.match(sources[0].text, /deprecations#legacy-load\n/)
})

test('two unlinked methods of one name do not share the one record written for it', () => {
  const existing = { kind: 'method', subject: '`load()`', since: '0.3.0', removal: '2.0.0', message: null, replacement: null }
  const code = `class Example {\n${block('load (id) {}')}}\n`
  const { registries } = plan([registry({ 'legacy-load': existing })], [source(code), source(code, 'packages/example/src/other.js')])
  assert.deepEqual(Object.keys(registries[0].deprecations).sort(), ['example-load', 'example-other-load', 'legacy-load'])
})

test('a class and its export share one record, whichever file is read first', () => {
  const declared = source(block('class ExampleClass {}'), 'packages/example/src/class.js')
  const exported = source(block("export { ExampleClass } from './class'", 'old'), 'packages/example/src/index.js')
  for (const order of [[declared, exported], [exported, declared]]) {
    const { registries, sources } = plan([registry()], order)
    assert.deepEqual(Object.keys(registries[0].deprecations), ['old'])
    for (const { text } of sources) assert.match(text, /deprecations#old\n/)
  }
})
