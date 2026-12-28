import { accountKey, titleKey } from './data.mjs'

// A search result often has only a calendar date, while its RSS counterpart
// has an exact timestamp. Compare both in the publisher's time zone.
export const chinaDay = (time) => Math.floor((time + 8 * 3600000) / 86400000)

export function articleKey(address) {
  const url = new URL(address)
  url.hash = ''
  if (['x.com', 'twitter.com', 'www.twitter.com', 'www.x.com'].includes(url.hostname)) {
    const post = url.pathname.match(/\/status\/(\d+)/)
    if (post) return 'x:' + post[1]
  }
  if (
    url.hostname === 'mp.weixin.qq.com' &&
    url.pathname === '/s' &&
    url.searchParams.has('__biz') &&
    url.searchParams.has('mid')
  )
    return JSON.stringify([
      'wechat',
      url.searchParams.get('__biz'),
      url.searchParams.get('mid'),
      url.searchParams.get('idx') || '1',
    ])
  if (url.hostname === 'mp.weixin.qq.com' && url.pathname.startsWith('/s/')) {
    url.search = ''
    url.pathname = url.pathname.replace(/\/$/, '')
  }
  for (const k of [...url.searchParams.keys()]) {
    if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(k)) url.searchParams.delete(k)
  }
  url.searchParams.sort()
  return url.href
}

export function publisherTitle(a) {
  if (!a.account || !a.published || !titleKey(a.title)) return null
  return JSON.stringify([accountKey(a.account), chinaDay(a.published), titleKey(a.title)])
}

export function distinctArticles(articles) {
  const links = new Set(),
    titles = new Set()
  return articles.filter((a) => {
    const key = identity(a)
    const title = publisherTitle(a)
    if (links.has(key) || titles.has(title)) return false
    links.add(key)
    if (title) titles.add(title)
    return true
  })
}

export function identity(a) {
  const key = articleKey(a.url)
  if (a.published && key.startsWith('https://www.sogou.com/iweixin?'))
    return key + '#day=' + chinaDay(a.published)
  return key + (a.pageVersion ? '#version=' + a.pageVersion : '')
}
