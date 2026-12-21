import { articleLayout, articleText } from './article.mjs'
import { load } from 'cheerio'
import { randomUUID } from 'node:crypto'
import { wechatDefaults, wechatDirectory, wechatArticleURL } from './data.mjs'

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
        !feedURL.test(a.url)
    ) ||
    new Set(accounts.map((a) => a.url)).size !== accounts.length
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

export function wechatPage({ html, url }) {
  const $ = load(html)
  const root = $('#js_content').first()
  const title = (
    $('#activity-name').text() ||
    $('meta[property="og:title"]').attr('content') ||
    $('title').text()
  ).trim()
  const layout = articleLayout(root, url)
  const body = articleText(layout).slice(0, 200000)
  if (!title || !body || /captcha|verify/i.test(new URL(url).pathname))
    throw Error('微信需要验证或正文不可用，请在「微信公众号 → 导入单篇」中打开网页提取，或粘贴正文')
  return {
    url: wechatArticleURL(url),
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

export function wechatService(fetchPage) {
  const cache = new Map()
  // Share in-flight requests between preview, independent tasks and daily lists.
  async function cached(url, ttl, parse) {
    const last = cache.get(url)
    if (last?.until > Date.now()) return last.promise
    const promise = fetchPage(url).then((page) => parse(page.html))
    cache.set(url, { promise, until: Date.now() + ttl })
    if (cache.size > 16) cache.delete(cache.keys().next().value)
    try {
      return await promise
    } catch (e) {
      if (cache.get(url)?.promise === promise) cache.delete(url)
      throw e
    }
  }
  const feed = (account) => cached(account.url, 600000, (html) => feedArticles(html, account.name))
  async function lookup(article, task) {
    const accounts = task?.kind === 'wechat' ? task.accounts : wechatDefaults
    const account = accounts.find((a) => a.name === article.account)
    if (!account) return
    return (await feed(account)).find((a) => a.url === article.url)
  }
  async function search(task) {
    checkSearch(task)
    const terms = task.query.toLowerCase().split(/\s+/).filter(Boolean)
    const matched = new Map(),
      warnings = []
    for (const account of task.accounts) {
      try {
        const items = await feed(account)
        for (const item of items) {
          const text = (item.title + ' ' + item.body).toLowerCase()
          if (terms.every((t) => text.includes(t)) && !matched.has(item.url)) matched.set(item.url, item)
        }
      } catch (e) {
        warnings.push(account.name + ' · ' + e.message)
      }
    }
    if (warnings.length === task.accounts.length) throw Error(warnings.join('；'))
    const items = [...matched.values()].sort((a, b) => b.published - a.published).slice(0, task.limit)
    return { items, warnings }
  }
  async function run(task) {
    const { items, warnings } = await search(task)
    const batch = items.map((a) => ({
      ...a,
      id: randomUUID(),
      taskId: task.id,
      task: task.name,
      topic: task.topic,
    }))
    return { batch, warning: warnings.join('；') }
  }
  return { search, run, lookup, accounts: () => cached(wechatDirectory, 21600000, directory) }
}
