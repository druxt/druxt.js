# Overlay

The Umami preset publishes the stock site, as released modules answer it. An
overlay is a recording of the same site with one change, kept as the difference
from that baseline, and a consumer that needs one keeps its own copy.

`language-routing-patches.json.gz` is this repository's. It records
[Druxt #3273228](https://www.drupal.org/i/3273228), which isn't in a release
yet. It comes from
[decoupled-drupal-mock](https://github.com/Decipher/decoupled-drupal-mock)'s
`examples/overlays/`, and its SHA-256 is
`e34ed23ec891c48c303bb066ba872dcc4575cb2a388780f191559f26d40bdc39`, which is
what that repository's own `manifest.json` records for it. It was recorded
against the preset's 1.0.0-alpha.5 build, from Drupal 11.5.1 with Decoupled
Router 2.1.0, and it must match the preset `package.json` pins.

The file is not decoration. A View's page has no langcode in the answer of
the stock modules, and the front page is one. With no langcode there is no
prefix for the redirect middleware to send a request for `/en/node` to. With
this overlay the langcode is there, and the answer is `/en`, which is what
`packages/router/test/router.test.js` pins for every path but the home path
itself. So the overlay is what lets the suite assert the behaviour a patched
Druxt module produces.

The overlay's site is a new install of Drupal 11.5.1, where the preset's was
upgraded to it, so the overlay also holds what a new install does differently.
The user's default display has no `member_for` component, for one.

Replace it by rebuilding from a Drupal with the patch applied, as the
mock's `docs/overlays.md` describes. Nothing here is edited by hand.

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
- Four recipes to a page instead of 12, so the medium recipes span two pages.

`views.view.recipes.yml` is the View as the site exported it, and
`views-recipes-difficulty.queries.txt` lists the requests the build sent on
top of the preset's own `oracle.txt`.

The mock's build records each View's routes without a query string, so the
filtered and paged answers are in the overlay's oracle,
`oracle/views-recipes-difficulty.json.gz`, rather than in the overlay itself.
`test/drupal.js` answers those requests from the oracle, as Drupal answered
them, and `test/mockOverlays.test.js` replays the rest of the oracle against the
preset with this overlay.

Its SHA-256 is
`aaaf62a148d9b970af1c55a9beb4bbd8be2e6f07c4331c873f4b2e55149ea023`, and its
oracle's is
`23cb580b86c045c13c607ccc05993fa3771688034f412551395df165525429e8`, as the
overlay tool's `manifest.json` recorded them. It was recorded against the
preset's 1.0.0-alpha.5 build, from a site stood up with the mock's own
`presets/umami/site.sh`, with the View change applied and the preset's
`build.json` less its `writesFile`. That site has `jsonapi.debug` on, which
the build needs, so the oracle's answers list what they leave out, and
`test/mockOverlays.test.js` replays them against an engine with the same
option.

To record it again, stand up that site, set the `recipes` view's `display` from
`views.view.recipes.yml` and save the view, build
with the preset's `oracle.txt` and the queries file appended, and run
`yarn overlay` against the preset's dump, as the mock's `docs/overlays.md`
describes.

A preset rebuild gives every resource a new UUID. Keep a copy of the old dump
before updating the preset, then move the overlay onto the new one from the
mock's checkout with `yarn overlay realign <old dump> <new dump>
views-recipes-difficulty <dir>`, which moves the oracle with it. That changes
UUIDs and install times only and records nothing new, so compare the result with
a fresh recording and record the overlay again where they differ.
