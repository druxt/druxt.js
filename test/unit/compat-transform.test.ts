import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { compileTemplate } from '@vue/compiler-sfc'
import { createCompatTransform as compatTransform, rewriteVText } from '../../packages/compat/src/transform'
import type { TemplateRewrites } from '../../packages/compat/src/transform'
import { isLegacyUnanswered, LEGACY_COMPONENTS, legacyAlias } from '../../packages/compat/src/utils/aliases'

const aliases = join(dirname(fileURLToPath(import.meta.url)), '../../packages/compat/src/runtime/aliases/components')

type SfcNodeTransform = NonNullable<NonNullable<Parameters<typeof compileTemplate>[0]['compilerOptions']>['nodeTransforms']>[number]

// compat's @vue/compiler-core and the one @vue/compiler-sfc holds may be patch releases apart, whose types differ by
// declaration only, so the transform is typed as compiler-sfc's.
const createCompatTransform = (rewrites: TemplateRewrites) => compatTransform(rewrites) as unknown as SfcNodeTransform

const compile = (source: string, rewrites: TemplateRewrites = { files: {} }) =>
  compileTemplate({ source, filename: 'Legacy.vue', id: 'legacy', compilerOptions: { nodeTransforms: [createCompatTransform(rewrites)] } }).code

describe('the 1.x template rewrite', () => {
  it('rewrites :value and @input on a Druxt tag to the 2.x model, and counts by file', () => {
    const rewrites: TemplateRewrites = { files: {} }
    const code = compile('<DruxtEntity :value="entity" @input="onChange" type="node--page" /><druxt-view v-bind:value="v" v-on:input="f" />', rewrites)
    expect(code).toContain('modelValue: _ctx.entity')
    expect(code).toContain('"onUpdate:modelValue": _ctx.onChange')
    expect(code).not.toMatch(/\bvalue: _ctx\.entity/)
    expect(code).not.toContain('onInput')
    expect(rewrites.files['Legacy.vue']).toBe(4)
  })

  it('counts a rewrite once, though the client and the server builds both compile the file', () => {
    const rewrites: TemplateRewrites = { files: {} }
    const transform = createCompatTransform(rewrites)
    for (const ssr of [false, true]) compileTemplate({ source: '<DruxtEntity :value="entity" />', filename: 'Legacy.vue', id: 'legacy', ssr, compilerOptions: { nodeTransforms: [transform] } })
    expect(rewrites.files['Legacy.vue']).toBe(1)
  })

  it('leaves other tags and other props alone', () => {
    const rewrites: TemplateRewrites = { files: {} }
    // A site's own Druxt-named component takes value as it declares it, and a module on compat's DruxtModule takes both.
    const code = compile('<input :value="text" @input="type"><DruxtEntity :uuid="id" @click="go" /><DruxtCardGrid :value="v" @input="f" />', rewrites)
    expect(code).toContain('value: _ctx.text')
    expect(code).toContain('onInput')
    expect(code).toContain('uuid: _ctx.id')
    expect(code).toContain('value: _ctx.v')
    expect(rewrites.files).toEqual({})
  })
})

describe('the 1.x import aliases', () => {
  it('answers the package names, vuex and the deep component paths', () => {
    expect(legacyAlias('druxt')).toBe('druxt')
    expect(legacyAlias('druxt-entity')).toBe('druxt-entity')
    expect(legacyAlias('vuex')).toBe('vuex')
    expect(legacyAlias('druxt/dist/components/DruxtModule.vue')).toBe('components/DruxtModule')
    expect(legacyAlias('druxt-entity/components/DruxtEntity.vue')).toBe('components/DruxtEntity')
  })

  // 1.x's router package had an index of its components, and its docs imported `DruxtRouterComponent` from it.
  it('answers the router package\'s component index, the one a 1.x package had', () => {
    expect(legacyAlias('druxt-router/dist/components')).toBe('druxt-router-components')
    expect(legacyAlias('druxt-router/components')).toBe('druxt-router-components')
    expect(isLegacyUnanswered('druxt-router/dist/components')).toBe(false)
    expect(legacyAlias('druxt-entity/dist/components')).toBeUndefined()
  })

  // 1.x kept each package's components out of its bundle, so a theme that extends a default imports its file.
  it('answers the deep path of a menu item, and of the menu block\'s default in its blocks folder', () => {
    expect(legacyAlias('druxt-menu/dist/components/DruxtMenuItem.vue')).toBe('components/DruxtMenuItem')
    expect(legacyAlias('druxt-menu/dist/components/blocks/DruxtBlockSystemMenuBlock.vue')).toBe('components/DruxtBlockSystemMenuBlock')
    expect(isLegacyUnanswered('druxt-menu/dist/components/DruxtMenuItem.vue')).toBe(false)
    expect(isLegacyUnanswered('druxt-menu/components/blocks/DruxtBlockSystemMenuBlock.vue')).toBe(false)
  })

  it.each(['DruxtBlockBlockContent', 'DruxtBlockPageTitleBlock', 'DruxtBlockSystemMainBlock'])('answers the deep path of the bundled block default %s', (name) => {
    expect(legacyAlias(`druxt-blocks/dist/components/blocks/${name}.vue`)).toBe(`components/${name}`)
    expect(isLegacyUnanswered(`druxt-blocks/dist/components/blocks/${name}.vue`)).toBe(false)
  })

  it('has the alias file of every component it answers', () => {
    for (const name of LEGACY_COMPONENTS) expect(existsSync(join(aliases, `${name}.ts`)), name).toBe(true)
  })

  it('does not answer what 2.x has no equivalent of, and says so', () => {
    expect(legacyAlias('druxt/dist/plugins/druxt.js')).toBeUndefined()
    expect(isLegacyUnanswered('druxt/dist/plugins/druxt.js')).toBe(true)
    expect(isLegacyUnanswered('druxt-entity/dist/components/Unknown.vue')).toBe(true)
    expect(isLegacyUnanswered('@druxt/core')).toBe(false)
    expect(isLegacyUnanswered('druxtjs')).toBe(false)
  })
})

