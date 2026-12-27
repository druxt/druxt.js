// Renders one package's API reference with TypeDoc and typedoc-plugin-markdown.
import { existsSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Application, Converter, OptionDefaults, ReflectionKind } from 'typedoc'
import ts from 'typescript'
import { MarkdownPageEvent, ModuleRouter } from 'typedoc-plugin-markdown'
import { routeLinks } from './links.mjs'
import { frontmatter, titleFor, titleSymbol } from './frontmatter.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))

// A project of several modules, rather than one entry file converted as the project itself.
const isContainer = (project) => Boolean(project.children?.some((child) => child.kindOf(ReflectionKind.Module)))

// The repo-relative source file a module, or a single-entry project, was converted from.
const sourceOf = (reflection) => {
  const source = reflection.kindOf(ReflectionKind.Project) ? reflection.children?.[0] : reflection
  const file = source?.sources?.[0]?.fullFileName
  return file ? relative(root, file).replace(/\\/g, '/') : undefined
}

// The page name of a source file: its path below `src/`, without the extension.
const pageName = (file) => file.replace(/^packages\/[^/]+\/src\//, '').replace(/\.[^/.]+$/, '')

/**
 * Names module pages after their source file, below `src/`, as docgen did.
 * `src/index.ts` is the package's root page.
 */
class DruxtRouter extends ModuleRouter {
  isEntryModule(reflection) {
    return reflection.kindOf(ReflectionKind.Module) && /^packages\/[^/]+\/src\/index\.ts$/.test(sourceOf(reflection) ?? '')
  }

  getIdealBaseName(reflection) {
    const file = reflection.kindOf(ReflectionKind.Module) && sourceOf(reflection)
    return file ? pageName(file) : super.getIdealBaseName(reflection)
  }
}

// A second pass over one package leaves the package's root page to the first.
class DruxtModulesRouter extends DruxtRouter {
  buildPages(project) {
    const pages = super.buildPages(project)
    if (isContainer(project)) return pages.filter((page) => page.model !== project)

    // One entry file is converted as the project, so its page moves from the root to the file's name.
    const index = `${this.entryFileName}${this.extension}`
    const url = `${pageName(sourceOf(project))}${this.extension}`
    const move = (value) => value === index || value.startsWith(`${index}#`) ? url + value.slice(index.length) : value
    for (const [reflection, value] of this.fullUrls) this.fullUrls.set(reflection, move(value))
    return pages.map((page) => ({ ...page, url: move(page.url) }))
  }
}

// docgen's `@example <caption>…</caption> @lang js`: TypeDoc reads `@lang` as a block of its own, so fold it back into a fenced example.
const foldLangTags = (context) => {
  for (const reflection of Object.values(context.project.reflections)) {
    const tags = reflection.comment?.blockTags
    if (!tags?.some((tag) => tag.tag === '@lang')) continue
    reflection.comment.blockTags = tags.flatMap((tag, i) => {
      if (tag.tag === '@example' && tags[i + 1]?.tag === '@lang') return []
      if (tag.tag !== '@lang') return [tag]
      const previous = tags[i - 1]?.tag === '@example' ? tags[i - 1] : undefined
      // TypeDoc reads a `<caption>` into the tag's name, and leaves an empty code block as its content.
      const text = (previous?.content ?? []).filter((part) => part.kind === 'text').map((part) => part.text).join('')
      const caption = (previous?.name ?? text).replace(/<\/?caption>/g, '').trim()
      const [lang, ...code] = tag.content.map((part) => part.text).join('').split('\n')
      tag.tag = '@example'
      tag.content = [
        ...(caption ? [{ kind: 'text', text: `${caption}\n\n` }] : []),
        { kind: 'code', text: `\`\`\`${lang.trim()}\n${code.join('\n').trim()}\n\`\`\`` },
      ]
      return [tag]
    })
  }
}

// jsdoc's `{@link url|text}`: TypeDoc splits a link's target from its text at whitespace, so the pipe becomes a space.
const fixLinkPipes = (context) => {
  for (const reflection of Object.values(context.project.reflections)) {
    const comment = reflection.comment
    if (!comment) continue
    for (const parts of [comment.summary, ...comment.blockTags.map((tag) => tag.content)]) {
      for (const part of parts) {
        if (part.kind === 'inline-tag' && part.tag.startsWith('@link')) part.text = part.text.replace(/^(\S+?)\s*\|\s*/, '$1 ')
      }
    }
  }
}

// Module names relative to `src/`, as the package's root page lists them.
const nameModules = (context) => {
  for (const module of context.project.getReflectionsByKind(ReflectionKind.Module)) {
    module.name = module.name.replace(/^packages\/[^/]+\/src(\/|$)/, '') || 'index'
  }
}

const valueKinds = ReflectionKind.Class | ReflectionKind.Function | ReflectionKind.Variable

// The exports of a page's module, in source order, as frontmatter.mjs reads them.
const symbolsOf = (model) => (model.children ?? [])
  .toSorted((a, b) => (a.sources?.[0]?.line ?? 0) - (b.sources?.[0]?.line ?? 0))
  .map((child) => ({ name: child.name, value: child.kindOf(valueKinds), deprecated: child.isDeprecated() }))

// One TypeDoc run: `entryPoints` against `tsconfig`, into `out`.
async function run({ pkg, entryPoints, tsconfig, out, ref, skipProjectPage, exclude = [] }) {
  const app = await Application.bootstrapWithPlugins({
    entryPoints,
    entryPointStrategy: 'expand',
    exclude: ['**/*.test.ts', '**/*.d.ts', ...exclude],
    tsconfig,
    plugin: ['typedoc-plugin-markdown'],
    readme: 'none',
    githubPages: false,
    excludeExternals: true,
    // vue-tsc typechecks the sources. Plain tsc cannot resolve their `.vue` imports.
    skipErrorChecking: true,
    blockTags: [...OptionDefaults.blockTags, '@lang', '@slot', '@todo'],
    sourceLinkTemplate: `https://github.com/druxt/druxt.js/blob/${ref}/{path}#L{line}`,
    disableGit: true,
    basePath: root,
    // Source links take `{path}` relative to this, not to basePath.
    displayBasePath: root,
    router: 'druxt',
    fileExtension: '.md',
    hidePageHeader: true,
    hideBreadcrumbs: true,
    useCodeBlocks: true,
    // The site renders the frontmatter title as the h1, as docgen's pages expected.
    hidePageTitle: true,
    entryFileName: 'index',
    out,
    // buildDocs() empties the output, and a package's passes share a directory.
    cleanOutputDir: false,
    logLevel: 'Warn',
  })
  app.renderer.defineRouter('druxt', skipProjectPage ? DruxtModulesRouter : DruxtRouter)
  // Ahead of TypeDoc's own resolve steps, which copy comments onto signatures.
  app.converter.on(Converter.EVENT_RESOLVE_BEGIN, foldLangTags, 1000)
  app.converter.on(Converter.EVENT_RESOLVE_BEGIN, fixLinkPipes, 1000)
  app.converter.on(Converter.EVENT_RESOLVE_BEGIN, nameModules)

  const pages = []
  app.renderer.on(MarkdownPageEvent.END, (page) => {
    const packagePage = page.model.kindOf(ReflectionKind.Project) && isContainer(page.model)
    const file = packagePage ? `packages/${pkg}/src/index.ts` : sourceOf(page.model)
    const symbols = packagePage ? [] : symbolsOf(page.model)
    const title = titleFor(file, symbols)
    const deprecated = Boolean(titleSymbol(file, symbols)?.deprecated)
    page.contents = frontmatter({ file, title, deprecated }) + routeLinks(page.contents, `api/packages/${pkg}/${page.url}`)
    pages.push(page.filename)
  })

  const project = await app.convert()
  if (!project || app.logger.hasErrors()) throw new Error(`TypeDoc could not convert ${pkg}`)
  await app.generateOutputs(project)
  if (app.logger.hasErrors()) throw new Error(`TypeDoc could not render ${pkg}`)
  return pages
}

// The packages that are plain libraries, not Nuxt modules: each has its own tsconfig and no runtime directory.
const LIBRARIES = ['client', 'devtools']

/**
 * The directories of a package's `src/` that tsconfig.runtime.json typechecks as runtime code: `runtime`, for every
 * package, and a framework-free subpath it names, such as core's `anchors` and `classes`. Read from its `include`, so
 * the API reference documents what the typecheck reads, and a new subpath is added in one place.
 *
 * @param {string} pkg - The package directory name under `packages/`.
 * @returns {string[]} The directories that exist, in the order `include` lists them.
 */
export function runtimeEntryPoints(pkg) {
  const file = join(root, 'tsconfig.runtime.json')
  const { config, error } = ts.readConfigFile(file, ts.sys.readFile)
  if (error) throw new Error(`Could not read ${file}: ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}`)
  const dirs = new Set()
  for (const pattern of config.include || []) {
    // A whole directory below a package's `src/`, for every package or for this one.
    const match = /^\.\/packages\/([^/]+)\/src\/([^/*]+)\/\*\*\/\*$/.exec(pattern)
    if (match && (match[1] === '*' || match[1] === pkg)) dirs.add(join(root, 'packages', pkg, 'src', match[2]))
  }
  return [...dirs].filter((dir) => existsSync(dir))
}

/**
 * Renders a package's API reference into `<out>/api/packages/<pkg>`, one page per source file.
 *
 * @param {object} options - The options.
 * @param {string} options.pkg - The package directory name under `packages/`.
 * @param {string} options.out - The content directory.
 * @param {string} options.ref - The git ref source links point at.
 * @returns {Promise<string[]>} The written pages, relative to `out`.
 */
export async function renderPackage({ pkg, out, ref }) {
  const dest = join(out, 'api/packages', pkg)
  const src = join(root, 'packages', pkg, 'src')
  const topLevel = existsSync(src) ? readdirSync(src).filter((name) => name.endsWith('.ts')).map((name) => join(src, name)) : []
  // A plain library, with no Nuxt runtime: its own tsconfig, and a page for each module in `src/`, the ones the
  // package exports. Its `src/utils/` holds internal helpers, which get no page.
  const passes = (LIBRARIES.includes(pkg)
    ? [{ entryPoints: topLevel, tsconfig: join(root, `packages/${pkg}/tsconfig.json`) }]
    : [
        // Runtime code and build-time code have a tsconfig each. A runtime `utils/` holds internal helpers, which
        // get no page, as a library's do.
        { entryPoints: runtimeEntryPoints(pkg), tsconfig: join(root, 'tsconfig.runtime.json'), exclude: ['**/utils/**'] },
        { entryPoints: topLevel, tsconfig: join(root, 'tsconfig.node.json'), skipProjectPage: true },
      ]).filter((pass) => pass.entryPoints.length)
  if (!passes.length) {
    console.log(`Skipped ${pkg}: no TypeScript sources in packages/${pkg}/src`)
    return []
  }

  const pages = []
  for (const pass of passes) pages.push(...await run({ pkg, out: dest, ref, ...pass }))
  return pages.map((page) => relative(out, page).replace(/\\/g, '/'))
}
