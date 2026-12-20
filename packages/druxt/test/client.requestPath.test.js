/**
 * @jest-environment node
 */

import net from 'net'

import { DruxtClient } from '../src/client'

// The real Axios, to send each request over HTTP.
jest.mock('axios', () => jest.requireActual('axios'))

// A server that keeps the first line of each request as its bytes, and answers with an empty JSON:API document.
const listen = () =>
  new Promise((resolve) => {
    const lines = []
    const server = net.createServer((socket) => {
      socket.once('data', (data) => {
        lines.push(data.slice(0, data.indexOf('\r\n')).toString('latin1'))
        const body = '{"data":{},"links":{}}'
        socket.end(
          `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`,
        )
      })
    })
    server.listen(0, '127.0.0.1', () =>
      resolve({
        lines,
        server,
        baseUrl: `http://127.0.0.1:${server.address().port}`,
      }),
    )
  })

describe('a request from a server', () => {
  let site
  beforeEach(async () => {
    site = await listen()
  })
  afterEach(() => new Promise((resolve) => site.server.close(resolve)))

  test('a language prefix outside ASCII is percent-encoded, as a browser sends it', async () => {
    const druxt = new DruxtClient(site.baseUrl, {
      prefixes: { en: '', fr: 'français' },
    })

    await druxt.getResource('node--page', 'abc', undefined, 'fr')
    // Node writes a character it is given as one byte, which is no URL, and a server refuses it or reads another path.
    expect(site.lines).toStrictEqual([
      'GET /fran%C3%A7ais/jsonapi HTTP/1.1',
      'GET /fran%C3%A7ais/jsonapi/node/page/abc HTTP/1.1',
    ])
  })

  test('a path already percent-encoded, and its query, are sent as written', async () => {
    const druxt = new DruxtClient(site.baseUrl)

    await druxt.get(
      '/fran%C3%A7ais/router/translate-path?path=/fran%c3%a7ais/caf%C3%A9&filter[title]=100%25',
    )
    await druxt.get('/router/translate-path?path=/français/café')
    expect(site.lines).toStrictEqual([
      'GET /fran%C3%A7ais/router/translate-path?path=/fran%c3%a7ais/caf%C3%A9&filter[title]=100%25 HTTP/1.1',
      'GET /router/translate-path?path=/fran%C3%A7ais/caf%C3%A9 HTTP/1.1',
    ])
  })

  test("a client on an Axios instance of the site's own encodes its requests too, once", async () => {
    const axios = require('axios').create({ baseURL: site.baseUrl })
    const druxt = new DruxtClient(site.baseUrl, { axios })
    new DruxtClient(site.baseUrl, { axios })

    await druxt.get('/français/jsonapi')
    expect(site.lines).toStrictEqual(['GET /fran%C3%A7ais/jsonapi HTTP/1.1'])
    expect(axios.interceptors.request.handlers.filter((o) => o)).toHaveLength(1)

    // Text that can't be encoded is left for Axios to send or refuse.
    const [{ fulfilled }] = axios.interceptors.request.handlers.filter((o) => o)
    expect(fulfilled({ url: '/a\ud800b' })).toStrictEqual({ url: '/a\ud800b' })
    // The host of an absolute URL is left for Axios, which writes it as a domain name.
    expect(fulfilled({ url: 'http://café.example/café?q=é#é' })).toStrictEqual({
      url: 'http://café.example/caf%C3%A9?q=%C3%A9#%C3%A9',
    })
    expect(fulfilled({ url: '//café.example/café' })).toStrictEqual({
      url: '//café.example/caf%C3%A9',
    })
    expect(fulfilled({})).toStrictEqual({})
  })
})
