import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { articleText, checkLayout, images, prose } from '../src/article.mjs'
import { workspace } from '../src/workspace.mjs'
import { extract, collect } from '../src/fetch.mjs'
import { feedArticles } from '../src/wechat.mjs'
const temp = () => mkdtempSync(join(tmpdir(), 'daybook-archive-'))
const url = 'https://example.org/blog/post/'
const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZ8AAAAASUVORK5CYII=',
  'base64'
)
const body =
  '<p>Hello <code>foo()</code></p><pre><code class="language-js">if (ok) {<br>&nbsp; <span>run(&lt;value&gt;)</span><br><br>}</code></pre><table><thead><tr><th>名字</th></tr></thead><tbody><tr><td>内容</td></tr></tbody></table><img src="placeholder" data-src="../graph.png" alt="Graph"><img srcset="small.png 1x, ../graph.png 2x">'
const page = {
  url,
  html:
    '<title>Example</title><article>' +
    body +
    '<script>secret()</script><a href="javascript:bad()">text</a></article>',
}
const agent = async (input) => (input.includes('JSON') ? '["摘要"]' : '要点')
test('extracts safe ordered text, inline and block code, tables and lazy images', () => {
  const { layout, body } = extract(page)
  checkLayout(layout)
  assert.equal(layout[1].tag, 'pre')
  assert.equal(layout[1].text, 'if (ok) {\n  run(<value>)\n\n}')
  assert.equal(layout[1].lang, 'js')
  assert(body.includes(layout[1].text))
  assert(!JSON.stringify(layout).includes('javascript:'))
  assert(!body.includes('secret'))
  assert.deepEqual(
    images(layout).map((x) => x.src),
    Array(2).fill('https://example.org/blog/graph.png')
  )
  assert(prose(layout).includes('名字'))
  assert(!prose(layout).join('').includes('foo()'))
  assert.throws(() => checkLayout([{ tag: 'script', children: [] }]))
  assert.throws(() => checkLayout([{ tag: 'img', src: url, alt: '', asset: '../state' }]))
  assert.throws(() => checkLayout([{ tag: 'a', href: 'javascript:bad()', children: [] }]))
})
test('article → digest → restart → archive → offline migration and Markdown', async () => {
  const dir = temp()
  const w = workspace(dir, {
    agent,
    collect: (task) => collect({ ...task, kind: 'page', url, selector: 'article' }, async () => page),
  })
  await w.start('tasks', 's0').promise
  const a = w.db.digests[0].articles[0]
  let downloads = 0
  const stored = workspace(dir, {
    download: async () => {
      throw Error('offline')
    },
    downloadImage: async (src) => {
      downloads++
      assert(src.endsWith('/graph.png'))
      return image
    },
  })
  const stats = await stored.action({ op: 'archive', id: a.id })
  assert.deepEqual(stats, { images: 2, missing: 0, partial: false })
  assert.equal(downloads, 1)
  const backup = stored.backup()
  assert.equal(Object.keys(backup.media).length, 1)
  const outDir = temp()
  await workspace(outDir).action({ op: 'import', backup: structuredClone(backup) })
  const restored = workspace(outDir)
  const img = images(restored.db.archive[0].layout)[0]
  assert.deepEqual(restored.media(img.asset).bytes, image)
  const md = await restored.action({ op: 'markdown', id: a.id })
  assert(md.includes('\x60\x60\x60js\nif (ok) {\n  run(<value>)\n\n}'))
  assert(md.includes('![Graph](data:image/png;base64,'))
  assert(!md.includes('/media/'))
  assert.throws(() => restored.media('../state'))
  backup.media[img.asset] = 'invalid'
  await assert.rejects(workspace(temp()).action({ op: 'import', backup }), /图片损坏/)
})
test('WeChat preview, manual HTML capture, failed image retry and legacy text recovery', async () => {
  const link = 'https://mp.weixin.qq.com/s/example'
  const row = feedArticles(
    '<rss><item><title>Test</title><link>' +
      link +
      '</link><content:encoded><![CDATA[' +
      body +
      ']]></content:encoded></item></rss>',
    '测试'
  )[0]
  const dir = temp()
  let down = true
  const w = workspace(dir, {
    downloadImage: async () => (down ? Buffer.from('<html>authentication required</html>') : image),
    download: async () => ({
      url: link,
      html: '<title>Test</title><div id="js_content">' + body + '</div>',
    }),
  })
  const result = await w.action({ op: 'wechat-save', row })
  assert.equal(result.missing, 2)
  assert.equal(w.db.archive[0].layout[1].tag, 'pre')
  down = false
  assert.equal((await w.action({ op: 'repair', id: result.id })).missing, 0)
  const saved = w.db.archive[0]
  delete saved.layout
  const before = saved.date
  await w.action({ op: 'repair', id: result.id })
  assert(readdirSync(dir).some((n) => n.endsWith('.bak')))
  assert.equal(saved.date, before)
  assert.equal(saved.layout[1].text, row.layout[1].text)
  const capture = await w.action({
    op: 'wechat-save',
    row: { url: link + '2', body: '手动提取', title: 'Mac', html: body },
  })
  assert.equal(capture.images, 2)
  assert(articleText(w.db.archive[0].layout).includes('foo()'))
})
test('direct article clicks respect original CSS selectors and archive inline data images without fetching', async () => {
  const w = workspace(temp(), {
    download: async () => ({
      url,
      html:
        '<div id="post">' +
        body.replace(/<img.*$/, '') +
        '<img src="data:image/png;base64,' +
        image.toString('base64') +
        '"></div>',
    }),
    downloadImage: async () => {
      throw Error('unnecessary network')
    },
  })
  const a = w.db.digests[0].articles[0]
  Object.assign(
    w.db.tasks.find((t) => t.id === a.taskId),
    { kind: 'page', selector: '#post' }
  )
  await w.action({ op: 'content', id: a.id })
  const result = await w.action({ op: 'archive', id: a.id })
  assert.equal(result.images, 1)
  assert.equal(result.missing, 0)
  assert.equal(w.db.archive[0].layout[1].tag, 'pre')
})
