---
name: start-work
description: Sets up a druxt.js change before the first edit, from the issue to a feature branch off the release line, a short spec and a failing test. Use when starting work on an issue, bug or feature in druxt.js, or when asked to change package code and no branch or issue exists yet.
---

# Start work

Every change to druxt.js goes through the same steps, whoever writes it. Do them in order and stop at a step that needs the person you work for.

## 1. Find or open the issue

Search the open and closed issues on [druxt/druxt.js](https://github.com/druxt/druxt.js/issues) for the problem first. If one exists, work from it. If none does, draft one from the matching template in `.github/ISSUE_TEMPLATE/` and ask the person you work for to open it, or open it yourself when they have asked you to.

## 2. Branch from the release line

Each release line has its own branch, named for the minor it works towards, and
1.0.x is the current one. A release is a tag on its line, so there is no
integration branch and nothing merges back.

```bash
git remote -v          # upstream = druxt/druxt.js, origin = your fork
git remote add upstream https://github.com/druxt/druxt.js.git   # if upstream is missing
git fetch upstream 1.0.x
git checkout -b feature/<issue>-<short-description> upstream/1.0.x
```

Fill in the issue number and a short description, and say the full branch name, such as `feature/412-empty-menu`, before you create it. On a clone of druxt/druxt.js itself there is no fork, so use `origin` in place of `upstream`. The branch prefix is `feature/` for fixes and features alike, never `feat/`.

Your work goes on this branch, even when your environment names another branch to push to, such as a hosted session's default branch. Keep commits off the release line and off any shared base branch.

Check that `git config user.name` and `git config user.email` are those of the person you work for. Commits are made under their identity, never an agent's, and the hooks refuse an agent's.

## 3. Write the spec

Skip this for a one-line fix. For anything larger, write a spec in the issue or the pull request description and get it signed off before writing code:

```markdown
## Goal

One sentence: what this changes for a Druxt user.

## Acceptance criteria

- Specific and testable.

## In scope

## Out of scope

## Open questions
```

Out of scope lists what you will leave alone. Keep to it, and raise anything new as a question or a follow-up issue.

## 4. Write the failing test first

Unit tests sit in each package's `test/` directory, beside the source they cover (such as `packages/router/test/router.test.js`). Write the test, then run it and watch it fail for the reason you expect. The tests load built packages (`druxt-test-utils` imports `druxt` from its `dist/` output), so build once first:

```bash
yarn build
yarn test:unit packages/router
```

A test that passes before the fix does not test the fix.

## Ground rules

- The toolchain is pinned to Node 16, Yarn 3, Vue 2.7, Nuxt 2, jest 29 and eslint 7. Leave it alone unless the issue is the upgrade itself.
- Druxt components use the Vue 2 Options API. Advice written for Vue 3 or Nuxt 3/4 (`<script setup>`, composables, Nitro) does not apply here.
- Commits follow Conventional Commits. The scope is the issue number when there is one (`fix(#412): …`, `feat(#412): …`), and otherwise the package name (`fix(router): …`).
- Every `@param` in JSDoc needs a `{type}` and a `- description`. The JSDoc is the published API reference.

Next, write the change, then use the `add-changeset` skill if a published package changed, and the `verify-change` skill before opening a pull request.
