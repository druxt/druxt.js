import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const src = join(root, 'packages/breadcrumb/src')

/** Every file under a directory. */
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })

// The menu is an optional integration: a breadcrumb built from a path works with @druxt/menu not installed. So the
// package may name the menu's types, which the compiler removes, and may import nothing else from it.
describe('@druxt/breadcrumb and @druxt/menu', () => {
  it('imports only types from the menu package', () => {
    const imports = files(src).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => line.startsWith('import ') && line.includes('\'@druxt/menu'))
        .map((line) => ({ file: file.slice(root.length + 1), typeOnly: line.startsWith('import type '), line })))
    expect(imports.length).toBeGreaterThan(0)
    expect(imports.filter((entry) => !entry.typeOnly)).toEqual([])
  })

  it('lists the menu as an optional peer, not as a dependency', () => {
    const manifest = JSON.parse(readFileSync(join(root, 'packages/breadcrumb/package.json'), 'utf8')) as {
      dependencies?: Record<string, string>
      peerDependencies?: Record<string, string>
      peerDependenciesMeta?: Record<string, { optional?: boolean }>
    }
    expect(manifest.dependencies).not.toHaveProperty('@druxt/menu')
    expect(manifest.peerDependencies).toHaveProperty('@druxt/menu')
    expect(manifest.peerDependenciesMeta?.['@druxt/menu']?.optional).toBe(true)
  })
})
