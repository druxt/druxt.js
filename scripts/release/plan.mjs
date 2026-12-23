import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

/**
 * Plan conformance for a pull request.
 *
 * A change that alters a published package has to be part of the plan: a
 * changeset so it reaches a release, an issue so the work is tracked, and the
 * current milestone so it reaches the release it was planned for. Everything
 * else is left alone, because gating documentation, CI or a private package
 * only teaches people to work around the gate.
 */

/** Directory names under packages/ whose package.json is not private. */
export const publishedDirs = (root) =>
  fs
    .readdirSync(path.join(root, 'packages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) => {
      const manifest = path.join(root, 'packages', entry.name, 'package.json')
      if (!fs.existsSync(manifest)) return false
      return JSON.parse(fs.readFileSync(manifest, 'utf8')).private !== true
    })
    .map((entry) => entry.name)

/**
 * Whether these changed files alter what a published package ships.
 *
 * Source only. A README publishes too, but a wording fix is not a release, and
 * treating it as one is how a gate loses the room.
 */
export const altersPublished = (files, dirs) =>
  files.some((file) => dirs.some((dir) => file.startsWith(`packages/${dir}/src/`)))

/** Dependency sections whose contents reach a consumer's install. */
const shippedSections = ['dependencies', 'peerDependencies', 'optionalDependencies']

/**
 * Shipped dependency changes in published packages, as
 * `[{ pkg, section, name, from, to }]`.
 *
 * A bumped range reaches consumers without a single source file moving, so a
 * path check cannot see it. devDependencies are deliberately absent: they never
 * reach an install, which is why a bumped linter is not a release.
 *
 * `manifests` carries each changed package.json as `{ path, before, after }`,
 * either side being null where the file did not exist.
 */
export const shippedDepChanges = (manifests, dirs) => {
  const changes = []
  for (const { path: file, before, after } of manifests) {
    const dir = /^packages\/([^/]+)\/package\.json$/.exec(file)?.[1]
    if (dir === undefined || !dirs.includes(dir)) continue
    for (const section of shippedSections) {
      const from = before?.[section] ?? {}
      const to = after?.[section] ?? {}
      for (const name of new Set([...Object.keys(from), ...Object.keys(to)])) {
        if (from[name] === to[name]) continue
        changes.push({ pkg: dir, section, name, from: from[name] ?? null, to: to[name] ?? null })
      }
    }
  }
  return changes
}

/** `druxt (peerDependencies: axios 0.28.0 -> 0.34.0)`, for a refusal worth acting on. */
const describeDepChanges = (changes) =>
  changes
    .map(({ pkg, section, name, from, to }) => `${pkg} (${section}: ${name} ${from ?? 'absent'} -> ${to ?? 'absent'})`)
    .join(', ')

/**
 * Whether this is the release's own version pull request.
 *
 * Changesets rewrites every internal dependency range when it versions
 * packages, so the release would otherwise fail the shipped-dependency rule,
 * and a gate that blocks releases is worse than no gate at all.
 *
 * A branch name is not evidence, because anyone can pick one, so this also
 * wants a changelog write, which only versioning produces. Even then it waives
 * the dependency rule alone: a branch named like a release still answers for
 * the source it changes.
 */
const isVersionPullRequest = (headBranch, files) =>
  (headBranch ?? '').startsWith('changeset-release/') &&
  files.some((file) => /^packages\/[^/]+\/CHANGELOG\.md$/.test(file))

/** A changeset, ignoring the directory's own README. */
export const hasChangeset = (files) =>
  files.some((file) => file.startsWith('.changeset/') && file.endsWith('.md') && !file.endsWith('/README.md'))

/**
 * The milestone a release line is currently working towards: the lowest open
 * one sharing the line's major. Computed rather than declared, because a line
 * moves on to the next milestone every release and a declaration goes stale
 * silently, gating against the wrong one while appearing to work.
 */
export const currentMilestone = (openTitles, branch) => {
  const major = /^(\d+)\./.exec(branch)?.[1]
  if (major === undefined) return null
  const key = (title) => title.split('.').map((part) => Number.parseInt(part, 10) || 0)
  const candidates = openTitles
    .filter((title) => /^\d+\.\d+\.\d+$/.test(title) && title.startsWith(`${major}.`))
    .sort((a, b) => {
      const [x, y] = [key(a), key(b)]
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
    })
  return candidates[0] ?? null
}

