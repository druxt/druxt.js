---
'@druxt/entity': patch
---

fix(#982): a page's list of headings follows its references. It includes the headings of nested entities on a prerendered page too.

When an editor saves the page, or a paragraph in it, with another paragraph, the list has that paragraph's headings in place of the old one's.

A client navigation to a prerendered page listed the page's own headings alone. The page's payload now contains the displays that the list needs.
