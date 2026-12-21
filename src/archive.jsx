import React, { useState, useRef } from 'react'
import { Copy, Check, RefreshCw } from 'lucide-react'
import { images } from './article.mjs'

export function savedMessage(result) {
  if (result.existing) return '文章已在资料库中'
  if (result.missing) return '正文已保存，' + result.missing + ' 张图片待补全，请在本地存档中重试'
  if (result.partial) return '仅保存了来源提供的摘录'
  return result.images ? '已存档，含 ' + result.images + ' 张本地图片' : '已保存到资料库'
}
function CodeBlock({ node }) {
  const [copied, set] = useState(false)
  const ref = useRef()
  async function copy() {
    try {
      await navigator.clipboard.writeText(node.text)
      set(true)
      setTimeout(() => set(false), 1800)
    } catch {
      const range = document.createRange()
      range.selectNodeContents(ref.current)
      window.getSelection().removeAllRanges()
      window.getSelection().addRange(range)
    }
  }
  return (
    <div className="archive-code">
      <div className="row">
        <span>{node.lang || '代码'}</span>
        <button onClick={copy}>
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? '已复制' : '复制代码'}
        </button>
      </div>
      <pre>
        <code ref={ref}>{node.text}</code>
      </pre>
    </div>
  )
}

export function ArchivedArticle({ stored, translated, act, toast, reset }) {
  const { layout } = stored
  const [failed, report] = useState(new Set())
  const [attempt, reload] = useState(0)
  const [busy, set] = useState(false)
  const missing = images(layout).filter((img) => !img.asset || failed.has(img.asset)).length
  async function repair() {
    reset()
    set(true)
    const response = await act({ op: 'repair', id: stored.id })
    if (response) {
      report(new Set())
      reload((n) => n + 1)
      toast(savedMessage(response.result))
    }
    set(false)
  }
  let index = 0
  function render(node, key) {
    if (typeof node === 'string') {
      if (!translated || !node.trim()) return node
      const value = translated[++index]
      return node.replace(node.trim(), () => value ?? node.trim())
    }
    const { tag } = node
    if (tag === 'pre') return <CodeBlock key={key} node={node} />
    if (tag === 'code') return <code key={key}>{node.text}</code>
    if (tag === 'img') {
      if (!node.asset || failed.has(node.asset))
        return (
          <span key={key} className="archive-placeholder">
            {node.alt || '插图'} · 未能保存图片
          </span>
        )
      return (
        <img
          key={key + '-' + attempt}
          alt={node.alt || '文章插图'}
          src={'/media/' + node.asset}
          loading="lazy"
          onError={() => report((prev) => new Set([...prev, node.asset]))}
        />
      )
    }
    if (tag === 'br') return <br key={key} />
    if (tag === 'hr') return <hr key={key} />
    const children = node.children.map(render)
    if (tag === 'a')
      return (
        <a key={key} href={node.href} target="_blank" rel="noreferrer">
          {children}
        </a>
      )
    if (tag === 'table')
      return (
        <div className="archive-table" key={key}>
          <table>{children}</table>
        </div>
      )
    return React.createElement(tag, { key }, children)
  }
  return (
    <>
      {(!layout || missing > 0) && !stored.postText && (
        <div className="archive-note row">
          <span>{layout ? missing + ' 张图片尚未保存' : '当前存档仅有文本'}</span>
          <button className="btn" disabled={busy} onClick={repair}>
            <RefreshCw size={14} />
            {busy ? '正在补全…' : layout ? '重试图片' : '从来源补全图文'}
          </button>
        </div>
      )}
      {layout ? (
        <div className="text article-layout">{layout.map(render)}</div>
      ) : (
        <div className="text">{translated?.slice(1).join('\n\n') || stored.body}</div>
      )}
    </>
  )
}
