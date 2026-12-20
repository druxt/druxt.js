/**
 * Every deprecation has one record, in its package's `src/deprecations.json`.
 * The runtime warning prints the record's message, the `@deprecated` tag links
 * to the record's entry, and the deprecations page is generated from the
 * records. These tests keep the three from drifting apart.
 */
import fs from 'fs'
import path from 'path'

import { plan } from '../scripts/deprecations/plan.mjs'

const root = path.resolve(__dirname, '..')
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
const KINDS = [
  'class',
  'component',
  'mixin',
  'method',
  'prop',
  'store-action',
  'store-mutation',
  'argument',
  'option',
  'function',
  'composable',
  'wrapper',
  'behaviour',
]
const SEMVER = /^\d+\.\d+\.\d+$/

// The files under a directory, as paths from the root of the repository.
const walk = (directory) =>
  fs
    .readdirSync(path.join(root, directory), { withFileTypes: true })
    .flatMap((entry) => {
      const file = `${directory}/${entry.name}`
      return entry.isDirectory() ? walk(file) : [file]
    })
// docgen and test-utils are tooling, with nothing of their own to deprecate.
const packages = fs
  .readdirSync(path.join(root, 'packages'))
  .filter(
    (dir) =>
      !['docgen', 'test-utils'].includes(dir) &&
      fs.existsSync(path.join(root, 'packages', dir, 'src')),
  )

// What is checked is the tree as `yarn deprecations:sync` would leave it. A new
// tag with no record or link yet is not a failure: the sync adds those, and a
// pull request for them is opened when the tag reaches the release line. What
// the sync cannot settle still fails here.
const names = Object.fromEntries(
  packages.map((dir) => [
    dir,
    JSON.parse(read(`packages/${dir}/package.json`)).name,
  ]),
)
const { registries, sources } = plan(
  packages
    .filter((dir) =>
      fs.existsSync(path.join(root, `packages/${dir}/src/deprecations.json`)),
    )
    .map((dir) => ({
      dir,
      ...JSON.parse(read(`packages/${dir}/src/deprecations.json`)),
    })),
  packages.flatMap((dir) =>
    walk(`packages/${dir}/src`)
      .filter((file) => /\.(js|vue)$/.test(file))
      .map((file) => ({ file, dir, text: read(file) })),
  ),
  names,
)

// Each `@deprecated` tag, with the docblock lines after it up to the next tag
// that isn't `@see`.
const tags = sources.flatMap(({ file, dir, text }) =>
  [
    ...text.matchAll(
      /@deprecated([^\n]*)\n((?:[ \t]*\*(?!\/)(?![ \t]*@(?!see))[^\n]*\n)*)/g,
    ),
  ].map((match) => ({
    file,
    dir,
    line: match[1].trim(),
    rest: match[2],
  })),
)
// Each `deprecated('<id>')` call, through the package's own `src/deprecate.js`.
const calls = sources.flatMap(({ file, dir, text }) =>
  [...text.matchAll(/\bdeprecated\('([^']+)'\)/g)].map((match) => ({
    file,
    dir,
    id: match[1],
  })),
)

describe('deprecation records', () => {
  test('there are records to check', () => {
    expect(registries.length).toBeGreaterThan(0)
    expect(tags.length).toBeGreaterThan(0)
    expect(calls.length).toBeGreaterThan(0)
  })

  for (const registry of registries) {
    describe(registry.package, () => {
      test('names its package and its module', () => {
        expect(registry.package).toBe(
          JSON.parse(read(`packages/${registry.dir}/package.json`)).name,
        )
        expect(registry.module).toBe(registry.dir)
      })

      for (const [id, record] of Object.entries(registry.deprecations)) {
        test(`${id} is a whole record`, () => {
          expect(id).toMatch(/^[a-z0-9-]+$/)
          expect(Object.keys(record).sort()).toEqual([
            'kind',
            'message',
            'removal',
            'replacement',
            'since',
            'subject',
          ])
          expect(KINDS).toContain(record.kind)
          expect(record.subject).toEqual(expect.any(String))
          expect(record.since).toMatch(SEMVER)
          if (record.removal !== null) expect(record.removal).toMatch(SEMVER)
          if (record.message !== null) expect(record.message).toMatch(/\.$/)
        })

        test(`${id} warns at runtime when it has a message, and only then`, () => {
          const used = calls.filter(
            (call) => call.dir === registry.dir && call.id === id,
          )
          expect(used.length > 0).toBe(record.message !== null)
        })
      }
    })
  }
})

