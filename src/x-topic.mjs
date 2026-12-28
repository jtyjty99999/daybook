import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { popularity, rankPosts } from './data.mjs'

export function xToken(dir) {
  if (process.env.X_BEARER_TOKEN?.trim()) return process.env.X_BEARER_TOKEN.trim()
  try {
    return readFileSync(join(dir, 'x-bearer-token'), 'utf8').trim()
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
    return ''
  }
}
export function saveToken(dir, token) {
  if (process.env.X_BEARER_TOKEN?.trim())
    throw Error('当前使用环境变量 X_BEARER_TOKEN，请在启动环境中修改')
  if (typeof token !== 'string' || /\s/.test(token.trim()) || token.length > 4096)
    throw Error('请只输入 Bearer Token 本身')
  writeFileSync(join(dir, 'x-bearer-token'), token.trim(), { mode: 0o600 })
}

export async function searchTopic(task, token, request = fetch, now = Date.now(), history) {
  if (!token)
    throw Error(
      '未配置 X 搜索权限。请在「设置」保存 X API Bearer Token，或使用任务卡片中的「在 X 查看」手动阅读。'
    )
  const params = new URLSearchParams({
    query: task.query.trim() + ' -is:retweet',
    start_time: new Date(now - task.hours * 3600000 + (task.hours === 168 ? 60000 : 0))
      .toISOString()
      .replace(/\.\d{3}Z$/, 'Z'),
    max_results: '20',
    sort_order: 'relevancy',
    'post.fields': 'created_at,public_metrics,note_post',
    expansions: 'author_id',
    'user.fields': 'username',
  })
  // Credentials are only attached to this fixed host. Do not follow redirects.
  const send = () =>
    request('https://api.x.com/2/tweets/search/recent?' + params, {
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'error',
      signal: AbortSignal.timeout(18000),
    })
  let response = await send()
  if (response.status === 400) {
    const error = await response.clone().text()
    if (error.includes('post.fields') || error.includes('note_post')) {
      params.delete('post.fields')
      params.set('tweet.fields', 'author_id,created_at,public_metrics,note_tweet')
      response = await send()
    }
  }
  if (!response.ok) {
    const hint = {
      400: '请检查关键词或搜索语法',
      401: '请在设置中检查 Bearer Token',
      402: '请检查 X API 额度',
      403: '请确认账号有近期搜索权限',
      429: '请求过于频繁，请稍后再试',
    }
    throw Error('X API 返回 HTTP ' + response.status + '，' + (hint[response.status] || '请稍后再试'))
  }
  const json = await response.json()
  const authors = new Map((json.includes?.users || []).map((u) => [u.id, u.username]))
  const posts = rankPosts(json.data || [], 20)
  if (json.data?.length && !posts.length) throw Error('X 搜索未返回可用的互动指标，无法按热度排序')
  if (!posts.length) throw Error('没有可排序的帖子，请扩大时间范围、调整关键词或核对 X API 权限。')
  return posts
    .filter((post) => !history?.skip({ url: 'https://x.com/i/status/' + post.id }))
    .slice(0, task.limit)
    .map((post) => {
      const handle = authors.get(post.author_id) || post.username
      const author = /^\w+$/.test(handle || '') ? handle : null
      const score = popularity(post)
      const body = (post.note_post?.text || post.note_tweet?.text || post.text).trim()
      return {
        id: randomUUID(),
        url: 'https://x.com/' + (author || 'i') + '/status/' + post.id,
        title: (author ? '@' + author + ' · ' : '') + body.replace(/\s+/g, ' ').slice(0, 85),
        task: task.name,
        taskId: task.id,
        topic: task.topic,
        body,
        postText: body,
        interactions: score,
        postedAt: post.created_at,
        partial: false,
      }
    })
}
