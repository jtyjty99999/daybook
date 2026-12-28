import { savedMessage } from './archive.jsx'
import React, { useState, useEffect, useRef } from 'react'
import { Search, Bookmark, Check, X, LoaderCircle, ExternalLink } from 'lucide-react'
import {
  accountKey,
  extraSearches,
  titleKey,
  titleFragment,
  wechatByName,
  wechatNameIssue,
  wechatDefaults,
  wechatDirectory,
  wechatArticleURL,
} from './data.mjs'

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

// Both preview and direct save must confirm a typed name before selecting it.
export function useWechatName(accounts, act) {
  const [filter, setFilter] = useState('')
  const [checking, wait] = useState(false)
  const [error, fail] = useState('')
  const input = useRef(null)
  const [match, matched] = useState(null)
  const [pending, change] = useState({})
  function configure(patch) {
    fail('')
    change((prev) => ({ ...prev, ...patch }))
  }
  const name = filter.trim()
  const invalid =
    name &&
    (wechatNameIssue(name) ||
      (accounts.some((a) => accountKey(a.name) === accountKey(name))
        ? '这个公众号已经选过了，请清空输入或换一个名称'
        : ''))
  const candidate = name && !invalid ? { ...wechatByName(name), ...pending } : null
  function find(text) {
    change({})
    setFilter(text)
    if (text) matched(null)
    fail('')
  }
  async function confirm() {
    if (checking || invalid) return null
    if (!candidate) return accounts
    wait(true)
    fail('')
    try {
      const { result } = await act({ op: 'wechat-verify', row: candidate })
      if (!result?.count || accountKey(result.name) !== accountKey(name))
        throw Error('暂时无法核验公众号名称，请重试')
      if (!input.current?.isConnected) return null
      matched(result)
      return [...accounts, candidate]
    } catch (e) {
      fail(e.message)
      input.current?.scrollIntoView({ block: 'center' })
      return null
    } finally {
      wait(false)
    }
  }
  const canSave = !checking && !invalid && !error && !!(accounts.length || candidate)
  return { input, filter, find, configure, candidate, invalid, checking, error, confirm, canSave, match }
}

export function WechatReview({ ctx, account, task }) {
  const [r, set] = useState({ accounts: [account], query: task.query, topic: task.topic, limit: 10 })
  const verification = useWechatName(r.accounts, ctx.act)
  return (
    <div className="wx-review">
      <p>仅预览该账号当前的候选文章，最多 10 篇。清空关键词可查看其他文章，不影响原任务和简报。</p>
      <WechatFields
        ctx={ctx}
        verification={verification}
        r={r}
        put={(key, value) => set((prev) => ({ ...prev, [key]: value }))}
        review
      />
    </div>
  )
}

