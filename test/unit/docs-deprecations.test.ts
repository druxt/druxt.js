import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DRUXT_REMOVED } from '../../packages/compat/src/removed'
import { readDeprecations, renderDeprecations, renderPage } from '../../scripts/docs/deprecations.mjs'

let out = ''
let pages: string[] = []
beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), 'druxt-deprecations-'))
  pages = await renderDeprecations({ out, packages: ['compat', 'core'] })
}, 60_000)
afterAll(() => rmSync(out, { recursive: true, force: true }))

const data = (pkg: string) => JSON.parse(readFileSync(join(out, 'modules', pkg, '.deprecations.json'), 'utf8'))

describe('a cell of the deprecations page', () => {
  it('keeps a backslash, and a pipe after one', () => {
    const entry = { id: 'druxt-d1', code: 'DRUXT_D1', subject: String.raw`C:\old`, since: '2.0.0', removal: null, message: null, replacement: String.raw`use C:\new, \| or ${'`\\d|x`'}`, description: null }
    const text = renderPage({ package: '@druxt/core', deprecations: [entry], removed: [] })
    expect(text).toContain(String.raw`| [C:\\old](#druxt-d1) | ${'`2.0.0`'} | Not decided | use C:\\new, \\\| or ${'`\\d\\|x`'} |`)
  })
})

// The shape is shared with Druxt 0.x, so druxtjs.org renders both lines with one component.
describe('the deprecations data', () => {
  it('writes the shared envelope for every package, under a hidden name', () => {
    expect(data('core')).toEqual({ schema: 1, package: '@druxt/core', line: '2.x', version: expect.any(String), deprecations: [], removed: [] })
    expect(data('compat')).toMatchObject({ schema: 1, package: '@druxt/compat', line: '2.x', deprecations: [] })
    // A visible JSON file beside the page would become a page of its own on the site.
    expect(existsSync(join(out, 'modules/compat/deprecations.json'))).toBe(false)
  })

  it('lists everything the compat package says 2.x removed, each with every key of the shape', () => {
    const { removed } = data('compat')
    expect(removed).toHaveLength(Object.keys(DRUXT_REMOVED).length)
    for (const entry of removed) {
      expect(Object.keys(entry).sort()).toEqual(['apiPage', 'code', 'description', 'from', 'id', 'kind', 'message', 'removal', 'replacement', 'shimmed', 'since', 'source', 'subject'])
      expect(entry.id).toMatch(/^[a-z0-9-]+$/)
      expect(entry.id).toBe(entry.code.toLowerCase().replace('_', '-'))
      expect(entry.removal).toBe('2.0.0')
      expect(entry.source).toBe('packages/compat/src/removed.ts')
    }
    expect(new Set(removed.map((entry: { id: string }) => entry.id)).size).toBe(removed.length)
  })

  // The message is the warning's own sentence, and is null for a shim that does not warn.
  it('gives the warning\'s sentence as the message, and none for a shim that is silent', async () => {
    const { removed } = await readDeprecations('compat') as { removed: Array<{ subject: string, from: unknown }> }
    const by = (subject: string) => removed.find((entry) => entry.subject === subject)
    expect(by('The `fetch()` component option')).toMatchObject({ message: 'the `fetch()` option is 1.x. On 2.x, load data with `useAsyncData()` or a Druxt composable.', replacement: 'Load data with `useAsyncData()` or a Druxt composable.', shimmed: true })
    expect(by('`DruxtMenuMixin`')).toMatchObject({ message: null, kind: 'mixin', from: { package: 'druxt-menu', id: null } })
    // An entry that 0.x had deprecated names that deprecation, so the site can link the two lines.
    expect(by('`druxtRouter/addEntity`')?.from).toEqual({ package: 'druxt-router', id: 'druxtrouter-store-addentity' })
    expect(by('`DruxtClient.processCache()`')).toMatchObject({ kind: 'method', shimmed: false, from: { package: 'druxt', id: 'druxtclient-processcache' } })
  })
})

describe('the deprecations page', () => {
  it('is written only for a package that has something to list', () => {
    expect(pages).toEqual(['modules/compat/deprecations.md'])
    expect(existsSync(join(out, 'modules/core/deprecations.md'))).toBe(false)
  })

  it('lists each removal with its package, its replacement and whether compat keeps it working', () => {
    const page = readFileSync(join(out, 'modules/compat/deprecations.md'), 'utf8')
    expect(page).toContain('title: \'@druxt/compat deprecations\'')
    expect(page).toContain('| <a id="druxt-d12007"></a>`DruxtMenuMixin` | `druxt-menu` | Declare `druxtMenuProps` and call `useDruxtMenu()`. | Keeps working |')
    expect(page).toContain('| <a id="druxt-d12024"></a>`druxtSchema/addSchema` | `druxt-schema` | The schema store reads schemas on `get()`; there is nothing to add. | Gone |')
  })
})
