import { articleLayout, articleText } from './article.mjs'
import { load } from 'cheerio'
import { randomUUID } from 'node:crypto'
import { searchCards, canonicalArticle } from './wechat-search.mjs'
import {
  accountKey,
  wechatByName,
  wechatNameIssue,
  wechatDefaults,
  wechatDirectory,
  wechatArticleURL,
} from './data.mjs'

const feedURL = /^https:\/\/wechat2rss\.xlab\.app\/feed\/[0-9a-f]{40}\.xml$/
export function checkSearch({ accounts, query, limit }) {
  if (
    !Array.isArray(accounts) ||
    !accounts.length ||
    accounts.length > 6 ||
    accounts.some(
      (a) =>
        typeof a?.name !== 'string' ||
        !a.name.trim() ||
        a.name.length > 100 ||
        typeof a.url !== 'string' ||
        (a.mode === 'name'
          ? a.name !== a.name.trim() || /[\x00-\x1f]/.test(a.name) || a.url !== wechatByName(a.name).url
          : a.mode !== undefined || !feedURL.test(a.url))
    ) ||
    new Set(accounts.map((a) => a.url)).size !== accounts.length ||
    accounts.some(
      (a) =>
        a.mode === 'name' && accounts.some((b) => b !== a && accountKey(a.name) === accountKey(b.name))
    )
  )
    throw Error('请选择 1 至 6 个不同的微信公众号')
  if (
    typeof query !== 'string' ||
    query.length > 120 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 10
  )
    throw Error('请检查微信关键词和抓取篇数')
}

export function directory(html) {
  const $ = load(html),
    found = new Map()
  $('main a[href]').each((_, el) => {
    const name = $(el).text().trim()
    let url
    try {
      url = new URL($(el).attr('href'), wechatDirectory).href
    } catch {
      return
    }
    if (name && name.length <= 100 && feedURL.test(url)) found.set(url, { name, url })
  })
  if (!found.size) throw Error('暂时无法读取公众号目录，请稍后重试')
  return [...found.values()]
}

export function wechatPage({ html, url }, fallback) {
  const $ = load(html)
  const permalink = fallback && canonicalArticle($, url, fallback)
  const root = $('#js_content').first()
  const title = (
    $('#activity-name').text() ||
    $('meta[property="og:title"]').attr('content') ||
    $('title').text()
  ).trim()
  const layout = articleLayout(root, permalink || url)
  const body = articleText(layout).slice(0, 200000)
  if (!title || !body || /captcha|verify/i.test(new URL(url).pathname))
    throw Error('微信需要验证或正文不可用，请在「微信公众号 → 导入单篇」中打开网页提取，或粘贴正文')
  return {
    url: permalink || wechatArticleURL(url),
    title,
    body,
    layout,
    account: $('#js_name').text().trim().slice(0, 100),
  }
}

export function feedArticles(html, account) {
  const $ = load(html, { xml: true }),
    results = []
  $('item,entry')
    .slice(0, 50)
    .each((_, node) => {
      const item = $(node)
      let url
      try {
        url = wechatArticleURL(
          item.find('link').first().attr('href') || item.find('link').first().text().trim()
        )
      } catch {
        return
      }
      const title = item.find('title').first().text().trim().slice(0, 300)
      const content = item.find('content\\:encoded,content').first().text()
      if (!title || !content) return
      const layout = articleLayout(load(content)('body'), url)
      const body = articleText(layout).slice(0, 200000)
      if (!body) return
      const published = Date.parse(item.find('pubDate,published,updated').first().text()) || 0
      results.push({ title, url, body, account, published, layout })
    })
  if (!results.length) throw Error('订阅源未提供可读的微信正文')
  return results
}

