---
title: Contributing
weight: 9
description: Set up the Druxt development environment, report bugs, and submit changes with changesets and conventional commits.
---

> Contributions are welcomed and appreciated.

Druxt is an open source project, built, supported and maintained by the community, for the community.

## Development environment setup

The Druxt development environment can be run in a dev container (VS Code, GitHub Codespaces, DevPod) or locally:

First, fork [druxt/druxt.js](https://github.com/druxt/druxt.js) on GitHub.
Your fork is `https://github.com/USER/druxt.js`.

### Dev container

`.devcontainer/devcontainer.json` provides a ready environment with Node 16 and Yarn via corepack. Monorepo dependencies install on first open. It starts from a prebuilt image, defined in `.github/.devcontainer` and published to `ghcr.io/druxt/druxt.js-devcontainer`, so a new container does not build its tools.

<a href="https://devpod.sh/open#https://github.com/druxt/druxt.js"><img src="https://devpod.sh/assets/open-in-devpod.svg" alt="Open in DevPod!" height="32"></a>
<a href="https://codespaces.new/druxt/druxt.js?quickstart=1"><img src="https://github.com/codespaces/badge.svg" alt="Open in GitHub Codespaces" height="32"></a>

1. Open the fork in the tool of your choice:
   - **VS Code**: clone, open the folder, run `Dev Containers: Reopen in Container`.
   - **GitHub Codespaces**: on the repository page, **Code → Open with Codespaces**.
   - **[DevPod](https://devpod.sh)**: run `devpod up github.com/USER/druxt.js`, or add the same URL as a workspace source in DevPod's desktop app.
2. Wait for the post-create setup to finish. It installs the dependencies and builds the packages. Build again with `yarn build` after changing one.

The container covers package development, unit tests and linting. It does not provision a Drupal backend. Use the `examples/drupal` `.devtools` flow (below) or a [quickstart repository](https://github.com/druxt/quickstart) when you need one.

### Local development

1. Clone the forked repository to your local development environment: `git clone https://github.com/USER/druxt.js`
2. Set up the development environment: `make setup` (enables corepack and installs dependencies)
3. Build packages: `yarn build`
4. Start a Drupal backend (PHP 8.3 + SQLite, no Docker): `cd examples/drupal && make build` (or `.devtools/assemble && .devtools/provision && .devtools/start`)
5. Run DruxtSite example: `yarn example:druxt-site`

> If `make` is not available, run `corepack enable && yarn install` manually instead of `make setup`. This project uses [Yarn Berry](https://yarnpkg.com/) via [corepack](https://nodejs.org/api/corepack.html), which requires Node 16.9 or later.

## Bug reports, feature requests

One of the easiest ways to contribute to Druxt is to [open an issue](https://github.com/druxt/druxt.js/issues/new/choose). Give as much detail as possible, to help other contributors and maintainers.

When reporting bugs please make sure to provide detailed steps to reproduce the issue, and when possible provide a minimal reproduction (a repo or snippet that triggers the bug).

## Pull requests

To resolve an issue or propose an improvement, use the following process to create a pull request:

1. If this a new issue, make sure to open a bug report or feature request.
2. Fork the repository.
3. Setup a development environment (see [steps above](#development-environment-setup)).
4. Make a `feature/#` branch from the `1.0.x` branch. A fork made before `1.0.x` was cut has no such branch: copy it from this repository first, as [AGENTS.md](AGENTS.md#branching) shows.
5. Make and commit your changes.
6. Create a Pull request: https://github.com/druxt/druxt.js/compare

Maintainers don't assign issues. To work on one, open a pull request without asking first. When two pull requests fix the same issue, the first one ready for review gets the review.

Keep a pull request, issue or comment about the change itself. Maintainers decline links that promote a contributor's own products or projects, and requests to list them in the documentation. A link to your own repository that reproduces a bug is welcome.

## AI-assisted contributions

Druxt welcomes contributions written with AI coding agents. They go through the same process as any other change: an issue, a branch from `1.0.x`, linting, tests, documentation, a pull request and review. CI checks every pull request the same way, and the person who opens the pull request is accountable for it.

The repository is set up for agents:

- [`AGENTS.md`](AGENTS.md) holds the project instructions. Claude Code (v2.1.277 or later), Codex, Cursor, Gemini CLI, Copilot and OpenCode read it directly.
- Contributor skills in [`.agents/skills/`](.agents/skills) cover the project workflow: starting work, changesets, verification, pull requests, review and issue triage. `.claude/skills` links to the same directory for Claude Code. The table in `AGENTS.md` lists them.

A few things to know:

- **Claude Code reads `AGENTS.md` only when the project has no `CLAUDE.md` or `CLAUDE.local.md`.** If you keep a personal `CLAUDE.local.md`, or run a Claude Code version older than v2.1.277, put `@AGENTS.md` on its first line.
- **On Windows**, `.claude/skills` is a symlink. Clone with `git clone -c core.symlinks=true` (which needs Developer Mode or an administrator shell), or Claude Code doesn't find the skills.
- **Workflow plugins are optional.** [superpowers](https://github.com/obra/superpowers) adds planning, test-driven development and review skills. Install it at user scope if you want it, since the repository does not depend on it.
- **Commits are yours.** Commit under your own git `user.name` and `user.email`, with no AI attribution lines in the message. The `commit-msg` and `pre-push` hooks and CI refuse a commit made under an agent's identity (Claude, Cursor, Copilot, Codex) or crediting one. `.claude/settings.json` turns off Claude Code's own commit and pull request attribution.
- **Claude Code on the web** runs `.claude/hooks/session-start.sh` when a session starts. It installs the pinned Node and Yarn, taking Yarn from the npm registry because hosted sessions can't reach corepack's download host. It then runs `yarn install`, which also installs the git hooks, and builds the packages so the unit tests can run. On your own machine the hook does nothing: use `mise install` and `make setup`.
- **OpenCode** finds the skills in both `.agents/skills/` and the `.claude/skills` symlink, and logs a duplicate-name warning for each. Set `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS=1` to have it read `.agents/skills/` only.
- **Skills are tested.** `yarn lint:skills` ([agnix](https://github.com/agent-sh/agnix)) runs in CI and before each commit that changes a skill. `yarn skills:eval` ([promptfoo](https://www.promptfoo.dev)) runs each skill's evals with your own Claude login, locally only, so CI doesn't spend model tokens. The `write-skill` skill covers adding or changing one.

## Example projects

The Druxt monorepo contains a collection of example projects inside the `examples/` directory.

The example projects run against the locally built codebase, for testing during development.

The examples use the Drupal instance located at `examples/drupal` (`cd examples/drupal && make build`), a minimal Umami install. The full druxtjs.org site backend (translations, Tome content) is in [druxt/druxtjs.org](https://github.com/druxt/druxtjs.org).

### druxt-site

An unstyled DruxtSite pattern index, including an eleven page `/examples/*` demonstration suite.

`yarn example:druxt-site`

The example builds as a static site, and `nuxt dev` runs without the server
cache. To see a production server render, with the cache on and a debugger
port open, run:

`yarn example:druxt-site:server`

That builds for a server and starts it with `--inspect`, so a debugger can
attach to port 9229. The server loads the built packages, so run `yarn build`
first, and again after a change to a package.

The server keeps Drupal's answers for as long as Drupal allows, so an edit in
Drupal can take that long to show. To clear the cache without a restart, start
the server with a secret:

```sh
DRUXT_CACHE_SECRET=example yarn example:druxt-site:server
```

Once it is listening, send the secret with the request from a second terminal:

```sh
curl -X POST -H 'X-Druxt-Secret: example' http://localhost:3000/_druxt/cache/clear
```

Without `DRUXT_CACHE_SECRET` there is no clear endpoint.

### druxt-daisyui

A daisyUI-themed DruxtSite.

`yarn example:druxt-daisyui`

### druxt-tailwind

A Tailwind-themed DruxtSite.

`yarn example:druxt-tailwind`

### druxt-bootstrapvue

The Content Ops Console is a BootstrapVue editorial app with authenticated JSON:API writes.

`yarn example:druxt-bootstrapvue`

### node-client

A non-Nuxt example script showing DruxtClient and DruxtSchema in plain Node. It is not a published tool. See [Use the Druxt client directly](https://druxtjs.org/how-to/use-the-druxt-client).

The reader-facing tour of these apps is [Explore the example apps](https://druxtjs.org/how-to/example-apps).

## Development tools

The Druxt repository is setup with tools and automated processes to help with development and to ensure a maintainable project:

- [Changesets](#changesets) - Changelog and versioning
- [Codecov](#codecov) - Automated code coverage
- [Conventional commits](#conventional-commits) - Standardised commit messages
- [Cypress](#cypress) - Automated end-to-end testing
- [Dev container](#dev-container) - Ready-made development environment
- [Docgen](#docgen) - Documentation generator
- [Jest](#jest) - Automated unit testing
- [Linting](#linting) - Coding styles and standards
- [Performance audit](#performance-audit) - Backend requests, hydration and Lighthouse per example route
- [Siroc](#siroc) - Zero-config build tools

### Changesets

Changesets is a tool to manage the mono-repo packages changelogs and versions.

If your changes are substantial, it is recommended to include a changeset. To do so, run the following command and follow the prompts:

```sh
yarn changeset
```

Be sure to commit your changeset file alongside your changes. `yarn lint:changesets` checks it against the project style, which the [add-changeset skill](.agents/skills/add-changeset/SKILL.md) describes, and `yarn lint:changesets --preview` prints the changelog it will produce.

A merged changeset publishes a development release once it reaches a release line such as `1.0.x`. Merging the pull request that versions the packages publishes a stable release, or a release candidate while the line is in pre mode. See [Releasing](RELEASING.md).

### Codecov

Codecov.io is used as part of the automated testing process to ensure that changes don't inadvertently reduce the overall code coverage of the project.

The coverage report is generated as part of the [Jest](#jest) testing:

```sh
yarn test:unit
```

- For more details, refer to the [Druxt Codecov.io report](https://app.codecov.io/gh/druxt/druxt.js)

### Conventional commits

> A specification for adding human and machine readable meaning to commit messages

The Conventional Commits specification is a lightweight convention on top of commit messages. It provides an easy set of rules for creating an explicit commit history, which makes it easier to write automated tools on top of.

A **husky** git hook is used to ensure the standard is enforced, and will explain what changes to make as required.

- For more details, refer to the [Conventional Commits documentation](https://www.conventionalcommits.org/).

### Cypress

Automated end-to-end testing is implemented using Cypress:

```sh
yarn test:e2e
```

That doesn't need Drupal. It builds the packages and downloads Cypress's
browser if it isn't there yet. It then starts the
[Decoupled Drupal mock](https://github.com/Decipher/decoupled-drupal-mock) on
port 3005, which answers as a recorded Umami site does. Last, it runs the
example site against the mock and then runs the specs.

To run the same specs against the real example backend, start it first
(`cd examples/drupal && make build`) and run `yarn test:e2e:drupal`. To have
the mock running while you work on an example, run `yarn example:mock` and
start the example with `BASE_URL=http://127.0.0.1:3005`.

- For more details, refer to the [Cypress documentation](https://docs.cypress.io/guides).

### Docgen

Druxt uses a custom Docgen module (`packages/docgen`) to generate API
documentation from the package source code, using a combination of **JSDoc**
and the **Vue Docgen API**. The documentation website that renders the output
is in [druxt/druxtjs.org](https://github.com/druxt/druxtjs.org). This repo
provides the generator, not the site.

### Jest

Automated testing is implemented using Jest.

It is recommended to run Jest in **watch** mode when making changes:

```sh
yarn test:unit --watch
```

Test files are located within the relevant packages `test` directories, such as `packages/druxt/test`.

#### Debugging a test

Jest compiles the source with source maps, so a breakpoint set in a file under
`packages/*/src` or in a test stops on that line.

In VS Code, open a test file and run **Jest: debug the open test file** from the
Run and Debug view. It asks for part of a test name, and runs every test in the
file when you leave that empty. A **JavaScript Debug Terminal** works too: any
`jest` command started in one is debugged.

With another debugger, such as `chrome://inspect`, start Jest paused and attach
to port 9229:

```sh
yarn test:debug packages/router/test/router.test.js -t "part of a test name"
```

While stepping through a test:

- Run one process with `--runInBand`. Without it the tests run in workers and
  the debugger never stops. The launch configuration and `yarn test:debug` set
  it, and turn coverage off.
- `-t` runs the tests whose name matches the text you give it. Jest reads it as
  a regular expression, so escape a character such as `[` or `(` that is meant
  literally.
- `test/__mocks__/axios.js` replaces Axios in every test. A test that needs a
  real request loads it with `jest.requireActual('axios')`.

- For more details, refer to the [Jest documentation](https://jestjs.io/docs/getting-started).

### Linting

Code styles and standards are enforced by linting tools, including **ESLint**.

**Husky** runs git hooks so problems are caught before they reach GitHub:

- `pre-commit` lints the staged files with lint-staged (configured in `package.json`): ESLint, Prettier, markdownlint, CSpell, and agnix when a skill changes.
- `commit-msg` checks the message against Conventional Commits, and checks the commit is made under your own identity with no AI attribution.
- `pre-push` checks the same for each commit being pushed that no remote branch has yet, then runs ESLint and the prose lint.

You can also manually run linting using the following command:

```sh
yarn lint
```

### Performance audit

The performance audit builds the examples in production mode and measures each route. It counts backend requests per server render, API calls after load and server-rendered components discarded after hydration. It also records layout shift, inline payload and Lighthouse. It compares the run with a committed baseline.

It does not run on every pull request. A maintainer adds the `perf-audit` label, and the run comments a summary on it. Ask for the label when a change touches a store, the client, a Nuxt module or how components fetch. A merge to `1.0.x` refreshes the committed baseline on its own, so the comment on your pull request never mixes in a fix that already merged.

In the comment, a lower number is an improvement. The counts are the same on every machine. The Lighthouse score and layout shift are not, and both can move between runs of the same code, so treat a small move in either as noise.

- For running it locally, the budgets and how to read the numbers, refer to the [Performance audit README](scripts/perf-audit/README.md).

### Siroc

> Zero Config Build Tool

Siroc is the build tool used for the Druxt mono-repo, used to compile the source code and build the required packages.

To build your changes, run Siroc using the following command:

```sh
yarn build --watch
```

_Note: currently Siroc does not watch the Vue components for changes, you will need to manually re-run the command as required._
