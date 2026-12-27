// Starts the druxt-entity example for development: `nuxt dev` on the example, and the Umami mock backend it reads.
// Ctrl-C stops both.
//
//   yarn dev:example
//   yarn dev:example --port 3001 --mock-port 8890
//   DRUXT_BASE_URL=https://drupal.example.com yarn dev:example
//
// With DRUXT_BASE_URL set, the example reads that Drupal and no mock is started. Only then does the example get build
// credentials, such as DRUXT_BUILD_* and NUXT_DRUXT_BUILD_AUTH_*, from the shell or from its .env file.
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

/** The example's directory, from the repository root. */
export const EXAMPLE = 'examples/druxt-entity'

/**
 * The mock backend's package: Umami's content, recorded from a real Drupal.
 *
 * It is the installed one, at the version the repository's package.json pins. The overlay and the extension below are
 * for that version.
 */
export const MOCK = 'decoupled-drupal-mock-umami'

/** The recording of the routing patch the router relies on, which is not released yet. See test/.mock-overlays/README.md. */
export const OVERLAY = 'test/.mock-overlays/language-routing-patches.json.gz'

/** Answers a View asked for with a sparse fieldset from the mock's recording without one. The file says why. */
export const EXTENSION = 'test/.mock-extensions/views-without-fields.mjs'

/** The mock's port when none is given. One above 8888, where the example Drupal backend listens. */
export const MOCK_PORT = 8889

/**
 * The build's credentials, which a shell can hold for another Drupal. The mock and the example that reads it are
 * started without them: the example's build would sign in with them at the mock.
 *
 * Nuxt's server reads each NUXT_ name under the NITRO_ prefix first. It also reads the JSON of a name that ends
 * before the credential's own, such as NUXT_DRUXT_BUILD. Windows reads a name in any case.
 */
export const CREDENTIALS = /^(?:DRUXT_BUILD_|(?:NUXT|NITRO)_DRUXT(?:_BUILD(?:_AUTH(?:_.*)?)?)?$)/i

/**
 * Each credential's own variable, empty. The example's .env file, which `nuxt dev` loads by itself, sets only a name
 * the environment does not have. An empty credential is none to the build and to the server, whatever the JSON of a
 * name such as NUXT_DRUXT_BUILD gives.
 */
const NO_CREDENTIALS = Object.fromEntries(['DRUXT_BUILD_', 'NUXT_DRUXT_BUILD_AUTH_', 'NITRO_DRUXT_BUILD_AUTH_']
  .flatMap((prefix) => ['CLIENT_ID', 'CLIENT_SECRET', 'USERNAME', 'PASSWORD', 'SCOPE'].map((key) => [prefix + key, ''])))

/** The names Nuxt's server reads the base URL from at runtime, in place of the build's. */
const RUNTIME_BASE_URL = /^(?:NUXT|NITRO)_PUBLIC_DRUXT_BASE_URL$/i

export const USAGE = `Usage: yarn dev:example [--port <port>] [--mock-port <port>]

  --port <port>       The port nuxt dev listens on. Nuxt's own default when omitted.
  --mock-port <port>  The port the mock backend listens on. ${MOCK_PORT} when omitted.
  --help              Show this text.

Set DRUXT_BASE_URL to read a real Drupal. No mock is started then, and only then
does the example get build credentials, such as DRUXT_BUILD_* and
NUXT_DRUXT_BUILD_AUTH_*, from the shell or from its .env file.`

/**
 * Reads a port from an argument's value.
 *
 * @param {string} flag - The flag the value belongs to, for the error.
 * @param {string | undefined} value - The value given.
 * @returns {number} The port.
 */
function port(flag, value) {
  if (!/^\d+$/.test(value || '') || Number(value) < 1 || Number(value) > 65535) {
    throw new Error(`${flag} needs a port from 1 to 65535, and got ${value === undefined ? 'nothing' : `"${value}"`}.`)
  }
  return Number(value)
}

/** What a message shows in place of a value whose user and password can't be told from the rest of it. */
const NOT_SHOWN = '<not shown, as a user or password may be in it>'

/**
 * Gets a URL as a message shows it, without the user and password before its host.
 *
 * Those end at an `@`, and a value with none is shown whole. Another is shown from after the last `@` that comes
 * before the first `/`, `?` or `#`, where a host ends. A leading `http://` or `https://` is kept, and its slashes are
 * not counted.
 *
 * An `@` after that `/`, `?` or `#` may be in the path. It may also end a password: one typed with such a character in
 * it, or one after another scheme or a mistyped one, such as `ftp://` or `https:/`. The two can't be told apart. A
 * value with such an `@` is not shown at all, and NOT_SHOWN takes its place.
 *
 * @param {string} url - The URL, or a value given as one.
 * @returns {string} The URL without them, or NOT_SHOWN.
 */
