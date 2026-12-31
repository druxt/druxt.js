/**
 * Source maps for a package's runtime files.
 *
 * A module package's `src/runtime` is not bundled. The module builder transpiles it file by file, and that step
 * writes no source map. So a debugger in a site that uses the package stopped in the transpiled runtime, while the
 * bundled entries beside it mapped back to their source.
 *
 * `withRuntimeSourceMaps()` goes in a package's `build.config.ts`. It puts a loader first that transpiles a
 * TypeScript file as the builder's own loader does, and writes its map beside it, with the source inside the map.
 */
import { createRequire } from 'node:module'
import { basename, dirname, join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'

// The esbuild the builder's own loader transpiles with, found through the packages that bring it in. So a file comes
// out as it did before, and the repository declares no esbuild of its own.
const resolveFrom = (specifier, parent) => createRequire(parent).resolve(specifier)
const mkdist = resolveFrom('mkdist', resolveFrom('unbuild', resolveFrom('@nuxt/module-builder', import.meta.url)))
const { transform } = await import(pathToFileURL(resolveFrom('esbuild', mkdist)).href)

const TYPESCRIPT = /\.[cm]?ts$/
const DECLARATION = /\.d\.[cm]?ts$/

/**
 * Transpiles a TypeScript runtime file, and writes its source map beside it.
 *
 * It answers nothing for any other file, so the builder's own loaders take those.
 *
 * @param {{ path: string, srcPath?: string, getContents: () => Promise<string> }} input - The source file.
 * @param {{ options: Record<string, any> }} context - The builder's options for the entry.
 * @returns {Promise<object[] | undefined>} The declaration to generate, the JavaScript and its map.
 */
export const typescriptWithSourceMap = async (input, { options }) => {
  if (!TYPESCRIPT.test(input.path) || DECLARATION.test(input.path) || options.format === 'cjs' || !input.srcPath) return undefined
  const contents = await input.getContents()
  const output = []
  // The builder generates the declaration from the source, as its own loader has it do.
  if (options.declaration) {
    const letter = /\.([cm])ts$/.exec(input.srcPath)?.[1] || ''
    output.push({ contents, srcPath: input.srcPath, path: input.path, extension: `.d.${letter}ts`, declaration: true })
  }
  const extension = options.ext ? `.${String(options.ext).replace(/^\./, '')}` : '.mjs'
  const file = join(options.distDir, input.path).replace(TYPESCRIPT, extension)
  const result = await transform(contents, {
    ...options.esbuild,
    loader: 'ts',
    sourcemap: 'external',
    // The path from the built file to its source, as a debugger resolves it.
    sourcefile: relative(dirname(file), input.srcPath).replace(/\\/g, '/'),
    sourcesContent: true,
  })
  // A file of types alone leaves no code, and so nothing to map.
  if (!result.code.trim()) {
    output.push({ contents: result.code, path: input.path, extension })
    return output
  }
  output.push({ contents: `${result.code}//# sourceMappingURL=${basename(file)}.map\n`, path: input.path, extension })
  output.push({ contents: result.map, path: input.path, extension: `${extension}.map` })
  return output
}

/**
 * Adds runtime source maps to a package's build config.
 *
 * @param {Record<string, any>} [config] - The package's build config.
 * @returns {Record<string, any>} The config, with the loader in front of the builder's own.
 *
 * @example
 * export default withRuntimeSourceMaps({ entries: ['src/kit'] })
 */
export const withRuntimeSourceMaps = (config = {}) => ({
  ...config,
  hooks: {
    ...config.hooks,
    async 'mkdist:entry:options'(ctx, entry, options) {
      await config.hooks?.['mkdist:entry:options']?.(ctx, entry, options)
      options.loaders = [typescriptWithSourceMap, ...(options.loaders || ['js', 'vue', 'sass', 'postcss'])]
    },
  },
})
