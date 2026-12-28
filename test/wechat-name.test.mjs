import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { wechatByName, wechatDefaults } from '../src/data.mjs'
import { checkSearch, wechatService } from '../src/wechat.mjs'
import { searchCards } from '../src/wechat-search.mjs'
import { workspace, validate } from '../src/workspace.mjs'

const name = '测试笔记'
const account = wechatByName(name)
const task = {
  name: '个人早读',
  kind: 'wechat',
  url: account.url,
  accounts: [account],
  query: '',
  limit: 3,
  topic: '',
  time: '08:30',
  enabled: true,
  prompt: '',
  selector: '',
}
const direct = 'https://mp.weixin.qq.com/s/example'
const temp = 'http://mp.weixin.qq.com/s?src=11&signature=temporary&timestamp=123&key=secret'
function card(url = temp, author = name, date = '2026-08-04', title = '新文章') {
  return `<article class="result-card">
    <a href="${url.replaceAll('&', '&amp;')}" data-log='{"linkid":"title"}'>${title}</a>
    <a data-log='{"linkid":"summary"}'>有关 <em>Agent</em> 的公开摘录…</a>
    <a data-log='{"linkid":"metainfo"}'><div><span>${author}</span><span>${date}</span></div></a>
  </article>`
}
function article(author = name) {
  return `<meta property="og:url" content="${direct}?key=secret"><h1 id="activity-name">新文章</h1><span id="js_name">${author}</span>
  <div id="js_content"><p>Agent Harness 工程</p><pre>  line1\n    line2</pre><img data-src="https://example.com/a.jpg"></div>`
}
const dir = () => mkdtempSync(join(tmpdir(), 'daybook-name-'))
test('name search derives a fixed URL, rejects spoofed sources and keeps keyword searches local', () => {
  const sample = wechatByName(' Example & 测试 ')
  const parsed = new URL(sample.url)
  assert.equal(parsed.searchParams.get('query'), 'Example & 测试')
  assert.equal(parsed.origin, 'https://www.sogou.com')
  checkSearch(task)
  checkSearch({ ...task, accounts: [account, wechatDefaults[0]] })
  for (const bad of [
    { ...account, url: direct },
    { ...account, mode: 'rss' },
    { ...account, name: 'other' },
    wechatByName(''),
  ]) {
    assert.throws(() => checkSearch({ ...task, accounts: [bad] }))
  }
  assert.throws(() => checkSearch({ ...task, accounts: [account, wechatByName('测试 笔记')] }))
})
test('only exact publishers and allowed article URLs survive, ordered and deduplicated', () => {
  const rows = searchCards(
    card() +
      card() +
      card(direct, '其他测试笔记') +
      card(direct, name, '2026-08-05', '更新') +
      card('https://mp.weixin.qq.com.evil/s/fake') +
      card('http://127.0.0.1:4317/'),
    name
  )
  assert.equal(rows.length, 2)
  assert.equal(rows[0].title, '更新')
  assert.equal(rows[1].body, '有关 Agent 的公开摘录…')
  assert(!rows[1].url.includes('signature'))
  assert(!rows[1].openUrl.includes('secret'))
  assert.match(rows[1].openUrl, /^https:\/\/mp\.weixin\.qq\.com/)
  assert.throws(() => searchCards('请输入验证码', name), /手动验证/)
  assert.throws(() => searchCards('<body></body>', name), /未能读取/)
})
test('name search reads full text including code and images, validates publisher again, caches and canonicalizes', async () => {
  const calls = []
  const service = wechatService(async (url) => {
    calls.push(url)
    if (url === account.url) return { url, html: card() + card(direct, name, '2026-08-02', '冒名') }
    return { url, html: article(url === direct ? '其他账号' : name) }
  })
  const [preview, run] = await Promise.all([
    service.search({ ...task, query: 'Agent harness' }),
    service.run(task),
  ])
  assert.equal(calls.length, 3)
  assert(!calls.some((url) => url.includes('harness')))
  assert.equal(preview.items.length, 1)
  const item = run.batch[0]
  assert.equal(item.url, direct)
  assert.equal(item.partial, undefined)
  assert.match(item.body, /Harness/)
  assert.match(JSON.stringify(item.layout), /a.jpg/)
  assert.match(item.body, /line1\n    line2/)
  assert(!JSON.stringify(item).includes('temporary'))
})
test('challenge stops further page requests, preserves labeled excerpts in scheduled digests and allows manual completion', async () => {
  let calls = 0
  const path = dir()
  const w = workspace(path, {
    agent: async (input) => (input.includes('JSON') ? '["摘录一","摘录二"]' : '要点'),
    download: async (url) => {
      if (url === account.url) return { url, html: card() + card(direct, name, '2026-08-02', '旧文章') }
      calls++
      return { url: 'https://mp.weixin.qq.com/mp/wappoc_appmsgcaptcha', html: '请验证' }
    },
  })
  const id = await w.action({ op: 'edit', table: 'tasks', row: { ...task } })
  const { run, promise } = w.start('tasks', id)
  await promise
  assert.equal(calls, 1)
  assert.equal(run.status, 'partial')
  const first = w.db.digests[0].articles[0]
  assert(first.partial)
  assert.match(await w.action({ op: 'wechat-original', id: first.id }), /signature=/)
  assert.match(await w.action({ op: 'content', id: first.id }), /摘录/)
  assert((await w.action({ op: 'archive', id: first.id })).partial)
  await assert.rejects(w.action({ op: 'repair', id: first.id }), /仅有搜索链接/)
  assert(!JSON.stringify(w.backup()).includes('temporary'))
  const restored = workspace(path)
  validate(restored.db)
  assert.equal(await restored.action({ op: 'wechat-original', id: first.id }), first.url)
  await restored.action({
    op: 'wechat-save',
    row: { ...first, partial: false, body: '补全的文章', html: '<p>补全的文章</p><pre>code</pre>' },
  })
  assert.equal(restored.db.archive.length, 1)
  assert(!restored.db.archive[0].partial)
  assert.match(JSON.stringify(restored.db.archive[0].layout), /code/)
})
test('manual results unblock a preview and mix with RSS even after a failed name search', async () => {
  const svc = wechatService(async (url) => {
    if (url === account.url) return { url, html: '需输入验证码' }
    if (url === direct) return { url, html: article() }
    return {
      url,
      html: '<rss><item><title>文章</title><link>https://mp.weixin.qq.com/s/other</link><content>内容</content></item></rss>',
    }
  })
  await assert.rejects(svc.search(task), /手动验证/)
  const mixed = { ...task, accounts: [account, wechatDefaults[0]] }
  assert.equal((await svc.search(mixed)).items.length, 1)
  assert.throws(() => svc.acceptPage(account, card(direct, '测试笔记转载')), /署名/)
  assert.equal(svc.acceptPage(account, card(direct)), 1)
  assert.equal((await svc.search(mixed)).items.length, 2)
})