describe('v-text on a component', () => {
  it('becomes the default slot, on a self-closing or an empty paired tag, and an element keeps its v-text', () => {
    const { code, count } = rewriteVText(`<template><NuxtLink :to="to" v-text="label" /><my-link v-text='other'></my-link><span v-text="plain" /><h2 v-text="title"></h2></template>`)
    expect(code).toBe(`<template><NuxtLink :to="to">{{ label }}</NuxtLink><my-link>{{ other }}</my-link><span v-text="plain" /><h2 v-text="title"></h2></template>`)
    expect(count).toBe(2)
  })

  it('keeps the other attributes, over several lines', () => {
    const { code, count } = rewriteVText(`<template>\n<NuxtLink\n  :to="\`/\${id}\`"\n  v-text="language.attributes.label"\n/>\n</template>`)
    // The newline before v-text stays, so the lines after keep their numbers.
    expect(code).toBe(`<template>\n<NuxtLink\n  :to="\`/\${id}\`"\n>{{ language.attributes.label }}</NuxtLink>\n</template>`)
    expect(count).toBe(1)
  })

  it('leaves a template without it alone, and the script block alone', () => {
    expect(rewriteVText('<template><p>{{ text }}</p></template>')).toEqual({ code: '<template><p>{{ text }}</p></template>', count: 0 })
    const script = `<template><p /></template>\n<script>\nconst example = '<NuxtLink v-text="x" />'\n</script>`
    expect(rewriteVText(script)).toEqual({ code: script, count: 0 })
  })

  it('finds the template block by its own tag, whatever else starts with the name', () => {
    const rewritten = '<NuxtLink>{{ label }}</NuxtLink>'
    const link = '<NuxtLink v-text="label" />'
    expect(rewriteVText(`<template-note>${link}</template-note>\n<template\n  lang="html"\n>${link}</template>`).code)
      .toBe(`<template-note>${link}</template-note>\n<template\n  lang="html"\n>${rewritten}</template>`)
    for (const source of [`<template ${link.replace('>', '')}`, '<template', '<template>', `<template-note>${link}</template-note>`]) {
      expect(rewriteVText(source)).toEqual({ code: source, count: 0 })
    }
  })

  // In a time that grows with the square of the length, each would run past the test's timeout.
  it('takes a time in proportion to the length of an opening tag that never ends', () => {
    const source = '<template '.repeat(50_000)
    expect(rewriteVText(source)).toEqual({ code: source, count: 0 })
  })

  it('takes a time in proportion to the length of the white space in a tag', () => {
    const space = ' '.repeat(100_000)
    const source = `<template><NuxtLink${space}to="/x" /><NuxtLink${space}to="/x"></NuxtLink></template>`
    expect(rewriteVText(source)).toEqual({ code: source, count: 0 })
    expect(rewriteVText(`<template><NuxtLink to="/x"${space}v-text="label" /></template>`).code)
      .toBe('<template><NuxtLink to="/x">{{ label }}</NuxtLink></template>')
  })

  it('takes an unquoted attribute value in its stride', () => {
    expect(rewriteVText('<template><NuxtLink to=/x v-text=label /></template>').code).toBe('<template><NuxtLink to=/x>{{ label }}</NuxtLink></template>')
  })
})
