// Documents the Vue components: a `## Component` section from vue-component-meta, and the components index.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from '@vue/compiler-sfc'
import { createChecker } from 'vue-component-meta'
import { frontmatter } from './frontmatter.mjs'
import { cell, codeCell } from './markdown.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))

// docgen's components index, which this replaces.
const indexIntro = `---
title: Components
description: 'Every Druxt Vue component on one page: what it renders and where its reference lives.'
---

The renderable surface of every Druxt module, one entry per component.
[Modules](/modules) documents the packages these ship in; the linked
reference pages carry the full props, slots and examples.
`

const table = (head, rows) => rows.length
  ? [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((row) => `| ${row.join(' | ')} |`), ''].join('\n')
  : ''

/**
 * Lists a components directory's components, those in nested directories too.
 *
 * @param {string} dir - The directory.
 * @returns {string[]} The `.ts` and `.vue` files, by their path in it, in order.
 */
export const componentFiles = (dir) => readdirSync(dir, { recursive: true })
  .map((file) => file.split(sep).join('/'))
  .filter((file) => /\.(ts|vue)$/.test(file) && !/\.(test|d)\.ts$/.test(file))
  .sort()

// The first sentence of a description, on one line.
const firstSentence = (text = '') => (text.replace(/\s+/g, ' ').trim().match(/^.*?[.!?](?=\s|$)/)?.[0] ?? text.replace(/\s+/g, ' ').trim())

/**
 * Finds the slots a template renders. The checker reads a slot from `defineSlots()`,
 * which these options-API components do not call, so the template is the source.
 * A dynamic `:name` is listed by its expression in brackets, as `[name]`.
 *
 * @param {string} file - The `.vue` file.
 * @param {{ name: string, type: string }[]} exposed - The component's exposed values, to type a bound slot prop.
 * @returns {{ name: string, props: string[], description: string }[]} The slots, with `name (type)` for each slot prop.
 */
export function templateSlots(file, exposed = []) {
  const ast = parse(readFileSync(file, 'utf8')).descriptor.template?.ast
  const typeOf = (source, fallback) => exposed.find((value) => value.name === source)?.type ?? fallback
  const slots = new Map()
  const walk = (node) => {
    if (node.tag === 'slot') {
      let name = 'default'
      const props = []
      for (const prop of node.props ?? []) {
        const source = prop.type === 7 ? (prop.exp?.loc.source ?? '') : ''
        // type 6 is an attribute, 7 a directive.
        if (prop.type === 6 && prop.name === 'name') name = prop.value?.content ?? name
        else if (prop.type === 7 && prop.name === 'bind' && prop.arg?.content === 'name') name = `[${source}]`
        else if (prop.type === 7 && prop.name === 'bind' && !prop.arg) props.push(`...${source} (${typeOf(source, 'object')})`)
        else if (prop.type === 7 && prop.name === 'bind') props.push(`${prop.arg?.content} (${typeOf(source, 'unknown')})`)
        else if (prop.type === 6) props.push(`${prop.name} (string)`)
      }
      if (!slots.has(name)) slots.set(name, props)
    }
    for (const child of node.children ?? []) if (typeof child === 'object') walk(child)
  }
  if (ast) walk(ast)
  return [...slots].map(([name, props]) => ({ name, props, description: '' }))
}

/**
 * Reads the `@slot <name> [{ props }] - <description>` tags of a component's docblock,
 * the way a render-function component documents its slots.
 *
 * @param {string} file - The `.ts` file.
 * @returns {{ name: string, props: string[], description: string }[]} The slots.
 */
export function tagSlots(file) {
  const source = readFileSync(file, 'utf8')
  const block = source.match(/\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*export default /)?.[1] ?? ''
  const text = block.replace(/^\s*\* ?/gm, '')
  return [...text.matchAll(/^@slot\s+(\S+)(?:\s+\{([^}]*)\})?\s*-\s*([\s\S]*?)(?=^@|(?![\s\S]))/gm)].map(([, name, props, description]) => ({
    name,
    props: (props ?? '').split(',').map((prop) => prop.trim()).filter(Boolean),
    description: description.replace(/\s+/g, ' ').trim(),
  }))
}

