---
'@druxt/compat': patch
---

fix(#984): the `v-text` rewrite takes a time in proportion to the length of the template.

A long run of white space between a component's attributes made it take a time that grew with the square of the length. So did an opening `<template` tag that never ends. The rewritten code is the same.

The file is read as Vue's compiler does. A `v-text = "label"` with white space is rewritten, and the text of a script or of another attribute is left alone.
