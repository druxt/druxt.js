import { describe, expect, it } from 'vitest'
import { noSchemasMessage } from '../../packages/schema/src/utils/no-schemas'

// A Drupal with the SA-CORE-2026-020 releases no longer lists what JSON:API withheld. A build that is refused its
// displays then gets an empty list and no "Required permissions" error, so the message has to name access itself.
describe('noSchemasMessage()', () => {
  it('names access as a cause, the permission that grants it, and how to see what Drupal withheld', () => {
    const message = noSchemasMessage()
    expect(message).toMatch(/^No Druxt schema files generated\./)
    expect(message).toContain('may be withholding its displays from the build')
    expect(message).toContain('"access druxt resources"')
    expect(message).toContain('/admin/config/services/druxt')
    expect(message).toContain('`jsonapi.debug: true`')
    expect(message).toContain('no content types yet')
  })

  // A pattern that matches no display empties a build too, as a typo in one does.
  it('names the filter as a cause', () => {
    expect(noSchemasMessage()).toContain('the `druxt.schema.filter` option may leave every display out')
  })

  it('ends with what the build\'s credentials suggest, when they suggest something', () => {
    expect(noSchemasMessage('Set build credentials.')).toMatch(/rebuild its cache\. Set build credentials\.$/)
    expect(noSchemasMessage('')).toMatch(/rebuild its cache\.$/)
  })
})
