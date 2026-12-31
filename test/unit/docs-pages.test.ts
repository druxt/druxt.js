import { describe, expect, it } from 'vitest'
import { packageSection } from '../../scripts/docs/pages.mjs'

describe('a package in the package list', () => {
  it('has its version, its description and its links', () => {
    const section = packageSection({ dir: 'none', name: '@druxt/none', version: '2.0.0', description: 'Reads a | b.' })
    expect(section).toBe('## druxt-none\n\nVersion: 2.0.0\n\nReads a \\| b.\n\n[@druxt/none](/modules/none) | [API reference](/api/packages/none/)\n')
  })

  it('keeps a backslash in its description', () => {
    const section = packageSection({ dir: 'none', name: '@druxt/none', version: '2.0.0', description: String.raw`Reads C:\new and \|.` })
    expect(section).toContain(String.raw`Reads C:\\new and \\\|.`)
  })
})
