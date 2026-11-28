---
'druxt-entity': patch
---

fix(#1088): an image field rendered by `DruxtField` now has the `width`, `height`, `alt` and `title` of its field item. The browser keeps the image's space while it loads, so the content below it no longer moves, and the alt text written in Drupal reaches the page.

An image with a `height` attribute is drawn stretched when CSS sets its width alone. If your styles give images a width, add `height: auto`:

```css
img {
  max-width: 100%;
  height: auto;
}
```