function MoreSources({ account, update, locked, review, bridge, capture, report, remaining }) {
  const [suggestions, setSuggestions] = useState([])
  const words = extraSearches(account)
  async function pick() {
    capture(true)
    report('')
    try {
      const titles = await bridge.postMessage({ action: 'titles', account: account.name })
      if (!titles.length) return
      const seen = new Set()
      setSuggestions(
        titles.filter((t) => {
          const key = titleKey(t).slice(0, 18)
          if (!key || seen.has(key)) return false
          seen.add(key)
          return true
        })
      )
    } catch (e) {
      report(e.message || String(e))
    } finally {
      capture(false)
    }
  }
  return (
    <details className="wx-more">
      <summary>
        补搜与本机订阅 · {account.name}
        {words.length ? ' · ' + words.length + ' 个补搜词' : ''}
        {account.localFeed ? ' · WechRss' : ''}
      </summary>
      <p>
        补搜词会随公众号名发给搜狗微信。每行一个标题片段，每个任务最多 5 个。
        {review ? '仅用于本次预览。' : '保存后定时抓取也会使用。'}
      </p>
      <textarea
        aria-label={account.name + ' 补搜词'}
        rows={2}
        maxLength={500}
        placeholder={'例如 携手魔搭\n128 项优化'}
        value={account.supplement || ''}
        disabled={locked}
        onChange={(e) => update({ supplement: e.target.value })}
      />
      {bridge && (
        <>
          <div className="wx-tags">
            <button type="button" disabled={locked} onClick={pick}>
              从截图选标题
            </button>
            <span>仅本机识别，点击候选加入补搜词，可修改。</span>
          </div>
          {!!suggestions.length && (
            <div className="wx-tags">
              {suggestions.map((title) => {
                const phrase = titleFragment(title, account.name)
                const included = words.includes(phrase)
                return (
                  <button
                    type="button"
                    disabled={locked || !phrase || (!included && remaining <= 0)}
                    key={title}
                    className={included ? 'chosen' : ''}
                    onClick={() =>
                      update({
                        supplement: (included
                          ? words.filter((t) => t !== phrase)
                          : [...words, phrase]
                        ).join('\n'),
                      })
                    }
                  >
                    {included ? '✓ ' : '+ '}
                    {title}
                  </button>
                )
              })}
            </div>
          )}
        </>
      )}
      <p>
        已有{' '}
        <a href="https://github.com/johamwon/wechrss" target="_blank" rel="noreferrer">
          WechRss ↗
        </a>{' '}
        可粘贴默认端口的单号订阅地址。仍会在搜狗微信查询账号名。
      </p>
      <input
        aria-label={account.name + ' 本机订阅地址'}
        placeholder="http://127.0.0.1:8080/feeds/1.xml"
        disabled={locked}
        value={account.localFeed || ''}
        onChange={(e) => update({ localFeed: e.target.value.trim() })}
      />
    </details>
  )
}