/**
 * A description without what its reader never sees as prose: HTML comments,
 * fenced and indented code, and code spans. The host reads a closing keyword
 * in none of them, and the pull request template's own example sits in a
 * comment.
 *
 * Read from left to right, as Markdown reads them, so a backtick in a comment
 * opens no span and a comment mark in a span opens no comment. A backslash
 * before a backtick or a `<` makes it a character of the prose. It is scanned
 * by hand: this script runs before the project's packages are installed, and
 * a pattern for an HTML comment misses endings a browser accepts.
 *
 * An indented block is code when a blank line, or the start of the text, is
 * above it. Under a list item the same indent is the item's next paragraph,
 * which is prose, so a block there is read. That errs towards reading a
 * keyword, and only a Markdown parser could tell the two apart.
 *
 * @param {string} body - The description, as Markdown.
 * @returns {string} The description with a space where each was.
 */
const proseOf = (body) => {
  // Windows line endings read as Unix ones, so a fence closes on either.
  const source = String(body ?? '').replace(/\r\n?/g, '\n')
  const fenceAt = /[ ]{0,3}(`{3,}|~{3,})([^\n]*)/y
  const lineAt = /([^\n]*)(?:\n|$)/y
  const listItem = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?: |$)/
  let prose = ''
  let at = 0
  // What an indented block needs above it: a blank line, and no list item as the last text before that.
  let blankAbove = true
  let underList = false
  while (at < source.length) {
    if (at === 0 || source[at - 1] === '\n') {
      fenceAt.lastIndex = at
      const open = fenceAt.exec(source)
      // A backtick fence has no backtick in the rest of its line: that is a code span.
      if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
        at = afterFence(source, fenceAt.lastIndex, open[1])
        prose += ' '
        blankAbove = false
        underList = false
        continue
      }
      lineAt.lastIndex = at
      const line = lineAt.exec(source)[1]
      const indented = /^(?: {4}|\t| {1,3}\t)/.test(line)
      if (line.trim() === '') {
        blankAbove = true
      } else if (indented && blankAbove && !underList) {
        // The block goes on over blank lines, to the next line that is not indented.
        at = afterIndented(source, at)
        prose += '\n'
        continue
      } else {
        if (!indented) underList = listItem.test(line)
        blankAbove = false
      }
    }
    if (source[at] === '\\' && at + 1 < source.length && /[!-/:-@[-`{-~]/.test(source[at + 1])) {
      // An escaped mark is itself, and starts nothing.
      prose += source[at + 1]
      at += 2
      continue
    }
    if (source.startsWith('<!--', at)) {
      at = afterComment(source, at + 4)
      prose += ' '
      continue
    }
    if (source[at] === '`') {
      let length = 1
      while (source[at + length] === '`') length += 1
      const close = closingRun(source, at + length, length)
      // A run with no run of its own length after it is so many backticks, and no span.
      prose += close < 0 ? source.slice(at, at + length) : ' '
      at = close < 0 ? at + length : close + length
      continue
    }
    prose += source[at]
    at += 1
  }
  return prose
}

/** Where the text goes on after an indented block: at the first line after it that has text and no indent. */
const afterIndented = (source, from) => {
  const lineAt = /([^\n]*)(?:\n|$)/y
  let at = from
  let end = from
  while (at < source.length) {
    lineAt.lastIndex = at
    const line = lineAt.exec(source)[1]
    if (line.trim() !== '' && !/^(?: {4}|\t| {1,3}\t)/.test(line)) break
    at = lineAt.lastIndex
    // Blank lines after the block are no part of it: the text goes on after them, with a blank line above.
    if (line.trim() !== '') end = at
  }
  return end
}

/** Where the text goes on after a fenced block: past its closing fence, or at the end when it has none. */
const afterFence = (source, from, fence) => {
  const closing = /[ ]{0,3}(`{3,}|~{3,})[ \t]*(?:\n|$)/y
  for (let line = source.indexOf('\n', from); line >= 0; line = source.indexOf('\n', line + 1)) {
    closing.lastIndex = line + 1
    const close = closing.exec(source)
    if (close && close[1][0] === fence[0] && close[1].length >= fence.length) return closing.lastIndex
  }
  return source.length
}

/** Where the text goes on after an HTML comment: past `-->` or `--!>`, or at the end when it has neither. */
const afterComment = (source, from) => {
  // `<!-->` and `<!--->` are whole comments.
  if (source.startsWith('>', from)) return from + 1
  if (source.startsWith('->', from)) return from + 2
  const ends = ['-->', '--!>'].map((end) => [source.indexOf(end, from), end.length]).filter(([index]) => index >= 0)
  if (ends.length === 0) return source.length
  const [index, length] = ends.reduce((first, end) => (end[0] < first[0] ? end : first))
  return index + length
}

/** The start of the next run of exactly `length` backticks in the same paragraph, or -1. */
const closingRun = (source, from, length) => {
  // A blank line ends the paragraph, and a span with it.
  const blank = /\n[ \t]*\n/g
  blank.lastIndex = from
  const end = blank.exec(source)?.index ?? source.length
  for (let at = source.indexOf('`', from); at >= 0 && at < end; at = source.indexOf('`', at)) {
    let run = 1
    while (source[at + run] === '`') run += 1
    if (run === length) return at
    at += run
  }
  return -1
}

