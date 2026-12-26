import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { druxtEntityProps } from '../../packages/entity/src/runtime/props'
import { scanWrapperFields } from '../../packages/entity/src/utils/scan'

// The test app has no @druxt/entity, which auto-imports the props in the example.
vi.stubGlobal('druxtEntityProps', druxtEntityProps)
// The tests run from the repository root.
const source = resolve('examples/druxt-entity/app/components/DruxtEntityNodeCard.vue')
const { default: Card } = await import('../../examples/druxt-entity/app/components/DruxtEntityNodeCard.vue')

const card = (attributes: Record<string, unknown>, langcode?: string) =>
  mountSuspended(Card, { props: { type: 'node--recipe', uuid: 'recipe-1', langcode, entity: { attributes } } as never })

describe('the druxt-entity example\'s card wrapper', () => {
  it('links the title to the alias, under the language prefix of the URL being read', async () => {
    const wrapper = await card({ title: 'Borscht', path: { alias: '/recipes/borscht' }, drupal_internal__nid: 19 }, 'en')
    expect(wrapper.find('.card__title a').attributes('href')).toBe('/en/recipes/borscht')
  })

  it('links a node with no alias to its system path, as a site without path aliases has', async () => {
    const wrapper = await card({ title: 'Borscht', path: { alias: null }, drupal_internal__nid: 19 }, 'en')
    expect(wrapper.find('.card__title a').attributes('href')).toBe('/en/node/19')
    expect((await card({ title: 'Borscht', path: { alias: null }, drupal_internal__nid: 19 })).find('.card__title a').attributes('href')).toBe('/node/19')
  })

  it('asks for the node ID along with the title and the path, by reading it', () => {
    expect(scanWrapperFields(readFileSync(source, 'utf8'))).toEqual(expect.arrayContaining(['title', 'path', 'drupal_internal__nid']))
  })
})
