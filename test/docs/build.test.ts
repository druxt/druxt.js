import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import GithubSlugger from 'github-slugger'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildDocs } from '../../scripts/docs/build.mjs'
import { checkLinks } from '../../scripts/docs/pages.mjs'
import { runtimeEntryPoints } from '../../scripts/docs/typedoc.mjs'

const out = mkdtempSync(join(tmpdir(), 'druxt-docs-'))
const page = (p: string) => readFileSync(join(out, p), 'utf8')
const title = (p: string) => page(p).match(/^---\ntitle: (.+)\n/)?.[1]

describe('the API reference', () => {
  let pages: string[] = []
  beforeAll(async () => { ({ pages } = await buildDocs({ out, ref: 'abc1234', packages: ['client', 'core', 'schema', 'router'] })) }, 300_000)
  afterAll(() => rmSync(out, { recursive: true, force: true }))

  it('writes one page per exported source file, where docgen wrote it', () => {
    expect(existsSync(join(out, 'api/packages/client/client.md'))).toBe(true)
    expect(existsSync(join(out, 'api/packages/core/runtime/store.md'))).toBe(true)
    expect(existsSync(join(out, 'api/packages/router/runtime/composables.md'))).toBe(true)
    // The build-time pass, with schema's single entry file converted as the project.
    expect(existsSync(join(out, 'api/packages/schema/module.md'))).toBe(true)
    expect(existsSync(join(out, 'api/packages/core/module.md'))).toBe(true)
    // The framework-free subpaths beside the runtime.
    expect(page('api/packages/core/anchors/index.md')).toContain('findAnchor')
    expect(page('api/packages/core/classes/index.md')).toContain('resolveDruxtClasses')
    expect(page('api/packages/core/markup/index.md')).toContain('filterFieldMarkup')
    expect(page('api/packages/core/files/index.md')).toContain('resolveFileUrl')
    expect(page('api/packages/core/routes/index.md')).toContain('DRUXT_API_BASE')
  })

  it('gives a plain library pages for its public modules, and none for its internal helpers', () => {
    expect(existsSync(join(out, 'api/packages/client/httpCache.md'))).toBe(true)
    expect(existsSync(join(out, 'api/packages/client/errors.md'))).toBe(true)
    expect(pages.filter((p) => p.startsWith('api/packages/client/utils/'))).toEqual([])
  })

  it('gives a Nuxt module\'s internal runtime helpers no page', () => {
    expect(pages.filter((p) => /^api\/packages\/[^/]+\/runtime\/(?:.+\/)?utils\//.test(p))).toEqual([])
    expect(existsSync(join(out, 'api/packages/core/runtime/index.md'))).toBe(true)
    expect(existsSync(join(out, 'api/packages/core/runtime/server/routes/cacheClear.md'))).toBe(true)
  })

  it('documents the directories tsconfig.runtime.json typechecks as runtime code, and no others', () => {
    const below = (pkg: string) => runtimeEntryPoints(pkg).map((dir) => dir.split(`packages/${pkg}/src/`)[1])
    expect(below('core')).toEqual(['runtime', 'anchors', 'classes', 'markup', 'files', 'fields', 'routes', 'edit'])
    expect(below('entity')).toEqual(['runtime'])
    expect(below('site')).toEqual(['runtime'])
  })

  it('starts each page with the frontmatter docgen wrote, titled as docgen titled it', () => {
    expect(page('api/packages/client/index.md')).toMatch(/^---\ntitle: Client\n---/)
    expect(page('api/packages/core/runtime/store.md')).toMatch(/^---\ntitle: DruxtStore\n/)
    expect(title('api/packages/schema/index.md')).toBe('Schema')
    expect(title('api/packages/router/runtime/index.md')).toBe('Router runtime')
    expect(title('api/packages/client/client.md')).toBe('DruxtClient')
    expect(title('api/packages/core/runtime/useDruxtModule.md')).toBe('useDruxtModule')
    expect(title('api/packages/router/runtime/composables.md')).toBe('useDruxtRouter')
    expect(title('api/packages/schema/runtime/missing.md')).toBe('MISSING')
    expect(title('api/packages/schema/runtime/server/hold.md')).toBe('createSchemaHold')
    expect(title('api/packages/router/runtime/plugins/router.md')).toBe('Router')
  })

  it('carries the JSDoc of a props object key and a contract hook', () => {
    expect(page('api/packages/router/runtime/props.md')).toContain('The Decoupled Router object')
    expect(page('api/packages/core/runtime/useDruxtModule.md')).toContain('Refs that must survive hydration')
  })

  it('folds `@example @lang js` into a fenced js example', () => {
    expect(pages.filter((p) => /^#+ Lang$/m.test(page(p)))).toEqual([])
    expect(page('api/packages/client/client.md')).toContain('```js\nimport { DruxtClient } from \'@druxt/client\'')
    expect(page('api/packages/core/runtime/store.md')).toMatch(/Usage in a Nuxt app\n+```js\n/)
  })

  it('renders jsdoc `{@link url|text}` links as markdown links', () => {
    const links = ['client/client.md', 'schema/module.md']
      .flatMap((p) => [...page(`api/packages/${p}`).matchAll(/\[[^\]]+\]\((https:[^)]+)\)/g)].map((m) => m[1]!))
    expect(links).toContain('https://druxtjs.org/api/packages/druxt/client')
    expect(links).toContain('https://druxtjs.org/modules/schema')
    expect(links.filter((href) => href.includes('|'))).toEqual([])
  })

  it('links sources to the commit it was given', () => {
    expect(page('api/packages/client/client.md')).toContain('https://github.com/druxt/druxt.js/blob/abc1234/packages/client/src/client.ts#L')
  })

  it('gives a component page its props, slots and events from the checker', () => {
    const router = page('api/packages/router/runtime/components/DruxtRouter.md')
    expect(router).toContain('## Component')
    expect(router).toMatch(/\| `path` \|/)
    expect(router).toMatch(/\| `modelValue` \| `undefined` \| `undefined` \| No \|/)
    expect(router).toMatch(/\| `langcode` \| `string \\\| undefined` \| `undefined` \| No \|/)
    expect(router).toMatch(/\| `wrapper` \| `boolean \\\| WrapperOption \\\| undefined` \| `undefined` \| No \|/)
    expect(router).toMatch(/\| `update:modelValue` \|/)
    expect(router).toMatch(/\| `default` \| path, route \| The route's template/)
    expect(router).not.toContain('### Exposed')
    // The `DefineComponent<...>` dump says nothing the section does not.
    expect(router).not.toContain('DefineComponent')
    const wrapper = page('api/packages/core/runtime/components/DruxtWrapper.md')
    // Declared with SlotsType, for its render function: the checker's type text.
    expect(wrapper).toContain('### Slots')
    expect(wrapper).toMatch(/\| `default` \| \[Record<string, unknown>\] \|/)
    expect(wrapper).not.toContain('### Exposed')
    expect(wrapper).toMatch(/^---\ntitle: DruxtWrapper\n---\n\nThe default wrapper of the Druxt Wrapper theming system/)
    // The framework's own props (`ref`, `key`) are not the component's.
    expect(page('api/packages/core/runtime/components/DruxtDebug.md')).not.toMatch(/\| `ref(_for)?` \|/)
  })

  it('indexes every component', () => {
    const index = page('components/README.md')
    for (const name of ['DruxtRouter', 'DruxtDebug', 'DruxtWrapper', 'DruxtDevelTemplate']) expect(index).toContain(`[${name}](`)
    expect(index).toContain('- [DruxtDebug](/api/packages/core/runtime/components/DruxtDebug): Renders debug details, in development.')
  })

  it('lists every page it wrote', () => {
    expect(pages).toContain('api/packages/schema/module.md')
    expect(pages).toContain('api/packages/core/runtime/components/DruxtDebug.md')
    expect(pages).toContain('components/README.md')
    expect(readdirSync(join(out, 'api/packages')).sort()).toEqual(['client', 'core', 'router', 'schema'])
  })

  it('lists the packages under the headings the site reads its module ids from', () => {
    const list = page('api/README.md')
    expect(list).toMatch(/^---\ntitle: Packages\n---/)
    expect(list).toContain('Version: 2.0.0-alpha.0')
    expect(list).toContain('[API reference](/api/packages/router/)')
    expect(list).toContain('automatically generated by')
    // The site maps each toc id `druxt-<x>` to `modules/<x>/README`.
    const slugger = new GithubSlugger()
    const ids = [...list.matchAll(/^## (.+)$/gm)].map((m) => slugger.slug(m[1]!))
    expect(ids).toEqual(['druxt-client', 'druxt-core', 'druxt-router', 'druxt-schema'])
    for (const id of ids) expect(existsSync(join(out, `modules/${id.replace(/^druxt-/, '')}/README.md`))).toBe(true)
  })

  it('titles each package\'s module page after the package', () => {
    expect(title('api/packages/core/module.md')).toBe('Core module')
    expect(title('api/packages/schema/module.md')).toBe('Schema module')
    expect(title('api/packages/router/module.md')).toBe('Router module')
    expect(title('api/packages/core/kit.md')).toBe('Core kit')
  })

  it('leaves no relative .md link in the output', () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.md') ? [join(dir, e.name)] : [])
    const found = files(out).filter((f) => /\]\((?![a-z]+:|[#/])[^)\s]*\.md[#)]/i.test(readFileSync(f, 'utf8').replace(/```[\s\S]*?```|`[^`\n]*`/g, '')))
    expect(found).toEqual([])
  })

  it('writes the module pages and the copies', () => {
    const readme = page('modules/router/README.md')
    expect(readme).toContain('automatically generated from')
    expect(readme).toContain('blob/abc1234/packages/router/README.md')
    expect(readme).toMatch(/^---\ntitle: Router\n/)
    expect(existsSync(join(out, 'api/packages/schema/CHANGELOG.md'))).toBe(true)
    expect(page('api/packages/schema/CHANGELOG.md')).toMatch(/^---\ntitle: Release notes\n---/)
    expect(existsSync(join(out, 'how-to/contributing.md'))).toBe(true)
  })

  it('has no dead relative link', () => {
    expect(checkLinks(out)).toEqual([])
  })
})
