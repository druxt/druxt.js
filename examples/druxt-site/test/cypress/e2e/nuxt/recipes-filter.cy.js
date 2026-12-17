// The recipes view exposes its Difficulty field as a filter, four recipes to a
// page. Umami has four easy recipes and six medium ones.
describe('Recipes: an exposed filter and a pager, kept in the URL', () => {
  const view = '[data-fetch-key^="DruxtView:recipes:page_1"]'
  const filter = `${view} select[data-filter="difficulty"]`
  // Each result links to its recipe. The pager's links stay on the listing.
  const recipes = `${view} a[href^="/en/recipes/"]`
  const next = '››'
  const previous = '‹‹'

  it('filters the results and writes the filter to the URL', () => {
    cy.visit('/en/recipes')
    cy.get(recipes).should('have.length', 4)
    cy.get(filter).find('option').should('have.length', 4)
    cy.contains(`${view} a`, next).should('exist')

    cy.get(filter).select('easy')
    cy.location('search').should('eq', '?filter[difficulty]=easy')
    cy.get(recipes).should('have.length', 4)
    // Every easy recipe fits on one page, so there is no next page.
    cy.contains(`${view} a`, next).should('not.exist')

    // The URL alone gives the same results.
    cy.reload()
    cy.get(filter).should('have.value', 'easy')
    cy.get(recipes).should('have.length', 4)
    cy.contains(`${view} a`, next).should('not.exist')

    // Back to every recipe, and the filter leaves the URL.
    cy.get(filter).select('')
    cy.location('search').should('eq', '')
    cy.contains(`${view} a`, next).should('exist')
  })

  it('pages the filtered results and writes the page to the URL', () => {
    cy.visit('/en/recipes?filter[difficulty]=medium')
    cy.get(filter).should('have.value', 'medium')
    cy.get(recipes).should('have.length', 4)

    cy.contains(`${view} a`, next).click()
    cy.location('search').should('eq', '?filter[difficulty]=medium&page=1')
    cy.get(recipes).should('have.length', 2)
    cy.contains(`${view} a`, previous).should('exist')

    // The pager's link adds to the browser history, so back is the first page.
    cy.go('back')
    cy.location('search').should('eq', '?filter[difficulty]=medium')
    cy.get(recipes).should('have.length', 4)
  })
})