/**
 * The issues a description closes with a keyword, such as `Closes #123`, once
 * each. A bare mention such as `Part of #123` closes nothing, and neither
 * does a keyword in a comment or in code.
 */
export const closingKeywords = (body) => {
  const pattern = /(?<![\w-])(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+(?:[\w.-]+\/[\w.-]+)?#(\d+)/gi
  return [...new Set([...proseOf(body).matchAll(pattern)].map((match) => Number(match[1])))]
}

/**
 * Problems with a change, as `{ code, message }`. Empty means it conforms.
 *
 * The code lets each host offer the right help, because a pre-filled link is
 * the difference between a refusal someone acts on and one they argue with.
 */
export const checkPlan = ({ files, manifests, milestone, issues, body, defaultBranch, openMilestones, baseBranch, headBranch, dirs }) => {
  const deps = isVersionPullRequest(headBranch, files) ? [] : shippedDepChanges(manifests ?? [], dirs)
  const source = altersPublished(files, dirs)
  if (!source && deps.length === 0) return []
  const problems = []
  const current = currentMilestone(openMilestones, baseBranch)
  if (!hasChangeset(files)) {
    problems.push({
      code: 'no-changeset',
      message: 'changes a published package but adds no changeset, so it would never reach a release.',
    })
  }
  // The host links an issue from a closing keyword only when the base is the
  // default branch. On any other base no link can exist, so the keyword in
  // the description is read instead.
  const offDefault = Boolean(defaultBranch) && baseBranch !== defaultBranch
  const linked = issues?.length ? issues : offDefault ? closingKeywords(body) : []
  if (linked.length === 0) {
    problems.push({
      code: 'no-issue',
      current,
      message: 'has no linked issue. Add a closing keyword such as "Closes #123" to the description.',
    })
  }
  if (!milestone) {
    problems.push({
      code: 'no-milestone',
      current,
      message: current
        ? `has no milestone. The ${baseBranch} line is working towards ${current}.`
        : `has no milestone, and no open milestone matches the ${baseBranch} line.`,
    })
  } else if (current && milestone !== current) {
    problems.push({
      code: 'wrong-milestone',
      current,
      message:
        `is milestoned ${milestone}, but ${baseBranch} is working towards ${current}. ` +
        `Merging it now would put it in ${current} instead. Move the issue, or hold the change.`,
    })
  }
  if (problems.length === 0) return []
  // What tripped the gate, named once ahead of the refusals. A dependency
  // range moves no source file, so without this a refusal over a missing
  // issue reads as though it arrived from nowhere. It is deliberately not a
  // problem of its own: a dependency change carrying all three stays silent.
  if (deps.length) {
    problems.unshift({
      code: 'shipped-deps',
      message: `alters what a published package installs for consumers: ${describeDepChanges(deps)}.`,
    })
  }
  return problems
}

const main = () => {
  const root = process.cwd()
  const read = (name) => {
    const value = process.env[name]
    if (!value) throw new Error(`${name} is not set.`)
    return value
  }
  const input = JSON.parse(fs.readFileSync(read('PLAN_INPUT'), 'utf8'))
  const problems = checkPlan({
    files: input.files,
    manifests: input.manifests,
    milestone: input.milestone,
    issues: input.issues,
    body: input.body,
    defaultBranch: input.defaultBranch,
    openMilestones: input.openMilestones,
    baseBranch: input.baseBranch,
    headBranch: input.headBranch,
    dirs: publishedDirs(root),
  })
  if (process.env.PLAN_PROBLEMS) fs.writeFileSync(process.env.PLAN_PROBLEMS, JSON.stringify(problems))
  if (problems.length === 0) {
    console.log('Plan conformance: this change is in the plan, or does not need to be.')
    return
  }
  for (const problem of problems) console.error(`plan: this change ${problem.message}`)
  process.exitCode = 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(`plan: ${error.message}`)
    process.exit(1)
  }
}
