// Multilingual behaviour, end to end. Everything this asserts was broken at
// some point and fixed deliberately: the language resolving from the
// requested path (decoupled_router #3111456, released in 2.1.0, and the druxt
// #3273228 patch), the Spanish configuration translations imported at
// provision, and the language-prefixed JSON:API proxies. If any of it
// regresses, this spec is the alarm.
//
// The examples/drupal backend runs this in full: demo_umami installs
// Spanish alongside English with URL prefixes, and includes Spanish
// translations of its demo content and configuration.
describe('Multilingual', () => {
  it('switches to Spanish from the language block and stays there', () => {
    // Every language has a URL prefix, so the homepage is /en.
    cy.visit('/en')

    // The language switcher offers both languages.
    const languageBlock = '[data-fetch-key^="DruxtBlockLanguageBlock"]'
    cy.get(languageBlock).find('li').should('have.length', 2)

    // Clicking Spanish opens the Spanish front page, not /.
    cy.get(languageBlock).contains('a', 'Spanish').click()
    cy.url().should('include', '/es')

    // Umami hides its page title block on <front>. The title region can
    // still be fetching when the Spanish view appears.
    cy.contains('Explore recetas').should('exist')
    cy.window().its('$nuxt.isFetching').should('eq', false)
    cy.get('.region-page_title').should('have.text', '')
  })

  it('serves the Spanish front page directly at /es', () => {
    cy.visit('/es')
    cy.url().should('include', '/es')

    // View config translations: the view header text. No page title on
    // <front>.
    cy.contains('Explore recetas').should('exist')
    cy.get('.region-page_title').should('have.text', '')

    // Menu config translations: the main menu links are defined by views
    // menu settings and translated via the language.es collection.
    cy.get('.region-header').within(() => {
      cy.contains('a', 'Inicio').should('exist')
      cy.contains('a', 'Artículos').should('exist')
      cy.contains('a', 'Recetas').should('exist')
    })
  })

  it('resolves a Spanish node alias with translated content', () => {
    cy.visit('/es/recipes/quiche-mediterr%C3%A1neo-profundo')

    // The path holds - no bounce back to the English page.
    cy.url().should('include', '/es/recipes/')

    // Content entity translation, in the page title region that <front>
    // hides.
    cy.get('.region-page_title')
      .contains('h1, h2', 'Quiche mediterráneo profundo')
      .should('exist')
    cy.contains('Un quiche de inspiración italiana').should('exist')
  })

  it('keeps English behaviour intact at /en', () => {
    cy.visit('/en')
    // No page title on <front>.
    cy.contains('Explore recipes').should('exist')
    cy.get('.region-page_title').should('have.text', '')

    cy.get('.region-header').within(() => {
      cy.contains('a', 'Articles').should('exist')
      cy.contains('a', 'Recipes').should('exist')
    })
  })

  it('field labels render in the page language', () => {
    cy.visit('/es/recipes/quiche-mediterr%C3%A1neo-profundo')
    cy.contains('strong', 'Tiempo de preparación').should('exist')
    cy.contains('strong', 'Preparation time').should('not.exist')
  })
})
