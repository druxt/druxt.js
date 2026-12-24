import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { EXAMPLE, EXTENSION, MOCK, MOCK_PORT, OVERLAY, plan } from '../../scripts/dev-example.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))

describe('yarn dev:example', () => {
  it('starts the mock with the routing overlay, and points the example at it', () => {
    const planned = plan([], {})
    expect(planned.help).toBe(false)
    expect(planned.baseUrl).toBe(`http://127.0.0.1:${MOCK_PORT}`)
    expect(planned.mock).toEqual({ command: 'npx', args: ['--yes', MOCK, '--port', String(MOCK_PORT), '--overlay', OVERLAY, '--extension', EXTENSION] })
    expect(planned.nuxt).toEqual({ command: 'npx', args: ['nuxt', 'dev', EXAMPLE], env: { DRUXT_BASE_URL: `http://127.0.0.1:${MOCK_PORT}` } })
  })

  it('names an example, an overlay and a root script that exist', () => {
    expect(existsSync(join(root, EXAMPLE, 'nuxt.config.ts'))).toBe(true)
    expect(existsSync(join(root, OVERLAY))).toBe(true)
    expect(existsSync(join(root, EXTENSION))).toBe(true)
    const scripts = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts
    expect(scripts['dev:example']).toBe('node scripts/dev-example.mjs')
    // The example reads the backend the script hands it.
    expect(readFileSync(join(root, EXAMPLE, 'nuxt.config.ts'), 'utf8')).toContain('process.env.DRUXT_BASE_URL')
  })

  it('takes the mock\'s port and nuxt\'s port from the arguments', () => {
    const planned = plan(['--mock-port', '8890', '--port', '3001'], {})
    expect(planned.baseUrl).toBe('http://127.0.0.1:8890')
    expect(planned.mock?.args).toEqual(['--yes', MOCK, '--port', '8890', '--overlay', OVERLAY, '--extension', EXTENSION])
    expect(planned.nuxt.args).toEqual(['nuxt', 'dev', EXAMPLE, '--port', '3001'])
    expect(planned.nuxt.env).toEqual({ DRUXT_BASE_URL: 'http://127.0.0.1:8890' })
  })

  it('reads a real Drupal from DRUXT_BASE_URL, and starts no mock', () => {
    const planned = plan(['--port', '3001'], { DRUXT_BASE_URL: ' https://drupal.example.com ' })
    expect(planned.mock).toBeUndefined()
    expect(planned.baseUrl).toBe('https://drupal.example.com')
    expect(planned.nuxt.env).toEqual({ DRUXT_BASE_URL: 'https://drupal.example.com' })
    expect(planned.nuxt.args).toEqual(['nuxt', 'dev', EXAMPLE, '--port', '3001'])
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

  it('asks for the usage with --help or -h, and starts nothing by itself', () => {
    expect(plan(['--help'], {}).help).toBe(true)
    expect(plan(['-h'], {}).help).toBe(true)
  })
})
