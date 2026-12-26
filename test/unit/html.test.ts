import { describe, expect, it } from 'vitest'
import { textOf, withoutComments } from '../html'

describe('withoutComments()', () => {
  it('removes every comment, an empty one too, and keeps the elements', () => {
    expect(withoutComments('<!--[--><p>A</p><!---->B<!--]-->')).toBe('<p>A</p>B')
    expect(withoutComments('<p>A</p>')).toBe('<p>A</p>')
  })

  it('keeps a comment that never closes', () => {
    expect(withoutComments('A<!-- B')).toBe('A<!-- B')
  })
})

describe('textOf()', () => {
  it('gives the text without the tags and the comments', () => {
    expect(textOf(' <a href="/en"><!--[-->Home<!--]--></a> ')).toBe('Home')
  })
})
