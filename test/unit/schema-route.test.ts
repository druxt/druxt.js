import { schemaHandler } from '../../src/server-middleware/schema'

const response = () => ({
  statusCode: 0,
  headers: {},
  body: undefined,
  setHeader(name, value) {
    this.headers[name] = value
  },
  end(body) {
    this.body = body
  },
})
const request = async (handler, url, method = 'GET') => {
  const res = response()
  await handler({ method, url }, res)
  return res
}

describe('schemaHandler', () => {
  test('serves a held schema as JSON', async () => {
    const getSchemaById = jest.fn(async (id) => ({ id }))
    const handler = schemaHandler(getSchemaById)

    const res = await request(handler, '/node--page--default--view')
    expect(res.statusCode).toBe(200)
    expect(res.headers['Content-Type']).toBe('application/json')
    expect(res.headers['Cache-Control']).toBe('no-store')
    expect(JSON.parse(res.body)).toStrictEqual({
      id: 'node--page--default--view',
    })
    expect(getSchemaById).toHaveBeenCalledWith('node--page--default--view')
  })

  test('answers only GET', async () => {
    const res = await request(
      schemaHandler(jest.fn()),
      '/node--page--default--view',
      'POST',
    )
    expect(res.statusCode).toBe(405)
    expect(res.headers.Allow).toBe('GET')
  })

  test('refuses anything but a schema ID, without asking Drupal', async () => {
    const getSchemaById = jest.fn()
    const handler = schemaHandler(getSchemaById)

    for (const url of [
      '/',
      '/node--page',
      `/..${encodeURIComponent('/')}node--page--default--view`,
      '/%E0%A4%A',
      '/node--page--default--view/extra',
    ]) {
      const res = await request(handler, url)
      expect(res.statusCode).toBe(404)
      expect(res.headers['X-Druxt-Schema']).toBe(undefined)
    }
    expect(getSchemaById).not.toHaveBeenCalled()
  })

  test('404 when Drupal has no such display, 502 when generation fails', async () => {
    const getSchemaById = jest
      .fn()
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('down'))
    const handler = schemaHandler(getSchemaById)

    const missing = await request(handler, '/node--page--teaser--view')
    expect(missing.statusCode).toBe(404)
    expect(missing.headers['X-Druxt-Schema']).toBe('missing')
    expect(missing.headers['Cache-Control']).toBe('no-store')
    const failed = await request(handler, '/node--page--teaser--view')
    expect(failed.statusCode).toBe(502)
    expect(failed.headers['X-Druxt-Schema']).toBe(undefined)
    expect(failed.headers['Cache-Control']).toBe('no-store')
  })

  test("serves a language's labels from the labels getter", async () => {
    const getSchemaById = jest.fn()
    const getLabels = jest.fn(async (langcode) => ({ langcode }))
    const handler = schemaHandler(getSchemaById, getLabels)

    const res = await request(handler, '/labels/es')
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toStrictEqual({ langcode: 'es' })

    // The slash can be encoded.
    const encoded = await request(
      handler,
      `/${encodeURIComponent('labels/pt-br')}`,
    )
    expect(encoded.statusCode).toBe(200)
    expect(JSON.parse(encoded.body)).toStrictEqual({ langcode: 'pt-br' })
    expect(getSchemaById).not.toHaveBeenCalled()
  })

  test('labels: 404 for a language Drupal does not have, 502 when the read fails, 404 without a labels getter', async () => {
    const getLabels = jest
      .fn()
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('down'))
    const handler = schemaHandler(jest.fn(), getLabels)

    const missing = await request(handler, '/labels/fr')
    expect(missing.statusCode).toBe(404)
    expect(missing.headers['X-Druxt-Schema']).toBe('missing')
    expect((await request(handler, '/labels/es')).statusCode).toBe(502)

    const getSchemaById = jest.fn()
    const plain = await request(schemaHandler(getSchemaById), '/labels/es')
    expect(plain.statusCode).toBe(404)
    expect(plain.headers['X-Druxt-Schema']).toBe(undefined)
    expect(getSchemaById).not.toHaveBeenCalled()
  })
})
