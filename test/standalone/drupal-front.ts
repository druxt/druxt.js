import { createServer, request as httpRequest } from 'node:http'
import type { IncomingHttpHeaders } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { isIP } from 'node:net'
import type { AddressInfo } from 'node:net'

const BASE_URL = process.env.DRUXT_BASE_URL || 'http://127.0.0.1:8888'

/** A request the front received: its method, path, headers and body. */
export interface FrontRequest { method: string, url: string, headers: IncomingHttpHeaders, body: string }

/** What the front answers itself, in place of Drupal. */
export type FrontAnswer = { status: number, body?: unknown, headers?: Record<string, string> } | undefined

/**
 * The example backend on an address of its own, for a test that must see what reaches Drupal.
 *
 * Each request goes on to the backend as it came, its `Host` header included, and Drupal's answer comes back as Drupal
 * sent it, headers and all. So Drupal sees the front's host as its own: its links, its redirects and the name of its
 * session cookie are the front's. Every request is recorded. `answer` takes a request first, as for a redirect the
 * test makes Drupal answer with.
 *
 * @param answer - Answers a request in place of Drupal, or leaves it to Drupal with `undefined`.
 */
export const drupalFront = async (answer: (request: FrontRequest) => Promise<FrontAnswer> | FrontAnswer = () => undefined) => {
  const received: FrontRequest[] = []
  const backend = new URL(BASE_URL)
  const send = backend.protocol === 'https:' ? httpsRequest : httpRequest
  // The forwarded `Host` is the front's, and Node would take the name it asks TLS for from it. An address has none.
  const servername = isIP(backend.hostname) ? '' : backend.hostname
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk as Buffer)
    const body = Buffer.concat(chunks)
    const entry = { method: request.method!, url: request.url!, headers: request.headers, body: body.toString('utf8') }
    received.push(entry)
    const own = await answer(entry)
    if (own) {
      response.writeHead(own.status, { 'content-type': 'application/json', ...own.headers })
      response.end(JSON.stringify(own.body ?? {}))
      return
    }
    const forward = send({ host: backend.hostname, servername, port: backend.port, method: request.method, path: `${backend.pathname.replace(/\/$/, '')}${request.url}`, headers: request.headers }, (answered) => {
      response.writeHead(answered.statusCode!, answered.rawHeaders)
      answered.pipe(response)
    })
    forward.on('error', () => {
      response.writeHead(502)
      response.end()
    })
    forward.end(body)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, received, close: () => new Promise<void>((done) => server.close(() => done())) }
}
