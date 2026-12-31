import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { routeLinks } from '../../scripts/docs/links.mjs'
import { checkLinks } from '../../scripts/docs/pages.mjs'

let dir = ''
const tree = (pages: Record<string, string>) => {
  dir = mkdtempSync(join(tmpdir(), 'druxt-links-'))
  for (const [rel, text] of Object.entries(pages)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true })
    writeFileSync(join(dir, rel), text)
  }
  return dir
}
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('checkLinks', () => {
  it('resolves relative and absolute targets, with and without .md, and ignores external links', () => {
    const out = tree({
      'api/a.md': '# Alpha\n\n[r](./b) [m](b#heading) [abs](/api/b#heading) [dir](/api/c/) [self](#alpha) [web](https://x.test/y) [mail](mailto:a@b.test)\n',
      'api/b.md': '# Heading\n',
      'api/c/README.md': '# C\n',
    })
    expect(checkLinks(out)).toEqual([])
  })

  it('reports a relative .md link, which the site renders as written', () => {
    const out = tree({ 'api/a.md': '# Alpha\n\n[x](b.md) [y](b.md#heading)\n', 'api/b.md': '# Heading\n' })
    expect(checkLinks(out)).toEqual(['api/a.md: b.md', 'api/a.md: b.md#heading'])
  })

  it('reports a dead relative link, a dead absolute link and a dead anchor', () => {
    const out = tree({
      'api/a.md': '# Alpha\n\n[x](./missing) [y](/api/missing) [z](/api/b#nope) [w](#nowhere)\n',
      'api/b.md': '# Heading\n',
    })
    expect(checkLinks(out)).toEqual(['api/a.md: ./missing', 'api/a.md: /api/missing', 'api/a.md: /api/b#nope', 'api/a.md: #nowhere'])
  })

  it('tolerates the -<n> suffix of the TypeDoc plugin only when the base heading exists', () => {
    const out = tree({
      'api/a.md': '# Alpha\n\n[ok](/api/b#heading-2) [bad](/api/b#other-2)\n',
      'api/b.md': '# Heading\n',
    })
    expect(checkLinks(out)).toEqual(['api/a.md: /api/b#other-2'])
  })

  it('skips only absolute targets in a changelog', () => {
    const out = tree({
      'api/packages/core/CHANGELOG.md': '# Release notes\n\n[old](/api/packages/druxt/client) [rel](./gone) [anchor](#nope) [ok](#release-notes)\n',
    })
    expect(checkLinks(out)).toEqual(['api/packages/core/CHANGELOG.md: ./gone', 'api/packages/core/CHANGELOG.md: #nope'])
  })

  it('reports a dead child route of a module it wrote, and leaves the routes of other modules', () => {
    const out = tree({
      'modules/router/README.md': '# Router\n\n[d](/modules/router/deprecations) [o](/modules/druxt/deprecations) [s](/modules/router-extra)\n',
      'modules/menu/README.md': '# Menu\n\n[d](/modules/menu/deprecations)\n',
      'modules/menu/deprecations.md': '# Deprecations\n',
    })
    expect(checkLinks(out)).toEqual(['modules/router/README.md: /modules/router/deprecations'])
  })

  it('resolves the anchor of a heading with code in it', () => {
    const out = tree({ 'api/a.md': '# Alpha\n\n### `fields`\n\n### The `mode` prop\n\n[f](#fields) [m](#the-mode-prop) [n](#the--prop)\n' })
    expect(checkLinks(out)).toEqual(['api/a.md: #the--prop'])
  })

  it('ignores links in a fence that shows a shorter fence', () => {
    const out = tree({ 'api/a.md': '# Alpha\n\n````md\n```js\nx\n```\n\n[f](./nope)\n````\n\n~~~\n```\n[g](./nope)\n~~~~\n\n[h](./dead)\n' })
    expect(checkLinks(out)).toEqual(['api/a.md: ./dead'])
  })

  it('reads a target with balanced parentheses and ignores links in code', () => {
    const out = tree({
      'api/a.md': '# Alpha\n\n[p](./b_(x)) `[c](./nope)`\n\n```md\n[f](./nope)\n```\n',
      'api/b_(x).md': '# B\n',
    })
    expect(checkLinks(out)).toEqual([])
  })
})

describe('routeLinks', () => {
  it('roots a link from a package root page at the page\'s own directory', () => {
    expect(routeLinks('[t](types.md#x)', 'api/packages/core/index.md')).toBe('[t](/api/packages/core/types#x)')
  })

  it('resolves a nested page\'s parent links and drops /index', () => {
    expect(routeLinks('[s](../types.md#schema) [i](runtime/index.md) [d](./) [u](store.md "T")', 'api/packages/core/runtime/store.md'))
      .toBe('[s](/api/packages/core/types#schema) [i](/api/packages/core/runtime/runtime) [d](/api/packages/core/runtime) [u](/api/packages/core/runtime/store "T")')
  })

  it('leaves code, external, anchor and absolute links alone', () => {
    const text = '`[c](a.md)` [e](https://x.test/a.md) [h](#x) [a](/api/x.md)\n\n```md\n[f](b.md)\n```\n'
    expect(routeLinks(text, 'api/packages/core/index.md')).toBe(text)
  })

  it('leaves a fence that shows a shorter fence alone, and roots the link after it', () => {
    const fence = '````md\n```js\nx\n```\n\n[literal](types.md)\n````\n'
    expect(routeLinks(`${fence}\n[t](types.md)\n`, 'api/packages/core/index.md')).toBe(`${fence}\n[t](/api/packages/core/types)\n`)
  })

  it('makes a dead absolute route a dead link', () => {
    const out = tree({ 'api/packages/core/index.md': '# Core\n\n' + routeLinks('[t](gone.md) [ok](types.md#t)', 'api/packages/core/index.md') + '\n', 'api/packages/core/types.md': '# T\n' })
    expect(checkLinks(out)).toEqual(['api/packages/core/index.md: /api/packages/core/gone'])
  })
})