describe('runtime deprecation warnings', () => {
  // The checks here, and the generated page's source links, read the ID out
  // of the call, so it has to be written one way.
  test("every warning passes its ID as a single-quoted string: deprecated('<id>')", () => {
    const other = sources.flatMap(({ file, text }) =>
      [...text.matchAll(/\bdeprecated\((?!'[a-z0-9-]+'\))[^\n]*/g)].map(
        (match) => `${file}: ${match[0]}`,
      ),
    )
    expect(other).toEqual([])
  })

  test('every warning names a record of its own package', () => {
    for (const call of calls) {
      const registry = registries.find((o) => o.dir === call.dir) || {
        deprecations: {},
      }
      expect({ ...call, known: call.id in registry.deprecations }).toEqual({
        ...call,
        known: true,
      })
    }
  })

  // The arguments of each `.warn(` call, up to the bracket that closes it, so
  // a call wrapped over several lines or with a call inside it is read whole.
  // The arguments of each `.warn(` call. A bracket inside a string, a regular
  // expression or a comment is text, so the scan keeps track of what it is in.
  const warnings = (text) =>
    [...text.matchAll(/\.warn\(/g)].map(({ index }) => {
      const start = index + '.warn('.length
      // Each level is the bracket or the quote that opened it.
      const open = ['(']
      let end = start
      // The last character of code read, which tells a regular expression from a division.
      let last = '('
      // Where a comment ends, or the end of the file for one that is never closed.
      const until = (close, from) =>
        text.includes(close, from) ? text.indexOf(close, from) : text.length - 1
      while (end < text.length && open.length) {
        const char = text[end]
        const inside = open[open.length - 1]
        if (inside === "'" || inside === '"' || inside === '`') {
          if (char === '\\') end++
          else if (char === inside) open.pop()
          else if (inside === '`' && char === '$' && text[end + 1] === '{') {
            open.push('{')
            end++
          }
        } else if (char === '/' && text[end + 1] === '/') end = until('\n', end)
        else if (char === '/' && text[end + 1] === '*')
          end = until('*/', end) + 1
        else if (char === '/' && '(,=:?!&|[{;+-*%<>~^'.includes(last)) {
          // To the closing slash, which is not one in a character class or after a backslash.
          // A slash that opens nothing is read as a character of its own.
          end +=
            (text
              .slice(end)
              .match(/^\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])*\//) || [
              '/',
            ])[0].length - 1
        } else if (
          char === "'" ||
          char === '"' ||
          char === '`' ||
          char === '(' ||
          char === '{'
        )
          open.push(char)
        else if (char === ')' || char === '}') open.pop()
        if (text[end].trim()) last = text[end]
        end++
      }
      return text.slice(start, end - 1)
    })
  const bare = (text) =>
    warnings(text).some((args) => /deprecated|deprecation/i.test(args))

  test('a warning on one line, wrapped, or with a call inside it counts as printed without the helper', () => {
    expect(bare("console.warn('This API is deprecated.')")).toBe(true)
    expect(bare("console.warn(\n  'This API is deprecated.'\n)")).toBe(true)
    expect(
      bare("console.warn(\n  `API ${String('old')} is deprecated.`\n)"),
    ).toBe(true)
    expect(bare('this.log.warn(err.message)\n// deprecated')).toBe(false)
  })

  test('a bracket inside a string is not read as the end or the middle of the call', () => {
    expect(bare("console.warn('Loading (') // deprecated")).toBe(false)
    expect(bare("console.warn('Legacy ) is deprecated.')")).toBe(true)
    expect(bare('console.warn("Loading (") // deprecated')).toBe(false)
    expect(bare('console.warn(`Loading ( ${name})`) // deprecated')).toBe(false)
    expect(bare("console.warn(`Legacy ) ${String(')')} is deprecated.`)")).toBe(
      true,
    )
    expect(bare("console.warn('It\\'s (') // deprecated")).toBe(false)
  })

  test("a bracket inside a regular expression or a comment is not read as one of the call's", () => {
    expect(
      bare(
        "console.warn(/[}]/.test(value) ? 'This API is deprecated.' : 'Other warning.')",
      ),
    ).toBe(true)
    expect(
      bare(
        "console.warn(/[)]/.test(value) ? 'This API is deprecated.' : 'Other warning.')",
      ),
    ).toBe(true)
    expect(
      bare(
        "console.warn(/\\//.test(value) ? 'Loading (' : 'Loaded') // deprecated",
      ),
    ).toBe(false)
    expect(bare("console.warn(total / count, 'per page') // deprecated")).toBe(
      false,
    )
    expect(
      bare("console.warn(\n  // not )\n  'This API is deprecated.'\n)"),
    ).toBe(true)
    expect(bare("console.warn(/* not ) */ 'This API is deprecated.')")).toBe(
      true,
    )
  })

  test('no deprecation is printed without the helper', () => {
    const printed = sources
      .filter(({ file }) => file !== 'packages/druxt/src/utils/deprecate.js')
      .filter(({ text }) => bare(text))
      .map(({ file }) => file)
    expect(printed).toEqual([])
  })
})

