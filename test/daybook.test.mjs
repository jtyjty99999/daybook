import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { workspace } from '../src/workspace.mjs'
import { parseFeed, discover, collect, checkAddress, web, extract } from '../src/fetch.mjs'
import { dayKey } from '../src/data.mjs'
const temp = () => mkdtempSync(join(tmpdir(), 'daybook-test-'))
const url = 'https://example.com/'
const text = 'Long technical article about local note keeping and reading lists. '.repeat(6)
const html = '<title>Page title</title><nav>outside</nav><article><p>' + text + '</p></article>'
const page = { url, html }
const fake = async (task) => [
  {
    id: 'article_' + task.id,
    task: task.name,
    taskId: task.id,
    title: 'Title',
    topic: task.topic,
    url: url + task.id,
    body: text,
  },
]
const agent = async (prompt) => (prompt.includes('JSON') ? '["测试摘要"]' : '要点')
test('RSS and Atom, relative CSS links, dedupe, extract body and remove navigation', async () => {
  const feed = parseFeed(
    {
      url,
      html: '<rss><channel><item><title>Test</title><link>https://example.com/1</link><description><![CDATA[<b>abc</b>]]></description></item></channel></rss>',
    },
    1
  )
  assert.equal(feed[0].excerpt, 'abc')
  assert.equal(
    parseFeed(
      {
        url,
        html: '<feed><entry><title>entry</title><link rel="alternate" href="/post"/></entry></feed>',
      },
      2
    )[0].url,
    '/post'
  )
  const links = '<article><a href="/a">Title</a><a href="/a#b">Again</a></article>'
  const items = await collect({ kind: 'links', selector: 'article a', url, limit: 3 }, async (u) =>
    u === url ? { url, html: links } : page
  )
  assert.equal(items.length, 1)
  assert.equal(items[0].url, url + 'a')
  assert(!items[0].body.includes('outside'))
  assert.equal(extract(page, 'article').body, text.trim())
})
test('site script and X feed mapping', async () => {
  const items = await discover(
    { kind: 'github', limit: 1 },
    {
      url: 'https://github.com/trending',
      html: '<article class="Box-row"><h2><a href="/a/b"> a / b</a></h2></article>',
    }
  )
  assert.equal(items[0].title, 'a/b')
  const posts = await collect({ kind: 'twitter', url: 'https://x.com/example', limit: 2 }, async (u) => {
    assert(u.endsWith('/twitter/user/example'))
    return {
      url: u,
      html: '<rss><item><title>test</title><description>public post</description><link>https://x.com/example/status/123</link></item></rss>',
    }
  })
  assert.equal(posts[0].body, 'public post')
})
test('only web URLs and public addresses', () => {
  for (const address of ['10.0.1.5', '127.0.0.1', '::1', '::ffff:127.0.0.1', '169.254.169.254'])
    assert.throws(() => checkAddress(address))
  assert.throws(() => web('file:///etc/hosts'))
  assert.throws(() => web('javascript:alert(0)'))
})
test('calendar, dynamic topic union, independent triggers, prompt, same-day restart', async () => {
  const dir = temp(),
    calls = []
  const w = workspace(dir, {
    collect: fake,
    agent: async (s) => {
      calls.push(s)
      return agent(s)
    },
  })
  const l = w.db.lists[0]
  Object.assign(l, { enabled: true, topics: ['t0'], taskIds: ['s0', 's3'] })
  w.db.tasks[0].prompt = '保留数字'
  w.db.tasks[2].topic = ''
  w.db.tasks[6].enabled = true
  w.tick(new Date(2026, 11, 20, 7, 59))
  assert.equal(w.db.runs.length, 0)
  const now = new Date(2026, 11, 20, 9)
  w.tick(now)
  w.tick(now)
  await new Promise((r) => setImmediate(r))
  assert.equal(w.db.runs.length, 2)
  assert(w.db.runs.every((r) => r.status === 'done'))
  assert(calls.some((s) => s.includes('保留数字')))
  const d = w.db.digests.find((d) => d.date === dayKey(now) && d.listId === l.id)
  assert.equal(d.lead, '要点')
  assert.deepEqual(
    d.articles.map((a) => a.taskId),
    ['s0', 's1', 's3']
  )
  const reload = workspace(dir)
  reload.tick(now)
  assert.equal(reload.db.runs.length, 2)
})
test('archive, AI, draft and JSON backup survive migration', async () => {
  const w = workspace(temp(), { collect: fake, agent })
  await w.start('tasks', 's0').promise
  const a = w.db.digests[0].articles[0]
  for (const op of ['read', 'summary', 'archive', 'archive']) await w.action({ op, id: a.id })
  assert.equal(w.db.archive.length, 1)
  assert.equal(w.db.archive[0].body, text)
  assert.equal(w.db.archive[0].ai, '要点')
  assert.equal(w.db.archive[0].topic, 't0')
  await w.action({ op: 'edit', table: 'drafts', row: { name: '笔记', body: '**text**' } })
  const dir = temp(),
    m = workspace(dir)
  await m.action({ op: 'import', backup: structuredClone(w.db) })
  assert(readdirSync(dir).some((n) => n.endsWith('.bak')))
  assert.deepEqual(workspace(dir).db, m.db)
  await assert.rejects(() => m.action({ op: 'import', backup: {} }))
  assert.equal(m.db.drafts.length, 1)
})
test('failure remains visible and never masquerades as an AI digest', async () => {
  const w = workspace(temp(), {
    collect: fake,
    agent: async () => {
      throw Error('offline')
    },
  })
  const r = w.start('tasks', 's0')
  await r.promise
  assert.equal(r.run.status, 'partial')
  assert.match(r.run.logs[0].message, /摘录/)
  const v = workspace(temp(), {
    collect: async () => {
      throw Error('source offline')
    },
  })
  const l = v.start('lists', 'l0')
  await l.promise
  assert.equal(l.run.status, 'failed')
  assert.equal(v.db.digests[0].articles.length, 0)
})
