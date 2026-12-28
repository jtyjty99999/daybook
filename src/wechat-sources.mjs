import { load } from 'cheerio'
import { accountKey, localWechatFeed, titleKey, wechatArticleURL } from './data.mjs'

// Deliberately separate from the public downloader. Only WechRss's single
// publisher feed is supported. No arbitrary hosts, redirects or credentials.
export async function readLocalFeed(address) {
  if (!localWechatFeed.test(address)) throw Error('请检查 WechRss 地址')
  const response = await fetch(address, { redirect: 'error', signal: AbortSignal.timeout(4500) })
  if (!response.ok) {
    await response.body?.cancel()
    throw Error('WechRss 返回 HTTP ' + response.status)
  }
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > 6000000) throw Error('WechRss 订阅过大')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString()
}

export function localCards(xml, name) {
  const $ = load(xml, { xml: true })
  const channel = $('rss > channel').first()
  const account = channel.children('title').first().text().trim()
  if (accountKey(account) !== accountKey(name)) throw Error('WechRss 订阅与公众号名称不符')
  const items = []
  for (const node of channel.children('item').slice(0, 100)) {
    const row = $(node)
    const title = row.children('title').first().text().trim().slice(0, 300)
    if (!title) continue
    let url
    try {
      url = wechatArticleURL(row.children('link').first().text().trim())
    } catch {
      continue
    }
    const body = row.children('description').first().text().trim().slice(0, 2000)
    const published = Date.parse(row.children('pubDate').first().text()) || 0
    items.push({ account: name, title, body, published, url, openUrl: url, partial: true })
  }
  if (!items.length) throw Error('WechRss 中没有有效的微信文章链接')
  return items
}

// A WechRss permalink should replace a search redirect for the same post.
// Separate permanent links can legitimately share a title.
export function mergeCards(items) {
  const result = new Map()
  const dates = new Map()
  const key = (item) =>
    titleKey(item.title) + ':' + Math.floor((item.published + 8 * 3600000) / 86400000)
  for (const item of items) {
    if (item.published && titleKey(item.title) && item.url === item.openUrl)
      dates.set(key(item), item.url)
  }
  for (const item of items) {
    const url = item.url === item.openUrl ? item.url : dates.get(key(item)) || item.url
    const prior = result.get(url)
    if (!prior) result.set(url, { ...item })
    else {
      if (item.url === item.openUrl)
        Object.assign(prior, { url, openUrl: url, title: item.title, published: item.published })
      if (item.body.length > prior.body.length) prior.body = item.body
    }
  }
  return [...result.values()].sort((a, b) => b.published - a.published)
}
