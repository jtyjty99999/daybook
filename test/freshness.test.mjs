import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { workspace } from '../src/workspace.mjs'
import { wechatByName, wechatResultURL } from '../src/data.mjs'
import { articleHistory } from '../src/freshness.mjs'
import { distinctArticles } from '../src/identity.mjs'
import { recentSearches } from '../src/wechat-recent.mjs'

const dir = () => mkdtempSync(join(tmpdir(), 'daybook-history-'))
const account = wechatByName('Test')
const task = {
  kind: 'wechat',
  accounts: [account],
  url: account.url,
  query: '',
  name: '早读',
  selector: '',
  prompt: '',
  enabled: false,
  topic: '',
  time: '08:00',
  limit: 1,
}
const direct = 'https://mp.weixin.qq.com/s/'
const card = (id, date, title = id) =>
  `<article class="result-card"><h3><a href="${
    direct + id
  }">${title}</a></h3><a data-log="summary">摘要</a><a data-log="metainfo"><span>Test</span><span>${date}</span></a></article>`
const agent = async (input) => (input.includes('JSON') ? '["摘要"]' : '今日要点')
const save = (w, row, table = 'tasks') => w.action({ op: 'edit', table, row })
const list = (taskIds) => ({ name: '每日', time: '08:00', enabled: false, taskIds, topics: [] })
const run = async (w, id, table = 'tasks') => {
  const r = w.start(table, id, new Date(2026, 11, 28, 9))
  await r.promise
  return r.run
}

test('repeat runs broaden stale search before the limit and skip old results without calling the agent', async () => {
  const path = dir()
  let posts = card('first', '2026-12-17') + card('older', '2026-10-01')
  let monthly = card('later', '2026-12-22')
  const queries = [],
    reads = []
  let calls = 0
  const services = {
    agent: async (input) => {
      calls++
      return agent(input)
    },
    download: async (url) => {
      if (url.startsWith('https://www.sogou.com/')) {
        queries.push(new URL(url).searchParams.get('query'))
        return { url, html: url === account.url ? posts : monthly }
      }
      reads.push(url)
      return {
        url,
        html:
          '<h1 id="activity-name">' +
          url.split('/').pop() +
          '</h1><span id="js_name">Test</span><div id="js_content">全文</div>',
      }
    },
  }
  let w = workspace(path, services)
  const id = await save(w, { ...task })
  const listId = await save(w, list([id]), 'lists')
  await run(w, id)
  assert.equal(w.db.digests[0].articles[0].url, direct + 'first')
  await run(w, listId, 'lists')
  assert.equal(w.db.digests[0].articles[0].url, direct + 'later')
  assert.deepEqual(queries, ['Test', 'Test 2026年12月'])
  assert.deepEqual(reads, [direct + 'first', direct + 'later'])
  w = workspace(path, services)
  const empty = await run(w, id)
  assert.equal(empty.status, 'done')
  assert.equal(empty.digest, undefined)
  assert.match(empty.logs[0].message, /未发现新文章.*重复文章.*旧文.*2026-12-22/)
  assert.equal(calls, 4)
  assert.equal(reads.length, 2)
  posts += card('same-day', '2026-12-22')
  monthly = card('late-index', '2026-12-20')
  w = workspace(path, services)
  await run(w, id)
  assert.equal(w.db.digests[0].articles[0].url, direct + 'same-day')
  await run(w, id)
  assert.equal(w.db.digests[0].articles[0].url, direct + 'late-index')
  assert.equal((await w.action({ op: 'wechat-search', row: task })).items.length, 1)
})

