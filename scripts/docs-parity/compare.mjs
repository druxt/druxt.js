// Compares the 2.x sources' documentation with the 1.x API reference.
//
// Every documented 1.x entry is kept, deliberately changed (decisions.json) or
// lost, and every 2.x entry 1.x did not have is gained. A kept entry can still
// lose its description, parameter descriptions or examples, so those are
// counted too. With --strict, any loss not in decisions.json fails. A package
// not yet ported (decisions.json's `notPorted`) is reported apart.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { apiPages, pageEntries } from './baseline.mjs'
import { sourceEntries } from './source.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const repository = path.resolve(here, '../..')

// 1.x package names to 2.x package directories.
const PACKAGES = { druxt: 'core', blocks: 'blocks', breadcrumb: 'breadcrumb', entity: 'entity', menu: 'menu', router: 'router', schema: 'schema', site: 'site', views: 'views' }
// The client moved out of the core package.
const MOVED = [[/^DruxtClient(\.|$)/, 'client'], [/^DruxtClientOptions(\.|$)/, 'client'], [/^DruxtClientQuery(\.|$)/, 'client']]

/** Merges duplicate entries, keeping the best documented. */
function unique(entries) {
  const map = new Map()
  for (const e of entries) {
    const key = `${e.package}:${e.id}`
    const prev = map.get(key)
    if (!prev || score(e) > score(prev)) map.set(key, e)
  }
  return [...map.values()]
}
const score = (e) => e.description + e.describedParams + e.examples * 2

/**
 * Builds the report.
 *
 * @param {object} options - Where to read from.
 * @param {string} [options.baseline] - The pinned 1.x llms-full.txt.
 * @param {string} [options.baselineText] - Its text, in place of the file.
 * @param {string[]} [options.packages] - The 2.x package directories to read.
 * @param {object[]} [options.inventory] - The 2.x entries, in place of reading the packages.
 * @param {string} [options.root] - The repository root.
 * @param {object} [options.decisions] - Deliberate changes: `renamed` maps
 *   `"<package>:<1.x id>"` to its 2.x id (or ids), `removed` to the reason it
 *   went, `pending` to why it waits, and `notPorted` lists the package
 *   directories not yet on 2.x.
 * @returns {{ totals: object, rows: object[], gained: object[] }} The report.
 */
