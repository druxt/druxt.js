import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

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

/**
 * The names a source imports or re-exports from `#imports`. A type-only import or re-export is left out: it
 * leaves nothing in the emitted code.
 */
const fromImports = (source: string): string[] =>
  [...source.matchAll(/\b(?:import|export)\s*\{([^}]*)\}\s*from\s*['"]#imports['"]/g)]
    // A comment in the list is no part of a name: left in, `$fetch /* global */` is not `$fetch`.
    .flatMap(([, names]) => names!.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ').split(',').map((name) => name.trim().split(/\s+as\s+/)[0]!).filter((name) => name && !/^type\s/.test(name)))

// `$fetch` is a global, not one of `#imports`' exports. Nuxt 4.4's auto-import resolver fails a production client build on it.
const GLOBALS = ['$fetch']

/** The Node builtins a source imports, by `node:` name or by a bare name Node resolves to one. */
const BUILTINS = new Set(builtinModules)
const nodeBuiltins = (source: string): string[] =>
  [...source.matchAll(/\b(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g)]
    .map((match) => match[1] || match[2] || match[3] || '')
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
      .map((file) => [file.slice(root.length + 1), nodeBuiltins(readFileSync(file, 'utf8'))] as const)
      .filter(([, names]) => names.length)
    expect(found).toEqual([])
  })

  it('finds a builtin by its node: name, its bare name, a dynamic import and a require', () => {
    expect(nodeBuiltins("import fs from 'node:fs'\nimport { join } from 'path'\nconst os = await import('node:os')\nconst z = require('zlib')\nimport { h } from 'vue'")).toEqual(['node:fs', 'path', 'node:os', 'zlib'])
    expect(nodeBuiltins("import type { Foo } from './path'\nimport qs from 'qs'")).toEqual([])
  })

  it('imports no global from #imports', () => {
    for (const file of runtimeFiles()) {
      const names = fromImports(readFileSync(file, 'utf8'))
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
  })

  it('skips a type-only import or re-export', () => {
    expect(fromImports("import type { $fetch } from '#imports'\nexport type { $fetch } from '#imports'")).toEqual([])
    expect(fromImports("export { type $fetch, useRoute } from '#imports'")).toEqual(['useRoute'])
  })
})
