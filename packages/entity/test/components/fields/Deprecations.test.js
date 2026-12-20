import { deprecate } from 'druxt'

import * as DruxtFieldComponents from '../../../src/components/fields'

const message = (name) =>
  `[druxt-entity] The \`${name}\` component is deprecated. See https://druxtjs.org/modules/entity/deprecations#${name.toLowerCase()}`

// The `mounted` hooks Vue runs for a component, its parent's first.
const hooks = (component) =>
  [
    ...(component.extends ? hooks(component.extends) : []),
    component.mounted,
  ].filter((hook) => hook)

describe('DruxtFieldComponents - Deprecations', () => {
  let warn
  beforeEach(() => {
    deprecate.reset()
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => warn.mockRestore())

  for (const [name, component] of Object.entries(DruxtFieldComponents)) {
    test(`${name} warns that it is deprecated, and not that the component it extends is`, () => {
      const vm = { $options: { name: component.name, _componentTag: name } }
      for (const hook of hooks(component)) hook.call(vm)

      expect(warn.mock.calls).toEqual([[message(name)]])
    })
  }

  test('a component that others extend still warns when it is used itself, after one of them has', () => {
    const { DruxtFieldImage, DruxtFieldFileDefault } = DruxtFieldComponents
    for (const hook of hooks(DruxtFieldImage))
      hook.call({ $options: { name: DruxtFieldImage.name } })
    for (const hook of hooks(DruxtFieldFileDefault))
      hook.call({ $options: { name: DruxtFieldFileDefault.name } })

    expect(warn.mock.calls).toEqual([
      [message('DruxtFieldImage')],
      [message('DruxtFieldFileDefault')],
    ])
  })
})
