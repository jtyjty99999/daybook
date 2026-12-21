import { savedMessage } from './archive.jsx'
import React, { useState, useEffect } from 'react'
import { Search, Bookmark, Check, X, LoaderCircle, ExternalLink } from 'lucide-react'
import { wechatDefaults, wechatDirectory, wechatArticleURL } from './data.mjs'

function useRequest(act) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function request(op, row) {
    setBusy(true)
    setError('')
    try {
      return (await act({ op, row })).result
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, request }
}

export function WechatFields({ r, put, ctx }) {
  const [catalog, list] = useState(null),
    [filter, find] = useState(''),
    [issue, warn] = useState('')
  const [preview, show] = useState(null)
  const { busy, error, request } = useRequest(ctx.act)
  useEffect(() => {
    let current = true
    ctx
      .act({ op: 'wechat-directory' })
      .then(({ result }) => {
        if (current) list(result)
      })
      .catch(() => {
        if (current) warn('目录暂时不可用，可继续使用已选账号和推荐账号。')
      })
    return () => {
      current = false
    }
  }, [])
  const selected = (a) => r.accounts.some((b) => a.url === b.url)
  const matches = (catalog || wechatDefaults).filter(
    (a) => !selected(a) && a.name.toLowerCase().includes(filter.trim().toLowerCase())
  )
  const options = filter.trim()
    ? matches.slice(0, 10)
    : [
        ...wechatDefaults,
        ...(catalog || []).filter((a) =>
          ['新智元', 'PaperWeekly', '阿里技术', '小众软件', 'Datawhale'].includes(a.name)
        ),
      ].filter((a) => !selected(a))
  const signature = JSON.stringify([r.accounts, r.query, r.limit])
  const result = preview?.signature === signature ? preview : null
  const search = async () => {
    show(null)
    const data = await request('wechat-search', { accounts: r.accounts, query: r.query, limit: r.limit })
    if (data) show({ ...data, signature })
  }
  function enter(e) {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault()
      if (e.currentTarget.name === 'query') {
        if (!busy && r.accounts.length) search()
      } else if (options.length === 1 && r.accounts.length < 6) {
        put('accounts', [...r.accounts, options[0]])
        find('')
      }
    }
  }
  return (
    <div className="wx">
      <div className="field">
        <strong>公众号 · 已选 {r.accounts.length} / 6</strong>
        <div className="wx-tags">
          {r.accounts.map((a) => (
            <button
              type="button"
              className="chosen"
              key={a.url}
              onClick={() =>
                put(
                  'accounts',
                  r.accounts.filter((b) => b.url !== a.url)
                )
              }
              aria-label={'移除' + a.name}
            >
              {a.name}
              <X size={13} />
            </button>
          ))}
        </div>
        <input
          type="search"
          aria-label="搜索公众号"
          placeholder="搜索公众号名称，如 PaperWeekly"
          value={filter}
          onChange={(e) => find(e.target.value)}
          onKeyDown={enter}
        />
        <div className="wx-tags">
          {options.map((a) => (
            <button
              type="button"
              disabled={r.accounts.length >= 6}
              key={a.url}
              onClick={() => {
                put('accounts', [...r.accounts, a])
                find('')
              }}
            >
              + {a.name}
            </button>
          ))}
        </div>
        {filter.trim() && !matches.length && <span>没有其他匹配账号，可换个名称或导入单篇文章。</span>}
        <span>
          {issue || (
            <>
              来自{' '}
              <a href={wechatDirectory} target="_blank" rel="noreferrer">
                Wechat2RSS 公开目录 ↗
              </a>{' '}
              · {!catalog ? '正在加载…' : catalog.length + ' 个公众号'}
              ，收录和更新可能有延迟。
            </>
          )}
        </span>
      </div>
      <div className="field">
        <strong>文章关键词（可选）</strong>
        <div className="line">
          <input
            name="query"
            aria-label="文章关键词"
            placeholder="例如 harness，留空查看最近文章"
            maxLength={120}
            value={r.query}
            onChange={(e) => put('query', e.target.value)}
            onKeyDown={enter}
          />
          <button type="button" className="btn" disabled={busy || !r.accounts.length} onClick={search}>
            {busy ? <LoaderCircle size={15} /> : <Search size={15} />}搜索文章
          </button>
        </div>
        <span>搜索所选账号的近期标题与正文。空格分词，需全部命中。预览不调用 AI。</span>
        {error && <p role="alert">{error}</p>}
        {result && (
          <div className="wx-results" aria-live="polite">
            {result.warnings.map((w) => (
              <p role="alert" key={w}>
                {w}
              </p>
            ))}
            {!result.items.length && <p>近期没有匹配的文章，试试减少关键词或更换公众号。</p>}
            {result.items.map((item) => {
              const saved = ctx.db.archive.some((a) => a.url === item.url)
              const term = r.query.trim().toLowerCase().split(/\s+/)[0]
              const start = Math.max(0, item.body.toLowerCase().indexOf(term) - 60)
              return (
                <div className="row" key={item.url}>
                  <details>
                    <summary>
                      <small>
                        {item.account}{' '}
                        {item.published ? new Date(item.published).toLocaleDateString('zh-CN') : ''} ·{' '}
                        {item.body.length} 字
                      </small>
                      {item.title}
                    </summary>
                    <p>
                      {start > 0 ? '…' : ''}
                      {item.body.slice(start, start + 220)}
                      {item.body.length > start + 220 ? '…' : ''}
                    </p>
                    <a href={item.url} target="_blank" rel="noreferrer">
                      微信原文 ↗
                    </a>
                  </details>
                  <button
                    type="button"
                    className="btn icon"
                    disabled={saved || busy}
                    title={saved ? '已存档' : '存档到资料库'}
                    onClick={async () => {
                      const result = await request('wechat-save', { ...item, topic: r.topic })
                      if (result) ctx.toast(savedMessage(result))
                    }}
                  >
                    {saved ? <Check size={16} /> : <Bookmark size={16} />}
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

export function WechatImport({ ctx, topic }) {
  const [row, update] = useState({ url: '', title: '', account: '', body: '', topic })
  const [busy, wait] = useState(false),
    [error, fail] = useState('')
  const bridge = window.webkit?.messageHandlers?.wechat
  const bind = (key) => ({
    value: row[key],
    disabled: busy,
    onChange: (e) => {
      fail('')
      update({
        ...row,
        ...(['body', 'url'].includes(key) ? { html: undefined, layout: undefined } : {}),
        [key]: e.target.value,
      })
    },
  })
  async function run(action) {
    wait(true)
    fail('')
    try {
      const url = wechatArticleURL(row.url.trim())
      if (action === 'save') {
        const { result } = await ctx.act({ op: 'wechat-save', row: { ...row, url } })
        ctx.go('library')
        ctx.toast(
          result.images ? savedMessage(result) : result.existing ? '文章已在资料库中' : '微信文章已存档'
        )
      } else {
        const article =
          action === 'web'
            ? await bridge.postMessage({ url })
            : (await ctx.act({ op: 'wechat-fetch', row: { url } })).result
        update({
          ...row,
          html: undefined,
          layout: undefined,
          ...article,
          url: wechatArticleURL(article.url || url),
        })
      }
    } catch (e) {
      fail(e.message === 'Invalid URL' ? '请粘贴有效的微信文章链接' : e.message || String(e))
    } finally {
      wait(false)
    }
  }
  return (
    <form
      className="wx"
      onSubmit={(e) => {
        e.preventDefault()
        run('save')
      }}
    >
      <div className="field">
        <strong>微信文章链接</strong>
        <input
          aria-label="微信文章链接"
          type="url"
          placeholder="https://mp.weixin.qq.com/s/…"
          required
          {...bind('url')}
        />
        <div className="line wx-actions">
          <button className="btn" type="button" disabled={busy || !row.url} onClick={() => run('fetch')}>
            抓取正文
          </button>
          {bridge && (
            <button className="btn" type="button" disabled={busy || !row.url} onClick={() => run('web')}>
              <ExternalLink size={14} />
              打开网页提取
            </button>
          )}
        </div>
        <span>
          复制微信「搜一搜」中的文章链接。{bridge ? '遇到验证时，可在独立窗口中手动完成后提取。' : ''}
          也可直接粘贴标题和正文。
        </span>
        {busy && <p role="status">处理中…</p>}
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="field">
        <strong>文章标题</strong>
        <input aria-label="文章标题" required maxLength={300} {...bind('title')} />
      </div>
      <div className="grid">
        <div className="field">
          <strong>公众号名称（可选）</strong>
          <input aria-label="公众号名称" maxLength={100} {...bind('account')} />
        </div>
        <div className="field">
          <strong>所属专题</strong>
          <select aria-label="所属专题" {...bind('topic')}>
            <option value="">无专题</option>
            {ctx.db.topics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <strong>正文</strong>
        <textarea aria-label="正文" required rows={8} maxLength={200000} {...bind('body')} />
        <span>
          {row.html || row.layout
            ? '保留原始图文与代码。编辑正文或链接后将仅保存文本。'
            : '手动粘贴仅保存文本，不包含图片。'}
        </span>
      </div>
      <div className="line submit">
        <button type="button" className="btn" onClick={ctx.close}>
          取消
        </button>
        <button type="submit" className="btn primary" disabled={busy}>
          存档到资料库
        </button>
      </div>
    </form>
  )
}
