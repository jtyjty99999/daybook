import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { accountKey, wechatResultURL } from './data.mjs'

// Public search rankings change. Keep a bounded local copy of dated snippets
// for later runs, without signed URLs, credentials, original HTML or full text.
export function recentSearches(dir) {
  const path = join(dir, 'wechat-recent.json')
  let rows = []
  const valid = (a) =>
    typeof a?.account === 'string' &&
    a.account.length <= 100 &&
    typeof a.title === 'string' &&
    a.title.length <= 300 &&
    a.title &&
    typeof a.body === 'string' &&
    a.body.length <= 2000 &&
    a.body.trim() &&
    Number.isFinite(a.published) &&
    a.published > Date.now() - 30 * 86400000 &&
    a.published < Date.now() + 86400000 &&
    a.url === wechatResultURL(a.account, a.title)
  try {
    rows = JSON.parse(readFileSync(path, 'utf8')).slice(0, 1000).filter(valid)
  } catch {
    rows = []
  }
  function update(name, items) {
    const key = accountKey(name)
    const stored = rows.filter((a) => accountKey(a.account) === key && valid(a))
    const fresh = items.filter((a) => accountKey(a.account) === key && valid(a))
    if (fresh.length) {
      const unique = new Map(
        [...stored, ...fresh].map(({ url, account, title, body, published }) => [
          url,
          { url, account, title, body, published },
        ])
      )
      const other = rows.filter((a) => accountKey(a.account) !== key && valid(a))
      rows = [
        ...[...unique.values()].sort((a, b) => b.published - a.published).slice(0, 100),
        ...other,
      ].slice(0, 1000)
      try {
        writeFileSync(path + '.tmp', JSON.stringify(rows), { mode: 0o600 })
        renameSync(path + '.tmp', path)
      } catch {
        /* The cache is optional. A write failure must not lose a live result. */
      }
    }
    return stored
      .filter((a) => !items.some((item) => item.url === a.url))
      .map(({ url, account, title, body, published }) => ({
        url,
        account,
        title,
        body,
        published,
        partial: true,
        fromCache: true,
      }))
  }
  return { update }
}
