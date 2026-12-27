import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadNuxtConfig } from 'nuxt/kit'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildAuth } from '../../packages/core/src/module'
import { serverAuthConfig, serverAuthOptions, signedInClient } from '../../packages/core/src/runtime/server/signIn'
import { splitDruxtConfig } from '../../packages/core/src/utils/config'
import { EXAMPLE, EXTENSION, MOCK, MOCK_PORT, OVERLAY, plan, ready, run } from '../../scripts/dev-example.mjs'

/** A child the script starts, in place of npx: the leader of a process group, which a test can make ignore SIGTERM. */
class FakeChild extends EventEmitter {
  exitCode: number | null = null
  signalCode: string | null = null
  alive = true
  ignoresTerm = false
  constructor(readonly pid: number, readonly spawnfile: string, readonly args: string[], readonly env: Record<string, string | undefined>) {
    super()
  }

  end(code: number | null, signal: string | null = null) {
    if (!this.alive) return
    this.alive = false
    this.exitCode = code
    this.signalCode = signal
    setImmediate(() => this.emit('exit', code, signal))
  }
}

const fake = vi.hoisted(() => ({ children: [] as FakeChild[] }))
vi.mock('node:child_process', () => ({
  spawn: (command: string, args: string[], options: { env: Record<string, string | undefined> }) => {
    const child = new FakeChild(1000 + fake.children.length, command, args, options.env)
    fake.children.push(child)
    return child
  },
}))

const root = fileURLToPath(new URL('../..', import.meta.url))

/** A base URL as the example gets it: for its build, and under both names its server reads at runtime. */
const base = (url: string) => ({ DRUXT_BASE_URL: url, NUXT_PUBLIC_DRUXT_BASE_URL: url, NITRO_PUBLIC_DRUXT_BASE_URL: url })

