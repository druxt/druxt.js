import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

interface Manifest {
  name: string
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

const root = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { workspaces: string[] }
const manifests = root.workspaces.map((dir) => JSON.parse(readFileSync(new URL(`../../${dir}/package.json`, import.meta.url), 'utf8')) as Manifest)
const core = manifests.find((manifest) => manifest.name === '@druxt/core')!

// A Druxt Nuxt module builds on Nuxt's kit. Every one declares the Nuxt it runs on, the same floor as core, which
// the test:nuxt-floor CI job reads from core's kit range and tests.
describe('the Nuxt range of every Druxt Nuxt module', () => {
  const modules = manifests.filter((manifest) => manifest.dependencies?.['@nuxt/kit'])

  it('finds core, schema, router and entity', () => {
    expect(modules.map((manifest) => manifest.name).sort()).toEqual(expect.arrayContaining(['@druxt/core', '@druxt/entity', '@druxt/router', '@druxt/schema']))
  })

  it('declares a nuxt peer and a @nuxt/kit range the same as core\'s, on one floor', () => {
    const floor = core.dependencies!['@nuxt/kit']!
    expect(floor).toMatch(/^\^4\.\d+\.\d+$/)
    expect(core.peerDependencies?.nuxt).toBe(floor)
    for (const manifest of modules) {
      expect(manifest.peerDependencies?.nuxt, manifest.name).toBe(floor)
      expect(manifest.dependencies!['@nuxt/kit'], manifest.name).toBe(floor)
    }
  })
})

// A site has one Pinia. A package that ships pinia as a dependency of its own gives a site on another Pinia major a
// second copy, whose stores find no active Pinia.
describe('the Pinia of every Druxt package that uses it', () => {
  const users = ['@druxt/core', '@druxt/entity', '@druxt/menu', '@druxt/router', '@druxt/schema', '@druxt/views']

  it('is a peer, in core\'s range, and installed for the repository\'s own tests', () => {
    const range = core.peerDependencies?.pinia
    expect(range).toMatch(/^\^\d+\.\d+\.\d+$/)
    expect(manifests.filter((manifest) => manifest.dependencies?.pinia).map((manifest) => manifest.name)).toEqual([])
    for (const name of users) {
      const manifest = manifests.find((found) => found.name === name)!
      expect(manifest.peerDependencies?.pinia, name).toBe(range)
      expect(manifest.devDependencies?.pinia, name).toBe(range)
    }
  })
})

// A changeset becomes its packages' changelog entry, so a Nuxt floor it names is a claim about those packages only.
describe('the Nuxt floor a changeset names', () => {
  const dir = new URL('../../.changeset/', import.meta.url)
  const changesets = readdirSync(dir).filter((file) => file.endsWith('.md') && file !== 'README.md').map((file) => {
    const [, frontmatter = '', body = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(readFileSync(new URL(file, dir), 'utf8')) || []
    const releases = [...frontmatter.matchAll(/^['"]?(@druxt\/[\w-]+)['"]?:/gm)].map((match) => match[1]!)
    // Each sentence that names a Nuxt floor, as `Nuxt 4.4.4 or later`.
    const claims = body.split(/(?<=\.)\s+(?=[A-Z`])/).filter((sentence) => /Nuxt \d+\.\d+\.\d+ or later/.test(sentence))
    return { file, releases, claims }
  })

  it('is core\'s floor, named only for the packages the changeset releases, each of which declares it as a nuxt peer', () => {
    const floor = core.dependencies!['@nuxt/kit']!
    const claimed = changesets.filter((changeset) => changeset.claims.length)
    // In pre-release mode, `changeset version` keeps every changeset, so core's is still here. The stable release
    // that leaves the mode removes them all, `pre.json` with them, and then no floor is pending.
    if (existsSync(new URL('pre.json', dir))) expect(claimed.map((changeset) => changeset.file)).toContain('core-on-nuxt-4.md')
    for (const { file, releases, claims } of claimed) {
      for (const claim of claims) {
        expect(claim.match(/Nuxt (\d+\.\d+\.\d+) or later/)![1], file).toBe(floor.slice(1))
        const named = [...new Set([...claim.matchAll(/@druxt\/[\w-]+/g)].map((match) => match[0]).concat(/^Core\b/.test(claim) ? ['@druxt/core'] : []))]
        expect(releases, `${file} names ${named.join(', ')}`).toEqual(expect.arrayContaining(named))
        for (const name of named.length ? named : releases) {
          expect(manifests.find((manifest) => manifest.name === name)?.peerDependencies?.nuxt, `${file}: ${name}`).toBe(floor)
        }
      }
    }
  })
})
