// Multilingual behaviour, end to end. Everything this asserts was broken at
// some point and fixed deliberately: the language resolving from the
// requested path (decoupled_router #3111456, released in 2.1.0, and the druxt
// #3273228 patch), the Spanish config translation collection landing at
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

    // The view route resolved in Spanish: translated title, not "Home".
    cy.get('.region-page_title').should('contain.text', 'Inicio')
  })

  it('switches the language of the page it is on', () => {
    const languageBlock = '[data-fetch-key^="DruxtBlockLanguageBlock"]'

    // A recipe goes to its translation, at the alias it has in Spanish.
    cy.visit('/en/recipes/deep-mediterranean-quiche')
    cy.get(languageBlock).contains('a', 'Spanish').click()
    cy.location('pathname').should('eq', '/es/recipes/quiche-mediterr%C3%A1neo-profundo')
    cy.contains('h1, h2', 'Quiche mediterráneo profundo').should('exist')

    // And back, from a link made on the client.
    cy.get(languageBlock).contains('a', 'English').click()
    cy.location('pathname').should('eq', '/en/recipes/deep-mediterranean-quiche')
    cy.contains('h1, h2', 'Deep mediterranean quiche').should('exist')
  })

  it('switches the language of a view, and keeps its query', () => {
    const languageBlock = '[data-fetch-key^="DruxtBlockLanguageBlock"]'

    cy.visit('/en/recipes?page=1')
    cy.get(languageBlock).contains('a', 'Spanish').click()
    cy.location('pathname').should('eq', '/es/recipes')
    cy.location('search').should('eq', '?page=1')
    cy.get('.region-page_title').should('contain.text', 'Recetas')
  })

  it('links the page it ends on when the page changes while its links are made', () => {
    const languageBlock = '[data-fetch-key^="DruxtBlockLanguageBlock"]'

    // The recipe's translation is slow to answer, and the visitor has moved on to the recipes before it does. The
    // browser's cache is emptied first, as it would answer for a translation it has kept, with no delay.
    cy.wrap(Cypress.automation('remote:debugger:protocol', { command: 'Network.clearBrowserCache' }))
    let asked = false
    cy.intercept({ method: 'GET', url: /\/es\/jsonapi\/node\/recipe\// }, (req) => {
      asked = true
      req.on('response', (res) => { res.setDelay(1500) })
    }).as('translation')
    cy.visit('/en')
    cy.window().its('$nuxt.$router').then((router) => router.push('/en/recipes/thai-green-curry'))
    cy.wrap(null).should(() => expect(asked).to.equal(true))
    cy.window().its('$nuxt.$router').then((router) => router.push('/en/recipes'))
    cy.location('pathname').should('eq', '/en/recipes')
    cy.wait('@translation')

    cy.get(languageBlock).contains('a', 'Spanish').should('have.attr', 'href', '/es/recipes')
  })

  it('serves the Spanish front page directly at /es', () => {
    cy.visit('/es')
    cy.url().should('include', '/es')

    // View config translations: title and the view header text.
    cy.get('.region-page_title').should('contain.text', 'Inicio')
    cy.contains('Explore recetas').should('exist')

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

    // Content entity translation.
    cy.contains('h1, h2', 'Quiche mediterráneo profundo').should('exist')
    cy.contains('Un quiche de inspiración italiana').should('exist')
  })

  it('keeps English behaviour intact at /en', () => {
    cy.visit('/en')
    cy.get('.region-page_title').should('contain.text', 'Home')
    cy.contains('Explore recipes').should('exist')

    cy.get('.region-header').within(() => {
      cy.contains('a', 'Articles').should('exist')
      cy.contains('a', 'Recipes').should('exist')
    })
  })

  // Known gap, asserted deliberately so a fix flips this test rather than
  // silently changing behaviour: druxt-schema keys schemas without a
  // language dimension and generates them against the default language, so
  // field labels render untranslated even on Spanish pages, while field
  // values translate. The day this shows "Tiempo de preparación", the gap
  // is fixed and this spec should assert translated labels everywhere.
  it('field labels still render untranslated on Spanish pages (known druxt-schema gap)', () => {
    cy.visit('/es/recipes/quiche-mediterr%C3%A1neo-profundo')
    cy.contains('strong', 'Preparation time').should('exist')
  })
})
