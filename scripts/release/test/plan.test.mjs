import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, it } from 'node:test'
import { altersPublished, checkPlan, closingKeywords, currentMilestone, hasChangeset, shippedDepChanges } from '../plan.mjs'
import { helpFor } from '../plan-help.mjs'

const dirs = ['blocks', 'druxt', 'menu', 'router']
const open = ['0.25.0', '0.26.0', '1.0.0', '1.1.0', '2.0.0', '2.1.0']
const conforming = {
  files: ['packages/menu/src/stores/menu.js', '.changeset/brave-moons-wave.md'],
  milestone: '0.25.0',
  issues: [838],
  openMilestones: open,
  baseBranch: '0.x',
  dirs,
}

describe('altersPublished', () => {
  it('is true for the source of a published package', () => {
    assert.equal(altersPublished(['packages/menu/src/index.js'], dirs), true)
  })

  it('is false for a private package, which never reaches a release', () => {
    assert.equal(altersPublished(['packages/docgen/src/index.js'], dirs), false)
  })

  it('is false for a README, because a wording fix is not a release', () => {
    assert.equal(altersPublished(['packages/menu/README.md'], dirs), false)
  })

  it('is false for tests, CI and documentation', () => {
    const files = ['packages/menu/test/index.test.js', '.github/workflows/ci.yml', 'RELEASING.md']
    assert.equal(altersPublished(files, dirs), false)
  })
})

describe('shippedDepChanges', () => {
  const one = (path, before, after) => [{ path, before, after }]

  it('reports a bumped dependency of a published package', () => {
    const changes = shippedDepChanges(
      one('packages/menu/package.json', { dependencies: { axios: '0.33.0' } }, { dependencies: { axios: '0.34.0' } }),
      dirs
    )
    assert.deepEqual(changes, [{ pkg: 'menu', section: 'dependencies', name: 'axios', from: '0.33.0', to: '0.34.0' }])
  })

  it('reports a moved peer range, the axios pin that drifted twice', () => {
    const changes = shippedDepChanges(
      one(
        'packages/druxt/package.json',
        { peerDependencies: { axios: '0.28.0', consola: '*' } },
        { peerDependencies: { axios: '0.34.0', consola: '*' } }
      ),
      dirs
    )
    assert.equal(changes.length, 1)
    assert.equal(changes[0].section, 'peerDependencies')
  })

  it('ignores devDependencies, which never reach an install', () => {
    const changes = shippedDepChanges(
      one('packages/menu/package.json', { devDependencies: { lodash: '^4.17.21' } }, { devDependencies: { lodash: '^4.18.1' } }),
      dirs
    )
    assert.deepEqual(changes, [])
  })

  it('ignores a private package and the root manifest', () => {
    const priv = one('packages/docgen/package.json', { dependencies: { yargs: '1' } }, { dependencies: { yargs: '2' } })
    assert.deepEqual(shippedDepChanges(priv, dirs), [])
    const root = one('package.json', { dependencies: { semver: '1' } }, { dependencies: { semver: '2' } })
    assert.deepEqual(shippedDepChanges(root, dirs), [])
  })

  it('reports an added and a removed dependency', () => {
    const added = shippedDepChanges(one('packages/menu/package.json', {}, { dependencies: { axios: '0.34.0' } }), dirs)
    assert.deepEqual(added, [{ pkg: 'menu', section: 'dependencies', name: 'axios', from: null, to: '0.34.0' }])
    const gone = shippedDepChanges(one('packages/menu/package.json', { dependencies: { axios: '0.34.0' } }, {}), dirs)
    assert.deepEqual(gone, [{ pkg: 'menu', section: 'dependencies', name: 'axios', from: '0.34.0', to: null }])
  })

  it('treats a missing side as an empty contract rather than throwing', () => {
    assert.deepEqual(shippedDepChanges(one('packages/menu/package.json', null, null), dirs), [])
  })
})