// Whether the component declares what it exposes, rather than leaving every instance value to the checker.
export const declaresExpose = (file) => /\bdefineExpose\s*\(|\bexpose\s*[(:]/.test(readFileSync(file, 'utf8'))

/**
 * Renders the `## Component` section of a component's page.
 *
 * @param {object} meta - The checker's component meta.
 * @param {{ name: string, props: string[], description: string }[]} slots - The component's slots.
 * @param {boolean} [exposes] - Whether the component declares what it exposes, else the Exposed table is left out.
 * @returns {string} The section, empty when the component has nothing to list, with a table for each of props, events, slots and exposed values that has rows.
 */
export function renderSection(meta, slots, exposes = false) {
  // The framework's own props (`ref`, `key`, `class`) are not the component's.
  const props = meta.props.filter((prop) => !prop.global)
  const tables = [
      ['Props', table(['Name', 'Type', 'Default', 'Required', 'Description'],
        props.map((prop) => [codeCell(prop.name), codeCell(prop.type), codeCell(prop.default), prop.required ? 'Yes' : 'No', cell(prop.description)]))],
      ['Events', table(['Name', 'Payload'], meta.events.map((event) => [codeCell(event.name), codeCell(event.type)]))],
      ['Slots', table(['Name', 'Slot props', 'Description'], slots.map((slot) => [codeCell(slot.name), cell(slot.props.join(', ')), cell(slot.description)]))],
      ['Exposed', table(['Name', 'Type'], (exposes ? meta.exposed : []).map((value) => [codeCell(value.name), codeCell(value.type)]))],
  ].filter(([, rows]) => rows).map(([heading, rows]) => `### ${heading}\n\n${rows}`)
  return tables.length ? `## Component\n\n${tables.join('\n')}`.trimEnd() + '\n' : ''
}

/**
 * Documents the Vue components of `packages`: appends a `## Component` section to each component's page,
 * writes the pages of the `.vue` components, which TypeDoc does not read, and writes `components/README.md`.
 *
 * @param {object} options - The options.
 * @param {string} options.out - The content directory.
 * @param {string[]} options.packages - The package directory names.
 * @param {string[]} options.pages - The pages TypeDoc wrote, relative to `out`.
 * @returns {Promise<string[]>} The pages this wrote, relative to `out`.
 */
export async function renderComponents({ out, packages, pages }) {
  const written = []
  const index = [indexIntro]
  let checker

  for (const pkg of packages) {
    const dir = join(root, 'packages', pkg, 'src/runtime/components')
    if (!existsSync(dir)) continue
    // tsconfig.runtime.json extends the prepared test app's Nuxt types, so `#imports` and the auto-imports resolve.
    checker ??= createChecker(join(root, 'tsconfig.runtime.json'), { forceUseTs: true, schema: { ignore: [] } })

    const entries = []
    for (const file of componentFiles(dir)) {
      const path = file.replace(/\.[^.]+$/, '')
      const name = basename(path)
      let meta
      try {
        meta = checker.getComponentMeta(join(dir, file))
      } catch (error) {
        throw new Error(`vue-component-meta could not read packages/${pkg}/src/runtime/components/${file}: ${error.message}`, { cause: error })
      }
      const slots = meta.slots.length
        ? meta.slots.map((slot) => ({ name: slot.name, props: [slot.type], description: slot.description }))
        : file.endsWith('.vue') ? templateSlots(join(dir, file), meta.exposed) : tagSlots(join(dir, file))
      const section = renderSection(meta, slots, declaresExpose(join(dir, file)))

      const rel = `api/packages/${pkg}/runtime/components/${path}.md`
      const target = join(out, rel)
      if (file.endsWith('.vue')) {
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, frontmatter({ file: `packages/${pkg}/src/runtime/components/${file}`, title: name }) + [meta.description?.trim(), section].filter(Boolean).join('\n\n') + '\n')
        written.push(rel)
      } else if (pages.includes(rel)) {
        // The section replaces TypeDoc's `DefineComponent<...>` dump of the default export.
        const typedoc = readFileSync(target, 'utf8').replace(/(### default\n\n)```ts\n[\s\S]*?\n```\n\n/, '$1')
        writeFileSync(target, section ? `${typedoc.trimEnd()}\n\n${section}` : typedoc)
      }
      entries.push({ name, description: firstSentence(meta.description), rel })
    }

    if (entries.length) {
      index.push(`## ${pkg}\n`, ...entries.map(({ name, description, rel }) => `- [${name}](/${rel.replace(/\.md$/, '')})${description ? `: ${description}` : ''}`), '')
    }
  }

  mkdirSync(join(out, 'components'), { recursive: true })
  writeFileSync(join(out, 'components/README.md'), index.join('\n').replace(/\n+$/, '\n'))
  return [...written, 'components/README.md']
}