export function WechatFields({ r, put, ctx, verification, review = false }) {
  const { input, filter, find, candidate, invalid, checking } = verification
  const [catalog, list] = useState(null),
    [issue, warn] = useState('')
  const bridge = window.webkit?.messageHandlers?.wechat
  const [capturing, capture] = useState(false)
  const [captureError, report] = useState('')
  const [preview, show] = useState(null)
  const { busy, error, request } = useRequest(ctx.act)
  useEffect(() => {
    if (review) {
      search()
      return
    }
    let current = true
    ctx
      .act({ op: 'wechat-directory' })
      .then(({ result }) => {
        if (current) list(result)
      })
      .catch(() => {
        if (current) warn('RSS 目录暂不可用，仍可按名称抓取。')
      })
    return () => {
      current = false
    }
  }, [])
  const selected = (a) => r.accounts.some((b) => accountKey(a.name) === accountKey(b.name))
  const options = (filter.trim() ? catalog || wechatDefaults : wechatDefaults)
    .filter((a) => !selected(a) && accountKey(a.name).includes(accountKey(filter)))
    .slice(0, 6)
  const named = candidate ? [candidate] : r.accounts.filter((a) => a.mode === 'name')
  const signature = (accounts) => JSON.stringify([accounts, r.query, r.limit])
  const result = !filter.trim() && preview?.signature === signature(r.accounts) ? preview : null
  const locked = busy || capturing || checking
  const disabled = locked || !!invalid || (!r.accounts.length && !candidate)
  async function search() {
    if (disabled) return
    report('')
    show(null)
    const accounts = await verification.confirm()
    if (!accounts) return
    put('accounts', accounts)
    find('')
    const data = await request('wechat-search', { accounts, query: r.query, limit: r.limit })
    if (data) show({ ...data, signature: signature(accounts) })
  }
  function enter(e) {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault()
      search()
    }
  }
  async function extract(item) {
    report('')
    capture(true)
    try {
      const data = await bridge.postMessage({ url: item.openUrl || item.url })
      if (item.mode === 'name') {
        await ctx.act({ op: 'wechat-results', row: { account: item, html: data.html } })
        await search()
      } else {
        if (accountKey(data.account) !== accountKey(item.account))
          throw Error('当前页面的公众号与搜索结果不一致')
        const { result: info } = await ctx.act({
          op: 'wechat-save',
          row: {
            ...data,
            url: item.url,
            title: item.title,
            account: item.account,
            published: item.published,
            topic: r.topic,
          },
        })
        ctx.toast(savedMessage(info))
        if (review) await search()
      }
    } catch (e) {
      report(e.message || String(e))
    } finally {
      capture(false)
    }
  }
  return (
    <div className="wx">
      <div className="field">
        {!review && (
          <>
            <strong>公众号 · 已选 {r.accounts.length} / 6</strong>
            <div className="wx-tags">
              {r.accounts.map((a) => (
                <button
                  type="button"
                  className="chosen"
                  disabled={locked}
                  key={a.url}
                  onClick={() =>
                    put(
                      'accounts',
                      r.accounts.filter((b) => b.url !== a.url)
                    )
                  }
                  aria-label={'移除' + a.name}
                >
                  {a.name} · {a.mode === 'name' ? '名称' : 'RSS'}
                  <X size={13} />
                </button>
              ))}
            </div>
            <div className="line">
              <input
                type="search"
                ref={input}
                aria-label="搜索公众号"
                aria-invalid={!!(invalid || verification.error)}
                aria-describedby="wx-name-hint"
                placeholder="公众号全名，如甲子光年"
                maxLength={100}
                value={filter}
                disabled={locked || r.accounts.length >= 6}
                onChange={(e) => {
                  find(e.target.value)
                  report('')
                }}
                onKeyDown={enter}
              />
              <button
                type="button"
                className="btn primary"
                disabled={disabled || !filter.trim()}
                onClick={search}
              >
                {checking ? '核验中…' : '按名称抓取'}
              </button>
            </div>
            <span role="status" id="wx-name-hint">
              {verification.match &&
              r.accounts.some(
                (a) => a.mode === 'name' && accountKey(a.name) === accountKey(verification.match.name)
              )
                ? '已核对「' +
                  verification.match.name +
                  '」，核验来源中找到 ' +
                  verification.match.count +
                  ' 篇文章。'
                : '回车抓取。拾页会核对搜狗微信的发布者或本机订阅的频道名。'}
            </span>
            {(invalid || verification.error) && <p role="alert">{invalid || verification.error}</p>}
            {!!options.length && (
              <div className="wx-tags">
                {options.map((a) => (
                  <button
                    type="button"
                    disabled={locked || r.accounts.length >= 6}
                    key={a.url}
                    onClick={() => {
                      put('accounts', [...r.accounts, a])
                      find('')
                    }}
                  >
                    + {a.name} · RSS
                  </button>
                ))}
              </div>
            )}
            <span>
              {issue || (
                <>
                  也可选用{' '}
                  <a href={wechatDirectory} target="_blank" rel="noreferrer">
                    RSS 目录 ↗
                  </a>{' '}
                  中的账号获取近期全文。
                </>
              )}
            </span>
          </>
        )}
        {bridge && (
          <div className="wx-tags">
            {named.map((a) => (
              <button key={a.url} type="button" disabled={disabled} onClick={() => extract(a)}>
                <ExternalLink size={13} />
                打开搜索页提取 · {a.name}
              </button>
            ))}
          </div>
        )}
        {named.map((a) => (
          <MoreSources
            key={a.url}
            account={a}
            review={review}
            locked={locked}
            bridge={bridge}
            capture={capture}
            report={report}
            remaining={
              5 -
              r.accounts.flatMap(extraSearches).length -
              (candidate ? extraSearches(candidate).length : 0)
            }
            update={(patch) =>
              candidate
                ? verification.configure(patch)
                : put(
                    'accounts',
                    r.accounts.map((b) => (b.url === a.url ? { ...b, ...patch } : b))
                  )
            }
          />
        ))}
        {captureError && <p role="alert">{captureError}</p>}
      </div>
      <div className="field">
        <strong>文章关键词（可选）</strong>
        <div className="line">
          <input
            disabled={locked}
            name="query"
            aria-label="文章关键词"
            placeholder="例如 harness，留空查看最近文章"
            maxLength={120}
            value={r.query}
            onChange={(e) => put('query', e.target.value)}
            onKeyDown={enter}
          />
          <button type="button" className="btn" disabled={disabled} onClick={search}>
            {busy ? <LoaderCircle size={15} /> : <Search size={15} />}搜索文章
          </button>
        </div>
        <span>本机匹配标题、正文或摘录。多个词用空格分隔，需全部命中。</span>
        {busy && review && <span role="status">正在读取公众号文章…</span>}
        {error && <p role="alert">{error}</p>}
        {result && (
          <div className="wx-results" aria-live="polite">
            {result.coverage?.map((c) => (
              <p key={c.account}>
                {c.account} · 去重后共 {c.count} 条候选
                {!!c.missing.length &&
                  '。未找到含「' + c.missing.join('」「') + '」的标题，可缩短补搜词或导入单篇。'}
              </p>
            ))}
            {result.headlines?.map((h) => (
              <p key={h.url}>
                仅标题 ·{' '}
                <a href={h.openUrl} target="_blank" rel="noreferrer">
                  {h.title} ↗
                </a>
                （未计入简报）
                {bridge && (
                  <button
                    type="button"
                    className="btn wx-capture"
                    disabled={locked}
                    onClick={() => extract(h)}
                  >
                    打开网页提取并存档全文
                  </button>
                )}
              </p>
            ))}
            {result.warnings.map((w) => (
              <p role="alert" key={w}>
                {w}
              </p>
            ))}
            {!result.items.length && !result.headlines?.length && (
              <p>近期没有匹配的文章，试试减少关键词或更换公众号。</p>
            )}
            {result.items.map((item) => {
              const saved = ctx.db.archive.find((a) => a.url === item.url)
              const upgrade = saved?.partial && !item.partial
              const archived = !!saved && !upgrade
              const term = r.query.trim().toLowerCase().split(/\s+/)[0]
              const start = Math.max(0, item.body.toLowerCase().indexOf(term) - 60)
              return (
                <div className="row" key={item.url}>
                  <details open={review && result.items.length === 1 ? true : undefined}>
                    <summary>
                      <small>
                        {item.account}{' '}
                        {item.published ? new Date(item.published).toLocaleDateString('zh-CN') : ''} ·{' '}
                        {item.partial ? '仅搜索摘录 · ' : ''}
                        {item.body.length} 字
                      </small>
                      {item.title}
                    </summary>
                    <p>
                      {start > 0 ? '…' : ''}
                      {item.body.slice(start, start + 220)}
                      {item.body.length > start + 220 ? '…' : ''}
                    </p>
                    <a href={item.openUrl || item.url} target="_blank" rel="noreferrer">
                      微信原文 ↗
                    </a>
                    {bridge && item.partial && (!saved || saved.partial) && (
                      <button
                        type="button"
                        className="btn wx-capture"
                        disabled={locked}
                        onClick={() => extract(item)}
                      >
                        打开网页提取并存档全文
                      </button>
                    )}
                  </details>
                  <button
                    type="button"
                    className="btn icon"
                    disabled={archived || locked}
                    title={
                      upgrade
                        ? '补全已存档的摘录'
                        : saved
                        ? '已存档'
                        : item.partial
                        ? '仅存档搜索摘录'
                        : '存档到资料库'
                    }
                    onClick={async () => {
                      const result = await request('wechat-save', { ...item, topic: r.topic })
                      if (result) ctx.toast(savedMessage(result))
                    }}
                  >
                    {archived ? <Check size={16} /> : <Bookmark size={16} />}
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
