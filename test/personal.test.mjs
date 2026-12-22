import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { workspace, validate } from '../src/workspace.mjs'
import { folderPath, folderTree } from '../src/personal.mjs'
import { seed } from '../src/data.mjs'
import { images } from '../src/article.mjs'

const temp = () => mkdtempSync(join(tmpdir(), 'daybook-personal-'))
const picture = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZ8AAAAASUVORK5CYII=',
  'base64'
)
const create = (w, name, parentId = '') => w.action({ op: 'folder-create', row: { parentId, name } })
const copy = (w, id, folderId = '', newName) =>
  w.action({ op: 'article-copy', id, row: { folderId, newName } })
const archive = async (w) =>
  (
    await w.action({
      op: 'wechat-save',
      row: {
        url: 'https://mp.weixin.qq.com/s/fixture',
        title: '示例',
        body: '原始正文',
        html: '<p>原始正文</p><pre>  sample</pre><img src="https://example.org/test.png">',
        topic: 't0',
      },
    })
  ).id

test('old backups get empty personal space without altering system entries', async () => {
  const w = workspace(temp())
  const old = seed()
  delete old.folders
  delete old.copies
  const before = structuredClone(old.digests)
  await w.action({ op: 'import', backup: old })
  assert.deepEqual(w.db.folders, [])
  assert.deepEqual(w.db.copies, [])
  assert.deepEqual(w.db.digests, before)
})

test('folder paths and validation survive restarts, invalid changes are atomic', async () => {
  const dir = temp(),
    w = workspace(dir)
  const { folderId: parent } = await create(w, '   Notes  ')
  assert.equal(parent, w.db.folders[0].id)
  const { folderId: child } = await create(w, 'Notes', parent)
  assert.equal(child, w.db.folders[0].id)
  await w.action({ op: 'folder-rename', id: parent, row: { name: '技术' } })
  assert.equal(folderPath(workspace(dir).db.folders, child), '个人空间 / 技术 / Notes')
  await assert.rejects(create(w, '  notes ', parent), /同名/)
  await assert.rejects(create(w, ' '), /名称/)
  await assert.rejects(create(w, '../dir'), /名称/)
  await assert.rejects(create(w, 'abc', 'missing'), /不存在/)
  await assert.rejects(w.action({ op: 'folder-delete', id: '', row: {} }), /不存在/)
  const invalid = structuredClone(w.db)
  invalid.folders[1].parentId = child
  assert.throws(() => validate(invalid), /循环/)
  assert.equal(w.db.folders.length, 2)
})

test('personal copies keep independent content, AI, reading state and rich offline media after migration', async () => {
  const w = workspace(temp(), { downloadImage: async () => picture, agent: async () => '副本总结' })
  const id = await archive(w)
  const original = structuredClone(w.db.archive[0])
  const { folderId } = await copy(w, id, '', '资料')
  const a = w.db.copies[0]
  assert.notEqual(a.id, id)
  assert.notEqual(a.layout, w.db.archive[0].layout)
  assert.deepEqual(a.layout, original.layout)
  assert.equal(a.folderId, folderId)
  await w.action({ op: 'read', id: a.id })
  await w.action({ op: 'summary', id: a.id })
  assert.equal(a.ai, '副本总结')
  assert.deepEqual(w.db.archive[0], original)
  await assert.rejects(copy(w, id, folderId), /已有这篇/)
  await assert.rejects(copy(w, id, '', '资料'), /同名/)
  await assert.rejects(copy(w, 'demo', '', '新文件夹'), /先将文章存档/)
  assert.equal(w.db.folders.length, 1)
  assert.equal(w.db.copies.length, 1)
  assert.match(await w.action({ op: 'markdown', id: a.id }), /data:image\/png/)
  w.db.archive[0].body = '系统正文更新'
  assert.equal(await w.action({ op: 'content', id: a.id }), '原始正文')
  const backup = w.backup()
  assert.equal(Object.keys(backup.media).length, 1)
  backup.archive = []
  const dir = temp()
  await workspace(dir).action({ op: 'import', backup })
  const restored = workspace(dir)
  assert.deepEqual(restored.db.copies, [a])
  assert.deepEqual(restored.media(images(a.layout)[0].asset).bytes, picture)
})
test('moving and deleting personal articles and folder trees leaves originals and other copies intact', async () => {
  const w = workspace(temp(), { downloadImage: async () => picture })
  const id = await archive(w)
  const before = structuredClone(w.db.archive)
  const parent = (await copy(w, id, '', '收藏')).folderId
  const child = (await copy(w, id, parent, '精读')).folderId
  await copy(w, id)
  const rootId = w.db.copies[0].id
  await assert.rejects(w.action({ op: 'copy-move', id: rootId, row: { folderId: child } }), /已有这篇/)
  await w.action({ op: 'copy-move', id: rootId, row: { folderId: '', newName: '笔记' } })
  assert.equal(w.db.copies[0].folderId, w.db.folders[0].id)
  await assert.rejects(
    w.action({ op: 'folder-delete', id: parent, row: { folderCount: 1, copyCount: 0 } }),
    /重新确认/
  )
  await w.action({ op: 'folder-delete', id: parent, row: { folderCount: 2, copyCount: 2 } })
  assert.equal(w.db.folders.length, 1)
  assert.deepEqual(
    w.db.copies.map((a) => a.id),
    [rootId]
  )
  await assert.rejects(w.action({ op: 'copy-remove', id }), /不存在/)
  await w.action({ op: 'copy-remove', id: rootId })
  assert.deepEqual(w.db.copies, [])
  assert.deepEqual(w.db.archive, before)
  assert.deepEqual(w.media(images(before[0].layout)[0].asset).bytes, picture)
})

test('folder tree preserves sibling order, shows root copies and counts descendants only once', () => {
  const folders = [
    { id: 'nested', parentId: 'a' },
    { id: 'b', parentId: '' },
    { id: 'a', parentId: '' },
    { id: 'deep', parentId: 'nested' },
  ]
  const copies = ['a', 'deep', 'nested', '', 'deep'].map((folderId, i) => ({ folderId, id: 'item' + i }))
  const root = folderTree(folders, copies)
  assert.equal(root.count, 5)
  assert.deepEqual(root.articles, [copies[3]])
  const [empty, a] = root.children
  assert.equal(empty.folder.id, 'b')
  assert.equal(empty.count, 0)
  assert.equal(a.count, 4)
  assert.equal(a.children[0].count, 3)
  assert.deepEqual(a.children[0].children[0].articles, [copies[1], copies[4]])
  assert.deepEqual(folderTree([], []).children, [])
})