export function compare({ baseline, baselineText, packages = [], inventory, root = repository, decisions = {} }) {
  const renamed = decisions.renamed || {}
  const removed = decisions.removed || {}
  // Not ported, and not yet decided: reported apart, and still a loss.
  const pending = decisions.pending || {}
  // Packages not yet on 2.x: their 1.x entries are reported apart, neither kept nor lost.
  const notPorted = new Set(decisions.notPorted || [])
  const before = unique(apiPages(baselineText ?? readFileSync(baseline, 'utf8')).flatMap(pageEntries)).map((e) => {
    const moved = MOVED.find(([re]) => re.test(e.id))
    return { ...e, package: moved ? moved[1] : PACKAGES[e.package] || e.package }
  })
  const after = unique(inventory || sourceEntries(root, packages))
  const index = new Map(after.map((e) => [`${e.package}:${e.id}`, e]))

  // A member 1.x repeated on every page that inherits it lives once in 2.x,
  // on the base component, so the inheritance chain is searched.
  const inherited = (pkg, owner, rest, seen = new Set()) => {
    const component = index.get(`${pkg}:${owner}`)
    for (const base of component?.bases || []) {
      if (seen.has(base)) continue
      seen.add(base)
      const hit = after.find((a) => a.id === `${base}.${rest}`) || inherited(pkg, base, rest, seen)
      if (hit) return hit
    }
    return undefined
  }
  // Within the entry's own package: the same id in another package is another symbol.
  const lookup = (pkg, id) => {
    const direct = index.get(`${pkg}:${id}`)
    if (direct) return direct
    const [owner, ...path] = id.split('.')
    return path.length ? inherited(pkg, owner, path.join('.')) : undefined
  }
  // A rename's target: `<package>:<id>` in that package, else in the entry's own.
  const target = (pkg, id) => {
    const qualified = id.match(/^([\w-]+):(.+)$/)
    return qualified ? index.get(`${qualified[1]}:${qualified[2]}`) : lookup(pkg, id)
  }
  // A rename to several ids, such as a mixin to its props object and its
  // composable, is kept when every one exists: the first is the match.
  const renameTo = (pkg, value, owner) => {
    const found = [value].flat().map((id) => target(pkg, owner ? `${owner}.${id.replace(/^\*\./, '')}` : id))
    return found.every(Boolean) ? found : []
  }
  const find = (e) => {
    const exact = renamed[`${e.package}:${e.id}`]
    if (exact) return renameTo(e.package, exact)
    // `*.methods.getScopedSlots` renames that member on every component.
    const [owner, ...rest] = e.id.split('.')
    const wildcard = rest.length && renamed[`*.${rest.join('.')}`]
    if (wildcard) return [wildcard].flat().every((id) => id.startsWith('*.')) ? renameTo(e.package, wildcard, owner) : renameTo(e.package, wildcard)
    // A Vuex store page, DruxtMenuStore, is a Pinia store, useDruxtMenuStore.
    const store = e.id.match(/^(Druxt\w*)Store$/)
    if (store) return [index.get(`${e.package}:use${store[1]}Store`)]
    // A Vuex store member, druxtMenu.get, is the Pinia store's action or getter.
    const member = e.id.match(/^druxt\w*\.(\w+)$/)
    if (member) return [after.find((a) => a.package === e.package && new RegExp(`^use\\w*Store\\.(actions|getters|state)\\.${member[1]}$`).test(a.id))]
    // A Nuxt module had a named page in 1.x. In 2.x it is each package's module.ts.
    if (/^Druxt\w*Module$/.test(e.id) && e.id !== 'DruxtModule') return [index.get(`${e.package}:module`)]
    // 1.x documented v-model as a prop. Vue 3's is modelValue.
    if (e.id.endsWith('.props.v-model')) return [lookup(e.package, e.id.replace(/v-model$/, 'modelValue'))]
    return [lookup(e.package, e.id)]
  }

  // Several 1.x entries can map to one 2.x entry, such as a DruxtModule
  // method every 1.x component page repeated: it is counted once, against the
  // best documented of them, and owned by the package that now defines it.
  //
  // The best documented has the highest score, and another can still have more examples or parameters than it. So
  // each count is compared with the most that any of them had.
  const claimed = new Set()
  const matched = new Set()
  const sorted = [...before].sort((x, y) => score(y) - score(x)).map((b) => ({ b, found: notPorted.has(b.package) ? [] : find(b) }))
  const most = new Map()
  for (const { b, found: [a] } of sorted) {
    if (!a) continue
    const key = `${a.package}:${a.id}`
    const had = most.get(key) || { description: false, describedParams: 0, examples: 0 }
    most.set(key, { description: had.description || b.description, describedParams: Math.max(had.describedParams, b.describedParams), examples: Math.max(had.examples, b.examples) })
  }
  const rows = sorted.map(({ b, found }) => {
    if (notPorted.has(b.package)) {
      return { package: b.package, duplicate: false, id: b.id, status: 'notPorted', lostDescription: false, lostParams: 0, lostExamples: 0, before: b }
    }
    const [a, ...also] = found
    for (const x of [a, ...also]) if (x) matched.add(`${x.package}:${x.id}`)
    const owner = `${b.package}:${b.id}`
    // `*.druxt.template` matches that member on every owner, and `Druxt.*` every member of one owner.
    const wildcardKey = `*.${b.id.split('.').slice(1).join('.')}`
    const ownerKey = `${b.package}:${b.id.split('.')[0]}.*`
    const waiting = pending[owner] || pending[wildcardKey] || (b.id.includes('.') && pending[ownerKey])
    const gone = removed[owner] || (b.id.includes('.') && removed[ownerKey])
    const decision = gone || waiting
    const status = a ? 'kept' : gone ? 'changed' : waiting ? 'pending' : 'lost'
    const key = a && `${a.package}:${a.id}`
    const duplicate = !!key && claimed.has(key)
    if (key) claimed.add(key)
    const had = most.get(key)
    return {
      package: a ? a.package : b.package,
      duplicate,
      id: b.id,
      status,
      decision,
      lostDescription: !duplicate && !!a && had.description && !a.description,
      // Only parameters 2.x still has: Vue 3's `this` replaced 1.x's vm argument, for one.
      lostParams: !duplicate && a ? Math.max(0, Math.min(had.describedParams, Math.max(a.arity, a.params)) - a.describedParams) : 0,
      lostExamples: !duplicate && a ? Math.max(0, had.examples - a.examples) : 0,
      before: b,
      after: a,
    }
  })
  const gained = after.filter((a) => !matched.has(`${a.package}:${a.id}`) && (a.description || a.examples))

  const sum = (list, f) => list.reduce((n, e) => n + f(e), 0)
  const totals = {
    before: { entries: before.length, described: sum(before, (e) => e.description), describedParams: sum(before, (e) => e.describedParams), examples: sum(before, (e) => e.examples) },
    after: { entries: after.length, described: sum(after, (e) => e.description), describedParams: sum(after, (e) => e.describedParams), examples: sum(after, (e) => e.examples) },
    kept: rows.filter((r) => r.status === 'kept' && !r.duplicate).length,
    merged: rows.filter((r) => r.duplicate).length,
    changed: rows.filter((r) => r.status === 'changed').length,
    lost: rows.filter((r) => r.status === 'lost').length,
    pending: rows.filter((r) => r.status === 'pending').length,
    notPorted: rows.filter((r) => r.status === 'notPorted').length,
    lostDescriptions: rows.filter((r) => r.lostDescription).length,
    lostParams: sum(rows, (r) => r.lostParams),
    lostExamples: sum(rows, (r) => r.lostExamples),
    gained: gained.length,
  }
  return { totals, rows, gained }
}

