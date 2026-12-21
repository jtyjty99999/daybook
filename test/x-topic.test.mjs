import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { workspace } from '../src/workspace.mjs'
import { searchTopic, xToken } from '../src/x-topic.mjs'
import { harnessTask, rankPosts, topicURL, popularity } from '../src/data.mjs'

const post = (id, likes, more = {}) => ({
  id,
  text: 'sample #harness ' + id,
  author_id: '5',
  public_metrics: { like_count: likes, ...more },
})
const candidates = [
  post('1', 20, { reply_count: 1 }),
  post('2', 16, { repost_count: 9 }),
  post('3', 4, { quote_count: 3 }),
  post('2', 16),
  { ...post('4', 400), referenced_posts: [{ type: 'retweeted' }] },
]
const response = () =>
  Response.json({ data: candidates, includes: { users: [{ id: '5', username: 'example' }] } })
test('harness ranks by interactions, deduplicates IDs and excludes reposts', () => {
  assert.deepEqual(
    rankPosts(candidates, 5).map((p) => [p.id, popularity(p)]),
    [
      ['2', 25],
      ['1', 21],
      ['3', 7],
    ]
  )
  assert.equal(popularity(post('4', 2, { retweet_count: 5 })), 7)
  assert.equal(new URL(topicURL('#harness')).searchParams.get('q'), '#harness -filter:retweets')
})
test('X topic sends a bounded search, keeps token out of the URL and handles missing authorization', async () => {
  await assert.rejects(searchTopic(harnessTask, ''), /未配置/)
  await assert.rejects(
    searchTopic(harnessTask, 'demo', async () => new Response(null, { status: 401 })),
    /401/
  )
  const posts = await searchTopic(
    { ...harnessTask, limit: 2 },
    'demo',
    async (url, options) => {
      const parsed = new URL(url)
      assert.equal(parsed.origin, 'https://api.x.com')
      assert.equal(parsed.searchParams.get('query'), '#harness -is:retweet')
      assert.equal(parsed.searchParams.get('start_time'), '2026-12-20T00:00:00Z')
      assert.equal(parsed.searchParams.get('max_results'), '20')
      assert.equal(parsed.searchParams.get('sort_order'), 'relevancy')
      assert.match(parsed.searchParams.get('post.fields'), /public_metrics/)
      assert.equal(options.headers.Authorization, 'Bearer demo')
      assert.equal(options.redirect, 'error')
      return response()
    },
    Date.parse('2026-12-21T00:00:00Z')
  )
  assert.equal(posts.length, 2)
  assert.equal(posts[0].url, 'https://x.com/example/status/2')
})
test('X task → digest → restart → archive, with no credential in the backup', async () => {
  delete process.env.X_BEARER_TOKEN
  const dir = mkdtempSync(join(tmpdir(), 'daybook-x-'))
  const w = workspace(dir, {
    xRequest: response,
    agent: async (s) => (s.includes('JSON') ? '["B","A","C"]' : '模拟要点'),
  })
  const token = 'TEST_ONLY_DO_NOT_EXPORT'
  await w.action({ op: 'x-token', token })
  assert.equal(xToken(dir), token)
  assert.equal(statSync(join(dir, 'x-bearer-token')).mode & 0o777, 0o600)
  const id = await w.action({ op: 'edit', table: 'tasks', row: { ...harnessTask } })
  const { run, promise } = w.start('tasks', id)
  await promise
  assert.equal(run.status, 'done')
  assert.deepEqual(
    w.db.digests[0].articles.map((a) => a.interactions),
    [25, 21, 7]
  )
  const reload = workspace(dir)
  await reload.action({ op: 'archive', id: w.db.digests[0].articles[0].id })
  assert.equal(reload.db.archive[0].body, candidates[1].text)
  assert(!readFileSync(join(dir, 'daybook.json'), 'utf8').includes(token))
  await reload.action({ op: 'x-token', token: '' })
  assert.equal(xToken(dir), '')
})