describe('@deprecated tags', () => {
  for (const tag of tags) {
    describe(`${tag.file}: ${tag.line}`, () => {
      const registry = registries.find((o) => o.dir === tag.dir) || {
        deprecations: {},
      }
      const [, name, since, removal] =
        tag.line.match(
          /^in ([a-z-]+):(\d+\.\d+\.\d+) and is removed from [a-z-]+:(\d+\.\d+\.\d+)\.$/,
        ) || []
      const [, module, id] =
        tag.rest.match(
          /@see https:\/\/druxtjs\.org\/modules\/([a-z-]+)\/deprecations#([a-z0-9-]+)\n/,
        ) || []

      test('is written "in <package>:<version> and is removed from <package>:<version>."', () => {
        expect(name).toBe(registry.package)
        expect(tag.line).toBe(
          `in ${name}:${since} and is removed from ${name}:${removal}.`,
        )
      })

      test('says what to use instead', () => {
        // A line of its own under the tag, and not another tag such as `@see`.
        expect(tag.rest).toMatch(/^[ \t]*\*[ \t]+[^@\s]/)
      })

      test('links to its record, and agrees with it', () => {
        expect(module).toBe(registry.module)
        expect(registry.deprecations[id]).toMatchObject({ since, removal })
      })
    })
  }

  test('every record of a symbol has a tag', () => {
    const tagged = tags.map(
      (tag) =>
        `${tag.dir}:${(tag.rest.match(/deprecations#([a-z0-9-]+)/) || [])[1]}`,
    )
    const untagged = registries.flatMap((registry) =>
      Object.entries(registry.deprecations)
        // An argument, an option or a behaviour has no docblock of its own.
        .filter(
          ([, record]) =>
            !['argument', 'option', 'behaviour'].includes(record.kind),
        )
        .map(([id]) => `${registry.dir}:${id}`)
        .filter((key) => !tagged.includes(key)),
    )
    expect(untagged).toEqual([])
  })
})
