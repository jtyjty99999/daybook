import { createHash } from 'node:crypto'
import { accountKey } from './data.mjs'
import { chinaDay, identity, publisherTitle } from './identity.mjs'

export function pageVersion(body) {
  return createHash('sha256').update(body).digest('hex')
}

// Index completed digests, never previews, failed candidates or demo data.
// A standalone task and that same task in a reading list share history.
export function articleHistory(digests, target, task, current, date) {
  const seen = new Set(),
    titles = new Set(),
    latest = new Map()
  const duplicates = new Set(),
    older = new Set()
  const baseline = new Map()
  function remember(a, trackDate = false) {
    seen.add(identity(a))
    const title = publisherTitle(a)
    if (title) titles.add(title)
    if (trackDate && a.published > 0) {
      const source = accountKey(a.account || '')
      latest.set(source, Math.max(latest.get(source) || 0, a.published))
    }
  }
  for (const d of digests) {
    if (d.demo) continue
    const firstBatch = new Map()
    for (const a of d.articles) {
      if (a.taskId === task.id && a.published > 0) {
        const source = accountKey(a.account || '')
        firstBatch.set(source, Math.max(firstBatch.get(source) || 0, a.published))
      }
      if (a.taskId === task.id || d.listId === target) remember(a, a.taskId === task.id)
    }
    // Digests are newest first. The first delivery sets a floor so rotating
    // through a stale search index cannot turn old posts into updates.
    for (const [source, time] of firstBatch) baseline.set(source, time)
  }
  for (const a of current) remember(a)
  const newest = (name) => latest.get(accountKey(name || '')) || 0
  function skip(a) {
    const key = identity(a)
    if (seen.has(key) || titles.has(publisherTitle(a))) {
      duplicates.add(key)
      return true
    }
    const last = newest(a.account)
    const first = baseline.get(accountKey(a.account || ''))
    // Leave a week for late indexing and overflow from the previous run.
    if (last && a.published && chinaDay(a.published) < Math.max(chinaDay(first), chinaDay(last) - 7)) {
      older.add(key)
      return true
    }
    return false
  }
  function summary() {
    return [
      duplicates.size && '跳过 ' + duplicates.size + ' 篇重复文章',
      older.size && '略过 ' + older.size + ' 篇旧文',
    ]
      .filter(Boolean)
      .join('，')
  }
  return { date, newest, skip, remember, summary }
}
