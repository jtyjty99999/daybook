import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { wechatDefaults, wechatArticleURL } from '../src/data.mjs'
import { directory, wechatService, checkSearch } from '../src/wechat.mjs'
import { extract } from '../src/fetch.mjs'
import { workspace, validate } from '../src/workspace.mjs'

const temp = () => mkdtempSync(join(tmpdir(), 'daybook-wechat-'))
const [one, two] = wechatDefaults
const task = {
  kind: 'wechat',
  name: '微信早读',
  topic: 't0',
  selector: '',
  url: one.url,
  accounts: [one, two],
  query: 'agent Harness',
  prompt: '',
  enabled: false,
  time: '08:00',
  limit: 3,
}
function item(id, day, title = 'Agent', body = 'Harness 从哪里开始？') {
  return `<item><title>${title}</title><pubDate>2026-12-${day}T10:00:00Z</pubDate><link>https://mp.weixin.qq.com/s/${id}?scene=1</link><description>短摘要</description>
 <content:encoded><![CDATA[<p>${body}</p><script>never include this</script><p>下一段。</p>]]></content:encoded></item>`
}
const feed = (items) => ({ html: '<rss><channel>' + items.join('') + '</channel></rss>' })
const agent = async (input) => (input.includes('JSON') ? '["本地测试摘要"]' : '本地测试要点')
test('public directory only accepts known feeds and unique accounts', () => {
  const a = (url) => '<a href="' + url + '">测试号</a>'
  assert.deepEqual(
    directory('<main>' + a(one.url) + a(one.url) + a('https://example.org/feed.xml') + '</main>'),
    [{ name: '测试号', url: one.url }]
  )
  assert.throws(() => checkSearch({ ...task, accounts: [one, one] }))
  assert.throws(() => checkSearch({ ...task, accounts: [{ ...one, url: 'http://127.0.0.1:4317/' }] }))
  assert.throws(() => checkSearch({ ...task, limit: 11 }))
  assert.throws(() => directory('<main>维护</main>'))
})
test('match all terms in full articles, drop duplicate links, sort before limit and share cache', async () => {
  let calls = 0
  const service = wechatService(async (url) => {
    calls++
    return url === one.url
      ? feed([item('first', 11), item('other', 15, 'unrelated'), item('dupe', 12)])
      : feed([item('dupe', 12), item('latest', 13), item('old', 10)])
  })
  const [a, b] = await Promise.all([
    service.search(task),
    service.search({ ...task, query: '', limit: 1 }),
  ])
  assert.equal(calls, 2)
  assert.deepEqual(
    a.items.map((i) => i.url.split('/').pop()),
    ['latest', 'dupe', 'first']
  )
  assert.equal(b.items[0].title, 'unrelated')
  assert.equal(a.items[0].body, 'Harness 从哪里开始？\n\n下一段。')
  assert.equal(a.items[0].account, two.name)
  assert.equal((await service.search({ ...task, query: '没有' })).items.length, 0)
})
test('one unavailable feed is a warning, a failed request is retried, all failures are surfaced', async () => {
  let down = true
  const service = wechatService(async (url) => {
    if (url === two.url && down) throw Error('unavailable')
    return feed([item('hello', 18)])
  })
  const result = await service.run(task)
  assert.match(result.warning, /unavailable/)
  assert.equal(result.batch.length, 1)
  await assert.rejects(service.search({ ...task, accounts: [two] }), /unavailable/)
  down = false
  assert.equal((await service.run(task)).warning, '')
})
test('Daily Read List retains WeChat text after restart and archive works offline', async () => {
  const dir = temp()
  const w = workspace(dir, { agent, download: async () => feed([item('article', 14)]) })
  const id = await w.action({ op: 'edit', table: 'tasks', row: { ...task } })
  const list = await w.action({
    op: 'edit',
    table: 'lists',
    row: { name: '微信清单', time: '08:00', taskIds: [id], topics: [], enabled: true },
  })
  w.tick(new Date(2026, 11, 20, 9))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(w.db.runs[0].status, 'done')
  assert.equal(w.db.digests[0].listId, list)
  const article = w.db.digests[0].articles[0]
  const offline = workspace(dir, {
    download: async () => {
      throw Error('offline')
    },
  })
  const body = await offline.action({ op: 'content', id: article.id })
  assert.match(body, /Harness/)
  await offline.action({ op: 'archive', id: article.id })
  assert.equal(offline.db.archive[0].body, body)
  assert.equal(offline.db.archive[0].wechatText, undefined)
  const backup = structuredClone(offline.db)
  backup.tasks[0].url = two.url
  assert.throws(() => validate(backup), /微信订阅/)
})
test('no matching articles is a clean run and does not call Claude', async () => {
  let calls = 0
  const w = workspace(temp(), {
    agent: () => calls++,
    download: async () => feed([item('id', 14, '无关')]),
  })
  const id = await w.action({ op: 'edit', table: 'tasks', row: { ...task } })
  const { run, promise } = w.start('tasks', id)
  await promise
  assert.equal(run.status, 'done')
  assert.match(run.logs[0].message, /没有匹配/)
  assert.equal(calls, 0)
})
test('single-article capture removes share parameters, rejects verification pages and deduplicates archives', async () => {
  const url = 'https://mp.weixin.qq.com/s/example?scene=1&key=secret#share'
  assert.equal(wechatArticleURL(url), 'https://mp.weixin.qq.com/s/example')
  assert.equal(
    wechatArticleURL('https://mp.weixin.qq.com/s?mid=222&idx=1&__biz=xx&sn=abc&key=secret'),
    'https://mp.weixin.qq.com/s?__biz=xx&mid=222&idx=1&sn=abc'
  )
  assert.throws(() => wechatArticleURL('https://mp.weixin.qq.com.invalid/s/a'))
  assert.throws(
    () =>
      extract({
        url: 'https://mp.weixin.qq.com/mp/wappoc_appmsgcaptcha',
        html: '<title>验证</title><body>verify</body>',
      }),
    /验证/
  )
  const w = workspace(temp(), {
    download: async (url) => ({
      url,
      html: '<h1 id="activity-name">题目</h1><b id="js_name">作者</b><div id="js_content"><p>内容</p><iframe></iframe><p>下一段</p></div>',
    }),
  })
  const row = await w.action({ op: 'wechat-fetch', row: { url } })
  assert.equal(row.title, '题目')
  assert.equal(row.account, '作者')
  assert.equal(row.body, '内容\n\n下一段')
  await w.action({ op: 'wechat-save', row: { ...row, topic: 't0' } })
  assert.equal((await w.action({ op: 'wechat-save', row: { ...row, url } })).existing, true)
  assert.equal(w.db.archive.length, 1)
  assert.equal(w.db.archive[0].topicName, 'AI 与大模型')
  assert(!JSON.stringify(w.db).includes('secret'))
  validate(w.db)
})
