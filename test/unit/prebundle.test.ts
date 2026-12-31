import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { beforeAll, describe, expect, it } from 'vitest'
import { parse as parseComponent } from 'vue/compiler-sfc'
import { addPrebundle, addServerExternals, corePrebundle } from '../../packages/core/src/kit'
import { loadNuxt } from './offline-nuxt'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

// Vite's development server pre-bundles a dependency only when its scan finds
// it, and under pnpm it never finds one a Druxt package does not hoist. A
// CommonJS package the browser imports must be pre-bundled by name instead.
const includeOf = async (app: string): Promise<string[]> => {
  const nuxt = await loadNuxt({ cwd: join(root, 'test/unit/fixtures/prebundle', app), ready: true, overrides: { _prepare: true } })
  const include = [...nuxt.options.vite.optimizeDeps?.include || []]
  await nuxt.close()
  return include
}

// Each package, and the code it ships to the browser. Server routes run in Nitro only.
const browserCode: Record<string, [string, string]> = {
  '@druxt/blocks': ['packages/blocks', 'src/runtime'],
  '@druxt/breadcrumb': ['packages/breadcrumb', 'src/runtime'],
  '@druxt/client': ['packages/client', 'src'],
  '@druxt/compat': ['packages/compat', 'src/runtime'],
  '@druxt/core': ['packages/core', 'src/runtime'],
  '@druxt/entity': ['packages/entity', 'src/runtime'],
  '@druxt/menu': ['packages/menu', 'src/runtime'],
  '@druxt/router': ['packages/router', 'src/runtime'],
  '@druxt/site': ['packages/site', 'src/runtime'],
  '@druxt/schema': ['packages/schema', 'src/runtime'],
  '@druxt/views': ['packages/views', 'src/runtime'],
}

let include: string[] = []
let routerOnly: string[] = []
beforeAll(async () => {
  include = await includeOf('all')
  routerOnly = await includeOf('router')
}, 120_000)

describe('optimizeDeps.include', () => {
  // Each entry's first package is the module that adds it. So a module's entries here are those of an app that lists
  // the module alone.
  it.each(Object.keys(browserCode).filter((name) => name !== '@druxt/client'))('has both of core\'s chains through %s, once', (name) => {
    const chain = name === '@druxt/core' ? name : `${name} > @druxt/core`
    for (const entry of [`${chain} > drupal-jsonapi-params`, `${chain} > @druxt/client > http-cache-semantics`]) {
      expect(include.filter((e) => e === entry), entry).toHaveLength(1)
    }
  })

  it.each(['@druxt/schema > drupal-jsonapi-params', '@druxt/entity > drupal-jsonapi-params'])('lists %s, once', (entry) => {
    expect(include.filter((e) => e === entry)).toHaveLength(1)
  })

  // Under pnpm such an app cannot resolve @druxt/core from its root, so only the chain through the router reaches core's dependencies.
  it('chains core\'s entries through @druxt/router in an app that lists only the router', () => {
    expect(routerOnly).toContain('@druxt/router > @druxt/core > drupal-jsonapi-params')
    expect(routerOnly.filter((e) => e === '@druxt/core > drupal-jsonapi-params')).toHaveLength(1)
  })
})

describe('addPrebundle()', () => {
  const nuxtAt = (rootDir: string) => ({ options: { rootDir, vite: {} } }) as unknown as Parameters<typeof addPrebundle>[0]

  it('adds core\'s entry when the app resolves @druxt/core from its root', async () => {
    const nuxt = nuxtAt(join(root, 'test/unit/fixtures/prebundle/router'))
    await addPrebundle(nuxt, corePrebundle())
    await addPrebundle(nuxt, corePrebundle())
    expect(nuxt.options.vite.optimizeDeps?.include).toEqual(['@druxt/core > drupal-jsonapi-params', '@druxt/core > @druxt/client > http-cache-semantics'])
  })

  // As in a pnpm app that lists only @druxt/router, where Vite would warn about the entry on every start.
  it('leaves out an entry whose first package the app cannot resolve', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'druxt-prebundle-'))
    try {
      const nuxt = nuxtAt(outside)
      await addPrebundle(nuxt, corePrebundle())
      expect(nuxt.options.vite.optimizeDeps?.include).toEqual([])
    } finally {
      rmSync(outside, { recursive: true, force: true })
    }
  })
})

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name)
  if (entry.isDirectory()) return entry.name === 'server' ? [] : files(path)
  return /\.(?:ts|vue|js|mjs)$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path] : []
})

