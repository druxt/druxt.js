/**
 * A Drupal for the server cache suites: the Decoupled Drupal mock behind a
 * real HTTP server. The real Axios sends real requests and nothing of
 * Druxt's is mocked.
 *
 * Call `drupalServer()` at the top of a suite. It starts the server before
 * the tests and resets the mock before each one.
 */
const http = require('http')

const { loadPreset } = require('decoupled-drupal-mock/jest')

// test/__mocks__/axios.js replaces Axios in every test. This is the real one.
const axios = jest.requireActual('axios')

const cacheable = { 'Cache-Control': 'public, max-age=300' }

const drupalServer = () => {
  // `answers` is what a test changes: the headers added to each response, a
  // delay before it is sent, and `fail`, a status for each path that has its
  // key in it.
  const server = { baseUrl: '', drupal: null, answers: {}, axios }
  let listener

  beforeAll(async () => {
    // The mock's own HTTP server is an ES module, which jest cannot load, so
    // this one hands each request to the mock and sends back its answer.
    listener = http.createServer((req, res) => {
      const {
        status,
        headers: sent,
        body,
      } = server.drupal.handle(
        req.method,
        `${server.baseUrl}${req.url}`,
        req.headers,
      )
      // The mock sends the cache headers its recorded site does. A test decides
      // them here, so with none of its own the answer says nothing about caching.
      const headers = { ...sent }
      delete headers['cache-control']
      delete headers.expires
      setTimeout(() => {
        res.writeHead(status, { ...headers, ...server.answers.headers })
        res.end(typeof body === 'string' ? body : JSON.stringify(body))
      }, server.answers.delay)
    })
    await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve))
    server.baseUrl = `http://127.0.0.1:${listener.address().port}`
    // An engine of this suite's own, to write links that point at this server.
    server.drupal = loadPreset('umami', { baseUrl: server.baseUrl })
  })
  afterAll(() => new Promise((resolve) => listener.close(resolve)))

  beforeEach(() => {
    server.answers = { headers: cacheable, delay: 0, fail: {} }
    // reset() drops the request log and the extension, so both start again.
    server.drupal.reset()
    server.drupal.use({
      name: 'failures',
      answer: (request, next) => {
        const answer = next()
        const failed = Object.keys(server.answers.fail).find((path) =>
          request.path.includes(path),
        )
        if (failed)
          return {
            status: server.answers.fail[failed],
            headers: answer.headers,
            body: { errors: [] },
          }
        return answer
      },
    })
  })

  // What Drupal was asked for, as the mock logged it.
  server.requests = () => server.drupal.requests()
  // One Axios instance, as @nuxtjs/axios makes for each request a visitor
  // sends. `headers` are its defaults, where the visitor's own headers go.
  server.instance = (headers = {}, library = axios) =>
    library.create({ baseURL: server.baseUrl, headers: { common: headers } })
  return server
}

module.exports = { cacheable, drupalServer }
