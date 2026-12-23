import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { parse as parseComponent } from 'vue/compiler-sfc'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/** The runtime directory of every package present under a root that has one. */
const runtimeDirs = (base: string): string[] => readdirSync(join(base, 'packages'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => join(base, 'packages', entry.name, 'src/runtime'))
  .filter((dir) => existsSync(dir))

/** Every runtime source file of every package under a root. */
const runtimeFiles = (base = root): string[] => runtimeDirs(base)
  .flatMap((dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(?:ts|vue)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name)))

/** What one statement or call of a source loads: the module, the names taken from it, and whether it is type-only. */
interface Loaded { from: string, names: string[], typeOnly: boolean }

/**
 * Every module a source loads, read from its syntax tree: an import, a re-export, a dynamic `import()` and a
 * `require()`. Read that way, a comment is no part of a name, and a comment or a string that only looks like an
 * import is none. For a `.vue` file the source is its script blocks, as Vue's own parser reads them.
 */
const loaded = (source: string, file = 'source.ts'): Loaded[] => {
  const vue = file.endsWith('.vue')
  const blocks = vue ? parseComponent(source).descriptor : undefined
  const script = blocks ? [blocks.script, blocks.scriptSetup].map((block) => block?.content ?? '').join('\n') : source
  const found: Loaded[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const bindings = node.importClause?.namedBindings
      const names = bindings && ts.isNamedImports(bindings)
        ? bindings.elements.filter((element) => !element.isTypeOnly).map((element) => (element.propertyName ?? element.name).text)
        : []
      found.push({ from: node.moduleSpecifier.text, names, typeOnly: Boolean(node.importClause?.isTypeOnly) })
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const names = node.exportClause && ts.isNamedExports(node.exportClause)
        ? node.exportClause.elements.filter((element) => !element.isTypeOnly).map((element) => (element.propertyName ?? element.name).text)
        : []
      found.push({ from: node.moduleSpecifier.text, names, typeOnly: node.isTypeOnly })
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression)) {
      found.push({ from: node.moduleReference.expression.text, names: [], typeOnly: node.isTypeOnly })
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      const [name] = node.arguments
      if (name && ts.isStringLiteralLike(name)) found.push({ from: name.text, names: [], typeOnly: false })
    }
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(vue ? `${file}.ts` : file, script, ts.ScriptTarget.Latest, true))
  return found
}

/**
 * The names a source imports or re-exports from `#imports`. A type-only import or re-export is left out: it
 * leaves nothing in the emitted code.
 */
const fromImports = (source: string, file?: string): string[] =>
  loaded(source, file).filter((module) => module.from === '#imports' && !module.typeOnly).flatMap((module) => module.names)

// `$fetch` is a global, not one of `#imports`' exports. Nuxt 4.4's auto-import resolver fails a production client build on it.
const GLOBALS = ['$fetch']

/**
 * The Node builtins a source loads, by `node:` name or by a bare name Node resolves to one. An import for its side
 * effects alone counts. A type-only import or re-export does not: it is erased, and loads nothing in the browser.
 */
const BUILTINS = new Set(builtinModules)
const nodeBuiltins = (source: string, file?: string): string[] =>
  loaded(source, file).filter((module) => !module.typeOnly).map((module) => module.from)
    .filter((name) => name.startsWith('node:') || BUILTINS.has(name.split('/')[0]!))

// The runtime files the browser can load: everything but the server's own. A `server` directory is Nitro's, and a
// `.server.` file is a plugin Nuxt leaves out of the client build.
const browserFiles = (): string[] => runtimeFiles().filter((file) => !/[\\/]server[\\/]/.test(file) && !/\.server\.[a-z]+$/.test(file))

