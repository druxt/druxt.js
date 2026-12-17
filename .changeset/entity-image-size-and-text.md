---
'druxt-entity': patch
---

fix(#1088): an image field rendered by `DruxtField` has the `width`, `height`, `alt` and `title` of its field item.

An image with a `height` attribute is drawn stretched when CSS sets its width alone. If your styles give images a width, add `height: auto`:

```css
img {
  max-width: 100%;
  height: auto;
}
```
