import { dayKey } from './data.mjs'

// Folder IDs remain stable through renames. The empty ID denotes the personal root.
export function folderTrail(folders, id) {
  const path = []
  const seen = new Set()
  while (id !== '') {
    const folder = folders.find((f) => f.id === id)
    if (!folder || seen.has(id)) throw Error('文件夹不存在或目录循环')
    seen.add(id)
    path.unshift(folder)
    id = folder.parentId
  }
  return path
}

export function folderPath(folders, id) {
  return ['个人空间', ...folderTrail(folders, id).map((f) => f.name)].join(' / ')
}

export function subtree(db, id) {
  const ids = new Set([id])
  for (const parentId of ids) {
    for (const f of db.folders) if (f.parentId === parentId) ids.add(f.id)
  }
  const copies = db.copies.filter((a) => ids.has(a.folderId))
  return { ids, copies }
}

function nameOf(value) {
  if (typeof value !== 'string' || !value.trim()) throw Error('请填写文件夹名称')
  const name = value.trim().normalize('NFC')
  if (name.length > 80 || /[/\\\u0000-\u001f]/.test(name) || name === '.' || name === '..')
    throw Error('文件夹名称最多 80 个字符，不能包含路径分隔符或控制字符')
  return name
}

export function validatePersonal(db, validId) {
  const names = new Set(),
    destinations = new Set()
  const parents = new Map(db.folders.map((f) => [f.id, f.parentId]))
  const valid = new Set([''])
  function checkParent(id) {
    const path = new Set()
    while (!valid.has(id)) {
      if (path.has(id) || !parents.has(id)) throw Error('文件夹不存在或目录循环')
      path.add(id)
      id = parents.get(id)
    }
    for (const folderId of path) valid.add(folderId)
  }
  const known = new Set([...db.archive, ...db.digests.flatMap((d) => d.articles)].map((a) => a.id))
  for (const folder of db.folders) {
    if (nameOf(folder.name) !== folder.name) throw Error('文件夹名称无效')
    checkParent(folder.id)
    const key = JSON.stringify([folder.parentId, folder.name.toLowerCase()])
    if (names.has(key)) throw Error('当前目录已有同名文件夹')
    names.add(key)
  }
  for (const a of db.copies) {
    if (!validId(a.sourceId) || known.has(a.id) || typeof a.copiedOn !== 'string')
      throw Error('个人文章信息无效')
    checkParent(a.folderId)
    const key = JSON.stringify([a.folderId, a.sourceId])
    if (destinations.has(key)) throw Error('目标文件夹中已有这篇文章')
    destinations.add(key)
  }
}

export function changePersonal(db, op, id, row = {}) {
  const next = { ...db, folders: [...db.folders], copies: [...db.copies] }
  function create(parentId, name) {
    const folder = { id: crypto.randomUUID(), parentId, name: nameOf(name) }
    next.folders.unshift(folder)
    return folder.id
  }
  if (op === 'folder-create') {
    return { next, folderId: create(row.parentId, row.name) }
  } else if (op === 'folder-rename' || op === 'folder-delete') {
    const i = next.folders.findIndex((f) => f.id === id)
    if (i < 0) throw Error('文件夹已不存在')
    if (op === 'folder-rename') next.folders[i] = { ...next.folders[i], name: nameOf(row.name) }
    else {
      const { ids, copies } = subtree(db, id)
      if (row.folderCount !== ids.size || row.copyCount !== copies.length)
        throw Error('文件夹内容有变化，请重新确认删除')
      next.folders = next.folders.filter((f) => !ids.has(f.id))
      next.copies = next.copies.filter((a) => !ids.has(a.folderId))
    }
  } else if (op === 'copy-remove') {
    const i = next.copies.findIndex((a) => a.id === id)
    if (i < 0) throw Error('文章副本已不存在')
    next.copies.splice(i, 1)
  } else if (op === 'article-copy' || op === 'copy-move') {
    const folderId = row.newName === undefined ? row.folderId : create(row.folderId, row.newName)
    if (op === 'article-copy') {
      const original = db.archive.find((a) => a.id === id)
      if (!original) throw Error('请先将文章存档到系统空间')
      next.copies.unshift({
        ...structuredClone(original),
        id: crypto.randomUUID(),
        sourceId: id,
        folderId,
        copiedOn: dayKey(),
      })
    } else {
      const i = next.copies.findIndex((a) => a.id === id)
      if (i < 0) throw Error('文章副本已不存在')
      next.copies[i] = { ...next.copies[i], folderId }
    }
    return { next, folderId }
  } else throw Error('不支持的个人空间操作')
  return { next }
}

// Build once per library refresh. Count nested articles even for folded branches.
export function folderTree(folders, copies) {
  const branch = (folder) => ({ folder, children: [], articles: [], count: 0 })
  const root = branch(null)
  const byId = new Map([['', root]])
  for (const f of folders) byId.set(f.id, branch(f))
  for (const f of folders) byId.get(f.parentId).children.push(byId.get(f.id))
  for (const a of copies) byId.get(a.folderId).articles.push(a)
  const queue = [root]
  for (const node of queue) for (const child of node.children) queue.push(child)
  for (const node of queue.reverse()) {
    node.count = node.articles.length + node.children.reduce((sum, child) => sum + child.count, 0)
  }
  return root
}