test('typed publishers must match a public article before save, independent of keyword filters', async () => {
  const requests = []
  const w = workspace(dir(), {
    download: async (url) => {
      requests.push(url)
      return { url, html: card(direct, name) }
    },
  })
  const before = structuredClone(w.db.tasks)
  const wrong = wechatByName('测试')
  const edit = (row) => w.action({ op: 'edit', table: 'tasks', row })
  await assert.rejects(edit({ ...task, accounts: [wrong], url: wrong.url }), /未找到署名为「测试」/)
  assert.deepEqual(w.db.tasks, before)
  await assert.rejects(
    edit({ ...task, accounts: [wechatDefaults[0], wrong], url: wechatDefaults[0].url }),
    /核对公众号全名/
  )
  assert.deepEqual(w.db.tasks, before)
  assert.deepEqual(await w.action({ op: 'wechat-verify', row: account }), { name, count: 1 })
  const id = await edit({ ...task, query: '未命中关键词' })
  assert.equal(w.db.tasks.find((t) => t.id === id).accounts[0].name, name)
  assert.equal(requests.filter((url) => url === account.url).length, 1)
  assert(!requests.includes(direct))
})

test('invalid or unavailable names cannot be saved, and manual verification can recover', async () => {
  const path = dir()
  let calls = 0
  const w = workspace(path, {
    download: async (url) => {
      calls++
      if (calls === 1) throw Error('network unavailable')
      return { url, html: '请输入验证码' }
    },
  })
  const edit = (row) => w.action({ op: 'edit', table: 'tasks', row })
  for (const value of ['!!!', 'https://mp.weixin.qq.com/s/a', '测试\u200b账号']) {
    const bad = wechatByName(value)
    await assert.rejects(edit({ ...task, accounts: [bad], url: bad.url }), /公众号全名/)
  }
  assert.equal(calls, 0)
  await assert.rejects(edit({ ...task }), /暂时无法核验.*网络/)
  await assert.rejects(edit({ ...task }), /暂时无法核验.*手动验证/)
  assert(!w.db.tasks.some((t) => t.kind === 'wechat'))
  await w.action({ op: 'wechat-results', row: { account, html: card() } })
  const id = await edit({ ...task })
  assert.equal(calls, 2)
  const offline = workspace(path, {
    download: async () => {
      throw Error('offline')
    },
  })
  const original = structuredClone(offline.db.tasks.find((t) => t.id === id))
  const changed = wechatByName('未核验的名字')
  await assert.rejects(
    offline.action({
      op: 'edit',
      table: 'tasks',
      row: { ...original, accounts: [changed], url: changed.url },
    }),
    /暂时无法核验/
  )
  assert.deepEqual(
    offline.db.tasks.find((t) => t.id === id),
    original
  )
  await offline.action({ op: 'edit', table: 'tasks', row: { ...original, time: '07:10' } })
  assert.equal(offline.db.tasks.find((t) => t.id === id).time, '07:10')
  await offline.action({ op: 'delete', table: 'tasks', row: original })
  assert(!offline.db.tasks.some((t) => t.id === id))
})