describe('runtime imports', () => {
  // Positive control: the packages are ported one at a time, so the walk is proven on a package of its own.
  it('reads the runtime files of the packages present', () => {
    const control = mkdtempSync(join(tmpdir(), 'druxt-runtime-imports-'))
    try {
      const file = join(control, 'packages/x/src/runtime/composables/a.ts')
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, "import { $fetch } from '#imports'\n")
      mkdirSync(join(control, 'packages/y/src'), { recursive: true })
      expect(runtimeFiles(control)).toEqual([file])
      expect(fromImports(readFileSync(file, 'utf8'))).toEqual(['$fetch'])
    } finally {
      rmSync(control, { recursive: true, force: true })
    }
  })

  // 0.25.2 (#939): a mixin that imported `fs` broke every browser build that used it. A runtime file the browser
  // can load imports no Node builtin, by either spelling.
  it('imports no Node builtin in a file the browser can load', () => {
    const found = browserFiles()
      .map((file) => [file.slice(root.length + 1), nodeBuiltins(readFileSync(file, 'utf8'), file)] as const)
      .filter(([, names]) => names.length)
    expect(found).toEqual([])
  })

  it('finds a builtin by its node: name, its bare name, a dynamic import and a require', () => {
    expect(nodeBuiltins("import fs from 'node:fs'\nimport { join } from 'path'\nconst os = await import('node:os')\nconst z = require('zlib')\nimport { h } from 'vue'")).toEqual(['node:fs', 'path', 'node:os', 'zlib'])
    expect(nodeBuiltins("import type { Foo } from './path'\nimport qs from 'qs'")).toEqual([])
  })

  // A type-only import or re-export is erased from the emitted code, so it loads nothing in the browser.
  it('leaves out a type-only import or re-export of a builtin', () => {
    expect(nodeBuiltins("import type { Stats } from 'node:fs'\nexport type { Stats } from 'node:fs'")).toEqual([])
    expect(nodeBuiltins("import { type Stats, readFileSync } from 'node:fs'")).toEqual(['node:fs'])
    expect(nodeBuiltins("export { readFileSync } from 'node:fs'")).toEqual(['node:fs'])
  })

  it('finds a builtin imported for its side effects alone', () => {
    expect(nodeBuiltins("import 'node:fs'\nimport \"path\"")).toEqual(['node:fs', 'path'])
  })

  it('reads the script blocks of a single-file component, and not its template', () => {
    const component = "<script setup lang=\"ts\">\nimport { readFileSync } from 'node:fs'\nimport { $fetch } from '#imports'\n</script>\n\n<template>\n  <p>import os from 'node:os'</p>\n</template>\n\n<script lang=\"ts\">\nimport 'node:path'\n</script>\n"
    expect(nodeBuiltins(component, 'Component.vue')).toEqual(['node:path', 'node:fs'])
    expect(fromImports(component, 'Component.vue')).toEqual(['$fetch'])
  })

  it('leaves out a builtin named only in a comment or a string', () => {
    expect(nodeBuiltins("// import fs from 'node:fs'\n/* require('fs') */\nconst hint = \"import fs from 'node:fs'\"")).toEqual([])
  })

  it('imports no global from #imports', () => {
    for (const file of runtimeFiles()) {
      const names = fromImports(readFileSync(file, 'utf8'), file)
      expect(names.filter((name) => GLOBALS.includes(name)), file).toEqual([])
    }
  })

  it('reads the names from an aliased import too', () => {
    expect(fromImports("import { $fetch as get, useRoute } from '#imports'")).toEqual(['$fetch', 'useRoute'])
  })

  it('reads the names a value re-export takes from #imports', () => {
    expect(fromImports("export { $fetch, useRoute as route } from '#imports'")).toEqual(['$fetch', 'useRoute'])
  })

  // A comment beside a name is no part of the name, and must not hide it.
  it('reads a name that has a comment beside it', () => {
    expect(fromImports("import { $fetch /* global */ } from '#imports'")).toEqual(['$fetch'])
    expect(fromImports("import {\n  // the global\n  $fetch,\n  useNuxtApp, // the app\n} from '#imports'")).toEqual(['$fetch', 'useNuxtApp'])
    expect(fromImports("export { /* a */ $fetch as fetcher /* b */ } from '#imports'")).toEqual(['$fetch'])
    // A brace in a comment does not end the list.
    expect(fromImports("import { $fetch /* } */ } from '#imports'")).toEqual(['$fetch'])
    expect(fromImports("import /* { */ { $fetch } /* } */ from '#imports'")).toEqual(['$fetch'])
  })

  it('skips a type-only import or re-export', () => {
    expect(fromImports("import type { $fetch } from '#imports'\nexport type { $fetch } from '#imports'")).toEqual([])
    expect(fromImports("export { type $fetch, useRoute } from '#imports'")).toEqual(['useRoute'])
  })
})
