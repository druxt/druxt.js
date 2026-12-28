import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)

/**
 * The changesets command has to start before it can do anything, and a
 * transitive dependency can stop it.
 *
 * human-id 4.2.0 added `type: module` with no exports map. @changesets/write
 * requires it from CommonJS, so `changeset version` died on ERR_REQUIRE_ESM
 * before it read a single changeset. #850 pinned 4.1.3 for that reason and
 * #922 bumped the pin, inside the `^4.1.1` range @changesets/write asks for.
 *
 * This spawns a separate process on purpose. Importing the module here would
 * prove nothing: the failure depends on the Node version doing the requiring,
 * and Node 22 and later load an ES module from `require` quite happily, so an
 * in-process check would pass on a newer Node while the release, which runs on
 * Node 16, still broke.
 */
describe('the changesets command line', () => {
  it('starts, which means every CommonJS require in its graph resolved', () => {
    const bin = require.resolve('@changesets/cli/bin.js')
    let failure
    try {
      execFileSync(process.execPath, [bin, '--version'], { stdio: 'pipe', encoding: 'utf8' })
    } catch (error) {
      failure = `${error.stderr || ''}${error.stdout || ''}`.trim() || error.message
    }
    assert.equal(failure, undefined, `\`changeset --version\` did not start:\n${failure}`)
  })
})

/**
 * `yarn lint:cspell:worktree` is the spelling check to run before a commit, so it has to read the files as they are
 * now. A check of the last commit alone passes while the edit being made has a misspelling in it.
 */
// cspell:ignore mispeling gpgsign
describe('the worktree spelling check', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
  const script = path.join(root, 'scripts/check-cspell.sh')
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' })
  const check = (cwd) => spawnSync('sh', [script], { cwd, encoding: 'utf8' })

  /** A repository with one committed file, and this checkout's installed packages for cspell. */
  const repository = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'druxt-cspell-'))
    git(dir, 'init', '--quiet')
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'))
    fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\nignored.md\n')
    fs.writeFileSync(path.join(dir, 'README.md'), 'A committed file.\n')
    git(dir, 'add', '.gitignore', 'README.md')
    git(dir, 'commit', '--quiet', '--no-verify', '-m', 'docs: a committed file')
    return dir
  }

  // A directory replaced by a file, not staged yet: git still lists the files that were in it.
  it('passes over a deleted file whose directory is now a file', () => {
    const dir = repository()
    try {
      fs.mkdirSync(path.join(dir, 'guide'))
      fs.writeFileSync(path.join(dir, 'guide/page.md'), 'A page.\n')
      git(dir, 'add', 'guide/page.md')
      git(dir, 'commit', '--quiet', '--no-verify', '-m', 'docs: a page')
      fs.rmSync(path.join(dir, 'guide'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'guide'), 'A file where the directory was.\n')
      const clean = check(dir)
      assert.equal(clean.status, 0, clean.stderr)
      // The check still reads what is there.
      fs.appendFileSync(path.join(dir, 'README.md'), 'An edit with a mispeling.\n')
      const result = check(dir)
      assert.notEqual(result.status, 0)
      assert.match(result.stderr, /mispeling/)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  // A directory replaced by a link to another, not staged yet: git still lists the files that were in it, and
  // through the link they are the other directory's files.
  it('passes over the files git lists under a directory that is now a link', () => {
    const dir = repository()
    try {
      fs.mkdirSync(path.join(dir, 'guide'))
      fs.writeFileSync(path.join(dir, 'guide/page.md'), 'A page.\n')
      fs.mkdirSync(path.join(dir, 'manual'))
      fs.writeFileSync(path.join(dir, 'manual/page.md'), 'The manual.\n')
      git(dir, 'add', 'guide/page.md', 'manual/page.md')
      git(dir, 'commit', '--quiet', '--no-verify', '-m', 'docs: a guide and a manual')
      fs.rmSync(path.join(dir, 'guide'), { recursive: true })
      fs.symlinkSync('manual', path.join(dir, 'guide'))
      const clean = check(dir)
      assert.equal(clean.status, 0, clean.stderr)
      // What is behind the link is read once, where it is.
      fs.appendFileSync(path.join(dir, 'manual/page.md'), 'An edit with a mispeling.\n')
      const result = check(dir)
      assert.notEqual(result.status, 0)
      assert.equal(result.stderr.match(/mispeling/g).length, 1, result.stderr)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('reads an edit that is not committed, a staged file and a new file', () => {
    const cases = {
      'an edit to a committed file': (dir) => fs.appendFileSync(path.join(dir, 'README.md'), 'An edit with a mispeling.\n'),
      'a staged file': (dir) => {
        fs.writeFileSync(path.join(dir, 'staged.md'), 'A staged file with a mispeling.\n')
        git(dir, 'add', 'staged.md')
      },
      'a new file': (dir) => fs.writeFileSync(path.join(dir, 'new.md'), 'A new file with a mispeling.\n'),
    }
    for (const [name, change] of Object.entries(cases)) {
      const dir = repository()
      try {
        const clean = check(dir)
        assert.equal(clean.status, 0, `the committed file alone passes: ${clean.stderr}`)
        change(dir)
        const result = check(dir)
        assert.notEqual(result.status, 0, `${name} with a misspelling fails the check`)
        assert.match(result.stderr, /mispeling/, name)
      } finally {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    }
  })

  it('reads a file whose name git would quote, and takes no file name as an option', () => {
    // git writes a name with a double quote in it escaped and in quotes, unless its output is NUL-separated.
    const quoted = repository()
    try {
      fs.writeFileSync(path.join(quoted, 'notes"draft.md'), 'A draft with a mispeling.\n')
      const result = check(quoted)
      assert.notEqual(result.status, 0, 'a file with a quote in its name is read')
      assert.match(result.stderr, /mispeling/)
    } finally {
      fs.rmSync(quoted, { recursive: true, force: true })
    }
    // A name that starts with dashes is a file to copy, not an option that leaves another file out.
    const dashed = repository()
    try {
      fs.writeFileSync(path.join(dashed, '--exclude=README.md'), 'A clean file.\n')
      fs.appendFileSync(path.join(dashed, 'README.md'), 'An edit with a mispeling.\n')
      const result = check(dashed)
      assert.notEqual(result.status, 0, 'README.md is still read')
      assert.match(result.stderr, /README\.md.*mispeling/)
    } finally {
      fs.rmSync(dashed, { recursive: true, force: true })
    }
  })

  it('leaves out a file git ignores and a file deleted from the checkout', () => {
    const dir = repository()
    try {
      fs.writeFileSync(path.join(dir, 'ignored.md'), 'An ignored file with a mispeling.\n')
      fs.writeFileSync(path.join(dir, 'gone.md'), 'A file with a mispeling.\n')
      git(dir, 'add', 'gone.md')
      git(dir, 'commit', '--quiet', '--no-verify', '-m', 'docs: a file that goes')
      fs.rmSync(path.join(dir, 'gone.md'))
      const result = check(dir)
      assert.equal(result.status, 0, result.stderr)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