// The packages a source imports at runtime: not type-only imports, relative paths, Nuxt's # aliases or Node built-ins.
// TypeScript reads the source, as `import('x')` in a type looks the same in the text and imports nothing.
const importsIn = (source: string): string[] => {
  const specifiers: string[] = []
  const add = (node: ts.Node | undefined) => {
    if (node && ts.isStringLiteralLike(node)) specifiers.push(node.text)
  }
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && node.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword) add(node.moduleSpecifier)
    else if (ts.isExportDeclaration(node) && !node.isTypeOnly) add(node.moduleSpecifier)
    else if (ts.isExternalModuleReference(node)) add(node.expression)
    else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) add(node.arguments[0])
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest))
  return specifiers
    .filter((specifier) => !/^(?:[./#]|node:)/.test(specifier))
    .map((specifier) => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/'))
}
// A single-file component's scripts are its source, as Vue's own parser reads them.
const scriptsOf = (file: string, source: string): string => {
  if (!file.endsWith('.vue')) return source
  const { script, scriptSetup } = parseComponent(source).descriptor
  return [script, scriptSetup].map((block) => block?.content ?? '').join('\n')
}
const importsOf = (file: string): string[] => importsIn(scriptsOf(file, readFileSync(file, 'utf8')))

describe('the import scan', () => {
  it('finds static, dynamic and require imports, and skips type-only ones', () => {
    const source = [
      "import { a } from 'static'",
      "import 'side-effect'",
      "export { b } from '@scope/reexport/sub'",
      "import {\n  c,\n} from 'multiline'",
      "import type { D } from 'type-only'",
      "export type { E } from 'type-reexport'",
      "const f = await import('dynamic')",
      'const g = await import(`template`)',
      'const h = await import(`./${name}`)',
      "const i = require('required')",
      "import j = require('ts-required')",
      "export const k = 'not-an-import'",
      "import { l } from './relative'",
      "import { m } from 'node:fs'",
      "type N = import('type-position').default",
      "let o: typeof import('typeof-position')",
    ].join('\n')
    expect(importsIn(source).sort()).toEqual(['@scope/reexport', 'dynamic', 'multiline', 'required', 'side-effect', 'static', 'template', 'ts-required'])
  })

  it('reads both scripts of a single-file component, whatever the case and the white space of a closing tag', () => {
    const component = "<template>\n  <p>import 'template'</p>\n</template>\n<script lang=\"ts\">\nimport 'first'\n</script >\n<script setup lang=\"ts\">\nimport 'second'\n</SCRIPT>\n"
    expect(importsIn(scriptsOf('Component.vue', component))).toEqual(['first', 'second'])
    expect(importsIn(scriptsOf('source.ts', "import 'first'"))).toEqual(['first'])
  })

  // Vue compiles a block by its exact name, so an upper-case opening tag is no script and its text never runs.
  it('reads no import from a block whose opening tag is in upper case, as Vue compiles none', () => {
    const component = "<script>\nimport 'first'\n</script>\n<SCRIPT>\nimport 'custom'\n</SCRIPT>\n"
    expect(importsIn(scriptsOf('Component.vue', component))).toEqual(['first'])
  })
})

// A package is ESM when it says so, or offers an ESM entry.
const isEsm = (name: string, from: string): boolean => {
  for (let dir = from; ; dir = dirname(dir)) {
    const manifest = join(dir, 'node_modules', name, 'package.json')
    if (existsSync(manifest)) {
      const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
      return pkg.type === 'module' || !!pkg.module || JSON.stringify(pkg.exports || {}).includes('"import"')
    }
    if (dir === root) throw new Error(`${name} is not installed`)
  }
}

// The CommonJS packages a package's browser code imports without a pre-bundle entry.
const unbundled = (name: string, entries: string[]): string[] => {
  const [dir, src] = browserCode[name]!
  const sources = files(join(root, dir, src))
  expect(sources.length).toBeGreaterThan(0)
  const imported = new Set(sources.flatMap(importsOf))
  return [...imported]
    .filter((dependency) => !dependency.startsWith('@druxt/') && !isEsm(dependency, join(root, dir)))
    // An entry may reach the package through the modules that depend on it.
    .filter((dependency) => !entries.some((entry) => entry === `${name} > ${dependency}` || entry.endsWith(` > ${name} > ${dependency}`)))
}

describe('the browser runtime', () => {
  it.each(Object.keys(browserCode))('of %s imports only ESM packages or pre-bundled ones', (name) => {
    // The client is no module, so its entries are those of the modules that depend on it.
    expect(unbundled(name, include.filter((entry) => name === '@druxt/client' || entry.startsWith(`${name} > `)))).toEqual([])
  })

  it('would fail on a CommonJS import with no pre-bundle entry', () => {
    expect(unbundled('@druxt/core', [])).toEqual(['drupal-jsonapi-params'])
  })
})

// Vite's server build inlines a dependency the app cannot resolve from its root, as under pnpm. The inlined CommonJS
// keeps its `require()` calls, and every server render then fails in the server's ES module.
describe('addServerExternals()', () => {
  const nuxtWith = (ssr?: Record<string, unknown>) => ({ options: { rootDir: root, vite: ssr ? { ssr } : {} } }) as unknown as Parameters<typeof addServerExternals>[0]

  it('names core\'s CommonJS packages in vite.ssr.external, once', () => {
    const nuxt = nuxtWith()
    addServerExternals(nuxt)
    addServerExternals(nuxt)
    expect(nuxt.options.vite.ssr?.external).toEqual(['drupal-jsonapi-params', 'http-cache-semantics'])
  })

  it('keeps the site\'s own externals', () => {
    const nuxt = nuxtWith({ external: ['left-pad'] })
    addServerExternals(nuxt)
    expect(nuxt.options.vite.ssr?.external).toEqual(['left-pad', 'drupal-jsonapi-params', 'http-cache-semantics'])
  })

  it('leaves a site that keeps every dependency external as it is', () => {
    const nuxt = nuxtWith({ external: true })
    addServerExternals(nuxt)
    expect(nuxt.options.vite.ssr?.external).toBe(true)
  })
})
