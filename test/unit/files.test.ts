import { describe, expect, it } from 'vitest'
import { isFilePath, resolveFileUrl, resolveFileUrlsInHtml, resolveSiteLink } from '../../packages/core/src/files'

const baseUrl = 'https://drupal.example.com'
const path = '/sites/default/files/logo.png'

describe('resolveFileUrl()', () => {
  it('keeps a path in the proxied files directory on the site, with proxy.files on', () => {
    expect(resolveFileUrl(path, { baseUrl, proxyFiles: true })).toEqual({ url: path, rewritten: false })
    expect(resolveFileUrl('/sites/example/files/a.pdf', { baseUrl, proxyFiles: 'example' })).toEqual({ url: '/sites/example/files/a.pdf', rewritten: false })
  })

  it('puts a proxied file under the app\'s base URL, where the site serves the proxy', () => {
    expect(resolveFileUrl(path, { baseUrl, proxyFiles: true, appBaseURL: '/' })).toEqual({ url: path, rewritten: false })
    expect(resolveFileUrl(path, { baseUrl, proxyFiles: true, appBaseURL: '/docs/' })).toEqual({ url: `/docs${path}`, rewritten: true })
    expect(resolveFileUrl('/sites/example/files/a.pdf', { baseUrl, proxyFiles: 'example', appBaseURL: '/docs' }).url).toBe('/docs/sites/example/files/a.pdf')
  })

  it('makes a path absolute on Drupal\'s base URL with proxy.files off, or outside the proxied directory', () => {
    expect(resolveFileUrl(path, { baseUrl })).toEqual({ url: `${baseUrl}${path}`, rewritten: true })
    expect(resolveFileUrl(path, { baseUrl, proxyFiles: false })).toEqual({ url: `${baseUrl}${path}`, rewritten: true })
    expect(resolveFileUrl('/system/files/private.pdf', { baseUrl, proxyFiles: true })).toEqual({ url: `${baseUrl}/system/files/private.pdf`, rewritten: true })
    expect(resolveFileUrl(path, { baseUrl, proxyFiles: 'example' }).rewritten).toBe(true)
  })

  // A Drupal served under a path writes that path into its file URLs. The site's proxy serves the files directory
  // from the site's root.
  it('keeps a proxied file on the site for a Drupal under a path, without that path', () => {
    const under = '/drupal/sites/default/files/a.png'
    expect(resolveFileUrl(under, { baseUrl: 'https://cms.example/drupal', proxyFiles: true })).toEqual({ url: '/sites/default/files/a.png', rewritten: true })
    expect(resolveFileUrl(under, { baseUrl: 'https://cms.example/drupal/', proxyFiles: true, appBaseURL: '/app/' })).toEqual({ url: '/app/sites/default/files/a.png', rewritten: true })
    // With Drupal's address left out of the pages, the page still has the path Drupal is served under.
    expect(resolveFileUrl(under, { baseUrl: '', basePath: '/drupal', proxyFiles: true })).toEqual({ url: '/sites/default/files/a.png', rewritten: true })
    // A path that only starts with the same letters is not under it, and the proxy off keeps Drupal's URL.
    expect(resolveFileUrl('/drupal-old/sites/default/files/a.png', { baseUrl: 'https://cms.example/drupal', proxyFiles: true }).url).toBe('https://cms.example/drupal-old/sites/default/files/a.png')
    expect(resolveFileUrl(under, { baseUrl: 'https://cms.example/drupal' })).toEqual({ url: 'https://cms.example/drupal/sites/default/files/a.png', rewritten: true })
  })

  // The site is served under the same path as Drupal, so the proxied URL is the one Drupal gave.
  it('says a URL that comes out as Drupal gave it was not rewritten, proxied or statically copied', () => {
    const under = '/drupal/sites/default/files/a.png'
    expect(resolveFileUrl(under, { baseUrl: 'https://cms.example/drupal', proxyFiles: true, appBaseURL: '/drupal/' })).toEqual({ url: under, rewritten: false })
    expect(resolveFileUrl(under, { baseUrl: 'https://cms.example/drupal', static: true, staticFiles: true, appBaseURL: '/drupal/' })).toEqual({ url: under, rewritten: false })
  })

  it('makes it absolute on filesUrl when set', () => {
    expect(resolveFileUrl(path, { baseUrl, filesUrl: 'https://cdn.example.com' }).url).toBe(`https://cdn.example.com${path}`)
  })

  it('makes it absolute on a static build, whatever proxy.files says', () => {
    expect(resolveFileUrl(path, { baseUrl, proxyFiles: true, static: true })).toEqual({ url: `${baseUrl}${path}`, rewritten: true })
    expect(resolveFileUrl(path, { baseUrl, filesUrl: 'https://cdn.example.com', proxyFiles: true, static: true }).url).toBe(`https://cdn.example.com${path}`)
  })

  it('leaves an absolute or protocol-relative URL as it is', () => {
    for (const url of ['https://cdn.example.com/a.png', '//cdn.example.com/a.png', 'data:image/png;base64,AA', '']) {
      expect(resolveFileUrl(url, { baseUrl }), url).toEqual({ url, rewritten: false })
    }
  })
})

