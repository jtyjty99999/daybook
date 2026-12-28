import { articleLayout, articleText } from './article.mjs'
import { pageVersion } from './freshness.mjs'
import { wechatPage } from './wechat.mjs'
import * as cheerio from 'cheerio'
import { Readability } from '@mozilla/readability'
import { parseHTML } from 'linkedom'
import { lookup } from 'node:dns/promises'
import { isIP, BlockList } from 'node:net'
import http from 'node:http'
import https from 'node:https'
import { readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

const parsersRoot = new URL('../parsers/', import.meta.url)
export const parsers = readdirSync(parsersRoot)
  .filter((n) => /^[\w-]+\.mjs$/.test(n))
  .map((n) => n.slice(0, -4))
const blocked = new BlockList()
for (const [ip, n] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['224.0.0.0', 3],
])
  blocked.addSubnet(ip, n)
for (const [ip, n] of [
  ['::', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
  ['64:ff9b::', 96],
])
  blocked.addSubnet(ip, n, 'ipv6')
export function web(value, base) {
  const u = new URL(value, base)
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password)
    throw Error('仅支持 HTTP(S) 网页地址')
  u.hash = ''
  return u.href
}
export function checkAddress(ip) {
  if (blocked.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4')) throw Error('仅支持公开网站')
}
export function download(input) {
  return request(input, 0, false)
}
export async function downloadImage(input) {
  return (await request(input, 0, true)).bytes
}
async function request(input, redirects, image) {
  const url = web(input)
  if (redirects > 5) throw Error('重定向次数过多')
  const u = new URL(url)
  const { address, family } = await lookup(u.hostname.replace(/^\[|\]$/g, ''))
  checkAddress(address)
  const response = await new Promise((resolve, reject) => {
    const mod = u.protocol === 'https:' ? https : http
    mod
      .get(
        u,
        {
          family,
          agent: false,
          lookup: (_host, _opts, cb) => cb(null, address, family),
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; Daybook/1.0; personal feed reader)',
            Accept: image
              ? 'image/*'
              : 'text/html,application/rss+xml,application/atom+xml,application/xml,application/json,text/plain',
          },
          signal: AbortSignal.timeout(18000),
        },
        resolve
      )
      .on('error', reject)
  })
  if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
    response.destroy()
    return request(web(response.headers.location, url), redirects + 1, image)
  }
  if (response.statusCode !== 200) {
    response.destroy()
    throw Error('来源返回 HTTP ' + response.statusCode)
  }
  const chunks = []
  let size = 0
  for await (const chunk of response) {
    size += chunk.length
    if (image && size > 12 * 1024 * 1024) throw Error('图片超过 12 MB')
    if (!image && size > 6000000) throw Error('网页超过 6 MB')
    chunks.push(chunk)
  }
  const bytes = Buffer.concat(chunks)
  return image ? { url, bytes } : { url, html: bytes.toString() }
}
const clean = (s) =>
  String(s || '')
    .replace(/\s+/g, ' ')
    .trim()
