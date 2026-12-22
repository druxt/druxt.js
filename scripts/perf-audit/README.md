# Performance audit

Measures the example applications per route and compares each run with the baseline for the environment it runs in.

| Layer         | Metrics                                                                                              | Source                                                                                                                                                                                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend       | requests per server render, cold and warm, by endpoint                                               | the audit's own proxy log (`backend-proxy.mjs`), started by `serve-examples.sh` on port 8890; the examples are built with `BASE_URL` pointed at it, so every backend call in these timings includes one extra local hop |
| Server render | time to first byte, HTML bytes, inline `__NUXT__` bytes, `data-fetch-key` count, status, error state | one fetch per route against `nuxt start`                                                                                                                                                                                |
| Browser       | Lighthouse performance, LCP, CLS, TBT, FCP, requests, bytes, API calls after load                    | Unlighthouse CI                                                                                                                                                                                                         |
| Hydration     | server-rendered Druxt nodes discarded after hydration, layout shift, median of three throttled loads | Chrome over the DevTools protocol, no extra dependency; counts `[data-fetch-key]` nodes present at DOMContentLoaded that are gone once the page settles                                                                 |

## Run it

The audit runs under Node 22. Node 18 also works with `--skip-hydration`. The examples build under Node 16, like the rest of the repository.

    examples/drupal/.devtools/start
    yarn build
    scripts/perf-audit/serve-examples.sh start
    mise exec node@22 -- yarn perf:audit
    scripts/perf-audit/serve-examples.sh stop

`yarn build` and `serve-examples.sh` both run under Node 16. After a run,
`examples/*/.nuxt` is built against the proxy port, not the real backend.
Rebuild the examples before using them for anything else.

druxt-site is measured twice. `druxt-site` is the example as it is built, without the content cache, so its
counts are what a render asks Drupal for.

`druxt-site-cached` is the same example built with
`DRUXT_CACHE_CONTENT=true`, into `.nuxt-cached`. Its counts are what is left once the server cache has responded,
and a warm render should not send any requests. Every layer runs for it, the browser ones too. The server gets a
cached response sooner, which moves when the page paints. Lighthouse has scored a layout shift with the cache on where it
scored none without it.

Flags: `--example <name>` (repeatable), `--skip-lighthouse`, `--skip-hydration`, `--update-baseline`, `--out <dir>`.

The Lighthouse and hydration layers need `CHROME_PATH`. The hydration layer also needs Node 22 for its WebSocket client.

Reports are written to `.perf/<timestamp>/report.md` and `report.json`.

## Budgets

A breach exits 1. The CI jobs are advisory. A breach marks the job and the comment without blocking a merge. The values are in `config.mjs`.

| Budget                                   | Breach means                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------ |
| Backend requests per render may not rise | a server render makes more calls to Drupal than the baseline did               |
| API calls after load may not rise        | the browser fetches data again that the server already rendered                |
| Discarded nodes may not rise             | the browser throws away server-rendered Druxt components and builds them again |
| Performance may drop at most 10 points   | the Lighthouse score fell further than its run to run noise                    |
| Inline payload may grow at most 10%      | the `__NUXT__` state in the HTML grew                                          |
| Every route answers 200 with no error    | a route failed to render                                                       |

## Reading the numbers

- Backend requests, API calls after load, discarded nodes and payload bytes are counts. They came out the same on a laptop and on both CI runners, so a change in one of them is a change in the code.
- The Lighthouse score, the paint timings and time to first byte depend on the machine and move between identical runs. Compare them only within one environment, and look for a change on several routes before trusting it.
- Layout shift on druxt-site flips between runs of the same code until the hydration problem in [#837](https://github.com/druxt/druxt.js/issues/837) is fixed. It makes up a quarter of the Lighthouse score, so the druxt-site performance budget can breach with no code change. Read the counts on those routes.
- Warm equals cold on every route today, because the server does not cache anything between renders.

## Refreshing the CI baselines

`perf/baseline.github.json` and `perf/baseline.gitlab.json` refresh themselves. A push to a
release line such as `1.0.x` runs the audit with the baseline update switched on. If the numbers
moved, it opens a pull/merge request with only that file changed. Merging it is the only manual
step.

Without this, a fix already on the release line keeps looking like an improvement made by the
next pull request the audit runs against. The comment diffs against the committed baseline,
however old it is.

"The numbers moved" means a count, a state or a byte count past 1%, never a timing or a
Lighthouse score. Those differ between runs of one commit, so refreshing on them would raise a
pull request after every merge and say nothing. `baseline-changed.mjs` decides, and
`baseline.mjs` lists which metric is which. A merge that shifts only timings leaves the
committed timings where they are, so refresh the whole file by hand (see below) when those are
the numbers being read.

A refresh's own merge does not queue another refresh. The guard is the `chore(perf-audit):`
commit prefix, so do not reuse it for anything else.

`perf/baseline.local.json` has no CI runner behind it, so nothing refreshes it automatically.
Update it yourself before a release, or once you accept a change:
`mise exec node@22 -- yarn perf:audit --update-baseline`. The flag writes the run's numbers
into the baseline, so to re-measure a change against the old baseline, run the audit without it.

## Each release

1. Run the audit on the release candidate.
2. Read the deltas against the previous release.
3. Merge any open baseline-refresh pull/merge request, and refresh
   `perf/baseline.local.json` yourself (see above).

## One baseline per environment

Lighthouse scores and timings depend on the machine, so a run is only compared with a baseline recorded in the same environment.

| Environment | Baseline                    | Chosen when          |
| ----------- | --------------------------- | -------------------- |
| `local`     | `perf/baseline.local.json`  | nothing else matches |
| `github`    | `perf/baseline.github.json` | `GITHUB_ACTIONS`     |
| `gitlab`    | `perf/baseline.gitlab.json` | `GITLAB_CI`          |

`PERF_AUDIT_ENV` overrides the name, for a machine that needs its own baseline. An environment with no baseline yet reports its numbers without deltas or breaches.

A push to a release line refreshes the CI baselines on its own (see "Refreshing the CI
baselines" above). To update one by hand instead, run the GitHub workflow with `update_baseline`
ticked, or play the gitlab job with `PERF_AUDIT_UPDATE_BASELINE=true`. Either way the job keeps
`perf/` in its artifact. Download the file and commit it yourself if the automatic pull/merge
request did not cover what you needed.

In CI the gitlab `perf:audit` job and the GitHub `Performance audit` workflow do the same and keep `.perf/` as an artifact. On GitHub, add the `perf-audit` label to a pull request to run it on that branch. Once the workflow is on the default branch, `Run workflow` also starts it, with optional example and skip-Lighthouse inputs.

## Comments on the merge request

A run started from the pipeline of a merge request comments the summary on it. This needs
`GITLAB_API_TOKEN` set as a masked CI variable holding a token with `api` scope. The other scripts that comment on
merge requests use the same variable.

A run on GitHub comments on its pull request using the workflow's own token. A run started by the label takes the
pull request number from its ref. A run started with `Run workflow` looks for an open pull request on the branch.

Either way a later run edits the same comment instead of adding a new one. Commenting never fails the job.

A GitHub run also writes the summary to its run page. GitHub gives a run on a pull request from a fork a read-only token, so the comment is refused there and the run page is where to read the result.
