import React, { useState, useMemo, useLayoutEffect, useRef } from 'react'
import {
  Folder,
  FolderOpen,
  FolderPlus,
  ChevronRight,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Pencil,
  Trash2,
  Check,
  BookOpen,
  Copy,
  FolderInput,
  CalendarDays,
} from 'lucide-react'
import { folderTree, folderTrail, folderPath, subtree } from './personal.mjs'

export function SpaceTabs({ ctx, systemCount, tree }) {
  const { db, location, navigate } = ctx
  return (
    <div className="row toolbar space-tabs">
      <div className="tabs line">
        <button
          aria-pressed={location === null}
          className={location === null ? 'active' : ''}
          onClick={() => navigate(null)}
        >
          <CalendarDays size={16} />
          系统空间<span>{systemCount}</span>
        </button>
        <button
          aria-pressed={location !== null}
          className={location !== null ? 'active' : ''}
          onClick={() => navigate('')}
        >
          <FolderOpen size={17} />
          个人空间<span>{db.copies.length}</span>
        </button>
      </div>
      {location !== null && db.folders.length > 0 && (
        <div className="tree-tools line">
          <button
            disabled={!db.folders.some((f) => tree.closed.has(f.id))}
            onClick={() => tree.fold(new Set())}
          >
            <ChevronsUpDown size={15} />
            全部展开
          </button>
          <button
            disabled={db.folders.every((f) => tree.closed.has(f.id))}
            onClick={() => tree.fold(new Set(db.folders.map((f) => f.id)))}
          >
            <ChevronsDownUp size={15} />
            全部收起
          </button>
        </div>
      )}
    </div>
  )
}

export function usePersonalTree(db) {
  const key = 'daybook:folded:' + db.dir
  const [closed, setClosed] = useState(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) || '[]'))
    } catch {
      return new Set()
    }
  })
  function fold(ids) {
    const next = new Set(db.folders.filter((f) => ids.has(f.id)).map((f) => f.id))
    setClosed(next)
    try {
      localStorage.setItem(key, JSON.stringify([...next]))
    } catch {}
  }
  function toggle(id) {
    const next = new Set(closed)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    fold(next)
  }
  return { closed, fold, toggle }
}

