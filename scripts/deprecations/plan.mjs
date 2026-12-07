/**
 * Works out what a new `@deprecated` tag is missing. It reads and writes no
 * file, so `sync.mjs` and the unit tests share it.
 */
const TAG = /@deprecated in ([a-z-]+):(\d+\.\d+\.\d+) and is removed from [a-z-]+:(\d+\.\d+\.\d+)\.\n((?:[ \t]*\*(?!\/)(?![ \t]*@)[^\n]*\n)*)/
// A tag with the docblock lines that belong to it: up to the next tag that isn't `@see`.
const SECTION = /^[^\n]*\n(?:[ \t]*\*(?!\/)(?![ \t]*@(?!see))[^\n]*\n)*/
// A docblock, and the line of code under it. The line is looked at and left
// where it is, as it can be the opening of the next docblock.
const DOCBLOCK = /\/\*\*[\s\S]*?\*\/(?=(\n[ \t]*([^\n]*))?)/g
const LINK = /(@see https:\/\/druxtjs\.org\/modules\/[a-z-]+\/deprecations)(?:#([a-z0-9-]+))?(?=\s)/

// Reads the kind and the subject of a tag from the first line of code under its docblock.
const describe = (line, file) => {
  const base = file.split('/').pop().replace(/\.\w+$/, '')
  // The file's path under the package's `src`, which no other file shares.
  const where = file.replace(/^packages\/[^/]+\/src\//, '').replace(/\.\w+$/, '').replace(/\//g, '-')
  const vue = file.endsWith('.vue')
  let match
  if ((match = line.match(/^(?:export (?:default )?)?class (\w+)/))) return { kind: 'class', name: match[1], subject: `\`${match[1]}\`` }
  if ((match = line.match(/^(?:export )?const (\w+) =/) || line.match(/^export \{ (\w+) \}/))) {
    return { kind: match[1].endsWith('Mixin') ? 'mixin' : line.startsWith('export {') ? 'class' : 'function', name: match[1], subject: `\`${match[1]}\`` }
  }
  if (vue && /^export default/.test(line)) return { kind: 'component', name: base, subject: `\`${base}\`` }
  // A method's name alone is not its own: two files can each have a `getQuery`,
  // and so can two files of one name in different directories.
  if ((match = line.match(/^(?:async )?(\w+) ?\(/))) return { kind: 'method', name: `${where}-${match[1]}`, local: true, subject: `\`${match[1]}()\`` }
  if ((match = line.match(/^(\w+):/))) return { kind: 'prop', name: `${where}-${match[1]}`, local: true, subject: vue ? `\`${base}\` \`${match[1]}\`` : `\`${match[1]}\`` }
  // A docblock with no code of its own under it: an argument, an option or a behaviour.
  return { kind: 'argument', name: base, subject: `\`${base}\`` }
}

/**
 * Works out what to add, without touching a file.
 *
 * @param {object[]} registries - Each package's records, as `{ dir, package, module, deprecations }`.
 * @param {object[]} sources - The source files, as `{ dir, file, text }`.
 * @param {object} [names] - The npm name of each package directory, for a package with no records yet.
 *
 * @returns {{ registries: object[], sources: object[], changes: string[] }} The records and sources as they should be, and a line for each change.
 */
export const plan = (registries, sources, names = {}) => {
  const changes = []
  const out = registries.map((o) => ({ ...o, deprecations: { ...o.deprecations } }))
  const registryOf = (dir) => {
    let registry = out.find((o) => o.dir === dir)
    if (!registry) {
      registry = { dir, package: names[dir], module: dir, deprecations: {} }
      out.push(registry)
    }
    return registry
  }

  const warned = new Set(sources.flatMap(({ dir, text }) => [...text.matchAll(/\bdeprecated\('([^']+)'\)/g)].map((match) => `${dir}:${match[1]}`)))

  const inferred = new Set()
  const linked = new Set(sources.flatMap(({ dir, text }) => [...text.matchAll(/\/deprecations#([a-z0-9-]+)/g)].map((match) => `${dir}:${match[1]}`)))
  // Read from the tags before anything is changed: the ID each subject is
  // linked to somewhere, and how many tags for a subject have no link.
  const explicit = {}
  const unlinked = {}
  for (const source of sources) {
    for (const [whole, , line = ''] of source.text.matchAll(DOCBLOCK)) {
      const tag = whole.match(TAG)
      if (!tag) continue
      const key = `${source.dir}:${describe(line.trim(), source.file).subject}`
      const link = whole.slice(tag.index).match(SECTION)[0].match(LINK)
      if (link && link[2]) explicit[key] = explicit[key] || link[2]
      else unlinked[key] = (unlinked[key] || 0) + 1
    }
  }

  const updated = sources.map((source) => {
    const text = source.text.replace(DOCBLOCK, (whole, after = '', line = '') => {
      const tag = whole.match(TAG)
      if (!tag) return whole

      const registry = registryOf(source.dir)
      const [, , since, removal, rest] = tag
      const subject = describe(line.trim(), source.file)
      // Only a link in the tag's own lines is the tag's. One above it, or under
      // another tag, links something else.
      const section = whole.slice(tag.index).match(SECTION)[0]
      const link = section.match(LINK)
      // The file's name is left out where it only repeats the module's, as `router.js` does.
      let id = link && link[2]
      // A class or a mixin is tagged again where it is exported. A tag for
      // one that has a record takes that record, whatever its ID.
      const key = `${source.dir}:${subject.subject}`
      if (!id && !subject.local) {
        // Failing that, the ID another tag for it is linked to, so the two
        // share a record whichever file is read first.
        id = Object.keys(registry.deprecations).find((o) => registry.deprecations[o].subject === subject.subject) || explicit[key]
      }
      // A method or a prop takes a record written for it by hand under any ID,
      // where it is the only tag that could mean that record.
      if (!id && subject.local && unlinked[key] === 1) {
        const written = Object.keys(registry.deprecations).filter((o) => registry.deprecations[o].subject === subject.subject && !linked.has(`${source.dir}:${o}`))
        if (written.length === 1) id = written[0]
      }
      if (!id) {
        id = `${registry.module}-${subject.name}`.toLowerCase().replace(/[^a-z0-9-]/g, '').replace(new RegExp(`^${registry.module}-${registry.module}-`), `${registry.module}-`)
        // A class or a mixin is tagged again where it is exported, and shares
        // its record. A method or a prop is tagged once, so a second one with
        // the same ID is another thing: two methods of one name in one file.
        if (subject.local) {
          // A record that isn't linked from a tag yet is this tag's own, written before the link was.
          const taken = (candidate) => inferred.has(`${source.dir}:${candidate}`) || linked.has(`${source.dir}:${candidate}`)
          let unique = id
          for (let n = 2; taken(unique); n++) unique = `${id}-${n}`
          id = unique
          inferred.add(`${source.dir}:${id}`)
        }
      }
      let block = whole

      if (!link) {
        const url = `https://druxtjs.org/modules/${registry.module}/deprecations#${id}`
        // Straight after the tag and its replacement line, where the link is
        // read from: after another tag it would belong to that tag instead.
        const prose = rest.match(/^(?:[ \t]*\*[ \t]*\S[^\n]*\n)*/)[0]
        const at = tag.index + tag[0].length - rest.length + prose.length
        // A tag on the line that opens the docblock has `/**` before it. The
        // new line starts with ` * `, as a line inside the docblock does.
        const before = block.slice(block.lastIndexOf('\n', tag.index) + 1, tag.index)
        const prefix = before.replace(/\/\*\*[ \t]*$/, ' * ')
        block = `${block.slice(0, at)}${prefix}@see ${url}\n${block.slice(at)}`
        changes.push(`${source.file}: linked the tag to ${id}`)
      }
      else if (!link[2]) {
        block = `${block.slice(0, tag.index)}${section.replace(LINK, `$1#${id}`)}${block.slice(tag.index + section.length)}`
        changes.push(`${source.file}: linked the tag to ${id}`)
      }

      if (!registry.deprecations[id]) {
        const replacement = rest.split('\n').map((o) => o.replace(/^[ \t]*\*[ \t]*/, '')).filter(Boolean).join(' ')
        registry.deprecations[id] = {
          kind: subject.kind,
          subject: subject.subject,
          since,
          removal,
          // Nothing is printed for a record with no message, so one is written
          // only when the package already warns for this ID.
          message: warned.has(`${source.dir}:${id}`) ? `${subject.subject} is deprecated.` : null,
          replacement: replacement || null,
        }
        changes.push(`${registry.package}: added the record ${id}, from ${source.file}`)
      }

      return block
    })
    return { ...source, text }
  })

  return { registries: out, sources: updated, changes }
}
