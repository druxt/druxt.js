import { deprecate, deprecationUrl } from '../../src/utils/deprecate'

const registry = {
  package: 'druxt-example',
  module: 'example',
  deprecations: {
    'example-old-method': { message: '`oldMethod()` is deprecated.' },
    'example-other': { message: 'The other thing is deprecated.' },
    'example-silent': { message: null },
  },
}

describe('deprecate', () => {
  let warn
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    deprecate.reset()
  })
  afterEach(() => warn.mockRestore())

  test('prints the package, the message of the record and a link to its entry', () => {
    deprecate(registry, 'example-old-method')
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(
      '[druxt-example] `oldMethod()` is deprecated. See https://druxtjs.org/modules/example/deprecations#example-old-method',
    )
  })

  test('prints a deprecation once, however often it is used', () => {
    deprecate(registry, 'example-old-method')
    deprecate(registry, 'example-old-method')
    deprecate(registry, 'example-other')
    expect(warn).toHaveBeenCalledTimes(2)
  })

  test('still warns for an id the package has no message for, and never throws', () => {
    deprecate(registry, 'example-missing')
    deprecate(registry, 'example-silent')
    expect(warn).toHaveBeenNthCalledWith(
      1,
      '[druxt-example] Deprecated: example-missing. See https://druxtjs.org/modules/example/deprecations#example-missing',
    )
    expect(warn).toHaveBeenNthCalledWith(
      2,
      '[druxt-example] Deprecated: example-silent. See https://druxtjs.org/modules/example/deprecations#example-silent',
    )
  })

  test("deprecationUrl is the address of an entry on the module's deprecations page", () => {
    expect(deprecationUrl(registry, 'example-other')).toBe(
      'https://druxtjs.org/modules/example/deprecations#example-other',
    )
  })
})
