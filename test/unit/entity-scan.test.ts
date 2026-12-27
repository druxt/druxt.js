import { describe, expect, it } from 'vitest'
import { scanWrapperFields } from '../../packages/entity/src/utils/scan'

describe('scanWrapperFields()', () => {
  it('names the fields a wrapper reads directly, in its template and its script', () => {
    const source = `<template>
  <article>
    <h2>{{ entity.attributes.field_subtitle }}</h2>
    <img v-if="entity.relationships.field_hero" />
    <p>{{ entity.attributes['field_teaser'] }}</p>
  </article>
</template>
<script setup lang="ts">
const props = defineProps(druxtEntityProps)
const when = computed(() => props.entity.attributes.created)
</script>`
    expect(scanWrapperFields(source)).toEqual(['created', 'field_hero', 'field_subtitle', 'field_teaser'])
  })

  it('names a DruxtField\'s field, a slot named by a field, fields from useDruxtEntity() and a quoted related()', () => {
    const source = `<template>
  <DruxtField :type="type" :uuid="uuid" field="field_rating" />
  <template #field_tags />
  <template v-slot:field-media-image />
</template>
<script setup lang="ts">
const { entity, fields, related, loadRelated } = useDruxtEntity(props)
const summary = computed(() => fields.value.field_summary)
const title = computed(() => entity.value.attributes.title)
const cards = computed(() => related('field_cards'))
loadRelated('field_more', ['title'])
</script>`
    expect(scanWrapperFields(source)).toEqual(['field_cards', 'field_media_image', 'field_more', 'field_rating', 'field_summary', 'field_tags', 'title'])
  })

  // Every mention of the entity that is not a direct field read means every field, whatever its form.
  it.each([
    // Forms that hand the entity on, or that reach it without a field's name.
    ['the :entity shorthand', '<template><Card :entity /></template>'],
    ['a cast', 'const title = (props.entity as Recipe).attributes.title'],
    ['optional chaining that ends before a field', '<p>{{ entity?.attributes }}</p>'],
    ['optional chaining to a computed key', '<p>{{ entity?.attributes?.[key] }}</p>'],
    ['the props entity through optional chaining', 'const card = useCard(props?.entity)'],
    ['a nullish fallback', 'const values = props.entity ?? fallback'],
    ['a computed holding the entity', 'const node = computed(() => props.entity)'],
    ['a call argument', 'const card = useCard(props.entity)'],
    ['provide', "provide('entity', props.entity)"],
    ['a v-for over the attributes', '<template><p v-for="(value, key) in entity.attributes" :key="key">{{ value }}</p></template>'],
    ['interpolation of the entity', '<template><pre>{{ entity }}</pre></template>'],
    // Forms that read through a key, a destructure or the composable's result.
    ['a computed key', '<p>{{ entity.attributes[key] }}</p>'],
    ['a destructure of the attributes', 'const { title, body } = props.entity.attributes'],
    ['a destructure of the entity', 'const { attributes } = props.entity'],
    ['a renaming binding of the composable', 'const { entity: node } = useDruxtEntity(props)\nconst title = node.value.attributes.title'],
    ['a computed key through the composable\'s result', "const ctx = useDruxtEntity(props)\nconst key = 'created'\nconst when = computed(() => ctx.entity.value.attributes[key])"],
    ['the composable\'s result handed on', 'const ctx = useDruxtEntity(props)\nconst card = useCard(ctx)'],
    ['a destructure of the composable\'s result', 'const ctx = useDruxtEntity(props)\nconst { entity } = ctx'],
    ['a rest binding of the composable', 'const { fields, ...rest } = useDruxtEntity(props)\nconst when = rest.entity.value.attributes[key]'],
    ['a renaming binding of loadRelated()', "const { loadRelated: load } = useDruxtEntity(props)\nload('uid', ['display_name'])"],
    ['a renaming binding of related()', "const { related: targets } = useDruxtEntity(props)\nconst tags = targets('field_tags')"],
    ['the entity through v-bind', '<template><Card v-bind="entity" /></template>'],
    ['the props through v-bind', '<template><Card v-bind="$props" /></template>'],
    ['toRefs()', 'const { entity } = toRefs(props)'],
    ['a spread', 'const copy = { ...entity }'],
    ['the model', 'const value = model.value'],
    ['a relationship by a computed name', 'const items = related(name)'],
    ['Object.keys()', 'const keys = Object.keys(attributes)'],
  ])('reads every field for %s', (_case, source) => {
    expect(scanWrapperFields(source)).toBe('*')
  })

  // The composable's result, used in a way the scan does not follow, could read any field.
  it.each([
    ['the result spread in a script', 'const ctx = useDruxtEntity(props)\nconst card = useCard({ ...ctx })'],
    ['the result spread in a template', '<script setup lang="ts">\nconst ctx = useDruxtEntity(props)\n</script>\n<template><Card v-bind="{ ...ctx }" /></template>'],
    ['a spread of the result\'s attributes', 'const ctx = useDruxtEntity(props)\nconst copy = { ...ctx.entity.value.attributes }'],
    ['a computed key through a result bound with a type', 'const ctx: UseDruxtEntity = useDruxtEntity(props)\nconst when = computed(() => ctx.entity.value.attributes[key])'],
    ['a result assigned after its declaration', 'let ctx\nctx = useDruxtEntity(props)\nconst when = computed(() => ctx.entity.value.attributes[key])'],
    ['a result that a function wraps', 'const ctx = reactive(useDruxtEntity(props))\nconst when = computed(() => ctx.entity.attributes[key])'],
    ['a chain on the composable\'s call', 'const when = useDruxtEntity(props).entity.value.attributes[key]'],
    ['a chain on the composable\'s call, on the next line', 'const when = useDruxtEntity(props)\n  .entity.value.attributes[key]'],
    ['a chain on a call whose argument is a call', 'const when = useDruxtEntity(defineProps(druxtEntityProps)).entity.value.attributes[key]'],
    ['a result that is returned', 'const use = () => {\n  return useDruxtEntity(props)\n}\nconst when = use().entity.value.attributes[key]'],
    ['an alias of related()', 'const { related } = useDruxtEntity(props)\nconst targets = related\nconst tags = targets(name)'],
    ['an alias of loadRelated()', 'const { loadRelated } = useDruxtEntity(props)\nconst card = useCard(loadRelated)'],
    ['a quoted key that renames loadRelated()', "const { 'loadRelated': load } = useDruxtEntity(props)\nload(name)"],
    ['a computed key that renames related()', "const { ['related']: targets } = useDruxtEntity(props)\nconst tags = targets(name)"],
    ['a relationship name built from a quoted part', "const { related } = useDruxtEntity(props)\nconst items = related('field_' + kind)"],
    ['a relationship name built from a quoted part, through the result', "const ctx = useDruxtEntity(props)\nconst items = ctx.loadRelated('field_' + kind, ['title'])"],
  ])('reads every field for %s', (_case, source) => {
    expect(scanWrapperFields(source)).toBe('*')
  })

  it.each([
    ['a result bound with a type', 'const ctx: UseDruxtEntity = useDruxtEntity(props)\nconst when = computed(() => ctx.entity.value.attributes.created)', ['created']],
    ['a binding with a type', 'const { fields }: UseDruxtEntity = useDruxtEntity(props)\nconst summary = computed(() => fields.value.field_summary)', ['field_summary']],
    ['a call whose argument is a call', 'const { entity } = useDruxtEntity(defineProps(druxtEntityProps))\nconst title = computed(() => entity.value.attributes.title)', ['title']],
    ['a spread of one field through the result', 'const ctx = useDruxtEntity(props)\nconst path = { ...ctx.entity.value.attributes.path }', ['path']],
    ['a word that only looks like related()', '<template><aside class="related">{{ entity.attributes.title }}</aside></template>', ['title']],
  ])('still names the fields of %s', (_case, source, fields) => {
    expect(scanWrapperFields(source)).toEqual(fields)
  })

  // A wrapper's own script and template around a binding of the composable.
  const wrapper = (script: string, template = '<slot />', above = '') => `${above}<script setup lang="ts">
const props = defineProps(druxtEntityProps)
${script}
</script>
<template>
  ${template}
</template>`
  const tags = "const { related } = useDruxtEntity(props)\nconst tags = computed(() => related('field_tags'))"
  const summary = 'const { fields } = useDruxtEntity(props)\nconst summary = computed(() => fields.value.field_summary)'

  // The bound helper's name is a use of it only where the wrapper's code could use it.
  it.each([
    ['a class', wrapper(tags, '<aside class="related"><slot /></aside>')],
    ['a longer class', wrapper(tags, '<aside class="related-recipes"><slot /></aside>')],
    ['a static attribute', wrapper(tags, '<aside aria-label="related content"><slot /></aside>')],
    ['a static attribute with an arrow in it', wrapper(tags, '<aside title="more => related"><slot /></aside>')],
    ['a comment in the template', wrapper(tags, '<!-- The related recipes. -->\n  <slot />')],
    ['the template\'s text', wrapper(tags, '<p>More related recipes</p>')],
    ['a comment in the script', wrapper(`// The related tags, as links.\n${tags}`)],
    ['a comment at the end of a line', wrapper(`${tags} // related, by name`)],
    ['a block comment', wrapper(`/**\n * The related tags.\n */\n${tags}`)],
    ['a quoted string', wrapper(`${tags}\nconst label = 'The related tags'\nconst title = "related"`)],
    ['a template literal\'s text', wrapper(`${tags}\nconst label = \`The related \${tags.value.length} tags\``)],
    ['a script\'s comment, after a template with tags that have no closing tag', `<template>\n  <img src="/related.png" alt="related">\n  <br>\n</template>\n<script setup lang="ts">\n// The related tags.\n${tags}\n</script>`],
  ])('still names the fields of a wrapper with a helper\'s name in %s', (_case, source) => {
    expect(scanWrapperFields(source)).toEqual(['field_tags'])
  })

  // The composable's name is a call only in the wrapper's code.
  it.each([
    ['a comment in the script', wrapper(`// useDruxtEntity() reads the context DruxtEntity provides.\n${summary}`)],
    ['a block comment', wrapper(`/* The fields come from useDruxtEntity(props). */\n${summary}`)],
    ['a comment above the script', wrapper(summary, '<slot />', '<!-- useDruxtEntity() reads the context DruxtEntity provides. -->\n')],
    ['a quoted string', wrapper(`${summary}\nconsole.debug('useDruxtEntity(props) ran')`)],
    ['the template\'s text', wrapper(summary, '<p>From useDruxtEntity(props).</p>')],
  ])('still names the fields of a wrapper with the composable\'s name in %s', (_case, source) => {
    expect(scanWrapperFields(source)).toEqual(['field_summary'])
  })

  // Code that only stands beside a comment, a string or text is still read.
  it.each([
    ['a bound attribute', wrapper(tags, '<Card :targets="related" />')],
    ['a bound attribute after a static URL', wrapper(tags, '<a href="https://example.com/" :title="label(related)"><slot /></a>')],
    ['an event handler with an arrow', wrapper(tags, '<button @click="() => open(related)">Open</button>')],
    ['a property binding', wrapper(tags, '<Card .targets="related" />')],
    ['an interpolation', wrapper(tags, '<p>All of {{ label(related) }}</p>')],
    ['an interpolation after a comment that closes at once', wrapper(tags, '<!--><p>{{ label(related) }}</p><!-- The tags. -->')],
    ['an interpolation with a closing tag in it', wrapper(tags, '<svg><title>{{ label(</title> related) }}</title></svg>')],
    ['a tag in a title, with the title\'s closing tag in a value', wrapper(tags, '<svg><title><tspan id="</title>" :dx="size(related)" /></title></svg>')],
    ['a tag\'s name', wrapper(tags, '<related to="/tags" />')],
    ['a component named by a static is', wrapper(tags, '<component is="related" />')],
    ['a line after a string with two slashes', wrapper(`${tags}\nconst home = 'https://example.com'; const targets = related`)],
    ['a line after a comment with an apostrophe', wrapper(`${tags}\n// The site's tags.\nconst targets = related`)],
    ['a line with a regular expression that has a quote', wrapper(`${tags}\nconst quote = /'/; const targets = related; const mark = '!'`)],
    ['a template literal\'s expression', wrapper(`${tags}\nconst label = \`All \${label(related)} of them\``)],
    ['a template literal\'s expression, after a literal and a brace of its own', wrapper(`${tags}\nconst label = \`All \${[{ name: \`\${on}\` }].map(() => text(related))} of them\``)],
    ['JSX text between two apostrophes', `${tags}\nexport default () => <p>Don't {label(related)} it's</p>`],
    ['a script block\'s JSX text between two apostrophes', `<script setup lang="tsx">\n${tags}\nconst view = () => <p>Don't {label(related)} it's</p>\n</script>`],
    ['a tag with a quote that never closes', wrapper(tags, '<Card title="more :targets="related" />')],
    ['an interpolation that never closes', wrapper(tags, '<p>All of {{ label(related) </p>')],
    ['a template in another language', `<script setup lang="ts">\n${tags}\n</script>\n<template lang="pug">\nCard(:targets="related")\n</template>`],
    ['a script that never closes', `<script setup lang="ts">\n${tags}\nconst targets = related`],
    ['a script after a template with a tag that never closes', `<template>\n  <div><template #more></div>\n</template>\n<docs>\nWrite <!-- to open a comment.\n</docs>\n<script setup lang="ts">\n${tags}\nconst targets = related // -->\n</script>`],
    ['a script after a block with an open comment in its text', `<docs>\nWrite <!-- to open a comment.\n</docs>\n<script setup lang="ts">\n${tags}\nconst targets = related // -->\n</script>`],
  ])('reads every field for a bound helper used in %s', (_case, source) => {
    expect(scanWrapperFields(source)).toBe('*')
  })

  // Where the scan cannot tell code from text, the source is read as written from there.
  it.each([
    ['a division, which could open a regular expression', wrapper(`${tags}\nconst half = tags.value.length / 2\n// The related tags.`)],
    ['an attribute value with no quotes', wrapper(tags, '<p class=more><slot /></p>\n  <!-- The related tags. -->')],
  ])('reads every field for a helper\'s name in a comment that follows %s', (_case, source) => {
    expect(scanWrapperFields(source)).toBe('*')
  })

  // A call the scan cannot follow reads every field, with a type argument or a comment beside it too.
  it.each([
    ['a computed key through a result called with a type argument', 'const ctx = useDruxtEntity<NodeRecipe>(props)\nconst when = computed(() => ctx.entity.value.attributes[key])'],
    ['a function around a call with a type argument', 'const ctx = reactive(useDruxtEntity<NodeRecipe>(props))\nconst when = computed(() => ctx.entity.attributes[key])'],
    ['a chain on a call with a type argument', 'const when = useDruxtEntity<NodeRecipe>(props).entity.value.attributes[key]'],
    ['a spread of a call with a type argument', 'const ctx = { ...useDruxtEntity<NodeRecipe>(props) }\nconst when = ctx.entity.value.attributes[key]'],
    ['a call with a function type as its type argument', 'const ctx = useDruxtEntity<(node: NodeRecipe) => void>(props)\nconst when = computed(() => ctx.entity.value.attributes[key])'],
    ['a chain on the next line, after a comment', 'const when = useDruxtEntity(props) // the context\n  .entity.value.attributes[key]'],
    ['a chain after a block comment', 'const when = useDruxtEntity(props) /* the context */.entity.value.attributes[key]'],
    ['a computed key through a result with a comment before its call', 'const ctx = /* the context */ useDruxtEntity(props)\nconst when = computed(() => ctx.entity.value.attributes[key])'],
    ['an alias of a helper bound with a comment before the call', 'const { related } = /* the helpers */ useDruxtEntity(props)\nconst targets = related'],
    ['a renamed key with a comment before its colon', 'const { entity /* note */: node } = /* context */ useDruxtEntity(props)\nconst key = \'field_extra\'\nconst when = computed(() => node.value.attributes[key])'],
    ['a renamed helper with a comment before its colon', 'const { related // the helper\n: pick } = useDruxtEntity(props)\nconst targets = pick(name)'],
    ['a call in a template literal\'s expression', 'const when = `${useDruxtEntity(props).entity.value.attributes[key]}`'],
    ['a computed key through a name that a comment binds', '// const ctx = useDruxtEntity(props)\nconst ctx = inject(key)\nconst when = computed(() => ctx.entity.value.attributes[key])'],
  ])('reads every field for %s', (_case, source) => {
    expect(scanWrapperFields(source)).toBe('*')
  })

  it.each([
    ['a result called with a type argument', 'const ctx = useDruxtEntity<NodeRecipe>(props)\nconst when = computed(() => ctx.entity.value.attributes.created)', ['created']],
    ['a binding called with a type argument', 'const { fields } = useDruxtEntity<NodeRecipe>(props)\nconst summary = computed(() => fields.value.field_summary)', ['field_summary']],
    ['a binding with a comment after its call', 'const { fields } = useDruxtEntity(props) // the display\'s fields\nconst summary = computed(() => fields.value.field_summary)', ['field_summary']],
    ['a binding that a comment holds', '// const { entity } = useDruxtEntity(props)\nconst title = computed(() => props.entity.attributes.title)', ['title']],
  ])('still names the fields of %s', (_case, source, fields) => {
    expect(scanWrapperFields(source)).toEqual(fields)
  })

  it('follows optional chaining that ends in a named field as a direct read', () => {
    const source = `<template>
  <p>{{ entity?.attributes?.field_subtitle }}</p>
</template>
<script setup lang="ts">
const { entity } = useDruxtEntity(props)
const title = computed(() => entity.value?.attributes?.title)
const hero = computed(() => entity?.relationships?.field_hero)
const teaser = computed(() => props.entity?.attributes?.['field_teaser'])
</script>`
    expect(scanWrapperFields(source)).toEqual(['field_hero', 'field_subtitle', 'field_teaser', 'title'])
  })

  it('follows the direct reads through the composable\'s result bound to one name', () => {
    const source = `<script setup lang="ts">
const ctx = useDruxtEntity(props)
const when = computed(() => ctx.entity.value.attributes.created)
const hero = computed(() => ctx.model.value?.relationships?.field_hero)
const summary = computed(() => ctx.fields.value.field_summary)
const tags = computed(() => ctx.related('field_tags'))
const classes = ctx.classes
</script>`
    expect(scanWrapperFields(source)).toEqual(['created', 'field_hero', 'field_summary', 'field_tags'])
  })

  // A wrapper can give its props any name.
  describe.each([
    ['a defineProps() binding', (use: string) => `<script setup>\nconst p = defineProps(druxtEntityProps)\n</script>\n<template><p>${use}</p></template>`],
    ['a typed withDefaults() binding', (use: string) => `<script setup lang="ts">\nconst p: Props = withDefaults(defineProps<Props>(), {})\n</script>\n<template><p>${use}</p></template>`],
    ['a setup() argument', (use: string) => `export default { props: druxtEntityProps, setup(p, { slots }) { return () => h('p', ${use}) } }`],
    ['a setup arrow function\'s argument', (use: string) => `export default { props: druxtEntityProps, setup: (p) => () => h('p', ${use}) }`],
  ])('with the props under another name, by %s', (_name, wrapper) => {
    it('names a field it reads directly', () => {
      expect(scanWrapperFields(wrapper('p.entity.attributes.field_subtitle'))).toEqual(['field_subtitle'])
    })
    it.each(['p.entity?.attributes?.[key]', 'Object.keys(p.entity.attributes)', 'toCard(p.entity)'])('reads every field for %s', (use) => {
      expect(scanWrapperFields(wrapper(use))).toBe('*')
    })
  })

  it('names a field called value, and none for the bare value of the fields ref', () => {
    expect(scanWrapperFields('<p>{{ entity.attributes.value }}</p>')).toEqual(['value'])
    expect(scanWrapperFields('<script setup>\nconst { fields } = useDruxtEntity(props)\nconst a = fields.value.body\nconst b = fields.value?.summary\nconst all = fields.value\n</script>')).toEqual(['body', 'summary'])
  })

  it('names nothing for a wrapper that never mentions its entity', () => {
    expect(scanWrapperFields('<template><article><slot /></article></template>')).toEqual([])
  })
})
