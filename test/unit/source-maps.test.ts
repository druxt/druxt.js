import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../', import.meta.url))

// 0.26.0 shipped source maps with every built file (#1114). A 2.x module package bundles its entries and transpiles
// its runtime file by file, and both have to map back to the source. These read `dist`, so `yarn build` comes first.
const packages = readdirSync(join(root, 'packages')).filter((name) => existsSync(join(root, 'packages', name, 'dist')))

/** Every JavaScript file under a directory. */
const scripts = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name)
  if (statSync(path).isDirectory()) return scripts(path)
  return /\.m?js$/.test(name) ? [path] : []
})

/** What is wrong with a built file's source map, or nothing. */
const fault = (file: string): string | undefined => {
  const name = relative(root, file)
  const code = readFileSync(file, 'utf8')
  // A file with no code of its own has nothing to map: a re-export of types alone, or an entry whose code the bundler
  // put in a chunk it shares with another entry, which leaves imports and re-exports.
  if (!code.replace(/^(?:import|export) (?:[^'"\n]* from )?['"][^'"\n]*['"];?$/gm, '').replace(/^\/\/# sourceMappingURL=.*$/gm, '').trim()) return undefined
  const url = /\/\/# sourceMappingURL=(\S+)\s*$/.exec(code)?.[1]
  if (!url) return `${name}: no sourceMappingURL`
  const mapFile = resolve(dirname(file), url)
  if (!existsSync(mapFile)) return `${name}: ${url} is missing`
  const map = JSON.parse(readFileSync(mapFile, 'utf8')) as { sources?: string[], sourcesContent?: Array<string | null>, mappings?: string }
  if (!map.sources?.length) return `${name}: the map names no source`
  // The package ships `dist` alone, so the map carries the source.
  if (!map.sourcesContent?.some((content) => !!content)) return `${name}: the map holds no source content`
  if (!map.mappings) return `${name}: the map has no mappings`
  return undefined
}

describe('the source maps of the built packages', () => {
  it('finds built packages', () => {
    expect(packages.length).toBeGreaterThan(0)
  })

  it.each(packages)('@druxt/%s maps every built JavaScript file back to its source', (name) => {
    const files = scripts(join(root, 'packages', name, 'dist'))
    expect(files.length).toBeGreaterThan(0)
    expect(files.map(fault).filter(Boolean)).toEqual([])
  })

  it('maps a runtime file to the TypeScript file it was built from', () => {
    const file = join(root, 'packages/core/dist/runtime/store.js')
    const map = JSON.parse(readFileSync(`${file}.map`, 'utf8')) as { sources: string[], sourcesContent: string[] }
    const source = resolve(dirname(file), map.sources[0]!)
    expect(relative(root, source)).toBe(join('packages', 'core', 'src', 'runtime', 'store.ts'))
    expect(map.sourcesContent[0]).toBe(readFileSync(source, 'utf8'))
  })
})