const shown = (url) => {
  const rest = url.replace(/^(https?:\/\/)?[^/?#]*@/i, '$1')
  return rest.includes('@') ? NOT_SHOWN : rest
}

/**
 * Works out what to start, from the arguments and the environment.
 *
 * @param {string[]} argv - The arguments after the script's name.
 * @param {Record<string, string | undefined>} env - The environment.
 * @returns {{ help: boolean, baseUrl: string, mock: { command: string, args: string[] } | undefined, nuxt: { command: string, args: string[], env: Record<string, string> } }}
 * What to run. `mock` is undefined when DRUXT_BASE_URL names a real Drupal.
 */
export function plan(argv, env) {
  let help = false
  let nuxtPort
  let mockPort = MOCK_PORT
  let mockPortGiven = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') help = true
    else if (arg === '--port') nuxtPort = port(arg, argv[++i])
    else if (arg === '--mock-port') {
      mockPort = port(arg, argv[++i])
      mockPortGiven = true
    } else throw new Error(`Unknown argument "${arg}".\n\n${USAGE}`)
  }

  // An empty DRUXT_BASE_URL is no backend, as it is to the example's own nuxt.config.ts.
  const real = (env.DRUXT_BASE_URL || '').trim()
  if (real && !/^https?:\/\//.test(real)) throw new Error(`DRUXT_BASE_URL must start with http:// or https://, and is "${shown(real)}".`)
  if (real && mockPortGiven) throw new Error('--mock-port has no use with DRUXT_BASE_URL set, as no mock is started.')

  const baseUrl = real || `http://127.0.0.1:${mockPort}`
  // Nuxt's runtime reads NUXT_PUBLIC_DRUXT_BASE_URL in place of the build's base URL, and would read another Drupal.
  // It reads the NITRO_ name before that one.
  for (const [name, value] of Object.entries(env)) {
    const runtime = RUNTIME_BASE_URL.test(name) ? (value || '').trim() : ''
    if (runtime && runtime.replace(/\/+$/, '') !== baseUrl.replace(/\/+$/, '')) {
      throw new Error(`${name} is "${shown(runtime)}", and the example reads ${shown(baseUrl)}. Unset it, or set DRUXT_BASE_URL to the same URL.`)
    }
  }
  // `npx --no` runs the installed package and never downloads one. The `--` keeps the package's name and its flags from
  // being read as npx's own.
  const mock = real
    ? undefined
    : { command: 'npx', args: ['--no', '--', MOCK, '--port', String(mockPort), '--overlay', OVERLAY, '--extension', EXTENSION] }
  // The module takes a trailing slash off the build's base URL. A runtime name keeps its own, and the example's
  // server would then sign in at //oauth/token.
  const runtimeUrl = baseUrl.replace(/\/+$/, '')
  const nuxt = {
    command: 'npx',
    args: ['nuxt', 'dev', EXAMPLE, ...(nuxtPort ? ['--port', String(nuxtPort)] : [])],
    // The runtime's own names are set too. The example's .env file then can't set them, and each comes before the
    // JSON of a name such as NUXT_PUBLIC_DRUXT.
    env: { DRUXT_BASE_URL: baseUrl, NUXT_PUBLIC_DRUXT_BASE_URL: runtimeUrl, NITRO_PUBLIC_DRUXT_BASE_URL: runtimeUrl },
  }

  return { help, baseUrl, mock, nuxt }
}

/**
 * Waits until the backend answers its JSON:API index.
 *
 * @param {string} baseUrl - The backend's base URL.
 * @param {() => boolean} stopped - Whether to give up early, such as when the backend's process has exited.
 * @param {number} [timeout] - Milliseconds to wait at most.
 * @param {AbortSignal} [signal] - Ends a request in flight, such as when the run stops.
 * @returns {Promise<boolean>} Whether it answered.
 */
export async function ready(baseUrl, stopped, timeout = 180_000, signal) {
  const until = Date.now() + timeout
  while (Date.now() < until && !stopped()) {
    // A listener can accept the connection and send nothing. The request then ends at the deadline, or with the run.
    const ends = [AbortSignal.timeout(Math.max(1, until - Date.now())), ...(signal ? [signal] : [])]
    try {
      if ((await fetch(`${baseUrl}/jsonapi`, { signal: AbortSignal.any(ends) })).ok) return true
    } catch {
      // Not listening yet.
    }
    await new Promise((done) => setTimeout(done, 500))
  }
  return false
}

/**
 * Starts the mock, when one is planned, then `nuxt dev`. Stops both when either exits, and on Ctrl-C.
 *
 * @param {ReturnType<typeof plan>} planned - What to run.
 * @returns {Promise<number>} The exit code.
 */
export async function run(planned) {
  /** @type {import('node:child_process').ChildProcess[]} */
  const children = []
  /** @type {Promise<number>[]} */
  const exits = []
  let stopping = false
  // Ends a readiness request in flight.
  const halt = new AbortController()

  // A Drupal the developer names gets the shell's credentials, as they may be its own.
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !planned.mock || !CREDENTIALS.test(name)))
  // With the mock, each credential is set empty, which keeps the example's .env file from setting it.
  if (planned.mock) Object.assign(inherited, NO_CREDENTIALS)
  // Each child leads a process group of its own, so a signal reaches the processes npx starts too.
  const start = ({ command, args, env = {} }) => {
    const child = spawn(command, args, { cwd: root, stdio: 'inherit', detached: true, env: { ...inherited, ...env } })
    children.push(child)
    return child
  }
  const stop = (signal = 'SIGTERM') => {
    stopping = true
    halt.abort()
    for (const child of children) {
      if (child.exitCode !== null || child.signalCode !== null || !child.pid) continue
      try {
        process.kill(-child.pid, signal)
      } catch {
        // Already gone.
      }
    }
  }
  // A group can outlive its leader for a moment, as `nuxt dev` runs in a process npx starts. Waits for the whole
  // group to end, and kills what is left of it after ten seconds.
  const ended = async (child) => {
    const until = Date.now() + 10_000
    for (;;) {
      try {
        process.kill(-child.pid, 0)
      } catch {
        return
      }
      if (Date.now() > until) {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {
          // Already gone.
        }
        return
      }
      await new Promise((done) => setTimeout(done, 100))
    }
  }
  // The watch on each group starts with the wait for the exits. A leader that outlives SIGTERM, as npx does while the
  // process it started ignores the signal, exits only when its group is killed.
  const finish = async () => {
    await Promise.all([...exits, ...children.filter((child) => child.pid).map(ended)])
  }
  const exited = (child) => new Promise((done) => {
    child.once('exit', (code, signal) => done(code ?? (signal ? 1 : 0)))
    child.once('error', (error) => {
      console.error(`dev:example: could not start ${child.spawnfile}: ${error.message}`)
      done(1)
    })
  })

  // A signal starts the watch on each group too. A child that ignores SIGTERM never exits, and the wait for the first
  // exit below would not end.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      stop('SIGTERM')
      void finish()
    })
  }

  if (planned.mock) {
    // Readiness is a good answer at the port, which a service already there could give in the mock's place.
    // Ctrl-C ends the check too, and then nothing is started.
    const taken = await fetch(`${planned.baseUrl}/jsonapi`, { signal: AbortSignal.any([AbortSignal.timeout(2_000), halt.signal]) }).then(() => true, () => false)
    if (stopping) {
      await finish()
      return 0
    }
    if (taken) {
      console.error(`dev:example: something already answers at ${planned.baseUrl}. Stop it, or give the mock another port with --mock-port.`)
      return 1
    }
    console.log(`dev:example: starting the mock backend at ${planned.baseUrl}`)
    const mock = start(planned.mock)
    const mockExit = exited(mock)
    exits.push(mockExit)
    let gone = false
    void mockExit.then(() => {
      gone = true
      halt.abort()
    })
    if (!(await ready(planned.baseUrl, () => gone || stopping, undefined, halt.signal))) {
      // Asked to stop while the mock was starting, which is no failure.
      const asked = stopping
      if (!asked) console.error(`dev:example: the mock backend did not answer at ${planned.baseUrl}/jsonapi.`)
      stop()
      await finish()
      return asked ? 0 : 1
    }
  } else {
    console.log(`dev:example: reading Drupal at ${shown(planned.baseUrl)}`)
  }

  exits.push(exited(start(planned.nuxt)))

  // Whichever exits first ends the run: the other is stopped, and its exit awaited.
  const code = await Promise.race(exits)
  const asked = stopping
  stop()
  await finish()
  return asked ? 0 : code
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let planned
  try {
    planned = plan(process.argv.slice(2), process.env)
  } catch (error) {
    console.error(`dev:example: ${error.message}`)
    process.exit(2)
  }
  if (planned.help) {
    console.log(USAGE)
    process.exit(0)
  }
  process.exit(await run(planned))
}
