# Overlay

The Umami preset publishes the stock site, as released modules answer it. An
overlay is a recording of the same site with one change, kept as the difference
from that baseline. Each consumer that needs one stores a copy in its repository.

`language-routing-patches.json.gz` is this repository's. It records
[Druxt #3273228](https://www.drupal.org/i/3273228), which isn't in a release
yet, and its SHA-256 is
`54fd865a4b32d13f27279d075089eb364fd537bbc3859cad9741914cb9a10c20`. It was
recorded for the preset's 1.0.0-alpha.5 build, from Drupal 11.5.1 with
Decoupled Router 2.1.0, and it must match the preset `package.json` pins.

The file is not decoration. A View's page has no langcode in the answer of
the stock modules, and the front page is one. With no langcode there is no
prefix for the redirect middleware to send a request for `/en/node` to. With
this overlay the langcode is there, and the answer is `/en`, which is what
`packages/router/test/router.test.js` pins for every path but the home path
itself. The overlay is what lets the suite assert the behaviour a patched
Druxt module produces.

It holds Decoupled Router's answers for the front page, Articles and Recipes
alone. To record it again, follow [Recording](#recording) with the patch
applied to the Druxt module as the change. These files are never edited by hand.

## views-recipes-difficulty

`views-recipes-difficulty.json.gz` records one View change, for the views
filter tests in `packages/views/test/components/DruxtViewsFilters.integration.test.js`.
No View in the preset has an exposed filter an anonymous visitor can use, so
nothing else lets those tests run a filter through to Drupal and back.

The change is to the `recipes` view's default display, which its `page_1`
display inherits:

- An exposed filter on the Difficulty field, `field_difficulty_value`, with the
  identifier `difficulty`, the label "Difficulty", one value at a time, and
  "- Any -". Umami's recipes are 4 easy and 6 medium, with no hard ones.
- A page of 4 recipes instead of 12, which puts the medium recipes on two pages.
- An exposed sort on the title, labelled "Title", and the view's own sort by
  date exposed as "Newest". Both come before the sort by node ID, so the one a
  visitor picks decides the order.

`views.view.recipes.yml` is the View as the site exported it, and
`views-recipes-difficulty.queries.txt` lists the requests the build sent on
top of the preset's own `oracle.txt`.

The mock's build records each View's routes without a query string, so the
filtered and paged answers are in the overlay's oracle,
`oracle/views-recipes-difficulty.json.gz`, rather than in the overlay itself.
`test/drupal.js` answers those requests from the oracle, as Drupal answered
them, and `test/mockOverlays.test.js` replays the rest of the oracle against the
preset with this overlay. `test/.mock-extensions/recorded-views-queries.mjs`
answers them the same way for the server `yarn example:mock` starts, so the
example site filters, pages and sorts its recipes on the mock.

Its SHA-256 is
`d7557a8b962e7a2a652681295402498e5bd15a51a5b1d98ba359fc4d2e4c94eb`, and its
oracle's is
`46900b9195d33765a2caf4c4729dfb622799745673be9ff618d7e0914d385e41`. To
record it again, follow [Recording](#recording). The change is to set the
`recipes` view's `display` from `views.view.recipes.yml` and save the view.

## Recording

The preset's site was upgraded to Drupal 11.5.1, and a site set up today is
a new install of it. A new install has the Default Admin theme's blocks where
the preset has Claro's, and its default user display has no `member_for`
component. Taking an overlay as the difference between the preset and a new
install would include all of that as well as the change. Each overlay here
is instead the difference between two builds of the same new install,
moved onto the preset afterwards.

1. Set up the site with the mock's own `presets/umami/site.sh`.
2. Build it as the preset is built, with the preset's `build.json` less its
   `writesFile`, and with the preset's `oracle.txt` and
   `views-recipes-difficulty.queries.txt` appended as the oracle. This build
   is the baseline.
3. Make the change, rebuild Drupal's caches and build again.
4. From the mock's checkout, run `yarn overlay <baseline> <build> <name> <dir>`,
   then `yarn overlay realign <baseline> <the preset's dump> <name> <dir>`,
   which moves the oracle with it.

The site has `jsonapi.debug` on, which the build needs. With it on, the oracle's
answers list what they leave out. `test/mockOverlays.test.js` replays them against an
engine with the same option. The oracle is the new install's answers, so that
test sets aside the seven requests a new install answers differently from the
preset.

The mock's `docs/overlays.md` describes the tool. After a preset rebuild, the
same `realign` moves an overlay from the old dump onto the new one. That changes
UUIDs and install times only and records nothing new, so record the overlay
again when the preset's Drupal changes.
