# Releasing

The packages publish to npm from `.github/workflows/release.yml`. Nobody runs `npm publish` by hand, with one exception. A package that does not exist on npm yet needs a first publish by hand before trusted publishing can be set up for it. See [One-time setup](#one-time-setup).

| Channel     | npm dist-tag | When it publishes                                          | What it is for                        |
| ----------- | ------------ | ---------------------------------------------------------- | ------------------------------------- |
| Development | `dev`        | A push to a release line that adds or edits a changeset    | Trying unreleased work on a real site |
| Candidate   | `next`       | When you merge that pull request while pre mode is on      | Testing a release before it is stable |
| Stable      | `latest`     | When you merge the pull request that versions the packages | Everyone else                         |

## Development releases

A push to a release line, `1.0.x` today, cuts a snapshot of every package with a pending changeset, and of every package that depends on one of those. A dependent doesn't need a changeset of its own: its released range leaves a snapshot out, so it is rebuilt to pin the snapshot beside it. A package outside that set keeps its released version and is not published again.

The trigger is the changeset files themselves, so a push that changes package code without touching `.changeset/*.md` publishes nothing. A snapshot is cut from whatever changesets are pending at that moment, including ones left from earlier merges. Almost everything depends on `druxt`, so a change to the core republishes the whole set.

A snapshot version reads `0.24.1-dev.20260920004838`: the version the pending changesets add up to, then the tag and a timestamp. Each package pins its sibling packages to the exact snapshot published beside it. One install brings in one coherent set:

```bash
npm install druxt-site@dev
```

A development release does not commit anything, make a git tag or move `latest`.

To use one on a site, see [Use a development release](https://druxtjs.org/how-to/use-development-releases). It also explains how to keep one copy of `druxt` installed.

## Stable releases

1. Merge pull requests that include changesets. See [Changesets](CONTRIBUTING.md#changesets).
2. The workflow opens a pull request titled `chore(release): version packages`, and keeps it up to date. It holds the version bumps and the changelog entries.
3. Merge that pull request when the release is ready. This is the release decision.
4. The push that follows publishes each new version to `latest`. It also pushes a `name@version` tag for each one, with a GitHub Release built from that version's changelog section.

### Release candidates

While `.changeset/pre.json` exists, changesets is in pre mode. The same pull request then versions each package as a prerelease, such as `1.0.0-rc.0`. Merging it publishes them under the `next` dist-tag, and marks each GitHub Release as a pre-release, so `latest` stays on the last stable release in both places.

A candidate's version comes from the pending changesets. Before the first candidate of a major, merge the changesets that give each package its major bump. Leave the pull request that versions the packages open until then. Without them, a fix is versioned as a candidate of the old line, such as `0.26.1-rc.0`.

In pre mode, changesets keeps a changeset's file after it has versioned it, and lists it in `pre.json`. Such a changeset is no longer pending: it cuts no development release and `yarn lint:changesets` leaves it alone.

`yarn changeset pre exit` leaves pre mode. The next merge of that pull request then publishes the stable versions.

A release is the tags and the npm versions, with no release branch to merge into. Step 4 creates a `name@version` tag for each published version, at the commit it was built from, and that tag identifies it.

### When something goes wrong

- **Retrying a failed publish.** Use "re-run failed jobs", which re-downloads the artifact the `version` job already uploaded. Re-running `version` itself fails at its upload step, because `upload-artifact` rejects a duplicate artifact name within a run. Delete the artifact first if you need that job again.
- **A retry that goes red immediately.** npm's read model can trail a publish, so a retry straight after a partial failure may report a conflict for a version that did publish. Retry again rather than intervening.
- **A `latest` that did not move.** A prerelease, such as `1.0.0-rc.0`, is published under the `next` dist-tag and never moves `latest`. npm refuses to publish a prerelease with no tag.
- **A retry of an older candidate.** Publishing moves the `next` dist-tag to the version it publishes. A retry of an earlier candidate's run, after a later candidate is out, takes `next` back to the earlier one. Move it forward again with `npm dist-tag add <package>@<version> next`.
- **A partial set.** The publish order is dependencies first, so a failure part way leaves a registry state no installer can break on. Every published version's siblings are already published or satisfied by their old ranges. A retry publishes what is missing and skips what is not.

## Build and publish jobs

Each channel runs as a build job followed by a publish job.

| Job     | Runs repository code          | Can publish to npm |
| ------- | ----------------------------- | ------------------ |
| Build   | Yes, install scripts included | No                 |
| Publish | No, it checks out nothing     | Yes                |

The build job ends by packing tarballs, and the publish job hands those tarballs to npm. A pull request rehearses the build job only, so code in a pull request never runs with publishing rights.

## The pre-publish gate

`yarn release:check` runs before every publish, on both channels. It refuses a release set when:

- a dependency uses a specifier that only resolves in this repository, such as `workspace:` or `link:`
- an internal range does not include the sibling version in this release
- a package depends on a private sibling
- a version is at or below the one npm already has
- an entry in a package's `files` was not built

`yarn release:check:test` runs its tests.

## One-time setup

Publishing uses npm trusted publishing, so there is no npm token to store or rotate. Until the setup is complete the workflow stops after packing: the tarballs it would have published are attached to the run as an artifact, and nothing reaches npm.

1. On npmjs.com, open each published package, then **Settings**, then **Trusted publisher**. Choose GitHub Actions, and enter the organization `druxt`, the repository `druxt.js` and the workflow filename `release.yml`. Leave the environment empty. Under **Allowed actions**, tick **Allow npm publish**: the workflow publishes directly, and a publisher limited to staged publishing refuses it.
2. Create a GitHub App for the organization with read and write access to **Contents** and **Pull requests**, and install it on this repository. Store its ID as the repository variable `RELEASE_APP_ID` and its private key as the secret `RELEASE_APP_PRIVATE_KEY`. GitHub doesn't run checks on a pull request opened with the workflow's own token, and the release line requires them. Grant the App only **Contents** and **Pull requests**. The workflow requests those two permissions on the token rather than inheriting the installation's.
3. Set the repository variable `NPM_PUBLISH` to `true`.

A package that does not exist on npm yet cannot have a trusted publisher. Publish its first version by hand, then complete step 1 for it.
