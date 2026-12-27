// cspell:ignore Ingredientes Precaliente (Umami's Spanish recipe)
import { page } from './payload'

// The quiche, Umami's first recipe, in each language. The Spanish alias holds an `á`.
export const QUICHE = { en: '/recipes/deep-mediterranean-quiche', es: `/recipes/${encodeURIComponent('quiche-mediterráneo-profundo')}` }

/**
 * A recipe's title, the labels of two of its fields and the start of its directions, as a server render shows them.
 *
 * @param html - The server-rendered page.
 */
export const recipeLabels = (html: string) => {
  const document = page(html)
  const text = (selector: string) => document.querySelector(selector)?.textContent?.trim()
  return { title: text('h1'), ingredients: text('.druxt-field__label--field-ingredients'), tags: text('.druxt-field__label--field-tags'), directions: document.querySelector('.druxt-field__item--field-recipe-instruction')?.textContent?.trim().slice(0, 20) }
}

export const ENGLISH = { title: 'Deep mediterranean quiche', ingredients: 'Ingredients', tags: 'Tags', directions: 'Preheat the oven to ' }
export const SPANISH = { title: 'Quiche mediterráneo profundo', ingredients: 'Ingredientes', tags: 'Etiquetas', directions: 'Precaliente el horno' }