describe('resolveFileUrlsInHtml()', () => {
  const body = '<p>Logo: <img src="/sites/default/files/inline-images/logo.png" alt="Logo" data-entity-type="file"> and <a href=\'/sites/default/files/brochure.pdf\'>the brochure</a>, <a href="/about">about</a>, <img src="https://cdn.example.com/x.png"> and <img src="/system/files/private.png"></p>'
  const resolve = (options: Parameters<typeof resolveFileUrl>[1]) => (url: string) => resolveFileUrl(url, options).url

  it('resolves each src and href under the files path, and leaves the rest of the markup byte for byte', () => {
    expect(resolveFileUrlsInHtml(body, resolve({ baseUrl }))).toBe(body
      .replace('"/sites/default/files/inline-images/logo.png"', `"${baseUrl}/sites/default/files/inline-images/logo.png"`)
      .replace('\'/sites/default/files/brochure.pdf\'', `'${baseUrl}/sites/default/files/brochure.pdf'`)
      .replace('"/system/files/private.png"', `"${baseUrl}/system/files/private.png"`))
  })

  it('keeps proxied files on the site, and makes them absolute on filesUrl or on a static build', () => {
    const proxied = resolveFileUrlsInHtml(body, resolve({ baseUrl, proxyFiles: true }))
    expect(proxied).toContain('src="/sites/default/files/inline-images/logo.png"')
    expect(proxied).toContain(`src="${baseUrl}/system/files/private.png"`)
    expect(resolveFileUrlsInHtml(body, resolve({ baseUrl, filesUrl: 'https://cdn.example.com' }))).toContain('src="https://cdn.example.com/sites/default/files/inline-images/logo.png"')
    expect(resolveFileUrlsInHtml(body, resolve({ baseUrl, proxyFiles: true, static: true }))).toContain(`src="${baseUrl}/sites/default/files/inline-images/logo.png"`)
  })

  it('reads a value to the quote that opened it, so the other quote may be in a file name', () => {
    expect(resolveFileUrlsInHtml('<img src="/sites/default/files/Bob\'s.png">', resolve({ baseUrl }))).toBe(`<img src="${baseUrl}/sites/default/files/Bob's.png">`)
    expect(resolveFileUrlsInHtml('<a href=\'/sites/default/files/a"b.pdf\'>x</a>', resolve({ baseUrl }))).toBe(`<a href='${baseUrl}/sites/default/files/a%22b.pdf'>x</a>`)
  })

  it('resolves an attribute of a tag only, and leaves the same words in a text alone', () => {
    const text = '<p>Use src="/sites/default/files/a.png" here.</p><pre>&lt;img src="/sites/default/files/a.png"&gt;</pre>'
    expect(resolveFileUrlsInHtml(text, resolve({ baseUrl }))).toBe(text)
    // A `>` inside an earlier attribute's value does not end the tag.
    expect(resolveFileUrlsInHtml('<img alt="1 > 0" src="/sites/default/files/a.png">', resolve({ baseUrl }))).toBe(`<img alt="1 > 0" src="${baseUrl}/sites/default/files/a.png">`)
  })

  it('leaves markup quoted in another attribute, a comment, a script, a style or a text area alone', () => {
    const image = '<img src="/sites/default/files/a.png">'
    const quoted = [
      '<div data-note=\'use src="/sites/default/files/a.png" here\'></div>',
      '<div data-note=" href=\'/sites/default/files/a.pdf\'"></div>',
      '<div data-note = \'x src="/sites/default/files/a.png"\'></div>',
      `<!-- ${image} -->`,
      `<script type="text/template">${image}</script>`,
      `<STYLE>/* ${image} */</style >`,
      `<textarea rows="2">${image}</textarea>`,
      `<!-- ${image}`,
    ]
    for (const text of quoted) expect(resolveFileUrlsInHtml(text, resolve({ baseUrl })), text).toBe(text)
    // The markup around them is still resolved, a script's own `src` included.
    const resolved = `<img src="${baseUrl}/sites/default/files/a.png">`
    for (const text of quoted.slice(0, -1)) expect(resolveFileUrlsInHtml(`${image}${text}${image}`, resolve({ baseUrl })), text).toBe(`${resolved}${text}${resolved}`)
    expect(resolveFileUrlsInHtml('<script src="/sites/default/files/a.js"></script>', resolve({ baseUrl }))).toBe(`<script src="${baseUrl}/sites/default/files/a.js"></script>`)
    expect(resolveFileUrlsInHtml('<div data-note=\'src="x"\' SRC = "/sites/default/files/a.png"></div>', resolve({ baseUrl }))).toBe(`<div data-note='src="x"' SRC = "${baseUrl}/sites/default/files/a.png"></div>`)
  })

  it('resolves what follows a comment, however HTML closes it, and what follows a self-closed tag in an SVG', () => {
    const image = '<img src="/sites/default/files/a.png">'
    const before = ['<!-- x -->', '<!-- x --!>', '<!---->', '<!-->', '<!--->', '<svg><script/></svg>', '<svg><style type="text/css" /></svg>']
    for (const text of before) expect(resolveFileUrlsInHtml(`${text}${image}`, resolve({ baseUrl })), text).toBe(`${text}<img src="${baseUrl}/sites/default/files/a.png">`)
  })

  it('reads long markup with unclosed tags and quotes in a moment', () => {
    const started = performance.now()
    for (const part of ['<a "', '<a \'', '<a', '<a src="/sites/default/files/', ' src=', '<!--', '<!-- -', '<script>', '<script ', '</script']) resolveFileUrlsInHtml(part.repeat(40_000), resolve({ baseUrl }))
    // One tag with a long name, a long space or many attributes.
    for (const part of ['a', ' ', ' a', ' a=', ' a="']) resolveFileUrlsInHtml(`<a ${part.repeat(40_000)}>`, resolve({ baseUrl }))
    expect(performance.now() - started).toBeLessThan(500)
  })

  it('leaves a path outside the files directories, and an attribute that only ends in src, alone', () => {
    const other = '<img data-src="/sites/default/files/a.png"><a href="/sites/default/about">x</a>'
    expect(resolveFileUrlsInHtml(other, resolve({ baseUrl }))).toBe(other)
  })

  // HTML ignores the slash of `<textarea/>`: the element is open, and what follows is its text.
  it('leaves the text of a text area written as self-closed byte for byte', () => {
    for (const text of ['<textarea/><img src="/sites/default/files/a.png"></textarea>', '<TEXTAREA rows="2" /><img src="/sites/default/files/a.png"></TEXTAREA>']) {
      expect(resolveFileUrlsInHtml(text, resolve({ baseUrl }))).toBe(text)
    }
  })

  it('resolves a src and an href written with no quotes, and quotes a value that needs them', () => {
    expect(resolveFileUrlsInHtml('<img src=/sites/default/files/a.png>', resolve({ baseUrl }))).toBe(`<img src=${baseUrl}/sites/default/files/a.png>`)
    expect(resolveFileUrlsInHtml('<a href=/sites/default/files/a.pdf class=x>a</a>', resolve({ baseUrl }))).toBe(`<a href=${baseUrl}/sites/default/files/a.pdf class=x>a</a>`)
    expect(resolveFileUrlsInHtml('<img src=/sites/default/files/a.png>', () => 'https://cdn.example/a.png?x="1"')).toBe('<img src="https://cdn.example/a.png?x=&quot;1&quot;">')
    expect(resolveFileUrlsInHtml('<img data-src=/sites/default/files/a.png>', resolve({ baseUrl }))).toBe('<img data-src=/sites/default/files/a.png>')
    // With nothing after the `=`, HTML reads the next attribute as the value.
    expect(resolveFileUrlsInHtml('<img src=/sites/default/files/a.png alt=Logo>', () => '')).toBe('<img src="" alt=Logo>')
  })

  // A site's own resolver can answer any text, and an app's base path can hold an apostrophe.
  it('writes the quote an attribute is in as an entity, when a resolved URL holds it', () => {
    const to = (name: string) => () => `https://cdn.example.com/${name}`
    expect(resolveFileUrlsInHtml('<img src=\'/sites/default/files/a.png\' alt="x">', to('Bob\'s.png'))).toBe('<img src=\'https://cdn.example.com/Bob&#39;s.png\' alt="x">')
    expect(resolveFileUrlsInHtml('<img src="/sites/default/files/a.png" alt="x">', to('a"b.png'))).toBe('<img src="https://cdn.example.com/a&quot;b.png" alt="x">')
    // The other quote ends nothing, so it stays as it is.
    expect(resolveFileUrlsInHtml('<img src="/sites/default/files/a.png">', to('Bob\'s.png'))).toBe('<img src="https://cdn.example.com/Bob\'s.png">')
    expect(resolveFileUrlsInHtml('<img src=\'/sites/default/files/a.png\'>', to('a"b.png'))).toBe('<img src=\'https://cdn.example.com/a"b.png\'>')
  })
})

