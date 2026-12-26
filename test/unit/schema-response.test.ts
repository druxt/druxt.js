import { describe, expect, it, vi } from 'vitest'
import { MISSING } from '../../packages/schema/src/runtime/missing'
import { schemaResponse, sitePrefix } from '../../packages/schema/src/runtime/server/utils/response'
import type { Schema } from '../../packages/schema/src/runtime/types'

const ID = 'node--page--default--view'
// A stand-in schema: only its id is read back.
const schema = (id: string) => ({ id }) as unknown as Schema

describe('schemaResponse()', () => {
  it('serves a schema as JSON, never cached', async () => {
    const getSchema = vi.fn(async (id: string) => schema(id))
    const res = await schemaResponse(ID, getSchema)
    expect(res.status).toBe(200)
    expect(res.headers).toEqual({ 'Cache-Control': 'no-store', 'Content-Type': 'application/json' })
    expect(JSON.parse(res.body!)).toEqual({ id: ID })
    expect(getSchema).toHaveBeenCalledWith(ID)
  })

  it('refuses anything but a schema id, without asking Drupal', async () => {
    const getSchema = vi.fn()
    for (const id of ['', 'node--page', '../node--page--default--view', 'node--page--default--view/extra', '%E0%A4%A']) {
      const res = await schemaResponse(id, getSchema)
      expect(res.status).toBe(404)
      expect(res.headers['X-Druxt-Schema']).toBeUndefined()
      expect(res.headers['Cache-Control']).toBe('no-store')
    }
    expect(getSchema).not.toHaveBeenCalled()
  })

  it('marks a display Drupal does not have, and reports a failed generation', async () => {
    const getSchema = vi.fn().mockResolvedValueOnce(MISSING).mockRejectedValueOnce(new Error('down'))
    const missing = await schemaResponse('node--page--teaser--view', getSchema)
    expect(missing.status).toBe(404)
    expect(missing.headers['X-Druxt-Schema']).toBe('missing')
    const failed = await schemaResponse('node--page--teaser--view', getSchema)
    expect(failed.status).toBe(502)
    expect(failed.headers['X-Druxt-Schema']).toBeUndefined()
  })

  // Either answer can change with the next clear, or with Drupal's next answer.
  it('never lets the answer for a missing display, or for a failed generation, be cached', async () => {
    const getSchema = vi.fn().mockResolvedValueOnce(MISSING).mockRejectedValueOnce(new Error('down'))
    expect((await schemaResponse('node--page--teaser--view', getSchema)).headers).toEqual({ 'Cache-Control': 'no-store', 'X-Druxt-Schema': 'missing' })
    expect((await schemaResponse('node--page--teaser--view', getSchema)).headers).toEqual({ 'Cache-Control': 'no-store' })
  })

  it('answers a plain 404 while the build\'s schemas stand, so the browser uses its chunk', async () => {
    const res = await schemaResponse(ID, vi.fn(async () => undefined))
    expect(res.status).toBe(404)
    expect(res.headers).toEqual({ 'Cache-Control': 'no-store' })
  })

  it('answers a language prefix the site has, and refuses any other without asking Drupal', async () => {
    const getSchema = vi.fn(async (id: string) => schema(id))
    const res = await schemaResponse(ID, getSchema, 'GET', { prefix: 'es', prefixes: ['es'] })
    expect(res.status).toBe(200)
    for (const prefix of ['fr', '..', '']) {
      const refused = await schemaResponse(ID, getSchema, 'GET', { prefix, prefixes: ['es'] })
      expect(refused.status, prefix).toBe(404)
      expect(refused.headers['X-Druxt-Schema']).toBeUndefined()
    }
    expect(getSchema).toHaveBeenCalledTimes(1)
  })

  it('answers a language prefix outside ASCII however the URL writes it, and reads the site\'s own spelling', async () => {
    const getSchema = vi.fn(async (id: string) => schema(id))
    for (const prefix of ['français', 'fran%C3%A7ais', 'fran%c3%a7ais']) {
      expect((await schemaResponse(ID, getSchema, 'GET', { prefix, prefixes: ['français'] })).status, prefix).toBe(200)
    }
    expect(sitePrefix('fran%C3%A7ais', ['es', 'français'])).toBe('français')
    expect(sitePrefix('fran%E7ais', ['français'])).toBeUndefined()
  })

  it('allows GET only', async () => {
    const getSchema = vi.fn()
    for (const method of ['POST', 'PUT', 'DELETE']) {
      const res = await schemaResponse(ID, getSchema, method)
      expect(res.status).toBe(405)
      expect(res.headers).toEqual({ 'Allow': 'GET', 'Cache-Control': 'no-store' })
    }
    expect(getSchema).not.toHaveBeenCalled()
  })
})