function plain(html) {
  return clean(cheerio.load(html || '').text())
}
export function extract({ html, url }, selector) {
  if (new URL(url).hostname === 'mp.weixin.qq.com') return wechatPage({ html, url })
  const $ = cheerio.load(html)
  const title = clean(
    $('meta[property="og:title"]').attr('content') || $('h1').first().text() || $('title').text()
  )
  $('script,style,nav,footer,aside,noscript,form,svg').remove()
  let root = $(selector || 'article.markdown-body,article').first()
  if (!selector && !root.length) root = $('main,[role=main]').first()
  if (selector && !root.length) throw Error('正文选择器没有匹配内容')
  if (!selector && !root.is('article.markdown-body') && !root.find('img,pre,code,table').length) {
    try {
      const { document } = parseHTML($.html())
      Object.defineProperty(document, 'documentURI', { value: url })
      const parsed = new Readability(document, { maxElemsToParse: 35000 }).parse()
      if (parsed?.content) root = cheerio.load(parsed.content)('body')
    } catch {}
  }
  if (!root.length) root = $('body')
  const layout = articleLayout(root, url)
  const body = articleText(layout).slice(0, 200000)
  if (
    (body.length < 50 && !root.is('pre,img,code,table') && !root.find('pre,img,code,table').length) ||
    /^(just a moment|access denied|attention required)/i.test(title)
  )
    throw Error('没有提取到正文，可能需要登录或执行 JavaScript')
  return { title: title || url, url, body, layout }
}
export function parseFeed({ html, url }, limit) {
  const $ = cheerio.load(html, { xml: true })
  return $('item,entry')
    .slice(0, limit)
    .map((_, node) => {
      const el = $(node)
      const link = el.find('link[rel="alternate"],link:not([rel])').first()
      const raw = el.find('content\\:encoded,content').first().text()
      const href = link.attr('href') || link.text().trim() || el.find('guid').text()
      let base = url
      try {
        base = web(href, url)
      } catch {}
      const layout = raw ? articleLayout(cheerio.load(raw)('body'), base) : null
      return {
        ...(layout?.length ? { layout } : {}),
        title: clean(el.find('title').text()),
        url: href,
        published: Date.parse(el.find('pubDate,published,updated').first().text()) || 0,
        excerpt:
          (layout && articleText(layout)) ||
          plain(el.find('content\\:encoded,content,description,summary').first().text()),
      }
    })
    .get()
}
export async function discover(task, page) {
  const { html, url } = page
  const { limit, selector, kind } = task
  const $ = cheerio.load(html)
  if (parsers.includes(kind)) {
    const parser = await import(new URL(kind + '.mjs', parsersRoot))
    return parser.default({ html, url, $, limit })
  }
  if (
    kind === 'feed' ||
    kind === 'twitter' ||
    (kind === 'auto' && /<(rss|feed|rdf:RDF)[\s>]/i.test(html.slice(0, 2000)))
  )
    return parseFeed(page, limit)
  if (kind === 'auto' && new URL(url).hostname === 'github.com')
    return discover({ ...task, kind: 'github' }, page)
  if (kind === 'auto' && $('link[rel="alternate"][type*="xml"]').length) {
    const feed = $('link[rel="alternate"][type*="xml"]').first().attr('href')
    if (feed && !$('article').length) return parseFeed(await download(web(feed, url)), limit)
  }
  if (kind === 'links') {
    return $(selector)
      .map((_, el) => ({ url: $(el).attr('href'), title: clean($(el).text()) }))
      .get()
  }
  return [extract(page, selector)]
}
export async function collect(task, fetchPage = download, history) {
  let url = task.url
  if (task.kind === 'twitter' && /(^|\.)(twitter|x)\.com$/.test(new URL(url).hostname)) {
    const handle = new URL(url).pathname.split('/')[1]
    if (!handle || !/^\w+$/.test(handle)) throw Error('请填写 X 用户主页或 RSS 地址')
    url = (process.env.RSSHUB_URL || 'https://rsshub.app').replace(/\/$/, '') + '/twitter/user/' + handle
  }
  const page = await fetchPage(url)
  const items = await discover(history ? { ...task, limit: 50 } : task, page)
  let attempts = 0
  const results = [],
    seen = new Set(),
    errors = []
  for (const item of items) {
    if (results.length >= task.limit || attempts >= task.limit + 2) break
    if (!item.url) continue
    try {
      const url = web(item.url, page.url)
      if (seen.has(url) || (task.kind === 'links' && url === page.url)) continue
      seen.add(url)
      let { body, title, excerpt, layout } = item
      const version = body && url === page.url ? pageVersion(body) : undefined
      if (history?.skip({ ...item, url, pageVersion: version })) continue
      attempts++
      if (!body && task.kind !== 'twitter') {
        try {
          const full = extract(await fetchPage(url))
          body = full.body
          layout = full.layout
          if (!title || title.length > 160) title = full.title
        } catch (e) {
          if (!excerpt) throw e
        }
      }
      if (!body && !excerpt) throw Error('缺少可读内容')
      results.push({
        id: randomUUID(),
        url,
        title: clean(title || excerpt || url).slice(0, 200),
        body: String(body || excerpt).slice(0, 200000),
        partial: !body,
        ...(version ? { pageVersion: version } : {}),
        ...(item.published ? { published: item.published } : {}),
        ...(layout ? { layout } : {}),
        ...(item.account ? { account: item.account } : {}),
        taskId: task.id,
        task: task.name,
        topic: task.topic,
      })
    } catch (e) {
      errors.push(e.message)
    }
  }
  if (!results.length && (errors.length || !history?.summary()))
    throw Error(errors[0] || '没有发现文章，请检查订阅地址、解析规则或 RSSHub 服务')
  return results
}

// Browsers cannot edit a cross-origin frame. Supply an inert, non-navigable copy
// of public content, only to a sandboxed frame with a restrictive response CSP.
export function staticPage({ html, url }) {
  const $ = cheerio.load(html)
  $(
    'script,noscript,base,meta,object,embed,frame,iframe,form,textarea,input,select,button,template,svg,math,video,audio,portal'
  ).remove()
  $('link').not('[rel="stylesheet"]').remove()
  $('*').each((_, el) => {
    for (const attr of Object.keys(el.attribs || {})) {
      const raw = el.attribs[attr]
      if (
        [
          'class',
          'id',
          'dir',
          'lang',
          'style',
          'role',
          'alt',
          'title',
          'aria-hidden',
          'hidden',
          'translate',
          'colspan',
          'rowspan',
          'width',
          'height',
        ].includes(attr)
      )
        continue
      if (el.name === 'link' && attr === 'rel') continue
      if ((el.name === 'img' && attr === 'src') || (el.name === 'link' && attr === 'href')) {
        try {
          const full = web(raw, url)
          if (full.startsWith('https://')) {
            el.attribs[attr] = full
            continue
          }
        } catch {}
      }
      delete el.attribs[attr]
    }
  })
  $('head').prepend(
    '<style>body{line-height:1.65;overflow-wrap:anywhere}img{max-width:100%;height:auto}</style>'
  )
  return $.html()
}
