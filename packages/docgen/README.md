# druxt-docgen

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](https://opensource.org/licenses/MIT)

API doc generation tool for Druxt modules.

`druxt-docgen` scrapes the JSDoc from `packages/*/src` (via
jsdoc-to-markdown) and the props/computed of Vue components (via
vue-docgen-api), and renders them as the Markdown pages that power the
[druxtjs.org](https://druxtjs.org) API reference.

## Installation

Private CLI inside the druxt.js monorepo - no npm install. From the monorepo
root, dependencies come with `yarn install`; the binary is built by
`yarn build` (siroc) as `packages/docgen/bin/druxt-docgen.js`.

## Usage

From the druxt.js monorepo root (Node 16 via mise):

```bash
yarn build                                              # builds the CLI
node packages/docgen/bin/druxt-docgen.js                # writes ./content
node packages/docgen/bin/druxt-docgen.js -d site/content   # or elsewhere
```

The output target is the caller's concern: the druxtjs.org site repo
(druxt/druxtjs.org) instantiates `DruxtDocgen` with its own destination.
The default destination is a bare `content/` relative to the working
directory, plus per-package CHANGELOG copies and the root CONTRIBUTING
guide.

What it generates:

| Output                               | Source                                                                |
| ------------------------------------ | --------------------------------------------------------------------- |
| `content/api/**`                     | JSDoc from `packages/*/src/**/*.js`, component docs from `.vue` files |
| `content/api/README.md`              | Package list with versions from `package.json`                        |
| `content/api/components.md`          | Components index                                                      |
| `content/modules/<pkg>/CHANGELOG.md` | `packages/<pkg>/CHANGELOG.md`                                         |
| `content/how-to/contributing.md`     | root `CONTRIBUTING.md`                                                |

Because the JSDoc is the public API reference, the monorepo's ESLint
config enforces complete `@param` typing and descriptions - see the
monorepo AGENTS.md for the rules and their rationale.

## Deprecations

A deprecation has one record, in its package's `src/deprecations.json`, keyed by
an ID that stays the same once released. The console warning, the `@deprecated`
tag and the package's deprecations page on the docs site all come from that
record, and `test/deprecations.test.js` fails when they disagree.

1. Add the record: `kind`, `subject`, `since`, `removal` (`null` when not
   decided), `message` (the warning's sentence, or `null` when nothing can be
   printed) and `replacement`.
2. Tag the symbol, when it is one:

   ```js
   /**
    * @deprecated in druxt-router:0.18.0 and is removed from druxt-router:2.0.0.
    *   Use client.getResource(type, id) instead.
    * @see https://druxtjs.org/modules/router/deprecations#druxtrouter-getresource
    */
   ```

3. Warn where it is used, through the package's own `src/deprecate.js`:
   `deprecated('druxtrouter-getresource')`. A component file imports it by
   package name (`import { deprecated } from 'druxt-router'`), as files under
   `src/components` are copied into `dist/` one by one. The package's
   `src/index.js` has to export `deprecated` for that import to work. Leave `console.warn`
   out of it: the helper adds the package name and the link, and prints once.
4. For more than a sentence of explanation, add
   `packages/<package>/docs/deprecations/<id>.md`. It is shown under the entry.
   `_intro.md` in the same directory is shown above the entries.

`druxt-docgen` writes `modules/<package>/deprecations.md` from the records,
and the same data as `.deprecations.json` beside it. The data file is hidden so
that a content directory makes a page of the Markdown file alone.

`yarn deprecations:sync` does steps 1 and 2 for a tag that has neither: it
writes a first draft of the record from the tag, and links the tag to it. It
only adds, so check what it wrote. The same sync runs when a tag reaches a
release line, and opens a pull request with what it added.

## License

[MIT](https://github.com/druxt/druxt.js/blob/HEAD/LICENSE)
