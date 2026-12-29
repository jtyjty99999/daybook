import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { workspace, validate } from '../src/workspace.mjs'
import { readerAddress } from '../src/reader-links.mjs'

const temp = () => mkdtempSync(join(tmpdir(), 'daybook-reader-'))
const address = 'https://example.org/articles/one'
const html =
  '<title>Test note</title><article><p>This article demonstrates how to capture a page without a scheduled task.</p><pre>one\n  two</pre><img src="/pic.png"></article>'
const open = (w, url = address) => w.action({ op: 'open-link', row: { url } })

test('address bar accepts bare domains and anchors, rejects invalid schemes, credentials and private literals', () => {
  assert.deepEqual(readerAddress(' example.org/articles/one#part '), {
    url: address,
    openUrl: address + '#part',
  })
  assert.equal(readerAddress('http://example.org/a?x=1').url, 'http://example.org/a?x=1')
  assert.equal(
    readerAddress('mp.weixin.qq.com/s/example?scene=1&key=secret').url,
    'https://mp.weixin.qq.com/s/example'
  )
  for (const bad of [
    null,
    '',
    ' hello ',
    '/file',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'data:text/html,hello',
    'ftp://example.com',
    'http://u:p@example.com',
    'localhost:4317',
    'http://127.1/',
    'https://[::1]',
    'https://10.2.3.4/',
    'https://printer.local',
    'https://example.org/\nabc',
  ]) {
    assert.throws(() => readerAddress(bad), String(bad))
  }
})

test('temporary reading shares extraction, supports translated snapshots and stores an article only on demand', async () => {
  const dir = temp()
  let requests = 0
  const w = workspace(dir, {
    download: async (url) => {
      requests++
      return { url, html }
    },
    downloadImage: async () =>
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZ8AAAAASUVORK5CYII=',
        'base64'
      ),
    agent: async (input) => {
      assert.match(input, /Test note/)
      assert.match(input, /demonstrates how/)
      return 'AI 的摘要'
    },
  })
  const before = readFileSync(join(dir, 'daybook.json'), 'utf8')
  const { a, temporary } = await open(w)
  assert(temporary)
  assert.equal(requests, 0)
  const id = a.id
  const [meta, body, summary] = await Promise.all(
    ['link-content', 'content', 'summary'].map((op) => w.action({ op, id }))
  )
  assert.equal(requests, 1)
  assert.equal(meta.title, 'Test note')
  assert.match(meta.summary, /capture a page/)
  assert.equal(body, meta.body)
  assert.equal(summary, 'AI 的摘要')
  assert.match(await w.snapshot(id), /This article/)
  assert.equal(readFileSync(join(dir, 'daybook.json'), 'utf8'), before)
  assert.deepEqual(w.db, JSON.parse(before))
  assert.deepEqual(await w.action({ op: 'archive', id }), { images: 1, missing: 0, partial: false })
  const restored = workspace(dir)
  validate(restored.db)
  const stored = restored.db.archive[0]
  assert.equal(stored.id, id)
  assert.equal(stored.ai, summary)
  assert.equal(stored.url, address)
  assert.equal(stored.title, meta.title)
  assert.match(stored.body, /one\n  two/)
  assert(stored.layout.find((n) => n.tag === 'img').asset)
  assert.equal(stored.topic, '')
  assert.deepEqual(restored.db.digests, JSON.parse(before).digests)
  const again = await open(restored, address + '?utm_source=demo#part')
  assert(!again.temporary)
  assert.equal(again.a.id, id)
  assert.equal(await restored.action({ op: 'content', id }), body)
  await restored.action({ op: 'archive', id })
  assert.equal(restored.db.archive.length, 1)
})

test('a blocked extraction is retryable and never creates a blank archive or digest', async () => {
  const w = workspace(temp(), {
    download: async (url) => {
      if (blocked) throw Error('blocked')
      return { url, html }
    },
  })
  let blocked = true
  const {
    a: { id },
  } = await open(w)
  await assert.rejects(w.action({ op: 'link-content', id }), /blocked/)
  await assert.rejects(w.action({ op: 'archive', id }), /blocked/)
  assert.equal(w.db.archive.length, 0)
  blocked = false
  assert.match(await w.action({ op: 'content', id }), /article/)
  await w.action({ op: 'import', backup: structuredClone(w.db) })
  await assert.rejects(w.action({ op: 'archive', id }), /记录不存在/)
})
