import { describe, expect, it } from 'vitest'
import { BASE_URL } from './backend'

describe('the standalone backend', () => {
  it('the backend answers /jsonapi with its index, as JSON:API', async () => {
    const response = await fetch(`${BASE_URL}/jsonapi`)
    // An error document has the same media type, so the status and the document are read too.
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/vnd.api+json')
    const document = await response.json() as { links?: Record<string, unknown>, errors?: unknown }
    expect(document.errors).toBeUndefined()
    expect(Object.keys(document.links || {})).toContain('self')
  })
})
