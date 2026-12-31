import { describe, expect, it } from 'vitest'
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import { getDrupalJsonApiParams } from '../../packages/core/src/runtime/utils/getDrupalJsonApiParams'

const params = () => new DrupalJsonApiParams().addFilter('status', '1').addInclude(['uid']).addFields('node--page', ['title'])

describe('getDrupalJsonApiParams()', () => {
  it('gives empty params for no query, an empty string or an empty object', () => {
    for (const query of [undefined, '', {}]) {
      const result = getDrupalJsonApiParams(query)
      expect(result).toBeInstanceOf(DrupalJsonApiParams)
      expect(result.getQueryString()).toBe('')
    }
  })

  it('reads a query string and a query object into the same params', () => {
    const query = params()
    expect(getDrupalJsonApiParams(query.getQueryString()).getQueryString()).toBe(query.getQueryString())
    expect(getDrupalJsonApiParams(query.getQueryObject()).getQueryString()).toBe(query.getQueryString())
    expect(getDrupalJsonApiParams(new DrupalJsonApiParams().getQueryString())).toBeInstanceOf(DrupalJsonApiParams)
    expect(getDrupalJsonApiParams(new DrupalJsonApiParams().getQueryObject())).toBeInstanceOf(DrupalJsonApiParams)
  })

  it('reads a badly normalised query object, with arrays for its include and sort', () => {
    const result = getDrupalJsonApiParams({ include: [], sort: [] })
    expect(result).toBeInstanceOf(DrupalJsonApiParams)
    expect(result.getQueryString()).toBe('')
  })

  it('reads an array include or sort as the comma list Drupal takes, from an object or a query string', () => {
    expect(getDrupalJsonApiParams({ include: ['uid', 'field_tags'] }).getQueryObject()).toMatchObject({ include: 'uid,field_tags' })
    expect(getDrupalJsonApiParams({ sort: ['-created', 'title'] }).getQueryObject()).toMatchObject({ sort: '-created,title' })
    expect(getDrupalJsonApiParams({ include: ['uid'], sort: ['-created'], fields: { 'node--page': 'title' } }).getQueryObject())
      .toMatchObject({ include: 'uid', sort: '-created', fields: { 'node--page': 'title' } })
    expect(getDrupalJsonApiParams('include[]=uid&include[]=field_tags&sort[]=-created').getQueryObject()).toMatchObject({ include: 'uid,field_tags', sort: '-created' })
    expect(getDrupalJsonApiParams('include[0]=uid').getQueryObject()).toMatchObject({ include: 'uid' })
  })

  it('reads a query that has getQueryString() alone, as the client does', () => {
    // The client takes anything with getQueryString(). The library looks for getQueryObject(), and read such a query as empty.
    const source = { getQueryString: () => 'include=uid&filter[status]=1' }
    expect(getDrupalJsonApiParams(source).getQueryObject()).toMatchObject({ include: 'uid', filter: { status: '1' } })
    // Two of them are two queries, so the store keeps a collection for each.
    expect(getDrupalJsonApiParams({ getQueryString: () => 'filter[status]=0' }).getQueryString()).not.toBe(getDrupalJsonApiParams(source).getQueryString())
    expect(getDrupalJsonApiParams({ getQueryString: () => 'include[]=uid&include[]=field_tags' }).getQueryObject()).toMatchObject({ include: 'uid,field_tags' })
    // A params object is read through its query object, as before.
    expect(getDrupalJsonApiParams(params()).getQueryString()).toBe(params().getQueryString())
  })

  it('reads a query string with a leading question mark, as the client does', () => {
    expect(getDrupalJsonApiParams('?include=uid&sort=-created').getQueryObject()).toMatchObject({ include: 'uid', sort: '-created' })
    expect(getDrupalJsonApiParams({ getQueryString: () => '?include=uid' }).getQueryObject()).toMatchObject({ include: 'uid' })
  })

  // The READMEs write a query with flat keys, such as `{ 'page[limit]': 3 }`. The library keeps a flat key as it was
  // given, and nothing that reads the query object then finds the fieldset under `fields`.
  it('nests the flat keys of a query object, as it reads them from a query string', () => {
    const query = getDrupalJsonApiParams({ 'fields[node--recipe]': 'path', 'page[limit]': 3, 'filter[status][value]': '1', 'include': 'uid' }).getQueryObject()
    expect(query).toMatchObject({ fields: { 'node--recipe': 'path' }, page: { limit: 3 }, filter: { status: { value: '1' } }, include: 'uid' })
    expect(Object.keys(query).filter((key) => key.includes('['))).toEqual([])
    expect(getDrupalJsonApiParams({ 'fields[node--recipe]': 'path' }).getQueryString()).toBe(getDrupalJsonApiParams({ fields: { 'node--recipe': 'path' } }).getQueryString())
  })

  it('joins a flat key to a nested one of the same name, and leaves a key it cannot nest as it is', () => {
    const mixed = getDrupalJsonApiParams({ 'fields': { 'node--page': 'title' }, 'fields[user--user]': 'name' }).getQueryObject()
    expect(mixed.fields).toEqual({ 'node--page': 'title', 'user--user': 'name' })
    // A key that would reach an object's prototype, and one with an empty part, are not nested.
    const odd = getDrupalJsonApiParams({ '__proto__[polluted]': 'x', 'filter[tags][]': 'a' }).getQueryObject() as Record<string, unknown>
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(odd['filter[tags][]']).toBe('a')
  })

  // `{ 'include[0]': 'uid' }` nests as an object with numeric keys, as a list written as flat keys is.
  it('reads an include and a sort written as indexed flat keys as their comma lists', () => {
    expect(getDrupalJsonApiParams({ 'include[0]': 'uid', 'include[1]': 'field_tags' }).getQueryObject()).toMatchObject({ include: 'uid,field_tags' })
    expect(getDrupalJsonApiParams({ 'sort[1]': 'title', 'sort[0]': '-created' }).getQueryObject()).toMatchObject({ sort: '-created,title' })
    expect(getDrupalJsonApiParams({ 'include[0]': 'uid' }).getQueryString()).toBe(getDrupalJsonApiParams({ include: 'uid' }).getQueryString())
  })

  it('joins an indexed flat key to a list of the same name, whichever comes first', () => {
    for (const name of ['include', 'sort']) {
      expect(getDrupalJsonApiParams({ [name]: ['a', 'b'], [`${name}[2]`]: 'c' }).getQueryObject()).toMatchObject({ [name]: 'a,b,c' })
      expect(getDrupalJsonApiParams({ [`${name}[2]`]: 'c', [name]: ['a', 'b'] }).getQueryObject()).toMatchObject({ [name]: 'a,b,c' })
    }
    // A list with no such key beside it stays a list, and the one given is not changed.
    const query = { 'include': ['a', 'b'], 'include[2]': 'c', 'filter[x][value]': ['1', '2'] }
    expect(getDrupalJsonApiParams(query).getQueryObject()).toMatchObject({ filter: { x: { value: ['1', '2'] } } })
    expect(query.include).toEqual(['a', 'b'])
  })

  it('joins a flat key and a nested one under one branch, whichever comes first', () => {
    const both = { filter: { c: { condition: { path: 'status', value: '1' } } } }
    expect(getDrupalJsonApiParams({ 'filter': { c: { condition: { value: '1' } } }, 'filter[c][condition][path]': 'status' }).getQueryObject()).toMatchObject(both)
    expect(getDrupalJsonApiParams({ 'filter[c][condition][path]': 'status', 'filter': { c: { condition: { value: '1' } } } }).getQueryObject()).toMatchObject(both)
    expect(getDrupalJsonApiParams({ 'filter[c][condition][path]': 'status', 'filter[d][value]': '2', 'filter': { c: { condition: { value: '1' } }, e: '3' } }).getQueryObject())
      .toMatchObject({ filter: { c: { condition: { path: 'status', value: '1' } }, d: { value: '2' }, e: '3' } })
    const query = { 'filter[c][condition][path]': 'status', 'filter': { c: { condition: { value: '1' } } } }
    getDrupalJsonApiParams(query)
    expect(query).toEqual({ 'filter[c][condition][path]': 'status', 'filter': { c: { condition: { value: '1' } } } })
  })

  it('joins two flat keys under one branch when one holds an object, whichever comes first', () => {
    const query = (path: string) => ({ 'filter[c][condition][path]': path, 'filter[c]': { condition: { value: '1' } } })
    const both = { filter: { c: { condition: { path: 'status', value: '1' } } } }
    expect(getDrupalJsonApiParams(query('status')).getQueryObject()).toMatchObject(both)
    expect(getDrupalJsonApiParams({ 'filter[c]': { condition: { value: '1' } }, 'filter[c][condition][path]': 'status' }).getQueryObject()).toMatchObject(both)
    // Two paths are two queries, so the store keeps a collection for each.
    expect(getDrupalJsonApiParams(query('promote')).getQueryString()).not.toBe(getDrupalJsonApiParams(query('status')).getQueryString())
    // The object given is not changed.
    const given = query('status')
    getDrupalJsonApiParams(given)
    expect(given).toEqual(query('status'))
  })

  // `JSON.parse()` makes `__proto__` a query's own key. Written back with a plain write, it would name the new
  // query's prototype, and every key of its value would then read as the query's own.
  it('takes nothing from a key named __proto__ of a query object with flat keys', () => {
    const given = JSON.parse('{"fields[node--page]":"title","__proto__":{"include":"uid","sort":"-created"}}') as Record<string, unknown>
    const query = getDrupalJsonApiParams(given).getQueryObject() as Record<string, unknown>
    expect(query).toEqual(getDrupalJsonApiParams({ fields: { 'node--page': 'title' } }).getQueryObject())
    expect(getDrupalJsonApiParams(given).getQueryString()).toBe(getDrupalJsonApiParams({ fields: { 'node--page': 'title' } }).getQueryString())
    // A key named after an inherited method is the query's own, as any other.
    const methods = getDrupalJsonApiParams({ 'fields[node--page]': 'title', 'constructor': { a: '1' }, 'filter[toString][value]': '2' }).getQueryObject() as Record<string, unknown>
    expect(methods).toMatchObject({ fields: { 'node--page': 'title' }, constructor: { a: '1' }, filter: { toString: { value: '2' } } })
  })

  // The library keeps a flat key an instance was given as it is too, whether the constructor or `addCustomParam()` took it.
  it('nests the flat keys an instance holds, as it nests a query object\'s', () => {
    const flat = { 'fields[node--page]': 'title' }
    const nested = new DrupalJsonApiParams().addFields('node--page', ['title'])
    for (const query of [new DrupalJsonApiParams(flat), new DrupalJsonApiParams().addCustomParam(flat)]) {
      const result = getDrupalJsonApiParams(query)
      expect(result.getQueryObject()).toEqual(nested.getQueryObject())
      expect(result.getQueryString()).toBe(nested.getQueryString())
    }
    const indexed = new DrupalJsonApiParams().addCustomParam({ 'include[0]': 'uid.roles', 'include[1]': 'field_tags', 'page[limit]': 3 })
    expect(getDrupalJsonApiParams(indexed).getQueryObject()).toMatchObject({ include: 'uid.roles,field_tags', page: { limit: 3 } })
  })

  it('joins an instance\'s flat fieldset to those of addFields(), beside an include of dotted paths', () => {
    const query = new DrupalJsonApiParams()
      .addFields('user--user', ['name'])
      .addInclude(['uid', 'uid.roles'])
      .addSort('created', 'DESC')
      .addCustomParam({ 'fields[node--page]': 'title,uid' })
    const before = query.getQueryString()
    const result = getDrupalJsonApiParams(query).getQueryObject()
    expect(result).toMatchObject({ fields: { 'user--user': 'name', 'node--page': 'title,uid' }, include: 'uid,uid.roles', sort: '-created' })
    expect(Object.keys(result).filter((key) => key.includes('['))).toEqual([])
    // The instance is its caller's, and keeps its flat key.
    expect(query.getQueryString()).toBe(before)
  })

  it('reads an instance with no flat key as it is', () => {
    for (const query of [params(), new DrupalJsonApiParams({ fields: { 'node--page': 'title' } }), new DrupalJsonApiParams('fields[node--page]=title&include=uid.roles')]) {
      expect(getDrupalJsonApiParams(query).getQueryObject()).toEqual(query.getQueryObject())
    }
  })

  it('leaves the query it was given as it was', () => {
    const query = { include: ['uid'], sort: ['-created'] }
    getDrupalJsonApiParams(query)
    expect(query).toEqual({ include: ['uid'], sort: ['-created'] })
  })
})
