import { load } from 'cheerio'
import { accountKey, wechatArticleURL, wechatResultURL } from './data.mjs'

// Only follow public WeChat article links. Search redirects are neither fetched
// nor evaluated. Temporary search links stay in memory, never in a backup.
function articleLink(raw) {
  const url = new URL(raw)
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.hostname !== 'mp.weixin.qq.com' ||
    url.port ||
    url.username ||
    url.password
  )
    throw Error()
  url.protocol = 'https:'
  if (
    url.pathname === '/s' &&
    url.searchParams.get('src') === '11' &&
    url.searchParams.get('signature')
  ) {
    const params = new URLSearchParams()
    for (const key of ['src', 'timestamp', 'ver', 'signature', 'new']) {
      if (url.searchParams.has(key)) params.set(key, url.searchParams.get(key))
    }
    return 'https://mp.weixin.qq.com/s?' + params
  }
  return wechatArticleURL(url)
}

export function searchCards(html, name) {
  const $ = load(html)
  const cards = $('article.result-card, .news-list li')
  if (!cards.length) {
    if (/验证码|访问验证|ant[i-]*captcha|请输入验证/.test(html))
      throw Error('搜狗需要手动验证，请在 Mac 版打开搜索页提取')
    if (/没有找到|未找到相关|没有相关结果/.test($('body').text())) return []
    throw Error('未能读取搜狗微信结果，请稍后重试或在 Mac 版打开搜索页提取')
  }
  const found = new Map()
  for (const card of cards.slice(0, 100)) {
    const row = $(card)
    const meta = row.find('a[data-log*="metainfo"] span')
    const account = (meta.first().text() || row.find('.account').first().text()).trim()
    if (account.length > 100 || accountKey(account) !== accountKey(name)) continue
    const link = row.find('a[data-log*="title"], h3 a').first()
    const title = link.text().trim().slice(0, 300)
    if (!title) continue
    const body = row.find('a[data-log*="summary"], .txt-info').first().text().trim().slice(0, 2000)
    const date = meta.last().text().trim()
    const published = Date.parse(date) || 0
    let openUrl
    try {
      openUrl = articleLink(link.attr('href'))
    } catch {
      continue
    }
    const url = openUrl.includes('signature=') ? wechatResultURL(account, title) : openUrl
    if (!found.has(url)) found.set(url, { account, title, body, published, url, openUrl, partial: true })
  }
  return [...found.values()].sort((a, b) => b.published - a.published)
}

export function canonicalArticle($, address, fallback) {
  const current = new URL(address)
  if (current.origin !== 'https://mp.weixin.qq.com' || !/^\/s(?:\/|$)/.test(current.pathname))
    throw Error('微信需要验证')
  for (const url of [
    address,
    $('meta[property="og:url"]').attr('content'),
    $('link[rel="canonical"]').attr('href'),
  ]) {
    try {
      return wechatArticleURL(url)
    } catch {}
  }
  return fallback
}