export function PersonalSpace({ ctx, file, tree }) {
  const { db, navigate, modal, location } = ctx
  const root = useMemo(() => folderTree(db.folders, db.copies), [db.folders, db.copies])
  const container = useRef(null)
  // Resolve after refresh so a freshly created destination is in the tree.
  useLayoutEffect(() => {
    if (!location.folderId && !location.sourceId) return
    const { folderId, sourceId } = location
    if (folderId && !db.folders.some((f) => f.id === folderId)) {
      ctx.finishNavigation()
      return
    }
    const path = folderTrail(db.folders, folderId)
    if (path.some((f) => tree.closed.has(f.id))) {
      const next = new Set(tree.closed)
      path.forEach((f) => next.delete(f.id))
      tree.fold(next)
      return
    }
    const copy = sourceId && db.copies.find((a) => a.folderId === folderId && a.sourceId === sourceId)
    const target = container.current?.querySelector(
      copy ? '[data-copy="' + copy.id + '"]' : '[data-folder="' + folderId + '"]'
    )
    if (target) {
      target.scrollIntoView({ block: 'nearest' })
      target.querySelector('button')?.focus({ preventScroll: true })
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
        target.animate?.([{ backgroundColor: '#dcefe1' }, { backgroundColor: 'transparent' }], {
          duration: 1600,
        })
    }
    ctx.finishNavigation()
  }, [location, tree.closed, root])
  function contents(node) {
    return (
      <ul className="space-branch">
        {node.children.map((child) => {
          const f = child.folder
          const expanded = !tree.closed.has(f.id)
          const Icon = expanded ? FolderOpen : Folder
          const Arrow = expanded ? ChevronDown : ChevronRight
          const empty = !child.articles.length && !child.children.length
          return (
            <li key={'folder-' + f.id}>
              <div className="tree-folder row" data-folder={f.id}>
                <button
                  type="button"
                  className="tree-toggle"
                  aria-expanded={expanded}
                  onClick={() => tree.toggle(f.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                      e.preventDefault()
                      if ((e.key === 'ArrowRight') !== expanded) tree.toggle(f.id)
                    }
                  }}
                >
                  <Arrow size={15} />
                  <Icon size={17} />
                  <b title={f.name}>{f.name}</b>
                  <small title="含子文件夹中的文章">{child.count} 篇</small>
                </button>
                <button
                  className="btn ghost"
                  title="新建子文件夹"
                  aria-label={'新建子文件夹 ' + f.name}
                  onClick={() => modal({ space: 'folder-create', parent: f })}
                >
                  <FolderPlus size={16} />
                </button>
                <button
                  className="btn ghost"
                  title="重命名文件夹"
                  aria-label={'重命名文件夹 ' + f.name}
                  onClick={() => modal({ space: 'folder-rename', item: f })}
                >
                  <Pencil size={15} />
                </button>
                <button
                  className="btn ghost"
                  title="删除文件夹"
                  aria-label={'删除文件夹 ' + f.name}
                  onClick={() => modal({ space: 'folder-delete', item: f })}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              {expanded && !empty && contents(child)}
            </li>
          )
        })}
        {node.articles.map((a) => (
          <li key={'copy-' + a.id} data-copy={a.id}>
            {file(a)}
          </li>
        ))}
      </ul>
    )
  }
  if (!root.count && !root.children.length)
    return (
      <div className="space-empty blank">
        <span>
          <FolderOpen size={32} strokeWidth={1.6} />
        </span>
        <h3>把值得重读的文章放在一起</h3>
        <p>在系统空间找到已存档的文章，点击「复制到个人空间」。</p>
        <button className="btn" onClick={() => navigate(null)}>
          <BookOpen size={16} />
          浏览系统空间
        </button>
      </div>
    )
  return (
    <section className="space-tree" ref={container} aria-label="个人空间目录">
      {contents(root)}
    </section>
  )
}

export function ArticleActions({ ctx, item }) {
  if (item.sourceId)
    return (
      <>
        <button
          className="btn ghost"
          title="移动到文件夹"
          onClick={() => ctx.modal({ space: 'copy-move', item })}
        >
          <FolderInput size={17} />
        </button>
        <button
          className="btn ghost"
          title="删除副本"
          onClick={() => ctx.modal({ space: 'copy-remove', item })}
        >
          <Trash2 size={16} />
        </button>
      </>
    )
  return (
    <button
      className="btn space-copy"
      title="复制到个人空间"
      aria-label="复制到个人空间"
      onClick={() => ctx.modal({ space: 'article-copy', item })}
    >
      <Copy size={15} />
      <span>复制到个人空间</span>
    </button>
  )
}

