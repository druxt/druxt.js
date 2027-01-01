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

  it('switches the language of the page it is on', () => {
    const languageBlock = '[data-fetch-key^="DruxtBlockLanguageBlock"]'

    // A recipe goes to its translation, at the alias it has in Spanish.
    cy.visit('/en/recipes/deep-mediterranean-quiche')
    cy.get(languageBlock).contains('a', 'Spanish').click()
    cy.location('pathname').should(
      'eq',
      '/es/recipes/quiche-mediterr%C3%A1neo-profundo',
    )
    cy.contains('h1, h2', 'Quiche mediterráneo profundo').should('exist')

    // And back, from a link made on the client.
    cy.get(languageBlock).contains('a', 'English').click()
    cy.location('pathname').should(
      'eq',
      '/en/recipes/deep-mediterranean-quiche',
    )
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
    cy.wrap(
      Cypress.automation('remote:debugger:protocol', {
        command: 'Network.clearBrowserCache',
      }),
    )
    let asked = false
    cy.intercept(
      { method: 'GET', url: /\/es\/jsonapi\/node\/recipe\// },
      (req) => {
        asked = true
        req.on('response', (res) => {
          res.setDelay(1500)
        })
      },
    ).as('translation')
    cy.visit('/en')
    cy.window()
      .its('$nuxt.$router')
      .then((router) => router.push('/en/recipes/thai-green-curry'))
    cy.wrap(null).should(() => expect(asked).to.equal(true))
    cy.window()
      .its('$nuxt.$router')
      .then((router) => router.push('/en/recipes'))
    cy.location('pathname').should('eq', '/en/recipes')
    cy.wait('@translation')

    cy.get(languageBlock)
      .contains('a', 'Spanish')
      .should('have.attr', 'href', '/es/recipes')
  })

  it('links the page it ends on when the page changes just after its links are made', () => {
    const languageBlock = '[data-fetch-key^="DruxtBlockLanguageBlock"]'

    // The articles are opened once, so the store has their route and the second visit below changes page at once.
    cy.visit('/en')
    cy.window()
      .its('$nuxt.$router')
      .then((router) => router.push('/en/articles'))
    cy.get(languageBlock)
      .contains('a', 'Spanish')
      .should('have.attr', 'href', '/es/articles')

    // The links for the recipes are made from the store, in a few milliseconds. Nuxt keeps that fetch pending for
    // 200 ms at least, and the visitor goes back to the articles once the links are made and before the fetch ends.
    // Going back earlier, while they are made, tests the loop in the block's fetch instead.
    cy.get(languageBlock).then(
      ($block) =>
        new Cypress.Promise((resolve, reject) => {
          const block = $block[0].__vue__
          const router = block.$router
          router.push('/en/recipes', () => {
            const started = Date.now()
            const back = () => {
              if (block.pathsFor === '/en/recipes') {
                if (!block.$fetchState.pending) {
                  reject(
                    new Error('The fetch ended before the visitor went back'),
                  )
                } else {
                  router.push('/en/articles', resolve)
                }
              } else if (Date.now() - started > 5000) {
                reject(new Error('The links for the recipes were never made'))
              } else {
                setTimeout(back)
              }
            }
            back()
          })
        }),
    )
    cy.location('pathname').should('eq', '/en/articles')

    cy.get(languageBlock)
      .contains('a', 'Spanish')
      .should('have.attr', 'href', '/es/articles')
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