describe('yarn dev:example', () => {
  it('starts the mock with the routing overlay, and points the example at it', () => {
    const planned = plan([], {})
    expect(planned.help).toBe(false)
    expect(planned.baseUrl).toBe(`http://127.0.0.1:${MOCK_PORT}`)
    expect(planned.mock).toEqual({ command: 'npx', args: ['--no', '--', MOCK, '--port', String(MOCK_PORT), '--overlay', OVERLAY, '--extension', EXTENSION] })
    expect(planned.nuxt).toEqual({ command: 'npx', args: ['nuxt', 'dev', EXAMPLE], env: base(`http://127.0.0.1:${MOCK_PORT}`) })
  })

  it('names an example, an overlay and a root script that exist', () => {
    expect(existsSync(join(root, EXAMPLE, 'nuxt.config.ts'))).toBe(true)
    expect(existsSync(join(root, OVERLAY))).toBe(true)
    expect(existsSync(join(root, EXTENSION))).toBe(true)
    const scripts = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts
    expect(scripts['dev:example']).toBe('node scripts/dev-example.mjs')
    // The mock is the installed one, at the version the repository pins, so it goes with the overlay and the extension.
    const { devDependencies } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { devDependencies: Record<string, string> }
    expect(devDependencies[MOCK]).toMatch(/^\d+\.\d+\.\d+/)
    // The example reads the backend the script hands it.
    expect(readFileSync(join(root, EXAMPLE, 'nuxt.config.ts'), 'utf8')).toContain('process.env.DRUXT_BASE_URL')
  })

  it('takes the mock\'s port and nuxt\'s port from the arguments', () => {
    const planned = plan(['--mock-port', '8890', '--port', '3001'], {})
    expect(planned.baseUrl).toBe('http://127.0.0.1:8890')
    expect(planned.mock?.args).toEqual(['--no', '--', MOCK, '--port', '8890', '--overlay', OVERLAY, '--extension', EXTENSION])
    expect(planned.nuxt.args).toEqual(['nuxt', 'dev', EXAMPLE, '--port', '3001'])
    expect(planned.nuxt.env).toEqual(base('http://127.0.0.1:8890'))
  })

  it('reads a real Drupal from DRUXT_BASE_URL, and starts no mock', () => {
    const planned = plan(['--port', '3001'], { DRUXT_BASE_URL: ' https://drupal.example.com ' })
    expect(planned.mock).toBeUndefined()
    expect(planned.baseUrl).toBe('https://drupal.example.com')
    expect(planned.nuxt.env).toEqual(base('https://drupal.example.com'))
    expect(planned.nuxt.args).toEqual(['nuxt', 'dev', EXAMPLE, '--port', '3001'])
  })

  it('gives the example\'s server the base URL without its trailing slashes, and the server then signs in at /oauth/token', async () => {
    const requested: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (request: string | URL | Request) => {
      requested.push(request instanceof Request ? request.url : String(request))
      return new Response(JSON.stringify({ access_token: 'token', token_type: 'Bearer', expires_in: 300 }), { headers: { 'content-type': 'application/json' } })
    }))
    try {
      for (const [typed, runtime] of [
        ['https://drupal.example.com/', 'https://drupal.example.com'],
        ['https://drupal.example.com///', 'https://drupal.example.com'],
        ['https://drupal.example.com/web/', 'https://drupal.example.com/web'],
      ] as const) {
        const { env } = plan([], { DRUXT_BASE_URL: typed }).nuxt
        // The server signs in at the URL its runtime name gives. The credentials are made up.
        requested.length = 0
        await signedInClient(new Map(), env.NITRO_PUBLIC_DRUXT_BASE_URL!, {}, { clientId: 'example-client', clientSecret: 'made-up-secret' })
        // The build's own name stays as typed: the module takes a slash off it. A runtime name would keep its own.
        expect({ env, requested }, typed).toEqual({
          env: { DRUXT_BASE_URL: typed, NUXT_PUBLIC_DRUXT_BASE_URL: runtime, NITRO_PUBLIC_DRUXT_BASE_URL: runtime },
          requested: [`${runtime}/oauth/token`],
        })
      }
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('treats an empty DRUXT_BASE_URL as none, and starts the mock', () => {
    for (const value of ['', '   ', undefined]) expect(plan([], { DRUXT_BASE_URL: value }).mock, String(value)).toBeDefined()
  })

  it('refuses a base URL with no scheme, a mock port beside a real Drupal, a bad port and an unknown argument', () => {
    expect(() => plan([], { DRUXT_BASE_URL: 'drupal.example.com' })).toThrow('DRUXT_BASE_URL must start with http:// or https://')
    expect(() => plan(['--mock-port', '8890'], { DRUXT_BASE_URL: 'https://drupal.example.com' })).toThrow('--mock-port has no use with DRUXT_BASE_URL set')
    for (const value of ['0', '65536', 'abc', '80a', '-1']) expect(() => plan(['--port', value], {}), value).toThrow('--port needs a port from 1 to 65535')
    expect(() => plan(['--mock-port'], {})).toThrow('--mock-port needs a port from 1 to 65535, and got nothing')
    expect(() => plan(['--watch'], {})).toThrow('Unknown argument "--watch"')
  })

  it('refuses a runtime base URL that differs from the Drupal it reads, which Nuxt would read in its place', () => {
    expect(() => plan([], { NUXT_PUBLIC_DRUXT_BASE_URL: 'https://other.example.com' })).toThrow(`NUXT_PUBLIC_DRUXT_BASE_URL is "https://other.example.com", and the example reads http://127.0.0.1:${MOCK_PORT}. Unset it, or set DRUXT_BASE_URL to the same URL.`)
    expect(() => plan([], { DRUXT_BASE_URL: 'https://drupal.example.com', NUXT_PUBLIC_DRUXT_BASE_URL: 'https://other.example.com' })).toThrow('NUXT_PUBLIC_DRUXT_BASE_URL is "https://other.example.com"')
    // The same URL, or none, is no conflict.
    expect(plan([], { DRUXT_BASE_URL: 'https://drupal.example.com', NUXT_PUBLIC_DRUXT_BASE_URL: 'https://drupal.example.com/' }).baseUrl).toBe('https://drupal.example.com')
    expect(plan([], { NUXT_PUBLIC_DRUXT_BASE_URL: ' ' }).mock).toBeDefined()
  })

  it('refuses a runtime base URL under the NITRO_ name, which Nuxt\'s server reads first, and under a name in another case', () => {
    expect(() => plan([], { NITRO_PUBLIC_DRUXT_BASE_URL: 'https://other.example.com' })).toThrow(`NITRO_PUBLIC_DRUXT_BASE_URL is "https://other.example.com", and the example reads http://127.0.0.1:${MOCK_PORT}.`)
    expect(() => plan([], { DRUXT_BASE_URL: 'https://drupal.example.com', Nuxt_Public_Druxt_Base_Url: 'https://other.example.com' })).toThrow('Nuxt_Public_Druxt_Base_Url is "https://other.example.com"')
    expect(plan([], { DRUXT_BASE_URL: 'https://drupal.example.com', NITRO_PUBLIC_DRUXT_BASE_URL: 'https://drupal.example.com/' }).baseUrl).toBe('https://drupal.example.com')
  })

  /** The message a plan is refused with. */
  const message = (env: Record<string, string>) => {
    try {
      plan([], env)
    } catch (error) {
      return (error as Error).message
    }
  }

  it('shows a URL from the environment without the user and password in it', () => {
    // Made up, as a URL with a login in it has them. The password has an @ of its own.
    const login = 'builder:made-up@password'
    expect(message({ DRUXT_BASE_URL: `${login}@drupal.example.com/web` })).toBe('DRUXT_BASE_URL must start with http:// or https://, and is "drupal.example.com/web".')
    // With no @ in it, a value has neither, and is shown whole.
    expect(message({ DRUXT_BASE_URL: 'ftp://drupal.example.com/web' })).toBe('DRUXT_BASE_URL must start with http:// or https://, and is "ftp://drupal.example.com/web".')
    expect(message({ DRUXT_BASE_URL: `https://${login}@drupal.example.com`, NUXT_PUBLIC_DRUXT_BASE_URL: `https://${login}@other.example.com/web` }))
      .toBe('NUXT_PUBLIC_DRUXT_BASE_URL is "https://other.example.com/web", and the example reads https://drupal.example.com. Unset it, or set DRUXT_BASE_URL to the same URL.')
    // The example still gets the URL as it was set.
    expect(plan([], { DRUXT_BASE_URL: `https://${login}@drupal.example.com` }).nuxt.env).toEqual(base(`https://${login}@drupal.example.com`))
  })

  it('shows a phrase in place of a value with an @ that may end a password: past another scheme, a slash, a ? or a #', () => {
    const phrase = '<not shown, as a user or password may be in it>'
    // Made up. None starts with http:// or https://, and each has a slash before the login, where a host would end.
    const refused = [
      'https:/builder:made-up-pass@drupal.example.com',
      'https//builder:made-up-pass@drupal.example.com',
      '//builder:made-up-pass@drupal.example.com',
      // Another scheme, which could be a user before a password that starts with slashes.
      'ftp://builder:made-up-pass@drupal.example.com',
    ]
    const unclear = [
      // A password with a character that ends a host, typed as it is.
      'https://builder:made/up@drupal.example.com',
      'https://builder:made?up@drupal.example.com',
      'https://builder:made#up@drupal.example.com',
      // An @ in the path, which reads as a password with a slash does.
      'https://drupal.example.com/made@up',
      'https://builder:made-up-pass@drupal.example.com/made@up',
    ]
    for (const value of refused) {
      expect(message({ DRUXT_BASE_URL: value }), value).toBe(`DRUXT_BASE_URL must start with http:// or https://, and is "${phrase}".`)
    }
    for (const value of unclear) {
      expect(message({ DRUXT_BASE_URL: value, NUXT_PUBLIC_DRUXT_BASE_URL: 'https://other.example.com' }), value)
        .toBe(`NUXT_PUBLIC_DRUXT_BASE_URL is "https://other.example.com", and the example reads ${phrase}. Unset it, or set DRUXT_BASE_URL to the same URL.`)
    }
    // The runtime base URL is shown whatever it starts with.
    for (const value of [...refused, ...unclear, 'builder:made/up@drupal.example.com']) {
      expect(message({ NUXT_PUBLIC_DRUXT_BASE_URL: value }), value)
        .toBe(`NUXT_PUBLIC_DRUXT_BASE_URL is "${phrase}", and the example reads http://127.0.0.1:${MOCK_PORT}. Unset it, or set DRUXT_BASE_URL to the same URL.`)
    }
  })

  it('asks for the usage with --help or -h, and starts nothing by itself', () => {
    expect(plan(['--help'], {}).help).toBe(true)
    expect(plan(['-h'], {}).help).toBe(true)
  })
})

describe('yarn dev:example, running', () => {
  const signals: Array<[number, string | number | undefined]> = []
  let listeners: Map<NodeJS.Signals, NodeJS.SignalsListener[]>

  beforeEach(() => {
    fake.children.length = 0
    signals.length = 0
    listeners = new Map((['SIGINT', 'SIGTERM', 'SIGHUP'] as const).map((name) => [name, process.listeners(name)]))
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // A signal to a fake child's group. Signal 0 asks whether the group is alive.
    vi.spyOn(process, 'kill').mockImplementation((pid, signal) => {
      signals.push([pid, signal])
      const child = fake.children.find((each) => each.pid === -pid)
      if (!child?.alive) throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' })
      if (signal === 'SIGKILL' || (signal === 'SIGTERM' && !child.ignoresTerm)) child.end(null, String(signal))
      return true
    })
    // The mock answers once it has started, and nothing answers before.
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (!fake.children[0]?.alive) throw new TypeError('fetch failed')
      return new Response('{}')
    }))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    // The script's own signal handlers, which a real run leaves to the process's exit.
    for (const [name, before] of listeners) {
      for (const listener of process.listeners(name)) if (!before.includes(listener)) process.off(name, listener)
    }
  })

  /** Lets the fake children start, and the script reach its wait. */
  const settle = async (ms = 0) => {
    for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(ms / 20)
  }

  it('kills a child that ignores SIGTERM after ten seconds, while it waits for that child to exit', async () => {
    vi.useFakeTimers()
    let code: number | undefined
    void run(plan([], {})).then((value) => { code = value })
    await settle()
    const [mock, nuxt] = fake.children
    expect(nuxt?.spawnfile).toBe('npx')
    // npx stays while the process it started ignores SIGTERM.
    nuxt!.ignoresTerm = true
    mock!.end(1)
    await settle(9_000)
    expect(code).toBeUndefined()
    expect(signals).toContainEqual([-nuxt!.pid, 'SIGTERM'])
    await settle(2_000)
    expect(signals).toContainEqual([-nuxt!.pid, 'SIGKILL'])
    expect(code).toBe(1)
  })

  // Asked to stop, with no child that exits by itself: none has exited when the ten seconds start.
  it.each([
    ['the example with no mock', { DRUXT_BASE_URL: 'https://drupal.example.com' }, 1],
    ['the mock and the example', {}, 2],
  ])('kills what ignores SIGTERM ten seconds after Ctrl-C: %s', async (_case, env, count) => {
    vi.useFakeTimers()
    let code: number | undefined
    void run(plan([], env)).then((value) => { code = value })
    await settle()
    expect(fake.children).toHaveLength(count)
    const leaders = fake.children.map((child) => child.pid)
    for (const child of fake.children) child.ignoresTerm = true
    process.listeners('SIGINT').at(-1)!('SIGINT')
    await settle(9_000)
    expect(code).toBeUndefined()
    expect(signals.filter(([, signal]) => signal === 'SIGTERM').map(([pid]) => -pid)).toEqual(leaders)
    expect(signals.filter(([, signal]) => signal === 'SIGKILL')).toEqual([])
    await settle(2_000)
    expect(signals.filter(([, signal]) => signal === 'SIGKILL').map(([pid]) => -pid).sort()).toEqual(leaders)
    expect(code).toBe(0)
  })
  /** A mock that accepts the connection and never sends its headers. The request ends only when it is aborted. */
  const stalled = () => vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_done, fail) => {
    if (!fake.children[0]?.alive) fail(new TypeError('fetch failed'))
    init?.signal?.addEventListener('abort', () => fail(init.signal!.reason))
  }))
  /** Settles with the promise's value, or with 'pending' when it is still pending after a second. */
  const within = <T>(promise: Promise<T>) => Promise.race([promise, new Promise<'pending'>((done) => setTimeout(() => done('pending'), 1_000))])

  /** A request that stays pending until its signal aborts, whatever children run. */
  const pending = () => vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_done, fail) => {
    init?.signal?.addEventListener('abort', () => fail(init.signal!.reason))
  }))

  it('gives up on a readiness request that stalls past the deadline', async () => {
    vi.stubGlobal('fetch', pending())
    expect(await within(ready('http://127.0.0.1:8889', () => false, 50))).toBe(false)
  })

  // Ctrl-C while the script asks whether the mock's port is free.
  it('starts no mock when Ctrl-C arrives during the check of the port', async () => {
    vi.stubGlobal('fetch', pending())
    const interrupted = run(plan([], {}))
    await new Promise((done) => setTimeout(done, 20))
    process.listeners('SIGINT').at(-1)!('SIGINT')
    expect(await within(interrupted)).toBe(0)
    expect(fake.children).toEqual([])
  })

  it('ends a stalled readiness request when the mock exits, or on Ctrl-C', async () => {
    vi.stubGlobal('fetch', stalled())
    const exiting = run(plan([], {}))
    await new Promise((done) => setTimeout(done, 20))
    fake.children[0]!.end(1)
    expect(await within(exiting)).toBe(1)

    fake.children.length = 0
    const interrupted = run(plan([], {}))
    await new Promise((done) => setTimeout(done, 20))
    process.listeners('SIGINT').at(-1)!('SIGINT')
    expect(await within(interrupted)).toBe(0)
    // Asked to stop, it asks no more: one request to see the port is free, and one to the mock, for each run.
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(4)
  })
  it('keeps the shell\'s build credentials from the mock and from the example that reads it', async () => {
    vi.useFakeTimers()
    // Made up, as a shell set for another site has them.
    const credentials = {
      DRUXT_BUILD_CLIENT_ID: 'other-site-client',
      DRUXT_BUILD_CLIENT_SECRET: 'made-up-secret',
      DRUXT_BUILD_USERNAME: 'other-site-builder',
      DRUXT_BUILD_PASSWORD: 'made-up-password',
      DRUXT_BUILD_SCOPE: 'other-site-scope',
      NUXT_DRUXT_BUILD_AUTH_CLIENT_ID: 'other-site-client',
      NUXT_DRUXT_BUILD_AUTH_CLIENT_SECRET: 'made-up-secret',
      // The prefix Nuxt's server reads before NUXT_.
      NITRO_DRUXT_BUILD_AUTH_CLIENT_ID: 'other-site-client',
      NITRO_DRUXT_BUILD_AUTH_CLIENT_SECRET: 'made-up-secret',
      // JSON, which the server merges into its runtime config.
      NUXT_DRUXT: '{"build":{"auth":{"clientSecret":"made-up-secret"}}}',
      NUXT_DRUXT_BUILD: '{"auth":{"clientSecret":"made-up-secret"}}',
      NUXT_DRUXT_BUILD_AUTH: '{"clientSecret":"made-up-secret"}',
      NITRO_DRUXT: '{"build":{"auth":{"clientSecret":"made-up-secret"}}}',
      NITRO_DRUXT_BUILD: '{"auth":{"clientSecret":"made-up-secret"}}',
      NITRO_DRUXT_BUILD_AUTH: '{"clientSecret":"made-up-secret"}',
      // Another case, which Windows reads as the same name.
      Nuxt_Druxt_Build_Auth_Username: 'other-site-builder',
      nitro_druxt_build_auth_password: 'made-up-password',
    }
    for (const [name, value] of Object.entries(credentials)) vi.stubEnv(name, value)
    vi.stubEnv('DRUXT_TEST_KEPT', 'kept')
    // No credential of the build's, for all that its name starts as theirs do.
    vi.stubEnv('NUXT_DRUXT_PROXY_TRUST_FORWARDED', 'true')
    void run(plan([], {}))
    await settle()
    expect(fake.children).toHaveLength(2)
    // The names whose value is JSON. The script removes each, where it sets a credential's own name empty: none is in a
    // child's environment, whatever its case.
    const json = ['NUXT_DRUXT', 'NUXT_DRUXT_BUILD', 'NUXT_DRUXT_BUILD_AUTH', 'NITRO_DRUXT', 'NITRO_DRUXT_BUILD', 'NITRO_DRUXT_BUILD_AUTH']
    for (const child of fake.children) {
      // Names only: a failure prints no environment.
      expect(Object.keys(credentials).filter((name) => child.env[name]), child.args[1]).toEqual([])
      expect(Object.keys(child.env).filter((name) => json.includes(name.toUpperCase())), child.args[1]).toEqual([])
      expect(child.env.DRUXT_TEST_KEPT).toBe('kept')
      expect(child.env.NUXT_DRUXT_PROXY_TRUST_FORWARDED).toBe('true')
    }
    // Compared here, as a value the assertion received would be printed.
    expect(fake.children[1]!.env.DRUXT_BASE_URL === `http://127.0.0.1:${MOCK_PORT}`).toBe(true)
    fake.children[0]!.end(0)
    await settle(100)

    // A Drupal the developer names gets them, as they may be its own.
    fake.children.length = 0
    void run(plan([], { DRUXT_BASE_URL: 'https://drupal.example.com' }))
    await settle()
    expect(fake.children).toHaveLength(1)
    expect(Object.entries(credentials).filter(([name, value]) => fake.children[0]!.env[name] !== value).map(([name]) => name)).toEqual([])
    fake.children[0]!.end(0)
    await settle(100)
  })

  it('leaves the example nothing to sign in with at the mock, whatever its .env file sets', async () => {
    vi.useFakeTimers()
    // The Druxt names of this test's own shell are no part of it.
    const druxt = (env: Record<string, string | undefined>) => Object.keys(env).filter((name) => /DRUXT/i.test(name))
    for (const name of druxt(process.env)) vi.stubEnv(name, undefined)
    void run(plan([], {}))
    await settle()
    expect(fake.children).toHaveLength(2)
    const withMock = fake.children[1]!.env
    fake.children[0]!.end(0)
    await settle(100)
    fake.children.length = 0
    void run(plan([], { DRUXT_BASE_URL: 'https://drupal.example.com' }))
    await settle()
    expect(fake.children).toHaveLength(1)
    const withDrupal = fake.children[0]!.env
    fake.children[0]!.end(0)
    await settle(100)
    vi.useRealTimers()

    // Made up, as a file written for another site has them.
    const auth = { clientId: 'other-site-client', clientSecret: 'made-up-secret', username: 'other-site-builder', password: 'made-up-password', scope: 'other-site-scope' }
    const file = {
      DRUXT_BUILD_CLIENT_ID: auth.clientId,
      DRUXT_BUILD_CLIENT_SECRET: auth.clientSecret,
      NUXT_DRUXT_BUILD_AUTH_CLIENT_ID: auth.clientId,
      NUXT_DRUXT_BUILD_AUTH_CLIENT_SECRET: auth.clientSecret,
      NITRO_DRUXT_BUILD_AUTH_USERNAME: auth.username,
      NITRO_DRUXT_BUILD_AUTH_PASSWORD: auth.password,
      NUXT_DRUXT_BUILD: JSON.stringify({ auth }),
      NUXT_PUBLIC_DRUXT_BASE_URL: 'https://other.example.com',
      NITRO_PUBLIC_DRUXT_BASE_URL: 'https://other.example.com',
    }
    /** What the example holds once Nuxt has loaded the file into the environment it was started with. */
    const loaded = async (started: Record<string, string | undefined>, baseUrl: string) => {
      const env = Object.fromEntries(druxt(started).map((name) => [name, started[name]]))
      const directory = mkdtempSync(join(tmpdir(), 'druxt-dev-example-'))
      try {
        writeFileSync(join(directory, '.env'), Object.entries(file).map(([name, value]) => `${name}='${value}'\n`).join(''))
        // As `nuxt dev` loads it, from the example's directory.
        await loadNuxtConfig({ cwd: directory, dotenv: { cwd: directory, env } })
      } finally {
        rmSync(directory, { recursive: true })
      }
      // The build reads the environment itself.
      for (const name of druxt(env)) vi.stubEnv(name, env[name])
      const signsIn = (config: Parameters<typeof serverAuthOptions>[0]) => serverAuthOptions(config) !== undefined
      const options = { baseUrl, endpoint: '/jsonapi' }
      const result = {
        // Each credential's own variable that has a value once the file is loaded, by name. The file sets only a
        // name the environment does not have, and one the script set empty stays empty.
        set: druxt(env).filter((name) => /_BUILD_(?:AUTH_)?(?:CLIENT_ID|CLIENT_SECRET|USERNAME|PASSWORD|SCOPE)$/.test(name) && env[name]).sort(),
        build: signsIn(buildAuth(options)),
        // From the config as the build writes it, and the DRUXT_BUILD_ names the server reads itself. What Nuxt's
        // server reads into that config from the NUXT_ and NITRO_ names is no part of this test.
        server: signsIn(serverAuthConfig(splitDruxtConfig(options).private.build.auth, env)),
        // Whether the server reads the Drupal the build read.
        reads: env.NUXT_PUBLIC_DRUXT_BASE_URL === baseUrl && env.NITRO_PUBLIC_DRUXT_BASE_URL === baseUrl,
      }
      for (const name of druxt(env)) vi.stubEnv(name, undefined)
      return result
    }

    expect(await loaded(withMock, `http://127.0.0.1:${MOCK_PORT}`)).toEqual({ set: [], build: false, server: false, reads: true })
    // A Drupal the developer names gets the file's credentials, as it gets the shell's.
    expect(await loaded(withDrupal, 'https://drupal.example.com')).toEqual({
      set: Object.keys(file).filter((name) => /_(?:CLIENT_ID|CLIENT_SECRET|USERNAME|PASSWORD)$/.test(name)).sort(),
      build: true,
      server: true,
      reads: true,
    })
  })
  it('says which Drupal it reads without the user and password in its URL', async () => {
    vi.useFakeTimers()
    for (const [url, said] of [
      ['https://builder:made-up-password@drupal.example.com', 'https://drupal.example.com'],
      // A slash in the password, where a host would have ended.
      ['https://builder:made/up@drupal.example.com', '<not shown, as a user or password may be in it>'],
    ] as const) {
      fake.children.length = 0
      void run(plan([], { DRUXT_BASE_URL: url }))
      await settle()
      expect(console.log).toHaveBeenLastCalledWith(`dev:example: reading Drupal at ${said}`)
      fake.children[0]!.end(0)
      await settle(100)
    }
  })

  it('starts no mock on a port where something already answers, and so never reads another service as Drupal', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Not found', { status: 404 })))
    expect(await within(run(plan([], {})))).toBe(1)
    // The length only: a failure that printed the children would print each one's environment.
    expect(fake.children).toHaveLength(0)
    expect(console.error).toHaveBeenCalledWith(`dev:example: something already answers at http://127.0.0.1:${MOCK_PORT}. Stop it, or give the mock another port with --mock-port.`)
  })
})