export const spaceTitles = {
  'folder-create': '新建文件夹',
  'folder-rename': '重命名文件夹',
  'folder-delete': '删除文件夹',
  'article-copy': '复制到个人空间',
  'copy-move': '移动到文件夹',
  'copy-remove': '删除副本',
}
export function SpaceForm({ ctx, config }) {
  const { db, act, close, toast, navigate } = ctx
  const { space: op, item } = config
  const moving = op === 'copy-move',
    choosing = moving || op === 'article-copy'
  const deleting = op === 'folder-delete' || op === 'copy-remove'
  const tree = op === 'folder-delete' ? subtree(db, item.id) : null
  const [target, select] = useState(moving ? item.folderId : '')
  const [creating, create] = useState(false)
  const [name, rename] = useState(op === 'folder-rename' ? item.name : '')
  const [pending, wait] = useState(false)
  const [error, fail] = useState('')
  const needsName = creating || (!choosing && !deleting)
  const destination = target && db.folders.some((f) => f.id === target) ? target : ''
  const duplicate =
    choosing &&
    !creating &&
    db.copies.some(
      (a) => a.folderId === destination && a.sourceId === (moving ? item.sourceId : item.id)
    )
  const paths = choosing
    ? db.folders
        .map((f) => ({ id: f.id, path: folderPath(db.folders, f.id) }))
        .sort((a, b) => a.path.localeCompare(b.path, 'zh-CN'))
    : []
  async function submit(e) {
    e.preventDefault()
    if (pending || duplicate || (needsName && !name.trim())) return
    wait(true)
    fail('')
    const row = choosing
      ? { folderId: destination, ...(creating ? { newName: name } : {}) }
      : tree
      ? { folderCount: tree.ids.size, copyCount: tree.copies.length }
      : { parentId: config.parent?.id || '', name }
    try {
      const response = await act({ op, id: item?.id, row })
      if (!response) return
      close()
      if (choosing) {
        navigate(response.result.folderId, moving ? item.sourceId : item.id)
        toast(moving ? '已移动到目标文件夹' : '已复制到个人空间')
      } else {
        if (op === 'folder-create') navigate(response.result.folderId)
        toast(
          {
            'folder-create': '已新建文件夹',
            'folder-rename': '已重命名文件夹',
            'folder-delete': '已删除文件夹',
            'copy-remove': '已删除副本',
          }[op]
        )
      }
    } catch (e) {
      fail(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <form className="space-form" onSubmit={submit}>
      {choosing && (
        <>
          <div className="space-title">
            <BookOpen size={18} />
            <span>{item.title}</span>
          </div>
          <label className="field">
            <strong>目标位置</strong>
            <select
              value={destination}
              onChange={(e) => {
                select(e.target.value)
                fail('')
              }}
            >
              <option value="">个人空间</option>
              {paths.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.path}
                </option>
              ))}
            </select>
          </label>
          <button
            className="space-new line"
            type="button"
            onClick={() => {
              create(!creating)
              fail('')
            }}
          >
            <FolderPlus size={16} />
            {creating ? '取消新建' : '新建文件夹'}
          </button>
          {duplicate && (
            <p className="space-warning" role="status">
              {moving && destination === item.folderId
                ? '请选择新的位置。'
                : '此位置已有该文章，可选择其他文件夹。'}
            </p>
          )}
        </>
      )}
      {op === 'folder-create' && (
        <div className="space-title">
          <Folder size={16} />
          <span>{folderPath(db.folders, config.parent?.id || '')}</span>
        </div>
      )}
      {needsName && (
        <label className="field">
          <strong>文件夹名称</strong>
          <input
            required
            maxLength={80}
            value={name}
            autoFocus
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              rename(e.target.value)
              fail('')
            }}
            placeholder="例如 Agent 工程实践"
          />
        </label>
      )}
      {tree && (
        <p>
          确定删除「{item.name}」{tree.ids.size > 1 ? '及其 ' + (tree.ids.size - 1) + ' 个子文件夹' : ''}
          吗？{tree.copies.length > 0 ? '将同时删除其中的 ' + tree.copies.length + ' 篇文章副本。' : ''}
          系统空间的原文和其他文件夹中的副本会保留。
        </p>
      )}
      {op === 'copy-remove' && <p>确定删除「{item.title}」的副本吗？系统空间的原文和其他副本会保留。</p>}
      {error && (
        <p className="space-warning" role="alert">
          {error}
        </p>
      )}
      <div className="line submit">
        <button type="button" className="btn" onClick={close}>
          取消
        </button>
        <button
          type="submit"
          disabled={pending || duplicate || (needsName && !name.trim())}
          className={'btn ' + (deleting ? 'danger' : 'primary')}
        >
          {!deleting && <Check size={15} />}
          {deleting
            ? '确认删除'
            : moving
            ? '移动'
            : choosing
            ? '复制'
            : op === 'folder-create'
            ? '创建'
            : '保存'}
        </button>
      </div>
    </form>
  )
}
