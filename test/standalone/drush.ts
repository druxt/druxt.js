import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { BASE_URL } from './backend'

const root = fileURLToPath(new URL('../../', import.meta.url))
// The default is built as arguments, so a checkout path with a space stays one argument. Only the override is split.
const command: string[] = process.env.DRUXT_DRUSH
  ? process.env.DRUXT_DRUSH.split(' ')
  : [`${root}examples/drupal/vendor/bin/drush`, '-r', `${root}examples/drupal/web`]

/**
 * Runs a Drush command against the example backend and returns its output.
 *
 * @param args - The Drush command and its arguments.
 */
export const drush = (args: string[]): string => execFileSync(command[0]!, [...command.slice(1), ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

// A file that skips itself passes. In CI the backend is provisioned first, so one that did not come up is an error.
const unavailable = (reason: string): false => {
  if (process.env.CI) throw new Error(reason)
  return false
}

/** Whether Drush reaches an installed site, and not only whether Drush is there. */
const bootstraps = (): boolean => {
  if (!existsSync(command[0]!)) return false
  let said: string
  try {
    said = drush(['status', '--field=bootstrap'])
  } catch (error) {
    said = (error as Error).message
  }
  return /^successful$/i.test(said) || unavailable(`Drush reaches no Drupal site: ${said || 'it is not installed'}`)
}

/**
 * Whether a server answers for the site. A backend that was stopped keeps its database, and Drush still reaches it. One
 * that takes the connection and says nothing counts as stopped, once a first page has had time to build its caches.
 */
const answers = (): Promise<boolean> => fetch(BASE_URL, { redirect: 'manual', signal: AbortSignal.timeout(30_000) })
  .then(() => true, () => unavailable(`${BASE_URL} does not answer.`))

/** Whether the standalone tests can set up the example backend with Drush and ask it. Found out once for each test file. */
export const hasDrush = bootstraps() && await answers()

/**
 * The value of one key of a configuration object, as Drush prints it.
 *
 * @param name - The configuration object.
 * @param key - The key within it.
 */
export const configGet = (name: string, key: string): string => {
  const output = drush(['config:get', name, key])
  // Drush prints `'name:key': value`; the value may itself hold `': '`.
  const at = output.indexOf(': ')
  if (at === -1) throw new Error(`drush config:get printed no value for ${name}:${key}: ${output}`)
  return output.slice(at + 2).trim().replace(/^'|'$/g, '')
}
