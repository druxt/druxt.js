<!-- The router port restores the full wording, with the router's /es standalone tests. -->

# Overlay

The Umami preset publishes the stock site, as released modules answer it. An
overlay is a recording of the same site with one change, kept as the difference
from that baseline. Each consumer that needs one stores a copy in its repository.

`language-routing-patches.json.gz` is this repository's. It records
[Decoupled Router #3111456](https://www.drupal.org/i/3111456) and
[Druxt #3273228](https://www.drupal.org/i/3273228), neither of which is in a
release. It comes from
[decoupled-drupal-mock](https://github.com/Decipher/decoupled-drupal-mock)'s
`examples/overlays/`, and its SHA-256 is
`c0cf8e2d2323a981ea53bf6703672f3fac6be678f9ff823457ee15d00c72089f`, which is
what that repository's own `manifest.json` records for it. It was recorded
against the preset's 1.0.0-alpha.3 build, and every UUID in the preset changed
at alpha.3, so an overlay from another build names resources the preset does
not have.

Nothing in this tree loads the overlay yet. The standalone suite here holds one
check, that `/jsonapi` answers JSON:API at `DRUXT_BASE_URL`: the examples/drupal
backend the CI job provisions, or the mock a merge request's Try it section
starts, `decoupled-drupal-mock-umami@alpha`.

The standalone `/es` tests that assert what a patched Decoupled Router answers
arrive with the module ports: router, menu, breadcrumb, blocks and site. They
need this overlay against the mock, and the mock must then send
`Content-Language` as well, which is an open issue on the mock. Until then the
file is kept here so those ports find it.

It holds Decoupled Router's answers for the front page, Articles and Recipes
alone. To record it again, follow [Recording](#recording) with the patch
applied to the Druxt module as the change. These files are never edited by hand.

## views-recipes-difficulty

`views-recipes-difficulty.json.gz` records one View change, for the views
filter tests.
No View in the preset has an exposed filter an anonymous visitor can use, so
nothing else lets those tests run a filter through to Drupal and back.

The change is to the `recipes` view's default display, which its `page_1`
display inherits:

- An exposed filter on the Difficulty field, `field_difficulty_value`, with the
  identifier `difficulty`, the label "Difficulty", one value at a time, and
  "- Any -". Umami's recipes are 4 easy and 6 medium, with no hard ones.
- A page of 4 recipes instead of 12, which puts the medium recipes on two pages.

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
`07bad753ecb735068e1df9e85d89cf7116d6ada100bb215aa95e930cb03469b5`, and its
oracle's is
`0e67ac9d8368097c755a97a27e42be4514e9022c08e3172db00ed33080ade39d`. To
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