test('separates selected full articles from a limited source; isolated review and saved full text work', async () => {
  const rss = wechatDefaults[0]
  const path = dir()
  let fetches = 0
  const w = workspace(path, {
    agent: async (input) => (input.includes('JSON') ? '["摘要"]' : '要点'),
    download: async (url) => {
      if (url === rss.url)
        return {
          url,
          html: '<rss><item><title>更新的 Agent</title><link>https://mp.weixin.qq.com/s/rss1</link><pubDate>2026-08-05T00:00:00Z</pubDate><content>完整内容</content></item></rss>',
        }
      if (url === account.url) return { url, html: card() }
      fetches++
      return { url: 'https://mp.weixin.qq.com/mp/wappoc_appmsgcaptcha', html: '验证' }
    },
  })
  const id = await w.action({
    op: 'edit',
    table: 'tasks',
    row: { ...task, accounts: [rss, account], url: rss.url, query: 'agent', limit: 1 },
  })
  const { run, promise } = w.start('tasks', id)
  await promise
  assert.equal(run.status, 'partial')
  assert.match(run.logs[0].message, /收录 1 篇全文/)
  assert(!run.logs[0].message.includes(name))
  assert.match(run.logs[0].notice, /微信要求验证.*匹配 1 篇，1 篇未进入最新 1 篇/)
  assert.deepEqual(run.logs[0].review, [name])
  const row = { accounts: [account], query: 'agent', limit: 10 }
  const review = await w.action({ op: 'wechat-search', row })
  const item = review.items[0]
  assert.equal(item.partial, true)
  await w.action({
    op: 'wechat-save',
    row: { ...item, partial: false, body: '全文含有未展示的词', html: '<p>全文含有未展示的词</p>' },
  })
  const fresh = workspace(path, {
    download: async (url) => {
      assert.equal(url, account.url)
      return { url, html: card() }
    },
  })
  const updated = await fresh.action({ op: 'wechat-search', row: { ...row, query: '未展示' } })
  assert.equal(updated.items[0].body, '全文含有未展示的词')
  assert.equal(updated.items[0].partial, false)
  assert.equal(updated.warnings.length, 0)
  assert.equal(fetches, 1)
  assert.equal(fresh.db.tasks.find((t) => t.id === id).limit, 1)
  assert.equal(fresh.db.digests[0].articles[0].account, rss.name)
})