export function wechatService(fetchPage, findSaved = () => null) {
  const cache = new Map()
  const originals = new Map()
  let verifyUntil = 0
  function rememberLink(item) {
    if (item.url === item.openUrl) return
    if (originals.size >= 100) originals.delete(originals.keys().next().value)
    originals.set(item.url, { until: Date.now() + 600000, url: item.openUrl })
  }
  function original(url) {
    const last = originals.get(url)
    return last?.until > Date.now() ? last.url : url
  }
  // Share in-flight requests between preview, independent tasks and daily lists.
  async function cached(url, ttl, request) {
    const last = cache.get(url)
    if (last?.until > Date.now()) return last.promise
    const promise = request()
    cache.set(url, { promise, until: Date.now() + ttl })
    if (cache.size > 16) cache.delete(cache.keys().next().value)
    try {
      return await promise
    } catch (e) {
      if (cache.get(url)?.promise === promise) cache.delete(url)
      throw e
    }
  }
  const parsed = (url, ttl, parse) => cached(url, ttl, async () => parse((await fetchPage(url)).html))
  const feed = (account) => parsed(account.url, 600000, (html) => feedArticles(html, account.name))
  const cards = (account) => parsed(account.url, 600000, (html) => searchCards(html, account.name))
  // Check the publisher independently of optional article filters and full-text access.
  async function verify(account) {
    checkSearch({ accounts: [account], query: '', limit: 1 })
    if (account.mode !== 'name') throw Error('请提供要核验的公众号全名')
    const issue = wechatNameIssue(account.name)
    if (issue) throw Error(issue)
    let results
    try {
      results = await cards(account)
    } catch (e) {
      throw Error(
        '暂时无法核验「' +
          account.name +
          '」。' +
          (e.message.includes('搜狗') ? e.message : '请检查网络后重试，或在 Mac 版打开搜索页提取')
      )
    }
    if (!results.length) {
      cache.delete(account.url)
      throw Error(
        '未找到署名为「' + account.name + '」的公开文章，请核对公众号全名。搜索也可能尚未收录该账号'
      )
    }
    return { name: results[0].account, count: results.length }
  }
  function acceptPage(account, html) {
    checkSearch({ accounts: [account], query: '', limit: 1 })
    if (account.mode !== 'name' || typeof html !== 'string' || html.length > 2000000)
      throw Error('请检查公众号搜索页')
    const items = searchCards(html, account.name)
    if (!items.length) throw Error('搜索页没有与「' + account.name + '」署名一致的文章，请核对全名')
    cache.set(account.url, { promise: Promise.resolve(items), until: Date.now() + 600000 })
    if (cache.size > 16) cache.delete(cache.keys().next().value)
    return items.length
  }
  async function complete(item) {
    // A manually verified full article is useful even while WeChat requires verification.
    const saved = findSaved(item.url)
    if (
      saved &&
      !saved.partial &&
      saved.body &&
      saved.account &&
      accountKey(saved.account) === accountKey(item.account) &&
      (!saved.published || !item.published || saved.published === item.published)
    ) {
      return { ...item, body: saved.body, layout: saved.layout, partial: false }
    }
    if (Date.now() < verifyUntil && !cache.has(item.openUrl)) return item
    const full = await cached(item.openUrl, 600000, async () => {
      if (Date.now() < verifyUntil) return null
      const page = await fetchPage(item.openUrl)
      if (/captcha|verify/i.test(new URL(page.url).pathname)) {
        verifyUntil = Date.now() + 600000
        return null
      }
      return wechatPage(page, item.url)
    }).catch(() => null)
    if (!full) return item
    if (accountKey(full.account) !== accountKey(item.account)) return null
    // A signed link may render without a canonical permalink. Keep the title
    // used to construct the durable search link, even if punctuation differs.
    const temporary = full.url === item.url && item.openUrl !== item.url
    return {
      ...full,
      ...(temporary ? { title: item.title, account: item.account } : {}),
      published: item.published,
      openUrl: temporary ? item.openUrl : full.url,
    }
  }
  async function lookup(article, task) {
    const accounts = task?.kind === 'wechat' ? task.accounts : wechatDefaults
    const account = accounts.find((a) => a.name === article.account)
    if (!account || account.mode === 'name') return
    return (await feed(account)).find((a) => a.url === article.url)
  }
  async function search(task) {
    checkSearch(task)
    const terms = task.query.toLowerCase().split(/\s+/).filter(Boolean)
    const matched = new Map(),
      warnings = []
    const limited = []
    const review = new Set()
    let unavailable = 0
    const matches = (item) => {
      const text = (item.title + ' ' + item.body).toLowerCase()
      return terms.every((t) => text.includes(t))
    }
    for (const account of task.accounts) {
      try {
        const byName = account.mode === 'name'
        const list = byName ? await cards(account) : await feed(account)
        if (byName && !list.length) {
          review.add(account.name)
          warnings.push(account.name + ' · 未找到署名匹配的公开文章，请核对公众号全名或稍后重试')
          continue
        }
        let hits = 0,
          skipped = 0,
          rejected = false
        for (const candidate of byName ? list.slice(0, 10) : list) {
          const item = byName ? await complete(candidate) : candidate
          if (!item) {
            rejected = true
            continue
          }
          if (item.partial) skipped++
          if (!item.body || !matches(item) || matched.has(item.url)) continue
          if (byName) rememberLink(item)
          matched.set(item.url, item)
          if (byName && ++hits >= task.limit) break
        }
        if (rejected || skipped) review.add(account.name)
        if (rejected) warnings.push(account.name + ' · 已跳过微信原文署名不一致的文章')
        if (skipped) limited.push({ account, skipped, hits, verification: Date.now() < verifyUntil })
      } catch (e) {
        if (account.mode === 'name') review.add(account.name)
        unavailable++
        warnings.push(account.name + ' · ' + e.message)
      }
    }
    if (unavailable === task.accounts.length) throw Error(warnings.join('；'))
    const items = [...matched.values()].sort((a, b) => b.published - a.published).slice(0, task.limit)
    for (const { account, skipped, hits, verification } of limited) {
      const kept = items.filter((item) => accountKey(item.account) === accountKey(account.name)).length
      const reason = verification ? '微信要求验证，' : '原文暂不可读，'
      const result =
        hits > kept
          ? '匹配 ' + hits + ' 篇，' + (hits - kept) + ' 篇未进入最新 ' + task.limit + ' 篇'
          : hits
          ? '已选 ' + kept + ' 篇'
          : terms.length
          ? '可读内容未命中关键词'
          : '未找到可读内容'
      warnings.push(account.name + ' · ' + reason + skipped + ' 篇仅检索了标题和摘录。' + result)
    }
    return { items, warnings, review: [...review] }
  }
  async function run(task) {
    const { items, warnings, review } = await search(task)
    const batch = items.map(({ openUrl, ...a }) => ({
      ...a,
      id: randomUUID(),
      taskId: task.id,
      task: task.name,
      topic: task.topic,
    }))
    return { batch, warning: warnings.join('；'), review }
  }
  return {
    search,
    run,
    lookup,
    original,
    acceptPage,
    verify,
    accounts: () => parsed(wechatDirectory, 21600000, directory),
  }
}
