import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { componentFiles, declaresExpose, renderSection, tagSlots, templateSlots } from '../../scripts/docs/components.mjs'

const dir = mkdtempSync(join(tmpdir(), 'druxt-components-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const write = (name: string, source: string) => {
  const file = join(dir, name)
  writeFileSync(file, source)
  return file
}

describe('componentFiles', () => {
  it('lists the components in nested directories, by their path', () => {
    mkdirSync(join(dir, 'components/blocks'), { recursive: true })
    for (const name of ['DruxtBlock.ts', 'DruxtBlock.test.ts', 'types.d.ts', 'blocks/DruxtBlockMenu.vue', 'blocks/README.md']) write(`components/${name}`, '')
    expect(componentFiles(join(dir, 'components'))).toEqual(['DruxtBlock.ts', 'blocks/DruxtBlockMenu.vue'])
  })
})

describe('templateSlots', () => {
  it('reads a default slot, a named slot and a bound object', () => {
    const file = write('a.vue', '<template><div><slot name="header" /><slot v-bind="attrs" /><slot name="footer" :count="n" label="x" /></div></template>')
    expect(templateSlots(file, [{ name: 'attrs', type: 'Record<string, unknown>' }, { name: 'n', type: 'number' }])).toEqual([
      { name: 'header', props: [], description: '' },
      { name: 'default', props: ['...attrs (Record<string, unknown>)'], description: '' },
      { name: 'footer', props: ['count (number)', 'label (string)'], description: '' },
    ])
  })

  it('lists a dynamic name by its expression, never as the default slot', () => {
    const file = write('b.vue', '<template><slot :name="which" /></template>')
    expect(templateSlots(file)).toEqual([{ name: '[which]', props: [], description: '' }])
  })

  it('lists nothing for a template without slots', () => {
    expect(templateSlots(write('c.vue', '<template><div /></template>'))).toEqual([])
  })
})

describe('tagSlots', () => {
  it('reads @slot tags from the component docblock', () => {
    const file = write('d.ts', "/**\n * Renders.\n *\n * @slot default { path, route } - The route's\n * template.\n * @slot extra - More.\n *\n * @example x\n */\nexport default defineComponent({})\n")
    expect(tagSlots(file)).toEqual([
      { name: 'default', props: ['path', 'route'], description: "The route's template." },
      { name: 'extra', props: [], description: 'More.' },
    ])
  })

  it('ignores a docblock that is not the component', () => {
    expect(tagSlots(write('e.ts', '/** @slot a - b */\nconst x = 1\n/** Docs. */\nexport default defineComponent({})\n'))).toEqual([])
  })
})

describe('declaresExpose', () => {
  it('is true only for an explicit expose', () => {
    expect(declaresExpose(write('f.vue', '<script setup>defineExpose({ a })</script>'))).toBe(true)
    expect(declaresExpose(write('g.ts', 'export default defineComponent({ setup(_, { expose }) { expose({ a }) } })'))).toBe(true)
    expect(declaresExpose(write('h.vue', '<script>export default { data: () => ({}) }</script>'))).toBe(false)
  })
})

describe('renderSection', () => {
  const meta = {
    props: [
      { name: 'path', type: 'string | undefined', default: 'undefined', required: false, description: 'The path.\nSecond line.', global: false },
      { name: 'key', type: 'PropertyKey', required: false, description: '', global: true },
    ],
    events: [{ name: 'update:modelValue', type: 'any[]' }],
    exposed: [{ name: 'open', type: 'boolean' }],
  }
  const slots = [{ name: 'default', props: ['route'], description: 'The template.' }]

  it('renders nothing for a component with nothing to list', () => {
    expect(renderSection({ props: [], events: [], exposed: [] }, [])).toBe('')
    expect(renderSection({ props: [{ name: 'ref', global: true }], events: [], exposed: [{ name: 'a', type: 'b' }] }, [])).toBe('')
  })

  it('renders each table with its columns, escaping pipes and joining lines', () => {
    const section = renderSection(meta, slots, true)
    expect(section).toContain('| Name | Type | Default | Required | Description |')
    expect(section).toContain('| `path` | `string \\| undefined` | `undefined` | No | The path. Second line. |')
    expect(section).not.toContain('`key`')
    expect(section).toContain('| Name | Payload |\n| --- | --- |\n| `update:modelValue` | `any[]` |')
    expect(section).toContain('| Name | Slot props | Description |\n| --- | --- | --- |\n| `default` | route | The template. |')
    expect(section).toContain('### Exposed\n\n| Name | Type |\n| --- | --- |\n| `open` | `boolean` |')
  })

  it('keeps a backslash in every cell, and a pipe after one in its cell', () => {
    const prop = { name: 'path', type: String.raw`'\n' | '\|'`, default: String.raw`'C:\'`, required: false, description: String.raw`A path, C:\new, or \| as it is, or ${'`\\d|x`'}.` }
    const section = renderSection({ props: [prop], events: [], exposed: [] }, [{ name: 'default', props: [String.raw`C:\new`], description: String.raw`C:\new` }])
    // A code span shows a backslash as it is. Outside one, it is escaped.
    expect(section).toContain(String.raw`| ${'`'}'\n' \| '\\\|'${'`'} | ${'`'}'C:\'${'`'} | No | A path, C:\\new, or \\\| as it is, or ${'`\\d\\|x`'}. |`)
    expect(section).toContain(String.raw`| ${'`default`'} | C:\\new | C:\\new |`)
  })

  it('leaves out the tables that are empty, and Exposed unless the component declares it', () => {
    const section = renderSection({ ...meta, events: [] }, [])
    expect(section).toContain('### Props')
    for (const heading of ['Events', 'Slots', 'Exposed']) expect(section).not.toContain(`### ${heading}`)
  })
})
