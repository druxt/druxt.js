---
name: verify-change
description: Runs the druxt.js verification gate (lint, build, typecheck, tests and the checks for whatever else changed) and reports the real results. Use when a druxt.js lint, build or test check fails or when asked what to check after a change. Also use it before a commit, before opening or updating a pull request, and before saying a change is done. For a failing skill check, use write-skill.
---

# Verify a change

A change is done when the checks CI runs have passed on your machine, in this session, and you can show the output. A check you have not run has not passed.

## The gate

Run it from the repository root, in this order, for every change:

```bash
yarn lint && yarn build && yarn typecheck && yarn test
```

`yarn build` must produce `dist/` output for every package this line has. It has none yet, and the build then passes with no output. CI builds before it runs the tests, so do the same.

## Checks for what changed

| What changed                                                                                                       | Also run                                                        |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| Any Markdown, including changesets                                                                                 | `yarn lint:md`, `yarn lint:prose`, `yarn lint:cspell`           |
| Source comments or JSDoc                                                                                           | `yarn lint:prose`, `yarn lint:cspell`                           |
| `package.json` or `yarn.lock`                                                                                      | `yarn install --immutable`, `yarn lint:knip`, `yarn lint:audit` |
| `renovate.json`                                                                                                    | `yarn lint:renovate`                                            |
| `.agents/skills/` or `AGENTS.md`                                                                                   | `yarn lint:skills`                                              |
| `scripts/release`                                                                                                  | `yarn release:check:test`                                       |
| `scripts/perf-audit`                                                                                               | `(cd scripts/perf-audit && node --test test/*.test.mjs)`        |
| `examples/drupal`, `test/standalone`, the standalone project in `vitest.config.ts` or the `test:standalone` script | `yarn test:standalone`, against a backend (see below)           |

The standalone tests need a Drupal backend. Start the example one with `(cd examples/drupal && make build)`, then run `DRUXT_BASE_URL=$(cd examples/drupal && .devtools/info site-url) yarn test:standalone`. CI runs them in a job of its own, so the gate above doesn't cover them. If you can't start a backend, say in your report that the standalone tests were not run.

The examples are not ported to the 2.x line yet, so no end-to-end test runs, in CI or locally, until they are.

## Failing checks

- Fix the cause. Leave the check, its configuration and its threshold as they are.
- When a test fails because behaviour changed, fix the code, not the test. Change an assertion only for a change that is meant to happen, and confirm that first: read the whole commit message, and ask its author when the change isn't yours.
- Leave uncommitted work you didn't make in place. Ask before running `git restore`, `git checkout -- .` or `git clean` on it, and wait for the answer.
- Never skip the git hooks, delete or skip a test, or add an `eslint-disable` comment to get a check to pass.
- If a check is wrong, fix the check in a separate commit and say why in the pull request.
- If it also fails on a clean release line, it is not your change's failure. Say so, with the output from both runs.

## Commits

The `pre-commit`, `commit-msg` and `pre-push` hooks run a subset of these checks. Let them run. Commit under the git identity of the person you work for. Leave AI attribution out of the message, such as a `Co-Authored-By: Claude` trailer or a session link. `yarn lint:commit --from upstream/2.0.x --to HEAD` checks the messages on the branch.

## Report

State each command and its result, with the failing output when there is any. Write "the gate passed" only after it has passed in this session. When you could not run a check, name it and say why.
