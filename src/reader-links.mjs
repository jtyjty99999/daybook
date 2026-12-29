import { randomUUID } from 'node:crypto'
import { isIP } from 'node:net'
import { wechatArticleURL } from './data.mjs'
import { articleKey } from './identity.mjs'
import { web, checkAddress, extract } from './fetch.mjs'

export function readerAddress(input) {
  const text = typeof input === 'string' ? input.trim() : ''
  const invalid = '请输入有效的 HTTP 或 HTTPS 网址'
  if (!text || text.length > 8192 || /[\u0000-\u001f\\]/.test(text)) throw Error(invalid)
  let address
  try {
    const raw = /^https?:\/\//i.test(text) ? text : 'https://' + text.replace(/^\/\//, '')
    if (
      /^[a-z][\w+.-]*:/i.test(text) &&
      !/^https?:\/\//i.test(text) &&
      !/^[\w.-]+:\d+(?:[/?#]|$)/.test(text)
    )
      throw Error()
    address = new URL(raw)
    if (address.username || address.password) throw Error()
  } catch {
    throw Error(invalid)
  }
  const host = address.hostname.replace(/^\[|\]$|\.$/g, '')
  if (isIP(host)) checkAddress(host)
  else if (
    !host.includes('.') ||
    /(?:^|\.)(?:localhost|local)$/.test(host) ||
    !host.split('.').every((s) => /^[a-z\d](?:[a-z\d-]*[a-z\d])?$/i.test(s))
  )
    throw Error('请填写公开网站的完整域名')
  const openUrl = address.href
  let url = web(openUrl)
  // Keep in-page anchors for navigation, and only stable article identifiers in the library.
  if (host === 'mp.weixin.qq.com' && /^\/s(?:\/|$)/.test(address.pathname))
    url = wechatArticleURL(address)
  return { url, openUrl }
}

export function readerLinks(fetchPage) {
  const sessions = new Map()
  function open(input, archive) {
    const { url, openUrl } = readerAddress(input)
    const key = articleKey(url)
    const saved = archive.find((a) => articleKey(a.url) === key)
    if (saved) {
      const { body, layout, ...a } = saved
      return { a, openUrl }
    }
    const task = new URL(url).hostname.replace(/^www\./, '')
    const a = { id: randomUUID(), url, title: task, task, topic: '', summary: '', read: true }
    if (sessions.size >= 32) sessions.delete(sessions.keys().next().value)
    sessions.set(a.id, { a })
    return { a: { ...a }, openUrl, temporary: true }
  }
  // The web view can open immediately. Clean reading, archiving and AI share
  // a single extraction, even if the user clicks while the page is loading.
  function content(a) {
    const session = sessions.get(a.id)
    if (!session.request) {
      session.request = fetchPage(a.url)
        .then((page) => {
          const { title, body, layout, account } = extract(page)
          a.title = title || a.task
          a.summary = body.replace(/\s+/g, ' ').slice(0, 150)
          if (account) a.account = account
          a.layout = layout
          return body
        })
        .catch((error) => {
          session.request = null
          throw error
        })
    }
    return session.request
  }
  return {
    open,
    content,
    find: (id) => sessions.get(id)?.a,
    close: (id) => sessions.delete(id),
    clear: () => sessions.clear(),
  }
}