describe('resolveFileUrl() with druxt.static.files', () => {
  it('keeps a public file on the site on a static build, under the app\'s base URL, as the build copied it', () => {
    expect(resolveFileUrl(path, { baseUrl, static: true, staticFiles: true })).toEqual({ url: path, rewritten: false })
    expect(resolveFileUrl(path, { baseUrl, static: true, staticFiles: true, appBaseURL: '/' })).toEqual({ url: path, rewritten: false })
    expect(resolveFileUrl(path, { baseUrl, static: true, staticFiles: true, appBaseURL: '/docs/' })).toEqual({ url: `/docs${path}`, rewritten: true })
    expect(resolveFileUrl('/sites/example/files/a.pdf', { baseUrl, static: true, staticFiles: true, filesUrl: 'https://cdn.example.com' }).url).toBe('/sites/example/files/a.pdf')
  })

  it('still makes a private file absolute, and ignores the option off a static build', () => {
    expect(resolveFileUrl('/system/files/private.pdf', { baseUrl, static: true, staticFiles: true })).toEqual({ url: `${baseUrl}/system/files/private.pdf`, rewritten: true })
    expect(resolveFileUrl(path, { baseUrl, staticFiles: true })).toEqual({ url: `${baseUrl}${path}`, rewritten: true })
    expect(resolveFileUrl(path, { baseUrl, proxyFiles: true, staticFiles: true })).toEqual({ url: path, rewritten: false })
  })
})

