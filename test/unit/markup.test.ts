// cspell:ignore avascript (an encoded `j` before it, as an attack spells javascript)
import { describe, expect, it } from 'vitest'
import { FIELD_MARKUP_TAGS, filterFieldMarkup } from '../../packages/core/src/markup'

describe('filterFieldMarkup()', () => {
  it('keeps Drupal\'s field markup tags and their allowed attributes', () => {
    expect(FIELD_MARKUP_TAGS).toEqual(['a', 'abbr', 'b', 'big', 'code', 'del', 'em', 'i', 'ins', 'pre', 'q', 'small', 'span', 'strong', 'sub', 'sup', 'tt', 'ol', 'ul', 'li', 'p', 'br', 'img'])
    expect(filterFieldMarkup('Use <em>one</em> word, see <a href="/help" title="Help" class="x">help</a>.<br>'))
      .toBe('Use <em>one</em> word, see <a href="/help" title="Help" class="x">help</a>.<br>')
    expect(filterFieldMarkup('<img src="https://example.com/a.png" alt="A" width="2">')).toBe('<img src="https://example.com/a.png" alt="A">')
    expect(filterFieldMarkup('<A HREF=\'mailto:a@example.com\'>Mail</A>')).toBe('<a href="mailto:a@example.com">Mail</a>')
    expect(filterFieldMarkup(undefined)).toBe('')
  })

  it('reads what a script or a style holds as text, up to its own closing tag', () => {
    // A `<` and a letter in code, with a quote left open, is no tag that takes the closing tag with it.
    expect(filterFieldMarkup('<script>const x = "<a title=\'";</script><b>after</b>')).toBe('<b>after</b>')
    expect(filterFieldMarkup('<style>a::before{content:"<a title=\'"}</style><b>after</b>')).toBe('<b>after</b>')
    expect(filterFieldMarkup('<script>/* <!-- */</script><b>after</b>')).toBe('<b>after</b>')
    // The closing tag is the element's own, in any case, with space or attributes in it.
    expect(filterFieldMarkup('<script>"</style></scripts></script-x>"</SCRIPT ><b>after</b>')).toBe('<b>after</b>')
    expect(filterFieldMarkup('<script>x</script/><b>after</b>')).toBe('<b>after</b>')
    // One that never closes takes the rest.
    expect(filterFieldMarkup('Hi<script>x</script')).toBe('Hi')
    expect(filterFieldMarkup('Hi<script>x</b>')).toBe('Hi')
  })

  it('drops a script with its content, and any other tag Drupal does not allow, keeping its text', () => {
    expect(filterFieldMarkup('Hi<script>alert(1)</script> there')).toBe('Hi there')
    expect(filterFieldMarkup('<style>p{}</style><div><iframe src="/x"></iframe>Text</div>')).toBe('Text')
    expect(filterFieldMarkup('<h1 onclick="x()">Title</h1><!-- note -->')).toBe('Title')
  })

  it('strips every handler and any attribute it does not list', () => {
    expect(filterFieldMarkup('<img src="x.png" onerror="alert(1)">')).toBe('<img src="x.png">')
    expect(filterFieldMarkup('<img src=x onerror=alert(1)//>')).toBe('<img src="x">')
    expect(filterFieldMarkup('<span style="color:red" onmouseover=\'x()\' data-x="1">a</span>')).toBe('<span>a</span>')
  })

  it('drops a URL whose scheme is not http, https or mailto, however it is spelled', () => {
    for (const href of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', '&#106;avascript:alert(1)', '&#x6A;avascript:alert(1)', 'javascript&colon;alert(1)', 'data:text/html,<b>', 'vbscript:x']) {
      expect(filterFieldMarkup(`<a href="${href}">x</a>`), href).toBe('<a>x</a>')
    }
    expect(filterFieldMarkup('<img src="javascript:alert(1)" alt="a">')).toBe('<img alt="a">')
    expect(filterFieldMarkup('<a href="page?x=1#a:b">x</a>')).toBe('<a href="page?x=1#a:b">x</a>')
  })

  it('drops a protocol-relative URL, which names another host, and keeps a site-relative path', () => {
    for (const href of ['//evil.com', '/\\evil.com', '\\\\evil.com', '\\/evil.com', ' //evil.com', '&#47;/evil.com', '/\t/evil.com', '&bsol;&bsol;evil.com', '/&bsol;evil.com', '&sol;&bsol;evil.com']) {
      expect(filterFieldMarkup(`<a href="${href}">x</a>`), href).toBe('<a>x</a>')
    }
    expect(filterFieldMarkup('<img src="//evil.com/x" alt="a">')).toBe('<img alt="a">')
    expect(filterFieldMarkup('<a href="/relative">x</a>')).toBe('<a href="/relative">x</a>')
    expect(filterFieldMarkup('<img src="/files/x.png" alt="a">')).toBe('<img src="/files/x.png" alt="a">')
  })

  it('drops a tag whose quote never closes, with what follows it, as a browser reads it', () => {
    expect(filterFieldMarkup('before <a title="x>y</a> after')).toBe('before ')
    expect(filterFieldMarkup('before <a title=\'x>y</a> after')).toBe('before ')
    expect(filterFieldMarkup('before <a title="x">y</a> after')).toBe('before <a title="x">y</a> after')
    // The markup can end in a `>` that is inside the open quote. That `>` closes no tag.
    expect(filterFieldMarkup('before <a title="x>y</a>')).toBe('before ')
    expect(filterFieldMarkup('before <a title=\'x>y</a>')).toBe('before ')
    expect(filterFieldMarkup('before <img alt="x>')).toBe('before ')
  })

  it('reads a tag\'s name with its hyphens, as Drupal and a browser do', () => {
    // A custom element is not the allowed tag its name starts with.
    expect(filterFieldMarkup('<b-custom>text</b-custom>')).toBe('text')
    expect(filterFieldMarkup('<img-slider src="/x.png">')).toBe('')
    // Nor is it a script, so its text is kept.
    expect(filterFieldMarkup('<script-x>shown</script-x> after')).toBe('shown after')
    // A name that JavaScript's own objects have is a name like any other.
    expect(filterFieldMarkup('<constructor>shown</constructor> after')).toBe('shown after')
    expect(filterFieldMarkup('<b>text</b>')).toBe('<b>text</b>')
  })

  it('drops the slash that ends a tag before it reads the attributes, as Drupal does', () => {
    expect(filterFieldMarkup('line<br/>line<br />')).toBe('line<br>line<br>')
    expect(filterFieldMarkup('<img src="/a.png" alt="A"/>')).toBe('<img src="/a.png" alt="A">')
    // Drupal's filter takes the slash off a bare value too, so the two give the same link.
    expect(filterFieldMarkup('<a href=/path/>x</a>')).toBe('<a href="/path">x</a>')
    expect(filterFieldMarkup('<a href="/path/">x</a>')).toBe('<a href="/path/">x</a>')
  })

  // Each character is read once, however the markup is built.
  it.each(['<a', '<a"', '<a\'', '<!--', '<!', '</', '<script>', '<script></script>', '<style></script>'])('reads %s repeated many times in good time', (piece) => {
    const started = Date.now()
    filterFieldMarkup(piece.repeat(40_000))
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('escapes what nested, malformed or encoded markup leaves', () => {
    expect(filterFieldMarkup('<<script>script>alert(1)<</script>/script>')).toBe('&lt;/script&gt;')
    expect(filterFieldMarkup('<a href="/x>y" title=\'a>b\'>t</a>')).toBe('<a href="/x&gt;y" title="a&gt;b">t</a>')
    expect(filterFieldMarkup('a < b > c & d &amp; e')).toBe('a &lt; b &gt; c &amp; d &amp; e')
    expect(filterFieldMarkup('<b>open <i>unclosed')).toBe('<b>open <i>unclosed')
    expect(filterFieldMarkup('text <a href="/x"')).toBe('text ')
    expect(filterFieldMarkup('&lt;script&gt;alert(1)&lt;/script&gt;')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(filterFieldMarkup('<a title="&quot;><script>x</script>">t</a>')).toBe('<a title="&quot;&gt;&lt;script&gt;x&lt;/script&gt;">t</a>')
    expect(filterFieldMarkup('<a title=\'say "hi"\'>t</a>')).toBe('<a title="say &quot;hi&quot;">t</a>')
  })
})