test('public supplements expand discovery before local filtering and never mix publishers', async () => {
  const calls = []
  const svc = wechatService(async (url) => {
    calls.push(url)
    if (url === account.url) return { url, html: card() }
    if (url === wechatByName(name + ' 进展').url)
      return {
        url,
        html:
          card() +
          card(direct, name, '2026-08-21', '进展 New') +
          card(direct + '2', '其他账号', '2026-08-22', '进展 New'),
      }
    if (url === wechatByName(name + ' 缺失').url) return { url, html: '请输入验证码' }
    if (url.startsWith('https://mp.weixin.qq.com/'))
      return { url: 'https://mp.weixin.qq.com/mp/verify', html: '' }
    throw Error('unexpected')
  })
  const row = { ...task, accounts: [{ ...account, supplement: '进展\n进展\n缺失\n停止' }], query: 'New' }
  const result = await svc.search(row)
  assert.deepEqual(
    result.items.map((i) => i.title),
    ['进展 New']
  )
  assert.deepEqual(result.coverage, [{ account: name, count: 2, missing: ['缺失', '停止'] }])
  assert.match(result.warnings.join(''), /手动验证/)
  assert.equal(calls.length, 4)
  assert(
    !calls.some(
      (url) => decodeURIComponent(url).includes('New') || url.includes(encodeURIComponent('停止'))
    )
  )
  assert.equal((await svc.run(row)).batch[0].url, direct)
  assert.throws(
    () => checkSearch({ ...task, accounts: [{ ...account, supplement: 'a\nb\nc\nd\ne\nf' }] }),
    /最多/
  )
})

test('matches later titles, excerpts and archives without requesting over ten full pages', async () => {
  let reads = 0
  const svc = wechatService(
    async (url) => {
      if (url === account.url)
        return {
          url,
          html: Array.from({ length: 13 }, (_, i) =>
            card(direct + i, name, '2026-08-04', i === 11 ? '深度阅读' : '文章' + i)
          ).join(''),
        }
      reads++
      throw Error('unavailable')
    },
    (url) => (url === direct + '12' ? { account: name, body: '存档深度阅读' } : null)
  )
  const { items } = await svc.search({ ...task, query: '深度阅读' })
  assert.equal(reads, 10)
  assert.deepEqual(
    items.map((i) => i.partial),
    [true, false]
  )
})

const localFeed = 'http://127.0.0.1:8080/feeds/42.xml'
const localXML = (publisher = name) => `<rss><channel><title>${publisher}</title>
<item><title>新文章</title><link>${direct}?key=remove</link><pubDate>Tue, 04 Aug 2026 10:00:00 +0800</pubDate><description>公开摘录</description></item>
<item><title>只知道标题</title><link>${direct}2</link></item>
<item><title>非微信文章</title><link>https://example.com</link></item></channel></rss>`

test('WechRss checks channel on save, merges permalinks, excludes bare titles from digests and survives restore', async () => {
  const row = { ...task, accounts: [{ ...account, localFeed }] }
  const path = dir()
  const services = {
    readWechatFeed: async (url) => localXML(url === localFeed ? name : '其他人'),
    download: async (url) =>
      url === account.url
        ? { url, html: card() }
        : { url: 'https://mp.weixin.qq.com/mp/verify', html: '' },
  }
  const w = workspace(path, services)
  const id = await w.action({ op: 'edit', table: 'tasks', row: { ...row } })
  await assert.rejects(
    w.action({
      op: 'edit',
      table: 'tasks',
      row: { ...row, id, accounts: [{ ...account, localFeed: localFeed.replace('42', '43') }] },
    }),
    /名称不符/
  )
  const restored = workspace(path, services)
  const result = await restored.action({
    op: 'wechat-search',
    row: restored.db.tasks.find((t) => t.id === id),
  })
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].url, direct)
  assert.equal(result.items[0].partial, true)
  assert.equal(result.headlines[0].title, '只知道标题')
  assert.equal(result.coverage[0].count, 2)
  assert.equal(
    (await wechatService(services.download, undefined, services.readWechatFeed).run(row)).batch.length,
    1
  )
})
test('local RSS has a narrow allowlist and either discovery source can fail independently', async () => {
  const row = { ...task, accounts: [{ ...account, localFeed }] }
  for (const bad of [
    localFeed + '?token=x',
    localFeed.replace('8080', '4317'),
    localFeed.replace('42', '../x'),
    localFeed.replace('127.0.0.1', 'example.org'),
  ]) {
    assert.throws(() => checkSearch({ ...task, accounts: [{ ...account, localFeed: bad }] }), /WechRss/)
  }
  const down = async () => {
    throw Error('offline')
  }
  const a = await wechatService(
    async (url) => (url === account.url ? { url, html: card() } : down()),
    undefined,
    down
  ).search(row)
  assert.equal(a.items.length, 1)
  assert.match(a.warnings.join(''), /WechRss/)
  const b = await wechatService(down, undefined, async () => localXML()).search(row)
  assert.equal(b.items[0].url, direct)
  assert.match(b.warnings.join(''), /按名称搜索失败/)
})