// The link rules 0.x gained in 0.26.0 (#1165): Drupal serves its files, and a URL on the site's own hosts is a page.
describe('isFilePath()', () => {
  it.each(['/sites/default/files/guide.pdf', '/sites/example.com/files/a/b.png', '/system/files/private.pdf', '/sites/default/files'])('takes %s as a Drupal file', (path) => {
    expect(isFilePath(path)).toBe(true)
  })

  it.each(['/sites', '/sites/default', '/files/guide.pdf', '/system/filesystem', '/recipes/sites/default/files/a.pdf', ''])('takes %s as no file', (path) => {
    expect(isFilePath(path)).toBe(false)
  })

  it('takes a file below Drupal\'s base path as one', () => {
    expect(isFilePath('/drupal/sites/default/files/guide.pdf', '/drupal')).toBe(true)
    expect(isFilePath('/drupal/sites/default/files/guide.pdf', '/drupal/')).toBe(true)
    expect(isFilePath('/drupal/recipes', '/drupal')).toBe(false)
    expect(isFilePath('/other/sites/default/files/guide.pdf', '/drupal')).toBe(false)
  })
})

describe('resolveSiteLink()', () => {
  const site = { hosts: ['drupal.example.com', 'www.example.com'], fileUrl: (url: string) => `https://files.example.com${url}` }

  it('links a Drupal file where the site serves Drupal\'s files', () => {
    expect(resolveSiteLink('/sites/default/files/guide.pdf', site)).toEqual({ href: 'https://files.example.com/sites/default/files/guide.pdf' })
    expect(resolveSiteLink('/system/files/private.pdf', site)).toEqual({ href: 'https://files.example.com/system/files/private.pdf' })
    expect(resolveSiteLink('/drupal/sites/default/files/guide.pdf', { ...site, basePath: '/drupal' })).toEqual({ href: 'https://files.example.com/drupal/sites/default/files/guide.pdf' })
  })

  it('keeps an absolute link to a file as it is', () => {
    expect(resolveSiteLink('https://drupal.example.com/sites/default/files/guide.pdf', site)).toEqual({ href: 'https://drupal.example.com/sites/default/files/guide.pdf' })
    expect(resolveSiteLink('https://drupal.example.com/drupal/sites/default/files/guide.pdf', { ...site, basePath: '/drupal' })).toEqual({ href: 'https://drupal.example.com/drupal/sites/default/files/guide.pdf' })
  })

  it('routes an absolute URL on Drupal\'s host or the site\'s own, with its query and hash', () => {
    expect(resolveSiteLink('https://drupal.example.com/recipes?tag=12#top', site)).toEqual({ to: '/recipes?tag=12#top' })
    expect(resolveSiteLink('https://www.example.com/about', site)).toEqual({ to: '/about' })
    // The scheme is not compared, so an `http:` link to an `https:` site is the site's too.
    expect(resolveSiteLink('http://drupal.example.com/about', site)).toEqual({ to: '/about' })
    expect(resolveSiteLink('//www.example.com/about', site)).toEqual({ to: '/about' })
    expect(resolveSiteLink('https://drupal.example.com', site)).toEqual({ to: '/' })
  })

  // As a route, `//other.example.com` is a link to that host.
  it('links a URL whose path starts with two slashes as it is written', () => {
    for (const url of ['https://drupal.example.com//other.example.com/about', '//drupal.example.com//other.example.com', 'https://drupal.example.com/\\other.example.com/about']) {
      expect(resolveSiteLink(url, site), url).toEqual({ href: url })
    }
  })

  it('leaves every other link to the caller', () => {
    expect(resolveSiteLink('https://druxtjs.org/guide', site)).toBeUndefined()
    expect(resolveSiteLink('https://drupal.example.com.evil.test/about', site)).toBeUndefined()
    expect(resolveSiteLink('ftp://drupal.example.com/file', site)).toBeUndefined()
    expect(resolveSiteLink('mailto:druxt@example.com', site)).toBeUndefined()
    expect(resolveSiteLink('/recipes', site)).toBeUndefined()
    expect(resolveSiteLink('', site)).toBeUndefined()
    expect(resolveSiteLink('https://drupal.example.com/about', { hosts: [undefined, ''] })).toBeUndefined()
  })

  it('links a file as it is without a file resolver', () => {
    expect(resolveSiteLink('/sites/default/files/guide.pdf', {})).toEqual({ href: '/sites/default/files/guide.pdf' })
  })
})

