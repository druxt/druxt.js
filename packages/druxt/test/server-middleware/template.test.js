/**
 * @jest-environment node
 */
import fs from 'fs'
import http from 'http'
import os from 'os'
import path from 'path'

jest.mock('launch-editor', () => jest.fn())

// The middleware writes under the working directory, as it does in a Nuxt
// project. Each test runs in a directory of its own.
describe('devel template server middleware', () => {
  const cwd = process.cwd()
  let app
  let dir
  let launch
  let server

  const post = (url, body) =>
    new Promise((resolve, reject) => {
      const data = JSON.stringify(body)
      const req = http.request(
        {
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(data),
          },
          host: '127.0.0.1',
          method: 'POST',
          path: url,
          port: server.address().port,
        },
        (res) => {
          let text = ''
          res.on('data', (chunk) => {
            text += chunk
          })
          res.on('end', () => resolve({ status: res.statusCode, text }))
        },
      )
      req.on('error', reject)
      req.end(data)
    })

  const written = (file) => fs.readFileSync(path.join(dir, file), 'utf8')

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'druxt-template-'))
    process.chdir(dir)
    jest.resetModules()
    launch = require('launch-editor')
    app = require('../../src/server-middleware/template')
    server = await new Promise((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening))
    })
  })

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve))
    process.chdir(cwd)
    fs.rmSync(dir, { force: true, recursive: true })
  })

  test('writes a wrapper with the module mixin and its named slots', async () => {
    const res = await post('/add', {
      path: 'DruxtEntityNodeArticle',
      settings: {
        component: 'DruxtEntity',
        mixins: { DruxtEntityMixin: 'druxt-entity' },
        slots: ['default', 'debug', 'title', 'body'],
      },
    })

    const file = 'components/druxt/entity/NodeArticle.vue'
    expect(res.status).toBe(200)
    expect(JSON.parse(res.text)).toStrictEqual({ file })
    expect(launch).toHaveBeenCalledWith(file)

    const template = written(file)
    expect(template).toContain(
      `import { DruxtEntityMixin } from 'druxt-entity'`,
    )
    expect(template).toContain('mixins: [DruxtEntityMixin],')
    expect(template).toContain('<DruxtDebug :json="model" />')
    expect(template).toContain('<slot name="title" />')
    expect(template).toContain('<slot name="body" />')
    // The default slot is left out when there are named slots, and the debug
    // slot always is.
    expect(template).not.toContain('<slot name="default" />')
    expect(template).not.toContain('<slot name="debug" />')
  })

  test('writes the props, the only slot and the Druxt settings', async () => {
    const res = await post('/add', {
      path: 'DruxtBlockSystemPoweredByBlock',
      settings: {
        component: 'DruxtBlock',
        debug: 'block',
        druxt: {
          'query.fields': ['title'],
          '//query.include': ['uid'],
          wrapper: false,
        },
        props: [
          { key: 'block', type: 'object' },
          { key: 'value', type: 'object' },
        ],
        slots: ['default'],
      },
    })

    expect(res.status).toBe(200)
    const template = written('components/druxt/block/SystemPoweredByBlock.vue')
    expect(template).toContain('<DruxtDebug :json="block" />')
    expect(template).toContain('<slot name="default" />')
    expect(template).toContain('data: ({ value }) => ({ model: value }),')
    expect(template).toContain(`    'block',`)
    expect(template).toContain(`    'value',`)
    expect(template).toContain('  druxt: {')
    expect(template).toContain('    query: {')
    expect(template).toContain('      fields: ["title"],')
    // A key written with `//` is left in the file as a comment.
    expect(template).toContain('      // include: ["uid"],')
    expect(template).toContain('    wrapper: false,')
    expect(template).not.toContain('import ')
  })

  test('imports each mixin on a line of its own', async () => {
    await post('/add', {
      path: 'DruxtEntityNodePage',
      settings: {
        component: 'DruxtEntity',
        mixins: {
          DruxtEntityMixin: 'druxt-entity',
          DruxtRouterEntityMixin: 'druxt-router',
        },
      },
    })

    const template = written('components/druxt/entity/NodePage.vue')
    expect(template).toContain(
      `import { DruxtEntityMixin } from 'druxt-entity'\r\nimport { DruxtRouterEntityMixin } from 'druxt-router'\r\n\r\nexport default {`,
    )
    expect(template).toContain(
      'mixins: [DruxtEntityMixin, DruxtRouterEntityMixin],',
    )
  })

  test('writes a slot named by a string', async () => {
    await post('/add', {
      path: 'DruxtMenuMain',
      settings: { component: 'DruxtMenu', slots: 'items' },
    })

    expect(written('components/druxt/menu/Main.vue')).toContain(
      '<slot name="items" />',
    )
  })

  test('takes a component named in kebab case', async () => {
    const res = await post('/add', {
      path: 'DruxtViewRecipes',
      settings: { component: 'druxt-view' },
    })

    expect(res.status).toBe(200)
    expect(JSON.parse(res.text)).toStrictEqual({
      file: 'components/DruxtViewRecipes.vue',
    })
    expect(
      fs.existsSync(path.join(dir, 'components/DruxtViewRecipes.vue')),
    ).toBe(true)
  })

  test('writes a wrapper with no slots, props or settings', async () => {
    const res = await post('/add', {
      path: 'DruxtViewRecipes',
      settings: { component: 'DruxtView' },
    })

    expect(res.status).toBe(200)
    const template = written('components/druxt/view/Recipes.vue')
    expect(template).toContain('<DruxtDebug :json="model" />')
    expect(template).not.toContain('<slot')
  })

  test.each([
    ['no path', { settings: { component: 'DruxtEntity' } }],
    [
      'a path that is not a string',
      { path: ['DruxtEntity'], settings: { component: 'DruxtEntity' } },
    ],
    [
      'a path that leaves the components directory',
      { path: '../../DruxtEntity', settings: { component: 'DruxtEntity' } },
    ],
    ['no settings', { path: 'DruxtEntityNodeArticle' }],
    [
      'a component that leaves the components directory',
      {
        path: 'DruxtEntityNodeArticle',
        settings: { component: '../../Druxt' },
      },
    ],
  ])('refuses %s and writes nothing', async (name, body) => {
    const res = await post('/add', body)

    expect(res.status).toBe(400)
    expect(JSON.parse(res.text).error).toEqual(expect.any(String))
    expect(fs.readdirSync(dir)).toStrictEqual([])
    expect(launch).not.toHaveBeenCalled()
  })

  test('answers an error when the file cannot be written', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {})
    // A directory where the file would go.
    fs.mkdirSync(path.join(dir, 'components/druxt/view/Recipes.vue'), {
      recursive: true,
    })

    const res = await post('/add', {
      path: 'DruxtViewRecipes',
      settings: { component: 'DruxtView' },
    })

    expect(res.status).toBe(500)
    expect(error).toHaveBeenCalled()
    expect(launch).not.toHaveBeenCalled()
    error.mockRestore()
  })
})