test('publisher, date and normalized title bridge signed search results and permanent links', () => {
  const a = {
    taskId: 't',
    account: 'Test',
    published: Date.parse('2026-12-22'),
    title: 'AI，好消息！',
    url: wechatResultURL('Test', 'AI，好消息！'),
  }
  const b = {
    ...a,
    account: 'TEST',
    published: a.published + 3600000,
    title: 'AI, 好消息!',
    url: direct + 'b',
  }
  const h = articleHistory([{ listId: 'list', articles: [a] }], 't', { id: 't' }, [], '2026-12-23')
  assert(h.skip(b))
  assert(!h.skip({ ...b, published: b.published + 86400000 }))
  assert(!h.skip({ ...b, account: 'Other' }))
  assert.deepEqual(distinctArticles([b, a]), [b])
  assert.deepEqual(
    distinctArticles([
      { url: 'https://example.com/?p=1&utm_source=a' },
      { url: 'https://example.com/?p=1#b' },
      { url: 'https://example.com/?p=2' },
    ]).length,
    2
  )
  assert.equal(
    distinctArticles([
      { url: 'https://x.com/user/status/42' },
      { url: 'https://twitter.com/i/status/42' },
    ]).length,
    1
  )
})

test('simultaneous list and standalone triggers serialize, normal feeds skip tracking aliases before the limit', async () => {
  const path = dir()
  let urls = ['a?utm_source=first', 'a#test']
  let reads = 0
  const services = {
    agent,
    download: async (url) => {
      if (url.endsWith('/feed'))
        return {
          url,
          html:
            '<rss>' +
            urls
              .map(
                (u) =>
                  '<item><title>' +
                  u +
                  '</title><link>https://example.com/' +
                  u +
                  '</link><description>text</description></item>'
              )
              .join('') +
            '</rss>',
        }
      reads++
      return { url, html: '<article>' + '正文'.repeat(40) + '</article>' }
    },
  }
  const w = workspace(path, services)
  const id = await save(w, {
    ...w.db.tasks[1],
    id: undefined,
    url: 'https://example.com/feed',
    limit: 1,
  })
  const listId = await save(w, list([id]), 'lists')
  await Promise.all([run(w, id), run(w, listId, 'lists')])
  assert.equal(reads, 1)
  assert.equal(w.db.digests.filter((d) => !d.demo).flatMap((d) => d.articles).length, 1)
  urls = ['a?utm_campaign=second', 'b']
  await run(w, id)
  assert.equal(w.db.digests[0].articles[0].url, 'https://example.com/b')
  assert.equal(reads, 2)
})
test('updates to a monitored page are delivered after unchanged runs', async () => {
  let body = 'a'.repeat(80)
  const w = workspace(dir(), {
    agent,
    download: async (url) => ({ url, html: '<article>' + body + '</article>' }),
  })
  const id = await save(w, { ...w.db.tasks[1], id: undefined, kind: 'page' })
  assert((await run(w, id)).digest)
  assert(!(await run(w, id)).digest)
  body = 'b'.repeat(80)
  assert((await run(w, id)).digest)
})
test('local public snippets survive a ranking change, with no signed links or off-site cache URLs', async () => {
  const path = dir()
  const item = {
    account: 'Test',
    title: '公开文章',
    published: Date.now() - 86400000,
    body: '可阅读的摘录',
    url: wechatResultURL('Test', '公开文章'),
    openUrl: direct + '?signature=secret',
  }
  recentSearches(path).update('Test', [
    item,
    { ...item, url: 'https://other.example/' },
    { ...item, published: 1 },
  ])
  const cache = readFileSync(join(path, 'wechat-recent.json'), 'utf8')
  assert(!cache.includes('secret'))
  assert.equal(JSON.parse(cache).length, 1)
  const w = workspace(path, {
    agent,
    download: async (url) => ({ url, html: card('old', '2020-01-01') }),
  })
  const id = await save(w, { ...task })
  await run(w, id)
  assert.equal(w.db.digests[0].articles[0].url, item.url)
  assert.equal(w.db.digests[0].articles[0].partial, true)
  assert(!(await run(w, id)).digest)
})

test('relative dates on public cards sort correctly at year and day boundaries', async () => {
  const { publicationDate } = await import('../src/wechat-search.mjs')
  const now = Date.parse('2027-01-01T00:15:00+08:00')
  for (const value of ['12月31日', '昨天', '1小时前', '2026年12月31日', '2026-12-31'])
    assert.equal(publicationDate(value, now), Date.parse('2026-12-31'))
  assert.equal(publicationDate('刚刚', now), Date.parse('2027-01-01'))
})
