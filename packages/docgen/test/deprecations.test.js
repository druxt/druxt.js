import { buildDeprecations } from '../src/deprecations'

const registry = {
  package: 'druxt-example',
  module: 'example',
  deprecations: {
    'example-old-method': {
      kind: 'method',
      subject: '`Example.oldMethod()`',
      since: '0.3.0',
      removal: '2.0.0',
      message: '`oldMethod` is deprecated.',
      replacement: 'Use `newMethod()` instead.',
    },
    'example-hash': {
      kind: 'argument',
      subject: '`example/add` `hash` argument',
      since: '0.2.0',
      removal: null,
      message: 'The `hash` argument is deprecated.',
      replacement: null,
    },
    'example-mixin': {
      kind: 'mixin',
      subject: '`ExampleMixin`',
      since: '0.1.0',
      removal: '2.0.0',
      message: null,
      replacement: 'Use `ExampleModule` instead.',
    },
  },
}

const sources = [
  {
    file: 'packages/example/src/index.js',
    text: ' * @see https://druxtjs.org/modules/example/deprecations#example-old-method\n',
  },
  {
    file: 'packages/example/src/example.js',
    text: " * @see https://druxtjs.org/modules/example/deprecations#example-old-method\n deprecated('example-old-method')\n",
  },
  {
    file: 'packages/example/src/store.js',
    text: "if (hash) deprecated('example-hash')\n",
  },
  {
    file: 'packages/example/src/mixin.js',
    text: ' * @see https://druxtjs.org/modules/example/deprecations#example-mixin\n',
  },
]

const build = (overrides = {}) =>
  buildDeprecations({
    registry,
    version: '0.4.0',
    ref: 'abc123',
    sources,
    apiRoutes: {
      'packages/example/src/example.js': '/api/packages/example/example',
    },
    descriptions: { 'example-hash': 'Before `0.2.0` the store took a hash.' },
    intro: 'These go in `2.0.0`.',
    ...overrides,
  })

