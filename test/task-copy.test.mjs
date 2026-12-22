import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { matches, taskCopy, seed, harnessTask, wechatByName, wechatDefaults } from '../src/data.mjs'
import { workspace } from '../src/workspace.mjs'

test('copy drafts preserve source settings and create a distinct, initially unscheduled task', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'daybook-copy-'))
  const w = workspace(dir)
  const source = { ...w.db.tasks[0], prompt: '提炼方法', enabled: true, time: '09:15' }
  await w.action({ op: 'edit', table: 'tasks', row: source })
  const before = structuredClone(w.db)
  const draft = taskCopy(source, w.db.tasks)
  assert(!('id' in draft))
  assert.deepEqual({ ...draft, name: source.name, id: source.id, enabled: true }, source)
  assert.equal(draft.enabled, false)
  assert.deepEqual(w.db, before)
  const copy = { op: 'edit', table: 'tasks', copyFrom: source.id }
  await assert.rejects(w.action({ ...copy, row: source }), /新记录/)
  const id = await w.action({ ...copy, row: { ...draft, prompt: '另一种视角' } })
  assert.notEqual(id, source.id)
  const restored = workspace(dir).db
  assert.equal(restored.tasks[0].id, id)
  assert.equal(restored.tasks[0].prompt, '另一种视角')
  assert.deepEqual(restored.tasks.slice(1), before.tasks)
  assert.deepEqual(restored.runs, before.runs)
  assert.deepEqual(restored.digests, before.digests)
  assert.deepEqual(restored.lists, before.lists)
  assert(matches(restored.lists[0], restored.tasks[0]))
  assert(!matches({ taskIds: [source.id], topics: [] }, restored.tasks[0]))
  assert.equal(taskCopy(source, restored.tasks).name, source.name + ' · 副本 2')
})

test('X query, time window and long task names survive copying', () => {
  const source = { ...harnessTask, name: '长'.repeat(84) + '🎯 中文', id: 'x' }
  const draft = taskCopy(source, [source])
  assert.equal(draft.query, source.query)
  assert.equal(draft.hours, source.hours)
  assert(draft.name.length <= 90)
  assert(draft.name.isWellFormed())
  assert(draft.name.endsWith(' · 副本'))
})

test('copied WeChat accounts are independent and only new publishers require verification', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'daybook-copy-'))
  const calls = []
  const w = workspace(dir, {
    download: async (url) => {
      calls.push(url)
      throw Error('offline')
    },
  })
  const data = seed()
  const named = wechatByName('已有账号')
  const source = {
    ...data.tasks[0],
    kind: 'wechat',
    accounts: [named, wechatDefaults[0]],
    query: 'harness',
    url: named.url,
  }
  data.tasks[0] = source
  await w.action({ op: 'import', backup: data })
  const draft = taskCopy(source, data.tasks)
  assert.notEqual(draft.accounts[0], source.accounts[0])
  draft.accounts.pop()
  draft.query = 'agent'
  const copy = { op: 'edit', table: 'tasks', copyFrom: source.id }
  await w.action({ ...copy, row: { ...draft } })
  assert.equal(calls.length, 0)
  assert.deepEqual(w.db.tasks[1], source)
  assert.equal(w.db.tasks[0].query, 'agent')
  assert(!('copyFrom' in w.db.tasks[0]))
  const extra = wechatByName('新账号')
  await assert.rejects(w.action({ ...copy, row: { ...draft, accounts: [named, extra] } }), /无法核验/)
  assert.deepEqual(calls, [extra.url])
})
