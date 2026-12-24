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
    // The eight forms of the re-review.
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
    // And the earlier samples.
    ['a computed key', '<p>{{ entity.attributes[key] }}</p>'],
    ['a destructure of the attributes', 'const { title, body } = props.entity.attributes'],
    ['a destructure of the entity', 'const { attributes } = props.entity'],
    ['a renaming binding of the composable', 'const { entity: node } = useDruxtEntity(props)\nconst title = node.value.attributes.title'],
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

  it('names nothing for a wrapper that never mentions its entity', () => {
    expect(scanWrapperFields('<template><article><slot /></article></template>')).toEqual([])
  })
})
