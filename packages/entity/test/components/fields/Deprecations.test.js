import { deprecate } from 'druxt'

import * as DruxtFieldComponents from '../../../src/components/fields'

global.console = {
  warn: jest.fn()
}

beforeEach(() => deprecate.reset())

describe('DruxtFieldComponents - Deprecations', () => {
  for (const component of Object.keys(DruxtFieldComponents)) {
    test(component, async () => {
      DruxtFieldComponents[component].mounted.call({
        $options: {
          _componentTag: component,
        },
      })
      expect(console.warn).toBeCalledWith(`[druxt-entity] The \`${component}\` component is deprecated. See https://druxtjs.org/modules/entity/deprecations#${component.toLowerCase()}`)
    })
  }
})
