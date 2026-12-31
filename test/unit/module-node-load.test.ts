import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

// Nuxt 5 loads a module with Node, and no longer through jiti. Node needs a file extension on every relative import,
// and resolves no directory to its index. jiti forgave both, so a built module could hold such an import unnoticed.
const modules = readdirSync(join(root, 'packages'))
  .map((name) => join(root, 'packages', name, 'dist/module.mjs'))
  .filter((file) => existsSync(file))

describe('a built module', () => {
  // Every package that is a Nuxt module is checked, however many there are yet.
  it('is built for a package that is a Nuxt module', () => {
    expect(modules.length).toBeGreaterThan(0)
  })

  it.each(modules.map((file) => [file.slice(root.length + 1), file]))('%s loads with Node alone', (_name, file) => {
    const load = `const loaded = await import(${JSON.stringify(pathToFileURL(file).href)}); if (typeof loaded.default !== 'function') throw new Error('no module')`
    // A process of its own, so the file is resolved by Node and not by the test runner.
    expect(() => execFileSync(process.execPath, ['--input-type=module', '-e', load], { cwd: root, stdio: 'pipe' })).not.toThrow()
  })
})
