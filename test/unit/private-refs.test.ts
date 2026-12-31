import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../..', import.meta.url))

// A private tracker's references: an issue, a merge request or a project shorthand. They never ship.
const PRIVATE = /\bgl(?:#\d+|!\d+|:[a-z][\w-]*)/i

/** The tracked files under the paths that ship, document or exercise the packages, and the root READMEs. */
const shipped = (): string[] => execFileSync('git', ['ls-files', '-z', '--', 'packages', 'test', 'docs', 'examples', 'scripts', '.changeset', ':(glob)*.md'], { cwd: root, encoding: 'utf8' })
  .split('\0')
  .filter(Boolean)
  .filter((file) => file !== 'test/unit/private-refs.test.ts')

describe('private references', () => {
  it('matches each form a private reference takes, and nothing like them', () => {
    for (const text of ['gl#288', 'GL!171', 'gl:auth', 'see gl#9.']) expect(PRIVATE.test(text), text).toBe(true)
    for (const text of ['gh#781', 'do#3123', 'glob#1', 'ngl#2', 'gl #3']) expect(PRIVATE.test(text), text).toBe(false)
  })

  it('appear in no tracked file that ships or documents the packages', () => {
    const files = shipped()
    // Positive control: the scan reads the packages, the tests, the changesets' directory by its config, which a release keeps, the examples and the scripts.
    expect(files).toEqual(expect.arrayContaining(['packages/entity/README.md', 'test/nuxt/entity.test.ts', '.changeset/config.json', 'README.md', 'examples/README.md', 'scripts/release/check.mjs']))
    const found = files.flatMap((file) => {
      let text: string
      try {
        text = readFileSync(join(root, file), 'utf8')
      } catch {
        return []
      }
      return text.split('\n').flatMap((line, i) => (PRIVATE.test(line) ? [`${file}:${i + 1}`] : []))
    })
    expect(found).toEqual([])
    // Every tracked file is read, which takes seconds on a busy machine: the default five were once too few.
  }, 60_000)
})
