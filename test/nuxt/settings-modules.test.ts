import { afterEach, describe, expect, it } from 'vitest'
import { useNuxtApp, useRuntimeConfig, useState } from '#imports'
import { DRUXT_SETTINGS_DRUPAL_KEY, useDruxtSettings } from '@druxt/core/settings'

// The settings the schema, views and router modules own, as core resolves them. test/nuxt/settings.test.ts holds the
// cases that need core alone.

const fromDrupal = () => useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default'))
const config = () => useRuntimeConfig().public.druxt as Record<string, unknown>

describe('useDruxtSettings() with the modules\' settings', () => {
  afterEach(() => {
    fromDrupal().value = {}
  })

  it('resolves a module\'s default below Drupal, so Drupal turns schema refresh off', () => {
    // The schema module registers refresh on as a default, not in the public config.
    expect(config().schema).toBeUndefined()
    expect(useDruxtSettings().schema).toMatchObject({ refresh: true, filter: [] })
    fromDrupal().value = { schema: { refresh: false } }
    expect(useDruxtSettings().schema).toMatchObject({ refresh: false, filter: [] })
  })

  it('resolves the views module\'s default below Drupal, so Drupal can add a views page', () => {
    // As schema's: the views module registers its pages as a default, not in the public config.
    expect(config().views).toBeUndefined()
    expect(useDruxtSettings().views).toEqual({ pages: {} })
    fromDrupal().value = { views: { pages: { '/news': { viewId: 'news', displayId: 'page_1' } } } }
    expect(useDruxtSettings().views).toEqual({ pages: { '/news': { viewId: 'news', displayId: 'page_1' } } })
  })

  it('uses a value only Drupal sets, and the config\'s value for a key both set', () => {
    fromDrupal().value = { fromDrupal: 'drupal', router: { wildcard: true, canonical: false } }
    const settings = useDruxtSettings()
    expect(settings.fromDrupal).toBe('drupal')
    expect(settings.router).toMatchObject({ wildcard: false, canonical: false })
  })
})

describe('the client', () => {
  it('carries no module settings', () => {
    expect(useNuxtApp().$druxt.options).not.toHaveProperty('router')
    expect(useNuxtApp().$druxt.options).not.toHaveProperty('schema')
  })
})