describe('buildDeprecations', () => {
  test('writes the data file in the shape the site reads for every release line', () => {
    const { data } = build()
    expect(data).toMatchObject({
      schema: 1,
      package: 'druxt-example',
      line: '0.x',
      version: '0.4.0',
      removed: [],
    })
    expect(data.deprecations).toEqual([
      {
        id: 'example-old-method',
        code: null,
        kind: 'method',
        subject: '`Example.oldMethod()`',
        since: '0.3.0',
        removal: '2.0.0',
        message: '`oldMethod` is deprecated.',
        replacement: 'Use `newMethod()` instead.',
        description: null,
        source: 'packages/example/src/example.js',
        apiPage: '/api/packages/example/example',
      },
      {
        id: 'example-hash',
        code: null,
        kind: 'argument',
        subject: '`example/add` `hash` argument',
        since: '0.2.0',
        removal: null,
        message: 'The `hash` argument is deprecated.',
        replacement: null,
        description: 'Before `0.2.0` the store took a hash.',
        source: 'packages/example/src/store.js',
        apiPage: null,
      },
      {
        id: 'example-mixin',
        code: null,
        kind: 'mixin',
        subject: '`ExampleMixin`',
        since: '0.1.0',
        removal: '2.0.0',
        message: null,
        replacement: 'Use `ExampleModule` instead.',
        description: null,
        source: 'packages/example/src/mixin.js',
        apiPage: null,
      },
    ])
  })

  test('takes the source from the tagged file that warns, before one that only re-exports', () => {
    expect(build().data.deprecations[0].source).toBe(
      'packages/example/src/example.js',
    )
  })

  test('has no source for a record no file mentions', () => {
    expect(
      build({ sources: [] }).data.deprecations.map((o) => o.source),
    ).toEqual([null, null, null])
  })

  test('writes a page with an entry for each record, anchored on its id', () => {
    const { page } = build()
    expect(page).toContain('title: DruxtExample deprecations')
    expect(page).toContain('These go in `2.0.0`.')
    expect(page).toContain(
      '| [`Example.oldMethod()`](#example-old-method) | `0.3.0` | `2.0.0` | Use `newMethod()` instead. |',
    )
    expect(page).toContain(
      '| [`example/add` `hash` argument](#example-hash) | `0.2.0` | Not set | |',
    )
    expect(page).toContain(
      '<a id="example-old-method"></a>\n\n## `Example.oldMethod()`',
    )
    expect(page).toContain(
      '> [druxt-example] `oldMethod` is deprecated. See https://druxtjs.org/modules/example/deprecations#example-old-method',
    )
    expect(page).toContain(
      '**Deprecated in:** `druxt-example:0.3.0`  \n**Removed in:** `druxt-example:2.0.0`',
    )
    expect(page).toContain('Before `0.2.0` the store took a hash.')
    expect(page).toContain('[API reference](/api/packages/example/example)')
    expect(page).toContain(
      '[`packages/example/src/example.js`](https://github.com/druxt/druxt.js/tree/abc123/packages/example/src/example.js)',
    )
    expect(page).toContain('packages/example/src/deprecations.json')
  })

  test('says so when a record prints no warning', () => {
    const entry = build().page.split('<a id="example-mixin"></a>')[1]
    expect(entry).toContain('Nothing is printed when it is used.')
    expect(entry).not.toContain('> [druxt-example]')
  })

  test('leaves the anchor out where the heading already gets the same id from its text', () => {
    const same = {
      ...registry,
      deprecations: {
        example: {
          kind: 'class',
          subject: '`Example`',
          since: '0.1.0',
          removal: '2.0.0',
          message: null,
          replacement: null,
        },
        'example-options-prop': {
          kind: 'prop',
          subject: '`Example` `options` prop',
          since: '0.1.0',
          removal: '2.0.0',
          message: null,
          replacement: null,
        },
        ...registry.deprecations,
      },
    }
    const { page } = build({ registry: same })
    expect(page).not.toContain('<a id="example"></a>')
    expect(page).not.toContain('<a id="example-options-prop"></a>')
    expect(page).toContain('\n\n## `Example`\n')
    expect(page).toContain('| [`Example`](#example) |')
    expect(page).toContain(
      '<a id="example-old-method"></a>\n\n## `Example.oldMethod()`',
    )
  })

  describe('the page description', () => {
    const description = (page) =>
      page.match(/^description: '(.*)'$/m)[1].replace(/''/g, "'")
    const many = (count) => ({
      ...registry,
      deprecations: Object.fromEntries(
        Array.from({ length: count }, (_, i) => [
          `example-thing-${i}`,
          {
            kind: 'prop',
            subject: `\`ExampleThing${i}\` \`options\` prop`,
            since: '0.1.0',
            removal: '2.0.0',
            message: null,
            replacement: null,
          },
        ]),
      ),
    })

    test('names what the package has deprecated, without Markdown', () => {
      expect(description(build().page)).toBe(
        'Deprecated in druxt-example: Example.oldMethod(), example/add hash argument and ExampleMixin. ' +
          'The version that removes each, and what to use instead.',
      )
    })

    test('counts a kind once its names would make it too long for a search result', () => {
      const text = description(build({ registry: many(19) }).page)
      expect(text).toBe(
        'Deprecated in druxt-example: 19 props. The version that removes each, and what to use instead.',
      )
      expect(text.length).toBeLessThanOrEqual(160)
    })

    test('names the kinds with fewest deprecations first, so one is not lost behind many', () => {
      const mixed = {
        ...registry,
        deprecations: {
          ...many(19).deprecations,
          'example-mixin': registry.deprecations['example-mixin'],
        },
      }
      const text = description(build({ registry: mixed }).page)
      expect(text).toBe(
        'Deprecated in druxt-example: ExampleMixin and 19 props. The version that removes each, and what to use instead.',
      )
    })

    test('names the newest first among kinds of the same size', () => {
      const text = description(build().page)
      expect(text.indexOf('Example.oldMethod()')).toBeLessThan(
        text.indexOf('ExampleMixin'),
      )
      const reversed = {
        ...registry,
        deprecations: {
          ...registry.deprecations,
          'example-mixin': {
            ...registry.deprecations['example-mixin'],
            since: '0.9.0',
          },
        },
      }
      const newer = description(build({ registry: reversed }).page)
      expect(newer.indexOf('ExampleMixin')).toBeLessThan(
        newer.indexOf('Example.oldMethod()'),
      )
    })

    test('counts a lone deprecation by its kind, never as "1 more"', () => {
      const long = {
        ...registry.deprecations['example-hash'],
        subject: `\`example/add\` \`${'x'.repeat(100)}\` argument`,
      }
      const text = description(
        build({
          registry: {
            ...registry,
            deprecations: { ...registry.deprecations, 'example-hash': long },
          },
        }).page,
      )
      expect(text).toBe(
        'Deprecated in druxt-example: Example.oldMethod(), ExampleMixin and an argument. ' +
          'The version that removes each, and what to use instead.',
      )
      expect(text).not.toMatch(/\b1 more\b/)
    })

    test('names the kind of every kind a record may have when it counts them', () => {
      const kinds = ['behaviour', 'composable', 'function', 'option', 'wrapper']
      for (const kind of kinds) {
        const counted = many(19)
        Object.values(counted.deprecations).forEach((record) => {
          record.kind = kind
        })
        expect(description(build({ registry: counted }).page)).not.toContain(
          ' more',
        )
      }
    })

    test('counts a lone record by its kind when its subject is too long to name', () => {
      const long = {
        ...registry.deprecations['example-old-method'],
        subject: `\`Example.${'x'.repeat(200)}()\``,
      }
      const text = description(
        build({
          registry: { ...registry, deprecations: { 'example-long': long } },
        }).page,
      )
      expect(text).toBe(
        'Deprecated in druxt-example: a method. The version that removes it, and what to use instead.',
      )
    })

    test('tries a kind again once naming a later one has made room for it', () => {
      const record = (kind, subject) => ({
        kind,
        subject,
        since: '0.1.0',
        removal: '2.0.0',
        message: null,
        replacement: null,
      })
      const registry3 = {
        ...registry,
        deprecations: {
          a: record('component', `\`${'A'.repeat(62)}\``),
          b: record('method', '`B`'),
          c: record('class', '`C`'),
        },
      }
      const text = description(build({ registry: registry3 }).page)
      expect(text).toBe(
        `Deprecated in druxt-example: ${'A'.repeat(62)}, B and C. The version that removes each, and what to use instead.`,
      )
      expect(text.length).toBeLessThanOrEqual(160)
    })

    test('counts the deprecations when even the counts of each kind are too long', () => {
      const kinds = [
        'argument',
        'class',
        'component',
        'method',
        'mixin',
        'prop',
        'store-action',
        'store-mutation',
      ]
      const long = {
        ...registry,
        deprecations: Object.fromEntries(
          kinds.map((kind, i) => [
            `example-long-${i}`,
            {
              kind,
              subject: `\`Example${'x'.repeat(100)}${i}\``,
              since: '0.1.0',
              removal: '2.0.0',
              message: null,
              replacement: null,
            },
          ]),
        ),
      }
      const text = description(build({ registry: long }).page)
      expect(text).toBe(
        'Deprecated in druxt-example: 8 deprecations. The version that removes each, and what to use instead.',
      )
    })

    test('differs between packages with the same kinds of deprecation', () => {
      const other = { ...registry, package: 'druxt-other', module: 'other' }
      expect(description(build().page)).not.toBe(
        description(build({ registry: other }).page),
      )
    })

    test('speaks of one deprecation as one', () => {
      const one = {
        ...registry,
        deprecations: {
          'example-mixin': registry.deprecations['example-mixin'],
        },
      }
      expect(description(build({ registry: one }).page)).toBe(
        'Deprecated in druxt-example: ExampleMixin. The version that removes it, and what to use instead.',
      )
    })

    test('stays valid front matter when a subject has an apostrophe', () => {
      const quoted = {
        ...registry,
        deprecations: {
          x: {
            ...registry.deprecations['example-mixin'],
            subject: "The store's `hash`",
          },
        },
      }
      const { page } = build({ registry: quoted })
      expect(page).toMatch(
        /^description: 'Deprecated in druxt-example: The store''s hash\. /m,
      )
    })
  })

  test('titles the core package\'s page "Druxt core deprecations"', () => {
    const { page } = build({
      registry: { ...registry, package: 'druxt', module: 'druxt' },
    })
    expect(page).toContain('title: Druxt core deprecations')
  })
})
