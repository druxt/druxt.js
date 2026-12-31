import { consola } from 'consola'
import { defineNitroPlugin } from 'nitropack/runtime'
// @ts-expect-error A virtual module the compat Nuxt module provides.
import manifest from '#druxt/compat-manifest'

interface Manifest { imports: Record<string, number>, rewrites: Record<string, number> }

/**
 * The Nitro plugin that logs one line as the server starts.
 *
 * The line counts the 1.x imports and the template rewrites the build still used. So a deploy shows what is left to
 * migrate.
 */
export default defineNitroPlugin(() => {
  // Nothing is logged in development. The counts are taken when the app is built, and development builds it lazily.
  if (import.meta.dev) return

  const { imports, rewrites } = manifest as Manifest
  const count = (files: Record<string, number>) => Object.values(files).reduce((sum, n) => sum + n, 0)
  const files = (list: Record<string, number>) => Object.keys(list).length
  consola.withTag('druxt/compat').info(`${count(imports)} 1.x imports in ${files(imports)} files and ${count(rewrites)} template rewrites in ${files(rewrites)} files. The options API DruxtModule, the mixins, $store, fetch() and head() warn in development.`)
})