describe('checkPlan and shipped dependencies', () => {
  const depBump = {
    files: ['packages/druxt/package.json', 'yarn.lock'],
    manifests: [
      {
        path: 'packages/druxt/package.json',
        before: { peerDependencies: { axios: '0.28.0' } },
        after: { peerDependencies: { axios: '0.34.0' } },
      },
    ],
    milestone: '0.25.0',
    issues: [838],
    openMilestones: open,
    baseBranch: '0.x',
    dirs,
  }

  it('wants a changeset for a dependency bump that moves no source file', () => {
    const problems = checkPlan(depBump)
    assert.deepEqual(
      problems.map((problem) => problem.code),
      ['shipped-deps', 'no-changeset']
    )
    assert.match(problems[0].message, /peerDependencies: axios 0\.28\.0 -> 0\.34\.0/)
  })

  it('names what tripped the gate even when the changeset is already there', () => {
    // The refusal is about a missing issue, but a dependency range moves no
    // source file, so without this the reader cannot tell what engaged it.
    const problems = checkPlan({ ...depBump, files: [...depBump.files, '.changeset/brave-moons-wave.md'], issues: [] })
    assert.deepEqual(
      problems.map((problem) => problem.code),
      ['shipped-deps', 'no-issue']
    )
    assert.match(problems[0].message, /druxt \(peerDependencies: axios/)
  })

  it('stays silent on a dependency change that carries all three', () => {
    // The context line is not a problem of its own, or a conforming
    // dependency bump would exit 1 on it.
    assert.deepEqual(checkPlan({ ...depBump, files: [...depBump.files, '.changeset/brave-moons-wave.md'] }), [])
  })

  it('passes once that bump carries a changeset', () => {
    assert.deepEqual(checkPlan({ ...depBump, files: [...depBump.files, '.changeset/brave-moons-wave.md'] }), [])
  })

  const versionManifests = [
    {
      path: 'packages/blocks/package.json',
      before: { dependencies: { druxt: '^0.24.0' } },
      after: { dependencies: { druxt: '^0.25.0' } },
    },
  ]

  it("leaves the release's own version pull request alone, whose internal ranges all move", () => {
    const problems = checkPlan({
      ...depBump,
      files: ['packages/blocks/package.json', 'packages/blocks/CHANGELOG.md'],
      manifests: versionManifests,
      milestone: null,
      issues: [],
      headBranch: 'changeset-release/0.x',
    })
    assert.deepEqual(problems, [])
  })

  it('wants a changelog too, so that naming a branch is not enough to be waived', () => {
    const problems = checkPlan({
      ...depBump,
      files: ['packages/blocks/package.json'],
      manifests: versionManifests,
      milestone: null,
      issues: [],
      headBranch: 'changeset-release/0.x',
    })
    assert.deepEqual(
      problems.map((problem) => problem.code),
      ['shipped-deps', 'no-changeset', 'no-issue', 'no-milestone']
    )
  })

  it('still answers for source, however the branch is named', () => {
    const problems = checkPlan({
      ...depBump,
      files: ['packages/druxt/src/client.js', 'packages/blocks/package.json', 'packages/blocks/CHANGELOG.md'],
      manifests: versionManifests,
      headBranch: 'changeset-release/0.x',
    })
    assert.deepEqual(
      problems.map((problem) => problem.code),
      ['no-changeset']
    )
  })

  it('names the dependency changes even when source moved as well', () => {
    const problems = checkPlan({ ...depBump, files: ['packages/druxt/src/client.js', 'packages/druxt/package.json'] })
    assert.deepEqual(
      problems.map((problem) => problem.code),
      ['shipped-deps', 'no-changeset']
    )
    assert.match(problems[0].message, /peerDependencies: axios 0\.28\.0 -> 0\.34\.0/)
  })

  it('is silent when no manifest is passed at all', () => {
    assert.deepEqual(checkPlan({ ...depBump, files: ['RELEASING.md'], manifests: undefined }), [])
  })
})

describe('hasChangeset', () => {
  it('ignores the changeset directory README', () => {
    assert.equal(hasChangeset(['.changeset/README.md']), false)
    assert.equal(hasChangeset(['.changeset/brave-moons-wave.md']), true)
  })
})

describe('currentMilestone', () => {
  it('is the lowest open milestone sharing the line major', () => {
    assert.equal(currentMilestone(open, '0.x'), '0.25.0')
    assert.equal(currentMilestone(open, '1.0.x'), '1.0.0')
    assert.equal(currentMilestone(open, '2.0.x'), '2.0.0')
  })

  it('orders numerically rather than as strings', () => {
    assert.equal(currentMilestone(['0.9.0', '0.10.0'], '0.x'), '0.9.0')
    assert.equal(currentMilestone(['1.2.0', '1.10.0', '1.3.0'], '1.0.x'), '1.2.0')
  })

  it('advances on its own once a milestone closes', () => {
    assert.equal(currentMilestone(['0.26.0', '1.0.0'], '0.x'), '0.26.0')
  })

  it('is null for a branch with no major, and for a major with none open', () => {
    assert.equal(currentMilestone(open, 'feature/thing'), null)
    assert.equal(currentMilestone(open, '9.x'), null)
  })
})

describe('checkPlan', () => {
  it('passes a conforming pull request', () => {
    assert.deepEqual(checkPlan(conforming), [])
  })

  it('leaves alone anything that does not alter a published package', () => {
    const files = ['RELEASING.md', '.github/workflows/ci.yml', 'packages/docgen/src/index.js']
    const problems = checkPlan({ ...conforming, files, milestone: null, issues: [] })
    assert.deepEqual(problems, [], 'documentation, CI and private packages are not gated')
  })

  it('refuses a published change with no changeset', () => {
    const problems = checkPlan({ ...conforming, files: ['packages/menu/src/index.js'] })
    assert.equal(problems.length, 1)
    assert.match(problems[0].message, /no changeset/)
  })

  it('refuses a published change with no linked issue', () => {
    const problems = checkPlan({ ...conforming, issues: [] })
    assert.equal(problems.length, 1)
    assert.match(problems[0].message, /no linked issue/)
  })

  it('refuses a published change with no milestone, and names the current one', () => {
    const problems = checkPlan({ ...conforming, milestone: null })
    assert.equal(problems.length, 1)
    assert.match(problems[0].message, /0\.25\.0/)
  })

  it('refuses a later milestone, because it would ride along in this release', () => {
    const problems = checkPlan({ ...conforming, milestone: '0.26.0' })
    assert.equal(problems.length, 1)
    assert.match(problems[0].message, /put it in 0\.25\.0/)
  })

  it('carries a code per problem, so a host can offer the right help', () => {
    const problems = checkPlan({
      ...conforming,
      files: ['packages/menu/src/index.js'],
      milestone: null,
      issues: [],
    })
    assert.deepEqual(problems.map((p) => p.code).sort(), ['no-changeset', 'no-issue', 'no-milestone'])
  })

  it('names the current milestone on the problem, so help can pre-fill it', () => {
    const [problem] = checkPlan({ ...conforming, milestone: null })
    assert.equal(problem.current, '0.25.0')
  })

  it('names it on the missing-issue problem too, so the new issue lands on it', () => {
    const [problem] = checkPlan({ ...conforming, issues: [] })
    assert.equal(problem.code, 'no-issue')
    assert.equal(problem.current, '0.25.0')
  })

  it('reports every problem at once rather than one per run', () => {
    const problems = checkPlan({
      ...conforming,
      files: ['packages/menu/src/index.js'],
      milestone: null,
      issues: [],
    })
    assert.equal(problems.length, 3)
  })
})

describe('helpFor', () => {
  const ctx = {
    repoUrl: 'https://github.com/druxt/druxt.js',
    title: 'fix: a thing',
    body: 'why',
    number: '42',
  }

  it('tells you the command for a missing changeset', () => {
    assert.match(helpFor({ code: 'no-changeset' }, { ...ctx, host: 'github' }), /yarn changeset/)
  })

  it('pre-fills the issue, on the right milestone, for GitHub', () => {
    const help = helpFor({ code: 'no-issue', current: '0.25.0' }, { ...ctx, host: 'github' })
    assert.match(help, /issues\/new\?title=fix%3A\+a\+thing|issues\/new\?title=fix%3A%20a%20thing/)
    assert.match(help, /milestone=0\.25\.0/)
  })

  it('uses GitLab’s own query shape', () => {
    const help = helpFor(
      { code: 'no-issue', current: '0.25.0' },
      { ...ctx, host: 'gitlab', repoUrl: 'http://example/druxt/druxt.js', milestoneId: '7' }
    )
    assert.match(help, /\/-\/issues\/new\?issue\[title\]=/)
    assert.match(help, /issue\[milestone_id\]=7/)
  })

  it('points at the right place to set a milestone, per host', () => {
    assert.match(helpFor({ code: 'no-milestone', current: '0.25.0' }, { ...ctx, host: 'github' }), /\/pull\/42/)
    assert.match(
      helpFor({ code: 'no-milestone', current: '0.25.0' }, { ...ctx, host: 'gitlab' }),
      /\/-\/merge_requests\/42\/edit/
    )
  })

  it('says what to do when no milestone matches the line at all', () => {
    assert.match(helpFor({ code: 'no-milestone', current: null }, { ...ctx, host: 'github' }), /Create one/)
  })
})

describe('closingKeywords', () => {
  it('reads the issues a description closes, once each, and no bare mention', () => {
    assert.deepEqual(closingKeywords('Part of #693. Closes #979.\n\nFixes: #12, resolved #979 and closes druxt/druxt.js#40. See #7.'), [979, 12, 40])
    assert.deepEqual(closingKeywords('Part of #693 and #979. Discloses #5.'), [])
    assert.deepEqual(closingKeywords(undefined), [])
  })

  // The host reads a keyword in none of these: the pull request template's own example sits in a comment.
  it('reads no keyword in a comment or in code', () => {
    const template = fs.readFileSync(new URL('../../../.github/PULL_REQUEST_TEMPLATE.md', import.meta.url), 'utf8')
    assert.match(template, /Resolves: #1337/)
    assert.deepEqual(closingKeywords(template), [])
    assert.deepEqual(closingKeywords('Text <!-- Closes #5 --> and `Fixes #6`.\n\n```\nResolves #7\n```\n\nCloses #9'), [9])
    assert.deepEqual(closingKeywords('<!--\nResolves: #1\n-->\n\nResolves: #2'), [2])
    assert.deepEqual(closingKeywords('~~~text\nCloses #3\n~~~\nFixes #4'), [4])
    assert.deepEqual(closingKeywords('A comment that ends the other way <!-- Closes #5 --!> Closes #6'), [6])
    assert.deepEqual(closingKeywords('A comment that never ends <!-- Closes #5'), [])
    assert.deepEqual(closingKeywords('A span of two backticks ``Closes #5 ` `` and closes #6'), [6])
  })

  // What only looks like code is prose.
  it('reads a keyword beside a lone backtick, and after a fence that has closed', () => {
    assert.deepEqual(closingKeywords('A lone backtick ` and closes #7'), [7])
    assert.deepEqual(closingKeywords('```js\nconst a = 1\n```\n\nCloses #8'), [8])
  })

  // A backslash before a backtick or a `<` makes it a character of the prose, and no start of a span or a comment.
  it('reads a keyword beside an escaped backtick or an escaped comment mark', () => {
    assert.deepEqual(closingKeywords('A literal \\` character. Closes #979. Another \\` character.'), [979])
    assert.deepEqual(closingKeywords('An escaped \\<!-- opens no comment. Closes #5 -->'), [5])
    // In a span a backslash is a backslash: the span ends at its backtick.
    assert.deepEqual(closingKeywords('A span that ends in a backslash `\\` and closes #6'), [6])
  })

  // A code span ends in its own paragraph. A backtick with none after it there is a character.
  it('ends a code span at the end of its paragraph', () => {
    assert.deepEqual(closingKeywords('A lone ` backtick.\n\nCloses #979, and run `yarn` after.'), [979])
    assert.deepEqual(closingKeywords('A lone ` backtick.\n  \nCloses #979, and run `yarn` after.'), [979])
    // One line ending is no end of a paragraph: the span goes on over it.
    assert.deepEqual(closingKeywords('A span `that goes\nCloses #5 on` and closes #6'), [6])
  })

  it('reads a description with Windows line endings as it reads one without', () => {
    assert.deepEqual(closingKeywords('~~~\r\nexample\r\n~~~\r\n\r\nCloses #979'), [979])
    assert.deepEqual(closingKeywords('~~~\r\nCloses #1\r\n~~~\r\n\r\n<!--\r\nCloses #2\r\n-->\r\n'), [])
  })

  // Four spaces after a blank line are a code block, unless the text above is a list item, whose second
  // paragraph is written the same way. A paragraph's own next line can be indented too.
  it('reads no keyword in an indented code block, and reads one in a list item or a wrapped paragraph', () => {
    assert.deepEqual(closingKeywords('An example:\n\n    Closes #5\n    Closes #50\n\nCloses #6'), [6])
    assert.deepEqual(closingKeywords('    Closes #5\n\nCloses #6'), [6])
    assert.deepEqual(closingKeywords('An example:\n\n\tCloses #5\n\nCloses #6'), [6])
    assert.deepEqual(closingKeywords('- A list item.\n\n    Closes #7'), [7])
    assert.deepEqual(closingKeywords('1. A list item.\n\n    Closes #7'), [7])
    assert.deepEqual(closingKeywords('A paragraph that goes on\n    and closes #8'), [8])
  })
})

describe('checkPlan, for a base that is not the default branch', () => {
  // The host links an issue from a closing keyword only when the base is the default branch.
  const stacked = { ...conforming, issues: [], milestone: '2.0.0', baseBranch: '2.0.x', defaultBranch: '0.x' }

  it('takes the issue from a closing keyword in the description', () => {
    assert.deepEqual(checkPlan({ ...stacked, body: 'Part of #693. Closes #979.' }), [])
  })

  it('still asks for an issue when the description closes none', () => {
    assert.deepEqual(checkPlan({ ...stacked, body: 'Part of #693 and #979.' }).map((problem) => problem.code), ['no-issue'])
  })

  it('reads no keyword on the default branch, where the link is what counts', () => {
    assert.deepEqual(checkPlan({ ...conforming, issues: [], defaultBranch: '0.x', body: 'Closes #979.' }).map((problem) => problem.code), ['no-issue'])
  })
})
