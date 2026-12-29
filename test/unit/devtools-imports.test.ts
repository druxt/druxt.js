import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

// The runtime files loaded in development alone: core registers them only in development, and only with the tools
// installed, so they may import the tools. Every other runtime file may reach a production build.
const DEV_ONLY = ['packages/core/src/runtime/plugins/devel.ts', 'packages/core/src/runtime/devel/utils/vue-devtools.ts']

// A development tool's specifier as a string literal: the package or a path in it.
const TOOL = /(['"`])(?:@druxt\/devtools|@druxt\/client\/devtools|@nuxt\/devtools-kit|@vue\/devtools-api)(?:\/[^'"`]*)?\1/g

/**
 * Whether a source imports a development tool as a value: a static import or re-export, a bare import, or a dynamic
 * `import()`, across lines. An `import type` or `export type` statement is not one.
 *
 * @param source - The source.
 */
const importsTool = (source: string): boolean => {
  // Comments out, so commented code is not read as an import.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  return [...code.matchAll(TOOL)].some((match) => {
    const before = code.slice(0, match.index)
    // A dynamic import, anywhere in an expression.
    if (/\bimport\s*\(\s*$/.test(before)) return true
    // The statement the specifier ends: from the last import or export keyword that starts a statement, at the start
    // of a line or after a `;`, so a name such as `importer` inside a multi-line import is not taken for one.
    const starts = [...before.matchAll(/(?:^|;)[ \t]*(import|export)\b/gm)]
    const start = starts.at(-1)
    if (!start) return false
    const statement = before.slice(start.index + start[0].length - start[1]!.length)
    if (/^(?:import|export)\s+type\b/.test(statement)) return false
    // A keyword followed by `{`, a name, `*` or nothing before the string, ending in `from` or the keyword.
    return /^(?:import|export)\b[\s\S]+\bfrom\s*$/.test(statement) || /^import\s*$/.test(statement)
  })
}

/** Every runtime source file of every package, by path from the root. */
const runtimeFiles = (): string[] => readdirSync(join(root, 'packages'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap((entry) => {
    try {
      return readdirSync(join(root, 'packages', entry.name, 'src/runtime'), { recursive: true, withFileTypes: true })
        .filter((file) => file.isFile() && /\.(?:ts|vue)$/.test(file.name))
        .map((file) => relative(root, join(file.parentPath, file.name)))
    } catch {
      return []
    }
  })

describe('the development tools\' imports', () => {
  it('finds a value import of a tool, static, bare or dynamic, across lines, and lets a type import through', () => {
    for (const source of [
      `import {\n  createDruxtDevtools,\n  defineDruxtDevtoolsElement,\n} from '@druxt/devtools'`,
      `export {\n  x,\n} from "@nuxt/devtools-kit"`,
      `const tools = await import(\n  '@druxt/devtools'\n)`,
      `import { type A, b } from '@druxt/devtools/model'`,
      // A name starting with a keyword, inside a multi-line statement.
      `import {\n  importer,\n  exported,\n} from '@druxt/devtools'`,
      `export {\n  exportable,\n  importable,\n} from '@druxt/devtools'`,
      `const a = 1; import {\n  importer,\n} from '@druxt/devtools'`,
    ]) expect(importsTool(source), source).toBe(true)
    for (const source of [
      `import type {\n  DruxtDevtoolsChannel,\n  DruxtDevtoolsModule,\n} from '@druxt/devtools'`,
      `// import { createDruxtDevtools } from '@druxt/devtools'`,
      `/* import '@druxt/devtools' */`,
      `const name = '@druxt/devtools'`,
      `import type {\n  importer,\n  exported,\n} from '@druxt/devtools'`,
      `export type {\n  exportable,\n} from '@druxt/devtools'`,
    ]) expect(importsTool(source), source).toBe(false)
    for (const source of [`import { createDruxtDevtools } from '@druxt/devtools'`, `import { setupDevtoolsPlugin } from '@vue/devtools-api'`, `export { x } from '@druxt/client/devtools'`, `import { createDruxtDevtools } from '@druxt/client/devtools'`, `import '@druxt/devtools'`]) expect(importsTool(source), source).toBe(true)
    for (const source of [`import type { DruxtDevtoolsChannel } from '@druxt/devtools'`, `import { DruxtClient } from '@druxt/client'`]) expect(importsTool(source), source).toBe(false)
  })

  // A static import keeps the tools in a production build: a bundler keeps an external import it cannot prove pure,
  // and Nitro then traces the package into server/node_modules even when every use sits behind import.meta.dev.
  it('imports a tool only from the runtime files development alone loads', () => {
    const files = runtimeFiles()
    expect(files.length).toBeGreaterThan(20)
    const found = files.filter((file) => !DEV_ONLY.includes(file) && importsTool(readFileSync(join(root, file), 'utf8')))
    expect(found).toEqual([])
  })
})

// A declaration naming @druxt/devtools: `from '…'`, a bare `import '…'`, or an inline `import("…")` type.
const NAMES_TOOLS = /(?:from|import)\s*(?:\(\s*)?['"]@druxt\/devtools(?:\/[^'"]*)?['"]/

// The file a declaration names, in the same three ways.
const NAMES_FILE = /(?:from|import)\s*(?:\(\s*)?['"]([^'"]+)['"]/g
/** Every specifier a declaration names. */
const named = (source: string): string[] => [...source.matchAll(NAMES_FILE)].map((match) => match[1]!)

describe('core\'s public types', () => {
  it('follows every way a declaration names another', () => {
    for (const source of [`import type { A } from './a.js'`, `export * from "./a.js"`, `import './a.js'`, `declare const a: import("./a.js").A`, `type B = import( './a.js' ).A`]) expect(named(source), source).toEqual(['./a.js'])
  })

  it('reads every way a declaration names the tools', () => {
    for (const source of [`import type { A } from '@druxt/devtools'`, `export * from "@druxt/devtools/model"`, `import '@druxt/devtools'`, `declare const a: import("@druxt/devtools").DruxtDevtoolsChannel`, `type B = import( '@druxt/devtools/model' ).X`]) expect(NAMES_TOOLS.test(source), source).toBe(true)
    for (const source of [`import type { A } from '@druxt/devtools-x'`, `import { B } from '@druxt/client'`]) expect(NAMES_TOOLS.test(source), source).toBe(false)
  })

  // A site without the optional @druxt/devtools still typechecks against core's types: no declaration a public entry
  // point reaches imports it. Read from the build, as a site reads it.
  it('never import the optional @druxt/devtools', () => {
    const core = join(root, 'packages/core')
    const exports = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8')).exports as Record<string, { types: string } | string>
    const seen = new Set<string>()
    const visit = (file: string): void => {
      if (seen.has(file)) return
      seen.add(file)
      const source = readFileSync(file, 'utf8')
      for (const specifier of named(source)) {
        if (!specifier.startsWith('.')) continue
        const base = join(dirname(file), specifier).replace(/\.m?js$/, '')
        const next = [`${base}.d.ts`, `${base}.d.mts`, join(base, 'index.d.ts')].find((candidate) => { try { return !!readFileSync(candidate) } catch { return false } })
        if (next) visit(next)
      }
    }
    // The manifest's own entry is a plain path, with no types.
    for (const entry of Object.values(exports)) if (typeof entry !== 'string') visit(join(core, entry.types))
    expect(seen.size).toBeGreaterThan(10)
    // The package or any path in it, in a statement or an inline `import("…")` type.
    const naming = [...seen].filter((file) => NAMES_TOOLS.test(readFileSync(file, 'utf8')))
    expect(naming.map((file) => relative(root, file))).toEqual([])
  })
})

// The framework-free subpaths, @druxt/core/classes, @druxt/core/anchors, @druxt/core/markup, @druxt/core/files,
// @druxt/core/fields, @druxt/core/routes and @druxt/core/edit, stay in @druxt/core when 3.0 moves the Nuxt module to a
// package of its own, so they import no framework: nothing from Vue, Nuxt, h3 or their virtual modules.
const FRAMEWORK_FREE = ['packages/core/src/classes', 'packages/core/src/anchors', 'packages/core/src/markup', 'packages/core/src/files', 'packages/core/src/fields', 'packages/core/src/routes', 'packages/core/src/edit']
const FRAMEWORK = /^(?:vue|nuxt|h3|#app|#imports|#build|#components)(?:\/|$)|^@(?:nuxt|vue)\//
// The one package they may import: core depends on @druxt/client, which has no framework either.
const FRAMEWORK_FREE_PACKAGES = ['@druxt/client']

/**
 * Whether a framework-free file may not import a specifier: a framework, a file outside the subpaths, or a package
 * other than the client.
 *
 * @param file - The importing file, as an absolute path.
 * @param specifier - What it imports.
 */
const refused = (file: string, specifier: string): boolean => FRAMEWORK.test(specifier) || (specifier.startsWith('.')
  ? !FRAMEWORK_FREE.some((dir) => resolve(dirname(file), specifier).startsWith(join(root, dir)))
  : !FRAMEWORK_FREE_PACKAGES.includes(specifier))

/** Every specifier a source names, in a static, bare, dynamic or type import or a re-export. */
const specifiers = (source: string): string[] => {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  return [...code.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)(['"`])([^'"`]+)\1/g)].map((match) => match[2]!)
}

describe('the framework-free subpaths', () => {
  it('reads every way a source names a module', () => {
    expect(specifiers(`import { a } from 'vue'\nimport type { B } from "#app"\nexport * from './x'\nimport 'h3'\nconst c = await import('@nuxt/kit')`)).toEqual(['vue', '#app', './x', 'h3', '@nuxt/kit'])
    for (const name of ['vue', 'nuxt', 'h3', '#app', '#imports', '@nuxt/kit', '@vue/shared', 'nuxt/app', 'vue/server-renderer']) expect(FRAMEWORK.test(name), name).toBe(true)
    expect(FRAMEWORK.test('vuex-like')).toBe(false)
  })

  it('refuse a framework, a file outside themselves and every package but the client', () => {
    const routes = join(root, 'packages/core/src/routes/index.ts')
    for (const specifier of ['vue', 'consola', '@druxt/client/devtools', '@druxt/devtools', '../runtime/store', '../utils/routes']) expect(refused(routes, specifier), specifier).toBe(true)
    for (const specifier of ['@druxt/client', '../anchors', './paths']) expect(refused(routes, specifier), specifier).toBe(false)
  })

  it('import no framework, and nothing outside themselves but the client', () => {
    const files = FRAMEWORK_FREE.flatMap((dir) => {
      try {
        return readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
          .filter((file) => file.isFile() && file.name.endsWith('.ts'))
          .map((file) => join(file.parentPath, file.name))
      } catch {
        return []
      }
    })
    expect(files.length).toBeGreaterThan(0)
    const found = files.flatMap((file) => specifiers(readFileSync(file, 'utf8'))
      .filter((specifier) => refused(file, specifier))
      .map((specifier) => `${relative(root, file)}: ${specifier}`))
    expect(found).toEqual([])
  })
})

// The modules' pure helpers: what they import, and everything that imports, names no framework. They may import
// each other, their package's types, the menu's pure subpath, @druxt/menu/tree, core's framework-free
// @druxt/core/routes and @druxt/core/files, which the test above holds to the same rule, and @druxt/client, none of
// which has a framework either.
const PURE = ['packages/menu/src/runtime/tree', 'packages/breadcrumb/src/runtime/crumbs.ts', 'packages/blocks/src/runtime/visibility']
const PURE_PACKAGES = ['@druxt/client', '@druxt/menu/tree', '@druxt/core/routes', '@druxt/core/files']

/** The framework or outside package a source reaches, following its relative imports. */
const reached = (file: string, seen = new Set<string>()): string[] => {
  if (seen.has(file)) return []
  seen.add(file)
  return specifiers(readFileSync(file, 'utf8')).flatMap((specifier) => {
    if (specifier.startsWith('.')) {
      const base = resolve(dirname(file), specifier).replace(/\.m?js$/, '')
      const next = [`${base}.ts`, join(base, 'index.ts')].find((candidate) => existsSync(candidate))
      return next ? reached(next, seen) : [`${relative(root, file)}: ${specifier} (unresolved)`]
    }
    return FRAMEWORK.test(specifier) || !PURE_PACKAGES.includes(specifier) ? [`${relative(root, file)}: ${specifier}`] : []
  })
}

describe('the pure helpers', () => {
  it('follow a relative import and report a framework one it leads to', () => {
    expect(reached(join(root, 'packages/core/src/runtime/plugins/druxt.ts')).some((found) => / (?:#app|nuxt\/app|vue)$/.test(found))).toBe(true)
  })

  it('import no framework, directly or through what they import', () => {
    const files = PURE.flatMap((dir) => (dir.endsWith('.ts') ? [join(root, dir)] : readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
      .filter((file) => file.isFile() && file.name.endsWith('.ts'))
      .map((file) => join(file.parentPath, file.name))))
    expect(files.length).toBeGreaterThanOrEqual(4)
    expect(files.flatMap((file) => reached(file))).toEqual([])
  })

  it('include the menu\'s tree subpath, which the breadcrumb imports in place of the runtime barrel', () => {
    const exports = JSON.parse(readFileSync(join(root, 'packages/menu/package.json'), 'utf8')).exports as Record<string, { source: string }>
    expect(exports['./tree']?.source).toBe('./src/runtime/tree/index.ts')
    expect(reached(join(root, 'packages/menu/src/runtime/tree/index.ts'))).toEqual([])
    const menuImports = (file: string) => specifiers(readFileSync(join(root, file), 'utf8')).filter((specifier) => specifier.startsWith('@druxt/menu'))
    expect(menuImports('packages/breadcrumb/src/runtime/crumbs.ts')).toEqual(['@druxt/menu/tree'])
  })
})

// The built breadcrumb, as an app bundles it: what it imports from the menu at runtime, followed through the built menu.
describe('the built breadcrumb', () => {
  it('imports nothing from the menu package, which is an optional integration', () => {
    const component = readFileSync(join(root, 'packages/breadcrumb/dist/runtime/components/DruxtBreadcrumb.js'), 'utf8')
    // Type imports are gone from the build, so what is left is what the bundle loads. The tree helpers come from
    // the service the menu's plugin provides, so a site with no menu trail loads no menu code.
    expect(specifiers(component).filter((specifier) => specifier.startsWith('@druxt/menu'))).toEqual([])
  })
})

// Every other @druxt package goes in `modules`, so this one ends up there too. Nuxt stops on a module that is not a
// function, with an error that names no cause.
describe('@druxt/devtools in a site\'s modules', () => {
  it('is a function that sets nothing up and says where the package belongs', async () => {
    const { default: module } = await import('../../packages/devtools/src/index')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(module()).toBeUndefined()
    expect(warn.mock.calls[0]?.[0]).toContain('not a Nuxt module')
    warn.mockRestore()
  })
})
