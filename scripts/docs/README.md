# API reference

`yarn build:docs` writes druxtjs.org's API reference into `docs/nuxt/content`, the directory and command the site's scripts expect.

```sh
yarn build:docs
node scripts/docs/build.mjs --out docs/nuxt/content --ref v2.0.0 --packages client,core
```

- `--out`: the content directory. Its `api/` and `modules/` directories are deleted first, with everything in them, also when `--packages` names only some packages. Keep no page of your own in either.
- `--ref`: the git ref that source links point at, `HEAD` by default.
- `--packages`: the packages to render, every workspace package with a `src/` by default.

`yarn build:docs` also runs the link check over the output and exits non-zero on a dead link or a relative `.md` link, listing each one. The `test:docs` CI job runs `yarn build:docs` and the docs tests, so a dead link fails CI.

## What runs

- `build.mjs` deletes `api/` and `modules/`, and renders each package. It runs `yarn prepare:types` first when `test/types/.nuxt` is missing.
- `typedoc.mjs` renders one package with TypeDoc and typedoc-plugin-markdown. The client renders against its own tsconfig. A Nuxt package renders twice into one directory: `src/runtime` against `tsconfig.runtime.json`, and the build-time files in `src/` against `tsconfig.node.json`.
- `components.mjs` runs after TypeDoc. It reads every component in `src/runtime/components`, and in the directories below it, with vue-component-meta, appends a `## Component` section (props, events, slots, and exposed values when the component calls `expose`) to its page, writes the page of each `.vue` component, and writes `components/README.md`. The checker does not see the slots of an options-API component, so a `.vue` file's slots come from its template and a `.ts` component documents its own with `@slot <name> { props } - description` tags in the docblock above `export default`.
- `frontmatter.mjs` titles each page and writes its frontmatter.
- `deprecations.mjs` writes `modules/<pkg>/.deprecations.json` for every package, and `modules/<pkg>/deprecations.md` for a package that has any. It reads a package's `src/deprecations.ts`, and the compat package's `src/removed.ts`, from the source. The JSON has the shape Druxt 0.x writes too, so the site renders both lines alike. Its name starts with a dot, so the site does not make a page of it.

## The output

One page per source file, at its path below `src/`. A file in a `utils/` folder is an internal helper and gets none. A plain library (`client`, `devtools`) gets pages for the modules directly in `src/` only, the ones it exports, and a Nuxt module's runtime pass leaves out every `utils/` below `src/runtime/`:

```text
api/packages/client/index.md                src/index.ts
api/packages/client/client.md               src/client.ts
api/packages/core/index.md                  the package's modules
api/packages/core/module.md                 src/module.ts
api/packages/core/runtime/index.md          src/runtime/index.ts
api/packages/core/runtime/useDruxtModule.md src/runtime/useDruxtModule.ts
```

Each page starts with `title`:

- A package index is titled after the package, `Client`.
- A directory index one level below `src/` is titled `<Package> <dir>`, `Router runtime`.
- A store file is titled after its store, `useDruxtRouterStore` as `DruxtRouterStore`.
- Any other file is titled after the export that shares its name, else its first class, function or variable, else its first export, else the file name.

`deprecated: true` follows the export the page is titled after.

Source links point at `https://github.com/druxt/druxt.js/blob/<ref>/<path>#L<line>`.
