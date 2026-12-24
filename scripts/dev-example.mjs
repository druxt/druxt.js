// Starts the druxt-entity example for development: `nuxt dev` on the example, and the Umami mock backend it reads.
// Ctrl-C stops both.
//
//   yarn dev:example
//   yarn dev:example --port 3001 --mock-port 8890
//   DRUXT_BASE_URL=https://drupal.example.com yarn dev:example
//
// With DRUXT_BASE_URL set, the example reads that Drupal and no mock is started.
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

/** The example's directory, from the repository root. */
export const EXAMPLE = 'examples/druxt-entity'

/** The mock backend's package: Umami's content, recorded from a real Drupal. */
export const MOCK = 'decoupled-drupal-mock-umami@alpha'

/** The recording of the routing patch the router relies on, which is not released yet. See test/.mock-overlays/README.md. */
export const OVERLAY = 'test/.mock-overlays/language-routing-patches.json.gz'

/** Answers a View asked for with a sparse fieldset from the mock's recording without one. The file says why. */
export const EXTENSION = 'test/.mock-extensions/views-without-fields.mjs'

/** The mock's port when none is given. One above 8888, where the example Drupal backend listens. */
export const MOCK_PORT = 8889

export const USAGE = `Usage: yarn dev:example [--port <port>] [--mock-port <port>]

  --port <port>       The port nuxt dev listens on. Nuxt's own default when omitted.
  --mock-port <port>  The port the mock backend listens on. ${MOCK_PORT} when omitted.
  --help              Show this text.

Set DRUXT_BASE_URL to read a real Drupal. No mock is started then.`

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
  if (real && !/^https?:\/\//.test(real)) throw new Error(`DRUXT_BASE_URL must start with http:// or https://, and is "${real}".`)
  if (real && mockPortGiven) throw new Error('--mock-port has no use with DRUXT_BASE_URL set, as no mock is started.')

  const baseUrl = real || `http://127.0.0.1:${mockPort}`
  const mock = real
    ? undefined
    : { command: 'npx', args: ['--yes', MOCK, '--port', String(mockPort), '--overlay', OVERLAY, '--extension', EXTENSION] }
  const nuxt = {
    command: 'npx',
    args: ['nuxt', 'dev', EXAMPLE, ...(nuxtPort ? ['--port', String(nuxtPort)] : [])],
    env: { DRUXT_BASE_URL: baseUrl },
  }

  return { help, baseUrl, mock, nuxt }
}

/**
 * Waits until the backend answers its JSON:API index.
 *
 * @param {string} baseUrl - The backend's base URL.
 * @param {() => boolean} stopped - Whether to give up early, such as when the backend's process has exited.
 * @param {number} [timeout] - Milliseconds to wait at most. The mock's first run downloads its package.
 * @returns {Promise<boolean>} Whether it answered.
 */
async function ready(baseUrl, stopped, timeout = 180_000) {
  const until = Date.now() + timeout
  while (Date.now() < until && !stopped()) {
    try {
      if ((await fetch(`${baseUrl}/jsonapi`)).ok) return true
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
async function run(planned) {
  /** @type {import('node:child_process').ChildProcess[]} */
  const children = []
  /** @type {Promise<number>[]} */
  const exits = []
  let stopping = false

  // Each child leads a process group of its own, so a signal reaches the processes npx starts too.
  const start = ({ command, args, env = {} }) => {
    const child = spawn(command, args, { cwd: root, stdio: 'inherit', detached: true, env: { ...process.env, ...env } })
    children.push(child)
    return child
  }
  const stop = (signal = 'SIGTERM') => {
    stopping = true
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
  const finish = async () => {
    await Promise.all(exits)
    await Promise.all(children.filter((child) => child.pid).map(ended))
  }
  const exited = (child) => new Promise((done) => {
    child.once('exit', (code, signal) => done(code ?? (signal ? 1 : 0)))
    child.once('error', (error) => {
      console.error(`dev:example: could not start ${child.spawnfile}: ${error.message}`)
      done(1)
    })
  })

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop('SIGTERM'))

  if (planned.mock) {
    console.log(`dev:example: starting the mock backend at ${planned.baseUrl}`)
    const mock = start(planned.mock)
    const mockExit = exited(mock)
    exits.push(mockExit)
    let gone = false
    void mockExit.then(() => { gone = true })
    if (!(await ready(planned.baseUrl, () => gone || stopping))) {
      // Asked to stop while the mock was starting, which is no failure.
      const asked = stopping
      if (!asked) console.error(`dev:example: the mock backend did not answer at ${planned.baseUrl}/jsonapi.`)
      stop()
      await finish()
      return asked ? 0 : 1
    }
  } else {
    console.log(`dev:example: reading Drupal at ${planned.baseUrl}`)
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
