/**
 * @jest-environment node
 */

// Vue reads this once, on its first use, and then observes no data.
process.env.VUE_ENV = 'server'

const Vue = require('vue')
const DruxtViewsPager =
  require('../../src/components/DruxtViewsPager.vue').default
const DruxtViewsSorts =
  require('../../src/components/DruxtViewsSorts.vue').default

// Creates a component as a server render does, and returns what it emitted.
const created = async (component, propsData, query) => {
  const heard = []
  const vm = new (Vue.extend(component))({
    beforeCreate() {
      this.$fetchState = { pending: true }
      this.$route = { query }
      this.$on('input', (value) => heard.push(value))
    },
    propsData,
  })
  expect(vm.$isServer).toBe(true)
  await vm.$nextTick()
  return heard
}

describe('server rendering', () => {
  test('a pager used alone emits the page in the URL once', async () => {
    const props = { type: 'full' }
    expect(await created(DruxtViewsPager, props, { page: '2' })).toEqual([2])
    // A URL without a page keeps the page its parent starts on.
    expect(await created(DruxtViewsPager, { ...props, value: 3 }, {})).toEqual(
      [],
    )
  })

  test('sorts used alone emit the sort in the URL once', async () => {
    const props = {
      sorts: [{ expose: { label: 'Test' }, id: 'test' }],
      type: 'test',
    }
    expect(await created(DruxtViewsSorts, props, { sort: 'test' })).toEqual([
      'test',
    ])
    expect(
      await created(DruxtViewsSorts, { ...props, value: 'test' }, {}),
    ).toEqual([])
  })
})
