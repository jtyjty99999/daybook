import { prose } from './article.mjs'
import React, { useRef, useEffect, useState } from 'react'
import { Languages, LoaderCircle, Undo2, X } from 'lucide-react'
import { languages, translateParts } from './translation.mjs'
import { pageText } from './page-text.mjs'

// A browser keeps the live iframe intact under its translated snapshot.
// On macOS the isolated script writes directly into the live article instead.
export function useReaderTranslation({ mode, article, body, layout, native, act }) {
  const [target, setTarget] = useState('zh-CN')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [translated, setTranslated] = useState(null)
  const [snapshot, setSnapshot] = useState(false)
  const current = useRef(null)
  const copy = useRef(null)
  const cache = useRef(new Map())
  const pending = useRef(null)
  const bridge = window.webkit?.messageHandlers?.translation
  function resolveFrame() {
    const doc = copy.current?.contentDocument
    if (doc?.URL === 'about:blank') return
    pending.current?.(doc)
  }
  function loadFrame() {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => finish(null), 24000)
      function finish(doc) {
        clearTimeout(timeout)
        pending.current = null
        if (!doc?.body || doc.body.hasAttribute('data-daybook-error'))
          reject(Error('未能载入网页副本，请试试纯净阅读'))
        else resolve(doc)
      }
      pending.current = finish
      setSnapshot(true)
    })
  }
  function reset() {
    const job = current.current
    current.current = null
    pending.current?.(null)
    if (job?.native && bridge)
      bridge.postMessage({ command: 'restore', ticket: job.ticket, values: [] }).catch(() => {})
    setProgress('')
    setTranslated(null)
    setSnapshot(false)
    setError('')
  }
  useEffect(() => {
    const clear = () => {
      if (current.current?.native) reset()
    }
    window.addEventListener('daybook-article-navigation', clear)
    return () => {
      window.removeEventListener('daybook-article-navigation', clear)
      current.current = null
      pending.current?.(null)
    }
  }, [])
  async function start() {
    if (current.current) {
      reset()
      return
    }
    const job = { ticket: crypto.randomUUID(), native: !!native && mode === 'web' }
    current.current = job
    const active = () => current.current === job
    setError('')
    setProgress('准备中')
    try {
      let doc, parts
      if (mode === 'text') {
        parts = layout
          ? [article.title, ...prose(layout)]
          : [article.title, ...body.split(/\n+/).filter((s) => s.trim())]
      } else if (native) {
        if (!bridge) throw Error('请重新构建并启动桌面版后翻译网页')
        parts = await bridge.postMessage({ command: 'collect', ticket: job.ticket, values: [] })
      } else {
        doc = await loadFrame()
        if (!active()) return
        parts = pageText(doc, 'collect', job.ticket, [])
      }
      if (!active()) return
      if (!Array.isArray(parts) || !parts.length) throw Error('没有可翻译的正文，请等页面载入后重试')
      if (!cache.current.has(target)) cache.current.set(target, new Map())
      const values = await translateParts(
        parts,
        target,
        cache.current.get(target),
        async (texts, language) => {
          const response = await act({ op: 'translate', texts, language })
          return response?.result
        },
        (i, n) => setProgress('翻译 ' + i + '/' + n),
        active
      )
      if (!active()) return
      if (mode === 'web') {
        const ok = native
          ? await bridge.postMessage({ command: 'apply', ticket: job.ticket, values })
          : pageText(doc, 'apply', job.ticket, values)
        if (!active()) return
        if (!ok) throw Error('原网页已变化，请重新翻译')
      }
      setTranslated(values)
      setProgress('')
    } catch (e) {
      if (!active()) return
      reset()
      setError(e.message || String(e))
    }
  }
  const Icon = progress ? LoaderCircle : translated ? Undo2 : Languages
  const controls = (
    <div className="translate-controls">
      <button
        type="button"
        className={'btn ' + (translated ? 'selected' : '')}
        onClick={start}
        disabled={mode === 'text' && !body}
        title={progress ? '停止后续翻译' : translated ? '恢复原文' : '使用本机 Claude Code 翻译正文'}
      >
        <Icon size={16} />
        {progress || (translated ? '显示原文' : '翻译')}
        {progress && <X size={13} />}
      </button>
      <select
        aria-label="翻译目标语言"
        value={target}
        disabled={!!progress}
        onChange={(e) => {
          reset()
          setTarget(e.target.value)
        }}
      >
        {Object.entries(languages).map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
    </div>
  )
  const info =
    error ||
    (progress
      ? '正在使用 Claude Code 翻译正文。点击进度按钮可停止后续批次。'
      : translated && snapshot
      ? '正在查看网页静态译本，布局可能与原网站不同。'
      : '')
  const notice = info ? (
    <div className={'translation-note' + (error ? ' error' : '')} role="status">
      {info}
      {error && (
        <button title="关闭提示" onClick={reset}>
          <X size={15} />
        </button>
      )}
    </div>
  ) : null
  const frame = snapshot ? (
    <iframe
      ref={copy}
      className={translated ? '' : 'preparing'}
      title="原网页翻译副本"
      sandbox="allow-same-origin"
      src={'/snapshot/' + encodeURIComponent(article.id)}
      onLoad={resolveFrame}
    />
  ) : null
  return { controls, notice, frame, reset, translated }
}