/**
 * What fails `--strict`: every loss and every pending entry. A package not
 * yet ported counts for nothing.
 *
 * @param {object} totals - The report's totals.
 * @returns {number} The failures.
 */
export function strictFailures({ lost, pending, lostDescriptions, lostParams, lostExamples }) {
  return lost + pending + lostDescriptions + lostParams + lostExamples
}

/** The report as Markdown. */
export function markdown({ totals, rows, gained }) {
  const out = ['# API documentation parity, 1.x to 2.x', '']
  out.push('| | 1.x | 2.x |', '| --- | --- | --- |')
  for (const k of ['entries', 'described', 'describedParams', 'examples']) out.push(`| ${k} | ${totals.before[k]} | ${totals.after[k]} |`)
  out.push('', `1.x entries: ${totals.kept} kept, ${totals.merged} merged into an entry they shared (inherited members), ${totals.changed} removed deliberately, ${totals.pending} not ported and awaiting a decision, ${totals.lost} lost, and ${totals.notPorted} in packages not yet ported. Of those kept: ${totals.lostDescriptions} lost their description, ${totals.lostParams} parameter descriptions and ${totals.lostExamples} examples lost. ${totals.gained} documented entries gained.`, '')
  const group = (title, list, line) => {
    if (!list.length) return
    out.push(`## ${title} (${list.length})`, '')
    for (const r of list) out.push(`- ${line(r)}`)
    out.push('')
  }
  group('Lost', rows.filter((r) => r.status === 'lost'), (r) => `\`${r.package}\` ${r.id}${r.before.examples ? ` (${r.before.examples} examples)` : ''}`)
  group('Kept, but less documented', rows.filter((r) => r.lostDescription || r.lostParams || r.lostExamples), (r) => `\`${r.package}\` ${r.id}: ${[r.lostDescription && 'description', r.lostParams && `${r.lostParams} param descriptions`, r.lostExamples && `${r.lostExamples} examples`].filter(Boolean).join(', ')}`)
  group('Not ported, awaiting a decision', rows.filter((r) => r.status === 'pending'), (r) => `\`${r.package}\` ${r.id}: ${r.decision}`)
  group('Not yet ported', rows.filter((r) => r.status === 'notPorted'), (r) => `\`${r.package}\` ${r.id}`)
  group('Removed deliberately', rows.filter((r) => r.status === 'changed'), (r) => `\`${r.package}\` ${r.id}: ${r.decision}`)
  group('Gained', gained, (a) => `\`${a.package}\` ${a.id}${a.examples ? ` (${a.examples} examples)` : ''}`)
  return out.join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const option = (name, fallback) => { const i = args.indexOf(name); return i === -1 ? fallback : args[i + 1] }
  const decisions = JSON.parse(readFileSync(path.join(here, 'decisions.json'), 'utf8'))
  const report = compare({
    baseline: option('--baseline', path.join(here, 'baseline/llms-full-1x.txt')),
    // A package not yet ported still holds its 1.x sources: they are not 2.x's.
    packages: option('--packages', 'client,core,blocks,breadcrumb,entity,menu,router,schema,site,views').split(',').filter((p) => !(decisions.notPorted || []).includes(p)),
    decisions,
  })
  // --gaps core,client: what to fix in those packages, one line each.
  const gaps = option('--gaps')
  if (gaps) {
    const wanted = gaps.split(',')
    for (const r of report.rows.filter((x) => wanted.includes(x.package) && !x.duplicate)) {
      const what = r.status === 'lost' ? 'not found in 2.x' : ['pending', 'notPorted'].includes(r.status) ? '' : [r.lostDescription && 'description', r.lostParams && `${r.lostParams} param descriptions`, r.lostExamples && `${r.lostExamples} examples`].filter(Boolean).join(', ')
      if (what) console.log(`${r.package} ${r.id}: ${what}`)
    }
    process.exit(0)
  }
  const md = markdown(report)
  const out = option('--out')
  if (out) writeFileSync(out, md)
  console.log(md.split('\n').slice(0, 10).join('\n'))
  if (args.includes('--strict') && strictFailures(report.totals) > 0) process.exit(1)
}
