import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseHTML } from 'linkedom'
import { pageText } from '../src/page-text.mjs'
import { translateBatch, translateParts } from '../src/translation.mjs'
import { staticPage } from '../src/fetch.mjs'
import { workspace } from '../src/workspace.mjs'

test('translation operation validates targets, count and preserves source and backup', async () => {
  const w = workspace(mkdtempSync(join(tmpdir(), 'daybook-lang-')), {
    agent: async (msg) => {
      assert.match(msg, /简体中文/)
      return JSON.stringify(['阅读', '写作'])
    },
  })
  const original = JSON.stringify(w.db)
  const result = await w.action({ op: 'translate', language: 'zh-CN', texts: ['Read', 'Write'] })
  assert.deepEqual(result, ['阅读', '写作'])
  assert.equal(JSON.stringify(w.db), original)
  await assert.rejects(
    translateBatch(['Read'], 'zh-CN', async () => '[]'),
    /不对应/
  )
  await assert.rejects(
    translateBatch(['Read'], 'xx', async () => '[]'),
    /语言/
  )
  await assert.rejects(
    translateBatch(['Read'.repeat(1100)], 'en', async () => '[]'),
    /长度/
  )
})
test('translation splits long passages, respects cancellation and reuses completed batches', async () => {
  const text = 'word '.repeat(840) + '🍏' + '第二段'.repeat(100)
  const items = [...Array.from({ length: 87 }, (_, i) => 'line ' + i), text, 'word', 'word']
  let hits = 0,
    active = true
  const cache = new Map()
  const send = async (batch) => {
    assert(batch.length <= 42 && batch.join('').length <= 4200)
    hits++
    if (hits === 1) active = false
    return batch.map((s) => s.toUpperCase())
  }
  const run = () =>
    translateParts(
      items,
      'en',
      cache,
      send,
      () => {},
      () => active
    )
  assert.equal(await run(), undefined)
  active = true
  assert.deepEqual(
    await run(),
    items.map((t) => t.toUpperCase())
  )
  const count = hits
  await run()
  assert.equal(hits, count)
})
test('browser snapshot removes executable content and retains article structure', () => {
  const html = staticPage({
    html: '<body><main onclick="alert(1)"><h1>Read</h1><form>private</form><script>bad()</script><a href="/a">click</a><img src="/cover.jpg"><iframe src="x"></iframe></main></body>',
    url: 'https://example.org/',
  })
  assert.doesNotMatch(html, /onclick|private|script|iframe|<a href/i)
  assert.match(html, /<h1>Read<\/h1>/)
  assert.match(html, /https:\/\/example.org\/cover.jpg/)
})
test('original page restore preserves inline structure, visible edits and excluded nodes', () => {
  const { document } = parseHTML(
    '<html><body><main><h1>Example</h1><p> Read <b>more</b></p><pre>code</pre><textarea>private</textarea><span hidden>secret</span></main></body></html>'
  )
  document.defaultView.getComputedStyle = () => ({ visibility: 'visible' })
  for (const el of document.querySelectorAll('*')) el.getClientRects = () => [{}]
  assert.deepEqual(pageText(document, 'collect', 'one', []), ['Example', 'Read', 'more'])
  assert.equal(pageText(document, 'apply', 'stale', ['a', 'b', 'c']), false)
  pageText(document, 'apply', 'one', ['标题', '阅读', '<i>更多</i>'])
  assert.equal(document.querySelector('b').textContent, '<i>更多</i>')
  assert.equal(document.querySelector('i'), null)
  document.querySelector('h1').textContent = 'Updated'
  pageText(document, 'restore', 'one', [])
  assert.equal(document.querySelector('h1').textContent, 'Updated')
  assert.equal(document.querySelector('p').textContent, ' Read more')
})
