import React, { useState } from 'react'
import {
  Folder,
  FolderOpen,
  FolderPlus,
  ChevronRight,
  Pencil,
  Trash2,
  Check,
  BookOpen,
  Copy,
  FolderInput,
  CalendarDays,
} from 'lucide-react'
import { folderTrail, folderPath, subtree } from './personal.mjs'

export function SpaceTabs({ ctx, systemCount }) {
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
    </div>
  )
}

export function PersonalSpace({ ctx, file }) {
  const { db, location, navigate, modal } = ctx
  const folders = db.folders.filter((f) => f.parentId === location)
  const copies = db.copies.filter((a) => a.folderId === location)
  const path = folderTrail(db.folders, location)
  return (
    <>
      <div className="space-crumbs" aria-label="当前目录">
        <button onClick={() => navigate('')}>个人空间</button>
        {path.map((f) => (
          <React.Fragment key={f.id}>
            <ChevronRight size={15} />
            <button onClick={() => navigate(f.id)}>{f.name}</button>
          </React.Fragment>
        ))}
      </div>
      {folders.length > 0 && (
        <div className="space-grid">
          {folders.map((f) => {
            const count = db.copies.filter((c) => c.folderId === f.id).length
            const children = db.folders.filter((c) => c.parentId === f.id).length
            return (
              <div key={f.id} className="space-folder">
                <button className="space-open" onClick={() => navigate(f.id)}>
                  <Folder size={27} />
                  <span>
                    <b>{f.name}</b>
                    <small>
                      {children > 0 ? children + ' 个文件夹 · ' : ''}
                      {count} 篇文章
                    </small>
                  </span>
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
            )
          })}
        </div>
      )}
      {copies.length > 0 && (
        <section className="space-articles">
          <h2>
            文章 <small>{copies.length}</small>
          </h2>
          {copies.map(file)}
        </section>
      )}
      {!folders.length && !copies.length && (
        <div className="space-empty blank">
          <span>
            <FolderOpen size={32} strokeWidth={1.6} />
          </span>
          <h3>{location ? '文件夹还是空的' : '把值得重读的文章放在一起'}</h3>
          <p>在系统空间找到已存档的文章，点击「复制到个人空间」。</p>
          <button className="btn" onClick={() => navigate(null)}>
            <BookOpen size={16} />
            浏览系统空间
          </button>
        </div>
      )}
    </>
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
  const { db, act, location, close, toast, navigate } = ctx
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
      : { parentId: location, name }
    try {
      const response = await act({ op, id: item?.id, row })
      if (!response) return
      close()
      if (choosing) {
        navigate(response.result.folderId)
        toast(moving ? '已移动到目标文件夹' : '已复制到个人空间')
      } else
        toast(
          {
            'folder-create': '已新建文件夹',
            'folder-rename': '已重命名文件夹',
            'folder-delete': '已删除文件夹',
            'copy-remove': '已删除副本',
          }[op]
        )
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
