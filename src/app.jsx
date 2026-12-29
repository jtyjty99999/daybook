import { distinctArticles } from './identity.mjs'
import {
  SpaceTabs,
  usePersonalTree,
  PersonalSpace,
  SpaceForm,
  ArticleActions,
  spaceTitles,
} from './personal.jsx'
import { folderPath } from './personal.mjs'
import { ArchivedArticle, savedMessage } from './archive.jsx'
import { WechatFields, WechatImport, WechatReview, useWechatName } from './wechat.jsx'
import { useReaderTranslation } from './reader-translation.jsx'
import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Newspaper,
  MessagesSquare,
  ListChecks,
  Rss,
  Library,
  Settings,
  Hash,
  Plus,
  PenLine,
  PanelLeft,
  Search,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  CalendarDays,
  Clock3,
  Files,
  Play,
  Sparkles,
  Bookmark,
  BookmarkCheck,
  ArrowUpRight,
  ArrowLeft,
  ArrowRight,
  Globe,
  History,
  X,
  Check,
  SlidersHorizontal,
  AlignJustify,
  Rows3,
  Folder,
  FolderOpen,
  FolderPlus,
  FileText,
  Download,
  Upload,
  LoaderCircle,
  Trash2,
  Pencil,
  Copy,
  ExternalLink,
  BookOpen,
  Feather,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  SquarePen,
  Eye,
  Inbox,
} from 'lucide-react'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import {
  dayKey,
  matches,
  colors,
  harnessTask,
  taskCopy,
  topicURL,
  popularity,
  rankPosts,
  wechatResultURL,
  wechatSummary,
} from './data.mjs'

const nav = {
  home: [Newspaper, '每日简报'],
  lists: [ListChecks, '阅读清单'],
  tasks: [Rss, '抓取任务'],
  write: [PenLine, '写作空间'],
  library: [Library, '资料库'],
  settings: [Settings, '设置'],
  runs: [History, '运行记录'],
  topics: [Hash, '专题'],
  reader: [BookOpen, '阅读模式'],
}
const names = { lists: '阅读清单', tasks: '抓取任务', topics: '专题', drafts: '稿件' }
const kinds = {
  auto: '自动识别',
  feed: 'RSS / Atom',
  github: 'GitHub',
  page: '单篇网页',
  links: '列表链接 · CSS',
  twitter: 'X / Twitter',
  'x-topic': 'X 话题热门',
  wechat: '微信公众号',
}
const statuses = {
  done: '已完成',
  failed: '失败',
  running: '正在运行',
  partial: '部分完成',
  interrupted: '已中断',
}
const cx = (...x) => x.filter(Boolean).join(' ')
const dateFmt = (s) => {
  const d = new Date(s + 'T12:00:00')
  return (
    d.getFullYear() +
    '年' +
    (d.getMonth() + 1) +
    '月' +
    d.getDate() +
    '日  周' +
    '日一二三四五六'[d.getDay()]
  )
}
const renderMd = (s) => ({
  __html: DOMPurify.sanitize(marked.parse(s || ''), {
    FORBID_TAGS: ['img', 'style', 'input', 'form', 'video', 'audio', 'iframe'],
    FORBID_ATTR: ['style', 'id', 'class', 'name'],
  }),
})
const iconProps = { size: 17, strokeWidth: 1.8 }
const source = (a) => new URL(a.url).hostname.replace(/^www\./, '')
const saved = (db, a) =>
  a.sourceId ? db.copies.find((b) => b.id === a.id) || a : db.archive.find((b) => b.url === a.url)
const topicOf = (db, a) =>
  db.topics.find((t) => t.id === a.topic) || { name: a.topicName || '未分类', color: '#7e8984' }
const download = (name, body, type = 'text/markdown') => {
  const url = URL.createObjectURL(new Blob([body], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name.replace(/[\\/:*?"<>|]/g, '-')
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
function Mark({ a }) {
  const host = source(a)
  if (host === 'mp.weixin.qq.com' || a.account)
    return (
      <b className="mark wx-mark">
        <MessagesSquare size={14} />
      </b>
    )
  if (host.includes('anthropic')) return <b className="mark anthropic">AⅠ</b>
  if (host.includes('openai'))
    return (
      <b className="mark openai">
        <svg viewBox="0 0 32 32">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <path
              key={i}
              transform={'rotate(' + i * 60 + ' 16 16)'}
              d="M16 21L11.7 18.5V9.5A6.8 6.8 0 0 1 24.8 7"
              stroke="currentColor"
              fill="none"
              strokeWidth="2.1"
            />
          ))}
        </svg>
      </b>
    )
  if (host.includes('huggingface')) return <b className="mark">🤗</b>
  if (host.includes('github'))
    return (
      <b className="mark">
        <svg viewBox="0 0 24 24">
          <path
            fill="#20252a"
            d="M12 .6a12 12 0 0 0-3.8 23.3c.6.1.8-.3.8-.6V21c-3.3.7-4-1.4-4-1.4-.5-1.4-1.3-1.8-1.3-1.8-1.1-.7 0-.7 0-.7 1.2.1 1.8 1.3 1.8 1.3 1 1.8 2.8 1.3 3.5 1 .2-.8.5-1.3.8-1.6-2.6-.3-5.4-1.4-5.4-6a4.6 4.6 0 0 1 1.2-3.2c-.1-.3-.5-1.6.1-3.2 0 0 1-.4 3.4 1.2a12 12 0 0 1 6 0c2.3-1.6 3.3-1.2 3.3-1.2.7 1.6.3 2.9.2 3.2a4.6 4.6 0 0 1 1.2 3.2c0 4.6-2.8 5.7-5.5 6 .5.4.9 1.1.9 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .6"
          />
        </svg>
      </b>
    )
  return <b className="mark generic">{host[0].toUpperCase()}</b>
}
function Btn({ i: I, children, kind = '', className = '', ...p }) {
  return (
    <button className={cx('btn', kind, className, !children && 'icon')} type="button" {...p}>
      {I && <I {...iconProps} />}
      {children}
    </button>
  )
}
function Blank({ title, children, i: I = Inbox }) {
  return (
    <div className="blank">
      <I size={31} strokeWidth={1.4} />
      <h3>{title}</h3>
      {children}
    </div>
  )
}
function Modal({ title, close, children }) {
  return (
    <div
      className="veil"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="modal" role="dialog" aria-label={title}>
        <div className="row">
          <h2>{title}</h2>
          <Btn i={X} kind="ghost" title="关闭" onClick={close} />
        </div>
        {children}
      </div>
    </div>
  )
}
function Header({ title, sub, children }) {
  return (
    <div className="row heading">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      <div className="line">{children}</div>
    </div>
  )
}
function Tag({ t }) {
  return (
    <span className="line tag" style={{ color: t.color }}>
      <Hash size={15} />
      {t.name}
    </span>
  )
}
function Switch({ on, toggle, title }) {
  return (
    <button
      type="button"
      title={title}
      role="switch"
      aria-label={title}
      aria-checked={on}
      className={cx('switch', on && 'on')}
      onClick={toggle}
    >
      <i />
    </button>
  )
}
function Source({ a }) {
  return (
    <span className="line source">
      <Mark a={a} />
      {a.account || a.task || source(a)}
      {a.partial && a.account && ' · 仅摘录'}
      {!!a.published && ' · ' + new Date(a.published).toLocaleDateString('zh-CN')}
    </span>
  )
}
function Digest({ ctx, topic }) {
  const { db, go, open, modal, run, archive, working, showDigest, selection, setSelection } = ctx
  const { date, id } = selection
  const [tab, filter] = useState('全部文章'),
    [compact, layout] = useState(false),
    [hidden, fold] = useState([]),
    [group, limit] = useState('')
  const day = db.digests.filter((d) => d.date === date)
  const digest = day.find((d) => d.id === id) || day[0]
  const list = db.lists.find((l) => l.id === digest?.listId) || db.lists[0]
  const log = db.runs.find((r) => r.id === digest?.runId)
  const articles = topic
    ? distinctArticles(db.digests.flatMap((d) => d.articles.filter((a) => a.topic === topic.id)))
    : digest?.articles || []
  const groups = [...new Set(articles.map((a) => a.topic))]
  const tabs = {
    全部文章: articles,
    未读: articles.filter((a) => !a.read),
    已存档: articles.filter((a) => saved(db, a)),
  }
  const shown = tabs[tab].filter((a) => !group || group === a.topic)
  const change = (date) => {
    setSelection({ date })
    filter('全部文章')
    limit('')
    fold([])
  }
  const shift = (n) => {
    const d = new Date(date + 'T12:00:00')
    d.setDate(d.getDate() + n)
    change(dayKey(d))
  }
  const running = db.runs.some((r) => r.target === list?.id && r.status === 'running')
  const datePicker = (
    <label className="date line">
      <CalendarDays size={15} />
      {dateFmt(date)}
      <input
        aria-label="选择日期"
        type="date"
        value={date}
        max={dayKey()}
        onChange={(e) => e.target.value && change(e.target.value)}
      />
    </label>
  )
  const count = Object.keys(tabs)
  return (
    <>
      {topic ? (
        <Header
          title={topic.name}
          sub={
            db.tasks.filter((t) => t.topic === topic.id).length +
            ' 个任务 · ' +
            articles.length +
            ' 篇文章'
          }
        >
          <Btn i={Pencil} onClick={() => modal({ table: 'topics', row: topic })}>
            编辑专题
          </Btn>
          <Btn
            kind="primary"
            i={Plus}
            onClick={() => modal({ table: 'tasks', defaults: { topic: topic.id } })}
          >
            新建任务
          </Btn>
        </Header>
      ) : (
        <>
          <div className="row digestHead">
            <div>
              <button className="digestTitle" onClick={() => modal('history')}>
                {digest?.name || '每日简报'}
                <ChevronDown size={21} />
              </button>
              <div className="meta line">
                {datePicker}
                {digest && (
                  <>
                    <i />
                    <span className="line">
                      <Clock3 size={14} />
                      {digest.time} 生成
                    </span>
                    <i />
                    <span className="line">
                      <Files size={14} />
                      {articles.length} 篇文章
                    </span>
                    {digest.demo && <small title="示例内容，运行清单后查看真实结果">示例</small>}
                  </>
                )}
              </div>
            </div>
            <div className="line actions">
              <div className="seg">
                <Btn title="前一天" i={ChevronLeft} onClick={() => shift(-1)} />
                <Btn onClick={() => change(dayKey())}>今天</Btn>
                <Btn
                  title="后一天"
                  disabled={date >= dayKey()}
                  i={ChevronRight}
                  onClick={() => shift(1)}
                />
              </div>
              <Btn
                kind="primary"
                i={running ? LoaderCircle : Play}
                disabled={running}
                onClick={() => modal('run')}
              >
                {running ? '运行中' : '运行清单'}
              </Btn>
            </div>
          </div>
          {digest && (
            <section className="hero">
              <div className="line">
                <Sparkles size={19} fill="#408162" strokeWidth={1.4} />
                <h2>今日要点</h2>
              </div>
              <p>{digest.lead}</p>
            </section>
          )}
          {log && log.status !== 'done' && (
            <button className="notice" onClick={() => go('runs')}>
              <AlertCircle size={16} />
              部分内容未能生成，查看运行记录 <ChevronRight size={14} />
            </button>
          )}
        </>
      )}
      {!digest && !topic ? (
        <Blank title="这一天还没有简报">
          <Btn i={History} onClick={() => modal('history')}>
            浏览历史简报
          </Btn>
        </Blank>
      ) : (
        <>
          <div className="row toolbar">
            <div className="line tabs">
              {count.map((k) => (
                <button key={k} className={cx(k === tab && 'active')} onClick={() => filter(k)}>
                  {k}
                  <span>{tabs[k].length}</span>
                </button>
              ))}
            </div>
            <div className="line tools">
              {!topic && (
                <>
                  <label className="line">
                    <SlidersHorizontal size={15} />
                    {db.topics.find((t) => t.id === group)?.name || '全部专题'}
                    <ChevronDown size={14} />
                    <select value={group} aria-label="筛选专题" onChange={(e) => limit(e.target.value)}>
                      <option value="">全部专题</option>
                      {groups.map((k) => (
                        <option value={k} key={k}>
                          {
                            topicOf(
                              db,
                              articles.find((a) => a.topic === k)
                            ).name
                          }
                        </option>
                      ))}
                    </select>
                  </label>
                  <em />
                </>
              )}
              <Btn
                kind="ghost"
                i={compact ? Rows3 : AlignJustify}
                title={compact ? '摘要视图' : '紧凑视图'}
                onClick={() => layout(!compact)}
              />
            </div>
          </div>
          {!shown.length && <Blank title={tab === '未读' ? '已经全部读完了' : '暂无文章'} />}
          {groups.map((k) => {
            const rows = shown.filter((a) => a.topic === k)
            if (!rows.length) return null
            const t = topicOf(db, rows[0]),
              collapsed = hidden.includes(k)
            const sorted = [...new Set(rows.map((a) => a.taskId))].flatMap((id) =>
              rows.filter((a) => a.taskId === id)
            )
            return (
              <section key={k} className="group">
                <button
                  className="line groupTitle"
                  onClick={() => fold(collapsed ? hidden.filter((x) => x !== k) : [...hidden, k])}
                >
                  <span style={{ background: t.color + '16', color: t.color }}>
                    <Hash size={18} strokeWidth={2.3} />
                  </span>
                  {t.name}
                  <small>{rows.length}</small>
                  {collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                </button>
                {!collapsed &&
                  sorted.map((a, i) => {
                    const stored = saved(db, a),
                      pending = working.includes(a.id)
                    return (
                      <article
                        className={cx('story', a.read && 'read', compact && 'compact')}
                        key={a.id}
                      >
                        <button className="storyLink" onClick={() => open(a)}>
                          <span className="num">{String(i + 1).padStart(2, '0')}</span>
                          <div className="copy">
                            <h3>
                              {a.title}
                              <ArrowUpRight size={16} />
                            </h3>
                            {!compact && <p>{a.summary}</p>}
                            <div className="line from">
                              <Source a={a} />
                              {a.interactions != null && (
                                <>
                                  <i />
                                  {a.interactions} 次互动
                                </>
                              )}
                              {topic && (
                                <>
                                  <i />
                                  {db.digests.find((d) => d.articles.includes(a)).date}
                                </>
                              )}
                              {a.read && (
                                <>
                                  <i />
                                  已读
                                </>
                              )}
                            </div>
                          </div>
                        </button>
                        <Btn
                          title={stored ? '查看存档' : '存档'}
                          aria-label={stored ? '查看存档' : '存档'}
                          i={pending ? LoaderCircle : stored ? BookmarkCheck : Bookmark}
                          kind={cx('ghost save', stored && 'stored')}
                          disabled={pending}
                          onClick={() => (stored ? open(stored, true) : archive(a))}
                        />
                      </article>
                    )
                  })}
              </section>
            )
          })}
        </>
      )}
    </>
  )
}
function Manager({ table, ctx }) {
  const { db, modal, act, go, run } = ctx
  const task = table === 'tasks',
    title = names[table]
  const [filter, setFilter] = useState('')
  const records = db[table].filter((r) => !filter || r.topic === filter)
  return (
    <>
      <Header
        title={title}
        sub={
          task
            ? '管理文章来源、解析方式和总结提示词。独立定时可按需开启。'
            : '选择专题和任务，按本机时间每日生成简报。'
        }
      >
        {task && (
          <>
            <Btn
              i={MessagesSquare}
              onClick={() =>
                modal({
                  table,
                  defaults: {
                    kind: 'wechat',
                    accounts: [],
                    query: '',
                    name: '微信早读',
                    topic: filter,
                  },
                })
              }
            >
              微信公众号
            </Btn>
            <Btn i={Hash} onClick={() => modal({ table, defaults: { ...harnessTask } })}>
              harness 示例
            </Btn>
          </>
        )}
        <Btn kind="primary" i={Plus} onClick={() => modal({ table })}>
          新建{task ? '任务' : '清单'}
        </Btn>
      </Header>
      {task && (
        <div className="line chips">
          <button className={!filter ? 'active' : ''} onClick={() => setFilter('')}>
            全部 {db.tasks.length}
          </button>
          {db.topics.map((t) => (
            <button
              key={t.id}
              className={filter === t.id ? 'active' : ''}
              onClick={() => setFilter(t.id)}
            >
              {t.name}
            </button>
          ))}
        </div>
      )}
      {!records.length && <Blank title={'还没有' + title} />}
      {records.map((r) => {
        const tasks = task ? [] : db.tasks.filter((t) => matches(r, t))
        const last = db.runs.find((l) => l.target === r.id)
        const running = last?.status === 'running'
        return (
          <section className="card" key={r.id}>
            <div className="row">
              <div className="line">
                <h2>{r.name}</h2>
                {task && r.topic && <Tag t={topicOf(db, r)} />}
              </div>
              <div className="line">
                <Btn kind="ghost" title="编辑" i={Pencil} onClick={() => modal({ table, row: r })} />
                {task && (
                  <Btn
                    kind="ghost"
                    title="复制抓取任务"
                    aria-label={'复制抓取任务 ' + r.name}
                    i={Copy}
                    onClick={() => modal({ table, copyFrom: r.id, defaults: taskCopy(r, db.tasks) })}
                  />
                )}
                <Btn
                  kind="ghost"
                  i={Trash2}
                  title="删除"
                  onClick={() => modal({ remove: true, table, row: r })}
                />
              </div>
            </div>
            {task ? (
              <p className="ellipsis">
                {kinds[r.kind] || r.kind}　·　
                {r.kind === 'wechat' ? (
                  r.accounts.map((a) => a.name).join('、') +
                  (r.query ? ' · ' + r.query : '') +
                  ' · 最多 ' +
                  r.limit +
                  ' 篇'
                ) : r.kind === 'x-topic' ? (
                  <>
                    {r.query} · 近 {r.hours} 小时 · 前 {r.limit} 条 ·{' '}
                    {db.xReady ? '已配置 API' : '请在设置配置 X API'}　
                    <a href={topicURL(r.query)} target="_blank" rel="noreferrer">
                      在 X 查看 ↗
                    </a>
                  </>
                ) : (
                  r.url
                )}
              </p>
            ) : (
              <div className="line chips">
                {tasks.map((t) => (
                  <span key={t.id}>{t.name}</span>
                ))}
                {!tasks.length && '该专题还没有任务'}
              </div>
            )}
            <div className="row foot">
              <div className="line">
                <Switch
                  title={'定时运行 ' + r.name}
                  on={r.enabled}
                  toggle={() => act({ op: 'edit', table, row: { ...r, enabled: !r.enabled } })}
                />
                <Clock3 size={15} />
                {task ? '独立定时' : '每天'} {r.time}
                {!r.enabled && ' · 未开启'}
              </div>
              <div className="line">
                {last && (
                  <button className="muted" onClick={() => go('runs')}>
                    {last.date} · {statuses[last.status]}
                  </button>
                )}
                <Btn
                  i={running ? LoaderCircle : Play}
                  disabled={running || (!task && !tasks.length)}
                  onClick={() => run(table, r.id)}
                >
                  {running ? '运行中' : '立即运行'}
                </Btn>
              </div>
            </div>
          </section>
        )
      })}
    </>
  )
}
function Field({ title, children, hint }) {
  return (
    <div className="field">
      <strong>{title}</strong>
      {React.isValidElement(children) && ['input', 'select', 'textarea'].includes(children.type)
        ? React.cloneElement(children, { 'aria-label': title })
        : children}
      {hint && <span>{hint}</span>}
    </div>
  )
}
function TopicFields({ r, put, ready }) {
  const samples = [
    { id: '1', text: '示例 A', public_metrics: { like_count: 20, reply_count: 1 } },
    { id: '2', text: '示例 B', public_metrics: { like_count: 16, retweet_count: 9 } },
    { id: '3', text: '示例 C', public_metrics: { like_count: 4, quote_count: 3 } },
  ]
  return (
    <>
      <Field title="话题或关键词" hint="输入 #harness 搜索标签，输入 harness 搜索关键词。">
        <input
          placeholder="#harness"
          maxLength={400}
          required
          value={r.query || ''}
          onChange={(e) => put('query', e.target.value)}
        />
      </Field>
      <Field title="时间范围">
        <select value={r.hours || 24} onChange={(e) => put('hours', Number(e.target.value))}>
          <option value={24}>近 24 小时</option>
          <option value={72}>近 3 天</option>
          <option value={168}>近 7 天</option>
        </select>
      </Field>
      <div className="topicInfo">
        在 X 返回的最多 20 条相关帖子中，按点赞、转发、回复、引用的总数取前 {r.limit || 1}{' '}
        条。排除普通转推。
        <div>
          {ready ? '已配置 X API，运行可能消耗额度。' : '自动抓取需要在「设置」配置 X API。'}{' '}
          {r.query?.trim() && (
            <a href={topicURL(r.query)} target="_blank" rel="noreferrer">
              在 X 查看 ↗
            </a>
          )}
        </div>
        <details>
          <summary>试算排序 · 离线模拟</summary>
          A 获 20 赞和 1 条回复，B 获 16 赞和 9 次转发，C 获 4 赞和 3 次引用。
          <br />
          {rankPosts(samples, r.limit || 1)
            .map((p) => p.text + '（' + popularity(p) + '）')
            .join(' → ')}
        </details>
      </div>
    </>
  )
}
function Form({ config, ctx }) {
  const { table, row, defaults, remove, copyFrom } = config
  const { db, close, act, go } = ctx
  const [single, importOne] = useState(false)
  const [members, assign] = useState(db.tasks.filter((t) => row && t.topic === row.id).map((t) => t.id))
  const [r, set] = useState(
    row || {
      name: '',
      ...{
        tasks: { kind: 'auto', prompt: '', selector: '', url: '', topic: '', limit: 3 },
        lists: { taskIds: [], topics: [] },
        topics: { color: colors[db.topics.length % colors.length] },
      }[table],
      ...(table !== 'topics' ? { time: '08:00', enabled: table === 'lists' } : {}),
      ...defaults,
    }
  )
  const verification = useWechatName(r.accounts || [], act)
  const put = (key, value) => set((v) => ({ ...v, [key]: value }))
  const bind = (k) => ({ value: r[k], onChange: (e) => put(k, e.target.value) })
  const toggle = (k, id) => put(k, r[k].includes(id) ? r[k].filter((x) => x !== id) : [...r[k], id])
  const title = (remove ? '删除' : row ? '编辑' : copyFrom ? '复制' : '新建') + names[table]
  const newWechat = r.kind === 'wechat' && !row && !copyFrom
  const scheduledLists = copyFrom ? db.lists.filter((l) => l.enabled && l.topics.includes(r.topic)) : []
  const [saving, setSaving] = useState(false)
  async function submit(e) {
    e.preventDefault()
    if (saving) return
    let accounts = r.accounts
    if (r.kind === 'wechat' && !remove) {
      accounts = await verification.confirm()
      if (!accounts) return
    }
    setSaving(true)
    const response = await act({
      op: remove ? 'delete' : 'edit',
      table,
      copyFrom,
      row:
        r.kind === 'wechat'
          ? { ...r, name: r.name.trim(), query: r.query.trim(), accounts, url: accounts[0]?.url || '' }
          : r.kind === 'x-topic'
          ? { ...r, name: r.name.trim(), query: r.query.trim(), url: topicURL(r.query) }
          : { ...r, name: r.name.trim() },
      members: table === 'topics' ? members : undefined,
    })
    setSaving(false)
    if (response) {
      close()
      if (copyFrom) ctx.toast('已创建任务「' + r.name.trim() + '」')
      if (remove && table === 'topics') go('home')
      if (remove && table === 'drafts') go('write')
    }
  }
  return (
    <Modal title={newWechat ? '微信公众号' : title} close={close}>
      {newWechat && (
        <div className="seg wx-tabs">
          <Btn className={!single ? 'selected' : ''} onClick={() => importOne(false)}>
            搜索与订阅
          </Btn>
          <Btn
            className={single ? 'selected' : ''}
            disabled={verification.checking}
            onClick={() => importOne(true)}
          >
            导入单篇
          </Btn>
        </div>
      )}
      {single && <WechatImport ctx={ctx} topic={r.topic} />}
      <form hidden={single} onSubmit={submit}>
        {remove ? (
          <p>
            确定删除「{r.name}」？{table === 'topics' ? '任务会移至未分类。' : ''}
            历史简报和文章存档将保留。
          </p>
        ) : (
          <>
            <Field title="名称" hint={copyFrom ? '保存后将创建独立任务，原任务保持不变。' : undefined}>
              <input
                autoFocus
                onFocus={copyFrom ? (e) => e.target.select() : undefined}
                required
                maxLength={90}
                placeholder={table === 'tasks' ? '例如 GitHub Trending' : '输入' + names[table] + '名称'}
                {...bind('name')}
              />
            </Field>
            {table === 'topics' && (
              <Field title="专题颜色">
                <div className="line">
                  {colors.map((c) => (
                    <button
                      className="swatch"
                      key={c}
                      type="button"
                      style={{ background: c }}
                      onClick={() => put('color', c)}
                    >
                      {c === r.color && <Check size={17} />}
                    </button>
                  ))}
                </div>
              </Field>
            )}
            {table === 'topics' && (
              <Field
                title="加入任务"
                hint="勾选会把任务移入此专题，取消勾选会将当前专题的任务移至未分类。"
              >
                <div className="checklist">
                  {db.tasks.map((t) => (
                    <label className="row" key={t.id}>
                      <span className="line">
                        <input
                          type="checkbox"
                          checked={members.includes(t.id)}
                          onChange={() =>
                            assign(
                              members.includes(t.id)
                                ? members.filter((id) => id !== t.id)
                                : [...members, t.id]
                            )
                          }
                        />
                        {t.name}
                      </span>
                      <Tag t={topicOf(db, t)} />
                    </label>
                  ))}
                </div>
              </Field>
            )}
            {table === 'tasks' && (
              <>
                {r.kind === 'wechat' ? (
                  <WechatFields ctx={ctx} r={r} put={put} verification={verification} />
                ) : r.kind === 'x-topic' ? (
                  <TopicFields r={r} put={put} ready={db.xReady} />
                ) : (
                  <Field
                    title="来源地址"
                    hint={
                      r.kind === 'twitter'
                        ? 'X 主页通过 RSSHub 读取，也可以直接填写可用的订阅地址。'
                        : null
                    }
                  >
                    <input type="url" placeholder="https://" required {...bind('url')} />
                  </Field>
                )}
                <div className="grid">
                  <Field title="解析方式">
                    <select
                      value={r.kind}
                      disabled={verification.checking}
                      onChange={(e) => {
                        const kind = e.target.value
                        const next = { ...r, kind, selector: '' }
                        if (['x-topic', 'wechat'].includes(r.kind)) {
                          delete next.query
                          delete next.hours
                          delete next.accounts
                          verification.find('')
                          next.url = ''
                        }
                        if (kind === 'x-topic') Object.assign(next, { query: '', hours: 24, url: '' })
                        if (kind === 'wechat') Object.assign(next, { accounts: [], query: '', url: '' })
                        set(next)
                      }}
                    >
                      {[...new Set([...Object.keys(kinds), ...db.parsers])].map((k) => (
                        <option key={k} value={k}>
                          {kinds[k] || '脚本 · ' + k}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field title="每次最多抓取">
                    <input
                      type="number"
                      max={10}
                      min={1}
                      required
                      value={r.limit || ''}
                      onChange={(e) => put('limit', Number(e.target.value))}
                    />
                  </Field>
                </div>
                {['links', 'page'].includes(r.kind) && (
                  <Field title={r.kind === 'links' ? '文章链接 CSS 选择器' : '正文 CSS 选择器（可选）'}>
                    <input
                      placeholder={r.kind === 'links' ? 'article h2 a' : 'main article'}
                      required={r.kind === 'links'}
                      {...bind('selector')}
                    />
                  </Field>
                )}
                <Field
                  title="所属专题"
                  hint={
                    scheduledLists.length
                      ? '保存后会随「' +
                        scheduledLists.map((l) => l.name).join('」「') +
                        '」定时运行。需要先试跑时可选「无专题」。'
                      : undefined
                  }
                >
                  <select {...bind('topic')}>
                    <option value="">无专题</option>
                    {db.topics.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field title="总结提示词（可选）">
                  <textarea
                    rows="3"
                    placeholder="默认生成中文摘要。可补充要求，例如重点解释工程取舍。"
                    {...bind('prompt')}
                  />
                </Field>
              </>
            )}
            {table === 'lists' && (
              <>
                <Field title="按专题添加" hint="专题下新增的任务会自动加入，重复任务只运行一次。">
                  <div className="line chips">
                    {db.topics.map((t) => (
                      <button
                        type="button"
                        key={t.id}
                        className={r.topics.includes(t.id) ? 'active' : ''}
                        onClick={() => toggle('topics', t.id)}
                      >
                        {r.topics.includes(t.id) && <Check size={14} />}
                        {t.name}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field title={'选择任务 · 共 ' + db.tasks.filter((t) => matches(r, t)).length + ' 个'}>
                  <div className="checklist">
                    {db.tasks.map((t) => (
                      <label key={t.id} className="row">
                        <span className="line">
                          <input
                            type="checkbox"
                            checked={matches(r, t)}
                            disabled={r.topics.includes(t.topic)}
                            onChange={() => toggle('taskIds', t.id)}
                          />
                          {t.name}
                        </span>
                        <Tag t={topicOf(db, t)} />
                      </label>
                    ))}
                    {!db.tasks.length && '请先新建抓取任务'}
                  </div>
                </Field>
              </>
            )}
            {table !== 'topics' && (
              <div className="row schedule">
                <div className="line">
                  <Switch title="每日定时" on={r.enabled} toggle={() => put('enabled', !r.enabled)} />
                  {table === 'tasks' ? '独立定时' : '每日触发'}
                </div>
                <input type="time" required {...bind('time')} />
              </div>
            )}
          </>
        )}
        <div className="line submit">
          <Btn onClick={close}>取消</Btn>
          <Btn
            type="submit"
            disabled={saving || (!remove && r.kind === 'wechat' && !verification.canSave)}
            kind={remove ? 'danger' : 'primary'}
          >
            {remove ? '确认删除' : copyFrom ? '保存副本' : '保存'}
          </Btn>
        </div>
      </form>
    </Modal>
  )
}
function AddressBar({ ctx, value = '' }) {
  const input = useRef(null)
  const [text, setText] = useState(value)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  async function submit(e) {
    e.preventDefault()
    if (busy || !text.trim()) return
    fail('')
    wait(true)
    try {
      const { result } = await ctx.act({ op: 'open-link', row: { url: text } })
      if (input.current) ctx.openLink(result)
    } catch (e) {
      fail(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <form className="address" onSubmit={submit}>
      <div className={cx('address-field', error && 'invalid')}>
        <Globe size={16} />
        <input
          ref={input}
          aria-label="网页地址"
          aria-invalid={!!error}
          aria-describedby={error ? 'address-error' : undefined}
          type="text"
          inputMode="url"
          enterKeyHint="go"
          autoComplete="off"
          spellCheck={false}
          placeholder="输入或粘贴链接，回车阅读"
          value={text}
          readOnly={busy}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            fail('')
            setText(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
              e.stopPropagation()
              setText(value)
              fail('')
              input.current.blur()
            }
          }}
        />
        {text.trim() ? (
          <button type="submit" title="打开链接" aria-label="打开链接" disabled={busy}>
            {busy ? <LoaderCircle size={15} /> : <ArrowRight size={16} />}
          </button>
        ) : (
          window.webkit?.messageHandlers?.reader && <kbd>⌘ L</kbd>
        )}
      </div>
      {error && (
        <span id="address-error" role="alert">
          {error}
        </span>
      )}
    </form>
  )
}

function Reader({ ctx, entry, back }) {
  const { db, act, archive, working, write } = ctx
  const [a, setArticle] = useState(() => (entry.direct ? saved(db, entry.a) || entry.a : entry.a))
  const { offline, openUrl = a.url } = entry
  const loading = useRef(null)
  const stored = saved(db, a),
    native = window.webkit?.messageHandlers?.reader
  const [mode, change] = useState(offline ? 'text' : 'web'),
    [body, bodySet] = useState(stored?.body),
    [error, fail] = useState(''),
    [panel, show] = useState(false),
    [summary, setSummary] = useState(a.ai || stored?.ai),
    [waiting, wait] = useState(false),
    [writing, prepareNote] = useState(false)
  const translation = useReaderTranslation({
    mode,
    article: a,
    body: stored?.body || body,
    layout: stored?.layout,
    native,
    act,
  })
  useEffect(() => {
    if (mode === 'text' && stored?.layout) translation.reset()
  }, [Boolean(stored?.layout)])
  const box = useRef()
  const switchMode = (next) => {
    if (next !== mode) {
      translation.reset()
      change(next)
    }
  }
  useEffect(() => {
    if (mode !== 'web' || !native || !openUrl) return
    const draw = () => {
      const { x, y, width, height } = box.current.getBoundingClientRect()
      native.postMessage({ url: openUrl, x, y, width, height })
    }
    const observer = new ResizeObserver(draw)
    observer.observe(box.current)
    draw()
    return () => {
      observer.disconnect()
      native.postMessage({})
    }
  }, [mode, openUrl])
  function loadLink() {
    if (!loading.current) {
      loading.current = act({ op: 'link-content', id: a.id })
        .then(({ result }) => {
          const { body, ...meta } = result
          bodySet(body)
          if (meta.ai) setSummary(meta.ai)
          setArticle((prev) => ({ ...prev, ...meta }))
          return { ...a, ...meta }
        })
        .catch((e) => {
          fail(e.message || '未能提取正文，可以切回原网页。')
          return a
        })
        .finally(() => {
          loading.current = null
        })
    }
    return loading.current
  }
  useEffect(() => {
    if (entry.temporary && !stored) loadLink()
  }, [])
  async function read() {
    switchMode('text')
    fail('')
    if (entry.temporary && !body && !stored) return loadLink()
    if (!body) {
      const res = await act({ op: 'content', id: a.id })
      if (res) bodySet(res.result)
      else fail('未能提取正文，可以切回原网页或在浏览器打开。')
    }
  }
  async function note(e) {
    const button = e.currentTarget
    prepareNote(true)
    const article = loading.current ? await loading.current : a
    if (button.isConnected) write({ ...article, summary: summary || article.ai || article.summary })
  }
  async function ai(force) {
    if (panel && !force) {
      show(false)
      return
    }
    show(true)
    if (waiting || (summary && !force)) return
    wait(true)
    const res = await act({ op: 'summary', id: a.id })
    if (res) setSummary(res.result)
    wait(false)
  }
  return (
    <div className="reader">
      <div className={cx('row readerBar', entry.direct && 'direct')}>
        <div className="line">
          <Btn i={ArrowLeft} title="返回" onClick={back} />
          <div className="seg">
            <Btn className={mode === 'web' ? 'selected' : ''} onClick={() => switchMode('web')}>
              原网页
            </Btn>
            <Btn className={mode === 'text' ? 'selected' : ''} onClick={read}>
              {stored ? '本地存档' : '纯净阅读'}
            </Btn>
          </div>
          {entry.direct && <AddressBar ctx={ctx} value={openUrl} />}
          {openUrl && (
            <a
              className="line muted"
              title="在浏览器打开原文"
              href={openUrl}
              target="_blank"
              rel="noreferrer"
            >
              {entry.direct
                ? null
                : a.account && new URL(openUrl).hostname === 'www.sogou.com'
                ? '按标题查找原文'
                : source({ url: openUrl })}
              <ExternalLink size={14} />
            </a>
          )}
        </div>
        <div className="line">
          {translation.controls}
          <Btn i={writing ? LoaderCircle : SquarePen} disabled={writing} onClick={note}>
            写笔记
          </Btn>
          <Btn i={Sparkles} kind={panel ? 'selected' : ''} onClick={() => ai(false)}>
            AI 总结
          </Btn>
          <Btn
            kind="primary"
            disabled={!!stored || working.includes(a.id)}
            i={stored ? BookmarkCheck : working.includes(a.id) ? LoaderCircle : Bookmark}
            onClick={() => archive(a)}
          >
            {stored ? '已存档' : working.includes(a.id) ? '存档中…' : '存档'}
          </Btn>
        </div>
      </div>
      {translation.notice}
      <div className="frame">
        {mode === 'web' ? (
          <div className="web" ref={box}>
            {!native && openUrl && (
              <>
                <iframe
                  hidden={!!translation.translated}
                  key={openUrl}
                  src={openUrl}
                  title={a.title}
                  sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
                  referrerPolicy="no-referrer"
                />
                {translation.frame}
                <div className="hint" hidden={!!translation.translated}>
                  网站限制嵌入时，可
                  <a href={openUrl} target="_blank" rel="noreferrer">
                    打开原文 ↗
                  </a>{' '}
                  或 <button onClick={read}>切换纯净阅读</button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="paper scroll">
            <div>
              <Source a={a} />
              <h1>{translation.translated?.[0] || a.title}</h1>
              {(stored || a).partial && <p>当前内容仅为来源提供的摘录。</p>}
              {stored ? (
                <ArchivedArticle
                  stored={stored}
                  translated={translation.translated}
                  act={act}
                  toast={ctx.toast}
                  reset={translation.reset}
                />
              ) : (
                <div className="text">
                  {translation.translated?.slice(1).join('\n\n') || body || error || '正在提取正文…'}
                </div>
              )}
            </div>
          </div>
        )}
        {panel && (
          <aside className="summary scroll">
            <div className="row">
              <h2 className="line">
                <Sparkles size={18} /> AI 总结
              </h2>
              <Btn i={X} title="关闭" kind="ghost" onClick={() => show(false)} />
            </div>
            {waiting ? (
              <p className="line">
                <LoaderCircle size={16} />
                Claude Code 正在阅读…
              </p>
            ) : (
              <>
                <div
                  className="markdown"
                  dangerouslySetInnerHTML={renderMd(summary || '还没有生成总结。')}
                />
                <Btn i={RefreshCw} onClick={() => ai(true)}>
                  重新生成
                </Btn>
              </>
            )}
          </aside>
        )}
      </div>
    </div>
  )
}
function FolderRow({ title, children, initial = false }) {
  const [expanded, toggle] = useState(initial)
  const Arrow = expanded ? ChevronDown : ChevronRight,
    Icon = expanded ? FolderOpen : Folder
  return (
    <div className="folder">
      <button className="line" onClick={() => toggle(!expanded)}>
        <Arrow size={16} />
        <Icon size={18} />
        {title}
      </button>
      {expanded && <div>{children}</div>}
    </div>
  )
}
function digestText(d, db) {
  let s = '# ' + d.name + ' — ' + d.date + '\n\n## 今日要点\n\n' + d.lead + '\n'
  for (const k of new Set(d.articles.map((a) => a.topic))) {
    const rows = d.articles.filter((a) => a.topic === k)
    s += '\n## ' + topicOf(db, rows[0]).name + '\n'
    for (const a of rows)
      s += '\n### [' + a.title + '](' + a.url + ') · ' + a.task + '\n\n' + a.summary + '\n'
  }
  return s
}
function LibraryPage({ ctx }) {
  const { db, open, showDigest, write, location } = ctx
  const tree = usePersonalTree(db)
  const rows = [...db.digests, ...db.archive, ...db.drafts]
  const dates = [...new Set(rows.map((r) => r.date))].sort().reverse()
  function file(r) {
    const isDoc = !!r.articles
    const Icon = isDoc ? Newspaper : r.url ? BookOpen : FileText
    const title = r.name || r.title
    const body = isDoc
      ? digestText(r, db)
      : r.url
      ? '# ' + title + '\n\n' + r.url + '\n\n' + r.body + (r.ai ? '\n\n## AI 总结\n\n' + r.ai : '')
      : r.body
    return (
      <div className="row file library-file" key={r.id}>
        <button
          className="line"
          onClick={() => (isDoc ? showDigest(r) : r.url ? open(r, true) : write(null, r))}
        >
          <Icon size={16} />
          <span>
            <span title={title}>{title}</span>
            {r.sourceId && (
              <small>
                {r.account || r.task} · {r.copiedOn} 复制
              </small>
            )}
          </span>
          {isDoc && (
            <small>
              {r.time}
              {r.demo ? ' · 示例' : ''}
            </small>
          )}
        </button>
        {r.url && <ArticleActions ctx={ctx} item={r} />}
        <Btn
          title="导出 Markdown"
          i={Download}
          kind="ghost"
          onClick={async () => {
            if (!r.layout) return download(title + '.md', body)
            const answer = await ctx.act({ op: 'markdown', id: r.id })
            if (answer)
              download(
                title + '.md',
                '# ' +
                  title +
                  '\n\n' +
                  r.url +
                  '\n\n' +
                  answer.result +
                  (r.ai ? '\n\n## AI 总结\n\n' + r.ai : '')
              )
          }}
        />
      </div>
    )
  }
  return (
    <>
      <Header
        title="资料库"
        sub={
          location === null
            ? '按日期浏览简报、稿件和已存档的文章。'
            : '点击目录名展开或收起，用旁边的加号新建子目录。'
        }
      >
        {location !== null && (
          <Btn kind="primary" i={FolderPlus} onClick={() => ctx.modal({ space: 'folder-create' })}>
            新建文件夹
          </Btn>
        )}
        <Btn i={Search} onClick={() => ctx.modal('search')}>
          搜索
        </Btn>
      </Header>
      <SpaceTabs ctx={ctx} systemCount={rows.length} tree={tree} />
      {location !== null ? (
        <PersonalSpace ctx={ctx} file={file} tree={tree} />
      ) : (
        <>
          {!dates.length && <Blank title="暂无资料" />}
          {dates.map((date, i) => {
            const items = rows.filter((r) => r.date === date)
            const tagged = items.filter((a) => a.url && a.topic)
            const tags = [...new Set(tagged.map((a) => topicOf(db, a).name))]
            return (
              <FolderRow key={date} title={date + (date === dayKey() ? ' · 今天' : '')} initial={!i}>
                {items.filter((a) => !tagged.includes(a)).map(file)}
                {tags.map((t) => (
                  <FolderRow key={t} title={t} initial>
                    {tagged.filter((a) => topicOf(db, a).name === t).map(file)}
                  </FolderRow>
                ))}
              </FolderRow>
            )
          })}
        </>
      )}
    </>
  )
}
function Writer({ ctx, draft }) {
  const { db, act, modal, go, write } = ctx
  const [doc, setDoc] = useState(draft),
    [preview, setPreview] = useState(false),
    [pending, wait] = useState(false),
    [prompt, put] = useState(''),
    [suggestion, setSuggestion] = useState('')
  const dirty = useRef(false)
  const edited = useRef(doc)
  const persist = useRef(null)
  useEffect(() => {
    if (!draft) return
    function saveOnLeave() {
      if (!dirty.current || !edited.current) return
      const row = { ...edited.current, name: edited.current.name.trim() || '未命名稿件' }
      dirty.current = false
      if (persist.current)
        persist.current.then((res) => {
          if (res) act({ op: 'edit', table: 'drafts', row: { ...row, id: res.result } })
        })
      else act({ op: 'edit', table: 'drafts', row })
    }
    window.addEventListener('pagehide', saveOnLeave)
    return () => {
      window.removeEventListener('pagehide', saveOnLeave)
      saveOnLeave()
    }
  }, [])
  if (!doc)
    return (
      <>
        <Header title="写作空间" sub="用 Markdown 写作，从阅读资料中引用原文。">
          <Btn kind="primary" i={Plus} onClick={() => write()}>
            新建稿件
          </Btn>
        </Header>
        {!db.drafts.length ? (
          <Blank i={Feather} title="还没有稿件">
            阅读时点击「写笔记」，会自动带入文章摘要和出处。
          </Blank>
        ) : (
          db.drafts.map((r) => (
            <div key={r.id} className="row file draft">
              <button className="line" onClick={() => write(null, r)}>
                <FileText size={17} />
                {r.name}
                <small>{r.date}</small>
              </button>
              <Btn
                kind="ghost"
                i={Trash2}
                title="删除"
                onClick={() => modal({ table: 'drafts', row: r, remove: true })}
              />
            </div>
          ))
        )}
      </>
    )
  const patch = (delta) => {
    dirty.current = true
    edited.current = { ...edited.current, ...delta }
    setDoc(edited.current)
  }
  async function save() {
    if (persist.current) return
    dirty.current = false
    persist.current = act({
      op: 'edit',
      table: 'drafts',
      row: { ...doc, name: doc.name.trim() || '未命名稿件' },
    })
    const res = await persist.current
    persist.current = null
    if (!res) dirty.current = true
    if (res) {
      edited.current = { ...edited.current, id: res.result }
      setDoc(edited.current)
      ctx.toast('已保存到写作空间和资料库')
    }
  }
  async function generate() {
    wait(true)
    const res = await act({
      op: 'write',
      prompt: prompt || '帮我整理提纲',
      text: doc.name + '\n' + doc.body,
    })
    if (res) setSuggestion(res.result)
    wait(false)
  }
  return (
    <>
      <div className="row">
        <Btn i={ArrowLeft} onClick={() => go('write')}>
          全部稿件
        </Btn>
        <div className="line">
          <Btn i={preview ? PenLine : Eye} onClick={() => setPreview(!preview)}>
            {preview ? '编辑' : '预览'}
          </Btn>
          <Btn
            title="导出 Markdown"
            i={Download}
            onClick={() => download((doc.name || '未命名') + '.md', '# ' + doc.name + '\n\n' + doc.body)}
          />
          <Btn kind="primary" onClick={save}>
            保存稿件
          </Btn>
        </div>
      </div>
      <input
        className="docTitle"
        autoFocus
        placeholder="输入标题"
        value={doc.name}
        onChange={(e) => patch({ name: e.target.value })}
      />
      <div className="line compose">
        <select
          aria-label="插入引用"
          value=""
          onChange={(e) => {
            const a =
              db.copies.find((a) => a.id === e.target.value) ||
              db.archive.find((a) => a.id === e.target.value) ||
              db.digests.flatMap((d) => d.articles).find((a) => a.id === e.target.value)
            patch({ body: doc.body + '\n\n> ' + a.summary + '\n\n[' + a.title + '](' + a.url + ')\n\n' })
          }}
        >
          <option value="" disabled>
            插入引用…
          </option>
          {!!db.copies.length && (
            <optgroup label="个人空间">
              {db.copies.map((a) => (
                <option key={a.id} value={a.id}>
                  {folderPath(db.folders, a.folderId)} · {a.title}
                </option>
              ))}
            </optgroup>
          )}
          {distinctArticles([...db.archive, ...db.digests.flatMap((d) => d.articles)]).map((a) => (
            <option key={a.id} value={a.id}>
              {a.title}
            </option>
          ))}
        </select>
        <input
          placeholder="给 Claude 的写作要求，如整理提纲"
          value={prompt}
          onChange={(e) => put(e.target.value)}
        />
        <Btn disabled={pending} i={pending ? LoaderCircle : Sparkles} onClick={generate}>
          AI 辅写
        </Btn>
      </div>
      {suggestion && (
        <div className="card">
          <div className="row">
            <b>Claude Code · 建议</b>
            <div className="line">
              <Btn
                onClick={() => {
                  patch({ body: doc.body + '\n\n' + suggestion })
                  setSuggestion('')
                }}
              >
                追加至文末
              </Btn>
              <Btn i={X} title="放弃" onClick={() => setSuggestion('')} />
            </div>
          </div>
          <div className="markdown" dangerouslySetInnerHTML={renderMd(suggestion)} />
        </div>
      )}
      {preview ? (
        <div className="markdown" dangerouslySetInnerHTML={renderMd(doc.body)} />
      ) : (
        <textarea
          className="editor"
          placeholder="开始写作，支持 Markdown…"
          value={doc.body}
          onChange={(e) => patch({ body: e.target.value })}
        />
      )}
    </>
  )
}
function RunLog({ ctx, run, log }) {
  const { db, modal } = ctx
  const taskId = log.taskId || (run.table === 'tasks' ? run.target : null)
  const task = db.tasks.find((t) => t.id === taskId && t.kind === 'wechat')
  let { message, notice } = log
  // Older records combined the total and a source warning. Keep their data intact.
  if (task && !log.taskId && /^\d+ 篇 · /.test(message)) {
    const articles = db.digests
      .find((d) => d.id === run.digest)
      ?.articles.filter((a) => a.taskId === task.id)
    if (articles?.length) {
      notice = message.replace(/^\d+ 篇 · /, '')
      message = wechatSummary(articles)
    }
  }
  const sources =
    task?.accounts.filter(
      (a) =>
        a.mode === 'name' &&
        (Array.isArray(log.review)
          ? log.review.includes(a.name)
          : (notice || message).includes(a.name + ' · '))
    ) || []
  const failed = log.error && !notice
  return (
    <div>
      <div className={cx('line log', failed && 'error')}>
        {failed ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
        {log.name} · {message}
      </div>
      {notice && (
        <div className="line log error">
          <AlertCircle size={15} />
          {notice}
        </div>
      )}
      {sources.length > 0 && (
        <div className="wx-tags">
          {sources.map((account) => (
            <button key={account.url} onClick={() => modal({ review: { account, task } })}>
              <Search size={14} />
              单独查看 {account.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
function Runs({ ctx }) {
  const { db, showDigest, run } = ctx
  return (
    <>
      <Header title="运行记录" sub="跟踪每个清单与抓取任务的执行情况。" />
      {!db.runs.length && <Blank title="还没有运行记录" />}
      {db.runs.map((r) => (
        <div key={r.id} className="card">
          <div className="row">
            <h2>{r.name}</h2>
            <span className="line">
              {r.status === 'running' && <LoaderCircle size={15} />}
              {statuses[r.status]}
            </span>
          </div>
          <p>
            {r.date} · {r.time}　{r.status === 'running' && '正在处理 ' + r.current}
          </p>
          {r.logs.map((l, i) => (
            <RunLog key={i} ctx={ctx} run={r} log={l} />
          ))}
          <div className="line submit">
            {r.status !== 'running' && db[r.table]?.some((t) => t.id === r.target) && (
              <Btn i={RefreshCw} onClick={() => run(r.table, r.target)}>
                重新运行
              </Btn>
            )}
            {r.digest && (
              <Btn kind="primary" onClick={() => showDigest(db.digests.find((d) => d.id === r.digest))}>
                查看简报
              </Btn>
            )}
          </div>
        </div>
      ))}
    </>
  )
}
function XAccess({ ctx }) {
  const [value, update] = useState('')
  async function save(token) {
    if (await ctx.act({ op: 'x-token', token })) {
      update('')
      ctx.toast(token ? 'X API 凭据已保存' : '本地凭据已清除')
    }
  }
  return (
    <div className="card">
      <h2>X 话题热门 · {ctx.db.xReady ? '已配置' : '未配置'}</h2>
      <p>
        需要具备近期搜索权限的 X API Bearer Token。每次运行最多读取 20 条候选帖，可能产生 X API
        费用。令牌以明文单独保存在本机数据目录，不随 JSON 备份导出。
      </p>
      <div className="line">
        <input
          aria-label="X API Bearer Token"
          type="password"
          autoComplete="off"
          value={value}
          onChange={(e) => update(e.target.value)}
          placeholder="仅粘贴 Bearer Token，不含 Bearer 前缀"
        />
        <Btn disabled={!value.trim()} onClick={() => save(value)}>
          保存令牌
        </Btn>
        {ctx.db.xReady && <Btn onClick={() => save('')}>清除令牌</Btn>}
      </div>
    </div>
  )
}
function SettingsPage({ ctx }) {
  const { db, modal, toast } = ctx
  return (
    <>
      <Header title="设置" />
      <div className="card">
        <h2>本地 Claude Code</h2>
        <p>{db.versionInfo || '未检测到 Claude Code，请设置 CLAUDE_BIN 后重启。'}</p>
        <p>
          总结与辅写通过本机 Claude Code 调用已配置的模型服务，相关内容会发往该服务。网页解析在本地完成。
        </p>
      </div>
      <XAccess ctx={ctx} />
      <div className="card">
        <h2>数据与迁移</h2>
        <p>{db.dir}/daybook.json</p>
        <p>
          备份包含任务、清单、专题、简报、稿件、两个空间的文章、个人文件夹和本地图片。自定义脚本需另行复制
          parsers 目录。
        </p>
        <div className="line">
          <Btn
            i={Download}
            kind="primary"
            onClick={async () => {
              try {
                const res = await fetch('/export')
                if (!res.ok) throw Error((await res.json()).error)
                download('daybook-' + dayKey() + '.json', await res.blob(), 'application/json')
              } catch (e) {
                toast(e.message)
              }
            }}
          >
            导出备份
          </Btn>
          <label className="btn import">
            <Upload size={16} />
            导入备份
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                const f = e.target.files[0]
                if (!f) return
                e.target.value = ''
                try {
                  modal({ backup: JSON.parse(await f.text()), filename: f.name })
                } catch {
                  toast('无法读取备份文件')
                }
              }}
            />
          </label>
        </div>
      </div>
      <div className="card">
        <h2>定时与解析</h2>
        <p>
          本机时区 · {Intl.DateTimeFormat().resolvedOptions().timeZone}。运行期间每 20
          秒检查计划，启动后补跑当日错过的任务。关闭服务后暂停调度。
        </p>
        <p>
          已加载站点脚本 · {db.parsers.join('、')}。将可信的 .mjs 解析器放入 parsers 目录并重启即可选择。
        </p>
      </div>
    </>
  )
}
function Chooser({ ctx, what }) {
  const { db, close, open, showDigest, go, run, write } = ctx
  const [q, query] = useState('')
  const match = (...fields) => !q || fields.join(' ').toLowerCase().includes(q.toLowerCase())
  const search = what === 'search',
    history = what === 'history'
  const results =
    search || history
      ? [
          ...db.digests
            .filter((d) => match(d.name, d.date, d.lead))
            .map((d) => [
              d.name,
              d.date + ' · ' + d.time + (d.demo ? ' · 示例' : ''),
              () => showDigest(d),
            ]),
          ...(search
            ? [
                ...db.folders
                  .filter((f) => match(f.name))
                  .map((f) => [
                    f.name,
                    '个人文件夹',
                    () => {
                      go('library')
                      ctx.navigate(f.id)
                    },
                  ]),
                ...db.copies
                  .filter((a) =>
                    match(
                      a.title,
                      a.account,
                      a.task,
                      a.summary,
                      a.body,
                      a.ai,
                      folderPath(db.folders, a.folderId)
                    )
                  )
                  .map((a) => [
                    a.title,
                    folderPath(db.folders, a.folderId),
                    () => {
                      go('library')
                      ctx.navigate(a.folderId, a.sourceId)
                      open(a, true)
                    },
                  ]),
                ...db.drafts
                  .filter((d) => match(d.name, d.body))
                  .map((d) => [d.name, '稿件', () => write(null, d)]),
                ...distinctArticles([...db.archive, ...db.digests.flatMap((d) => d.articles)])
                  .filter((a) =>
                    match(a.title, a.task, a.summary, a.body, a.ai, a.account, a.wechatText)
                  )
                  .map((a) => [a.title, a.date ? '存档' : a.task, () => open(a, !!a.date)]),
              ]
            : []),
        ]
      : db.lists.map((l) => [
          l.name,
          db.tasks.filter((t) => matches(l, t)).length + ' 个任务 · ' + l.time,
          () => run('lists', l.id),
        ])
  return (
    <Modal title={search ? '搜索工作台' : history ? '历史简报' : '运行清单'} close={close}>
      {(search || history) && (
        <input
          autoFocus
          placeholder={history ? '输入日期或清单名称' : '搜索简报、文章、稿件…'}
          value={q}
          onChange={(e) => query(e.target.value)}
        />
      )}
      <div className="results">
        {results.map(([name, note, fn], i) => (
          <button
            className="row"
            key={i}
            onClick={() => {
              close()
              fn()
            }}
          >
            <b>{name}</b>
            <small>{note}</small>
          </button>
        ))}
      </div>
      {!results.length && <Blank title="暂无结果" />}
      {!search && !history && (
        <Btn i={ListChecks} onClick={() => go('lists')}>
          管理清单
        </Btn>
      )}
    </Modal>
  )
}
function App() {
  const [db, setDB] = useState(),
    [page, setPage] = useState('home'),
    [space, setSpace] = useState(null),
    [topic, setTopic] = useState(),
    [selection, setSelection] = useState({ date: dayKey() }),
    [collapsed, collapse] = useState(window.innerWidth <= 800)
  const [popup, modal] = useState(),
    [message, notify] = useState(''),
    [entry, read] = useState(),
    [draft, setDraft] = useState(),
    [working, work] = useState([])
  const timer = useRef(),
    scroll = useRef(),
    prior = useRef(),
    previousLinks = useRef([]),
    today = useRef(dayKey())
  useEffect(() => {
    const t = setInterval(() => {
      const date = dayKey(),
        prev = today.current
      if (prev !== date) {
        today.current = date
        setSelection((old) => (old.date === prev ? { date } : old))
      }
    }, 20000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    const compact = window.matchMedia('(max-width: 800px)')
    const resize = () => collapse(compact.matches)
    compact.addEventListener('change', resize)
    return () => compact.removeEventListener('change', resize)
  }, [])
  const toast = (msg) => {
    notify(msg)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => notify(''), 4300)
  }
  async function refresh() {
    try {
      const res = await fetch('/state')
      if (!res.ok) throw Error()
      const next = await res.json()
      setDB(next)
    } catch {
      toast('本地服务未连接，请检查 Daybook 是否正在运行')
    }
  }
  useEffect(() => {
    refresh()
    const t = setInterval(refresh, db?.runs.some((r) => r.status === 'running') ? 1800 : 25000)
    return () => clearInterval(t)
  }, [db?.runs.some((r) => r.status === 'running')])
  useEffect(() => {
    const handler = (e) => {
      if (
        !popup &&
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'l' &&
        document.querySelector('.address input')
      ) {
        e.preventDefault()
        document.querySelector('.address input').select()
        return
      }
      if (!popup && !entry && (e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        modal('search')
      }
      if (e.key === 'Escape') popup ? modal(null) : entry && back()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  })
  useEffect(() => {
    if (db) window.webkit?.messageHandlers?.reader?.postMessage({ state: 'ready' })
  }, [Boolean(db)])
  if (!db) return <div className="blank">{message || '正在加载拾页…'}</div>
  const close = () => modal(null)
  async function act(data) {
    try {
      const res = await fetch('/action', {
        method: 'POST',
        keepalive: data.table === 'drafts' && JSON.stringify(data).length < 16000,
        headers: { 'Content-Type': 'application/json', 'X-Daybook': '1' },
        body: JSON.stringify(data),
      })
      const answer = await res.json()
      if (!res.ok) throw Error(answer.error)
      if (
        ![
          'content',
          'open-link',
          'link-content',
          'write',
          'markdown',
          'translate',
          'wechat-search',
          'wechat-verify',
          'wechat-directory',
          'wechat-original',
          'wechat-results',
          'wechat-fetch',
        ].includes(data.op)
      )
        await refresh()
      return answer
    } catch (e) {
      if (
        Object.hasOwn(spaceTitles, data.op) ||
        data.op === 'open-link' ||
        data.op === 'link-content' ||
        data.op === 'translate' ||
        data.op.startsWith('wechat-')
      )
        throw e
      toast(e.message)
    }
  }
  function go(p, t) {
    previousLinks.current = []
    close()
    read(null)
    setTopic(t)
    setPage(p)
    setDraft(null)
    if (window.innerWidth <= 800) collapse(true)
    if (scroll.current) scroll.current.scrollTop = 0
  }
  function openLink(result) {
    if (entry) {
      previousLinks.current.push(entry)
      if (previousLinks.current.length > 15) previousLinks.current.shift()
    } else prior.current = scroll.current?.scrollTop
    read({ ...result, direct: true, key: crypto.randomUUID() })
  }
  function back() {
    if (previousLinks.current.length) return read(previousLinks.current.pop())
    read(null)
    if (space?.sourceId) return
    requestAnimationFrame(() => {
      if (scroll.current) scroll.current.scrollTop = prior.current || 0
    })
  }
  function open(a, offline = false) {
    prior.current = scroll.current?.scrollTop
    const lookup = a.account && a.url === wechatResultURL(a.account, a.title)
    read({ a, offline, openUrl: lookup ? null : a.url })
    if (lookup) {
      const resolve = (url) =>
        read((current) => (current?.a === a ? { ...current, openUrl: url } : current))
      act({ op: 'wechat-original', id: a.id })
        .then(({ result }) => resolve(result))
        .catch(() => resolve(a.url))
    }
    act({ op: 'read', id: a.id })
  }
  function write(a, d) {
    go('write')
    setDraft(
      d || {
        name: a ? a.title : '',
        body: a
          ? (a.summary ? '> ' + a.summary.replaceAll('\n', '\n> ') + '\n\n' : '') +
            '[' +
            a.task +
            '](' +
            a.url +
            ')\n\n'
          : '',
      }
    )
  }
  function showDigest(d) {
    go('home')
    setSelection({ id: d.id, date: d.date })
  }
  async function run(table, id) {
    if (await act({ op: 'run', table, id })) go('runs')
  }
  async function archive(a) {
    work((w) => [...w, a.id])
    const response = await act({ op: 'archive', id: a.id })
    if (response) toast(savedMessage(response.result))
    work((w) => w.filter((x) => x !== a.id))
  }
  const ctx = {
    location: space,
    finishNavigation() {
      setSpace({})
    },
    navigate(folderId, sourceId) {
      setSpace(folderId === null ? null : { folderId, sourceId })
      if (!folderId && !sourceId && scroll.current) scroll.current.scrollTop = 0
    },
    db,
    modal,
    close,
    act,
    go,
    run,
    archive,
    working,
    write,
    open,
    openLink,
    showDigest,
    selection,
    setSelection,
    toast,
  }
  const active = db.runs.filter((r) => r.status === 'running').length
  const key = entry ? 'reader' : page
  function link(k) {
    const [I, label] = nav[k]
    return (
      <button key={k} onClick={() => go(k)} className={cx('navitem', key === k && 'current')}>
        <I size={18} strokeWidth={1.75} />
        {label}
        {k === 'runs' && !!active && <LoaderCircle size={14} />}
      </button>
    )
  }
  const topicNow = db.topics.find((t) => t.id === topic?.id)
  return (
    <div className={cx('app', collapsed && 'collapsed', entry && 'reading')}>
      {!collapsed && !entry && (
        <button className="scrim" aria-label="关闭导航" onClick={() => collapse(true)} />
      )}
      <aside className="sidebar">
        <button className="line logo" onClick={() => go('home')}>
          <img src="/icon.svg" alt="" />
          拾页<span>Daybook</span>
        </button>
        <nav>{['home', 'lists', 'tasks', 'write', 'library'].map(link)}</nav>
        <section className="topics">
          <div className="row">
            <span>我的专题</span>
            <Btn i={Plus} title="新建专题" kind="ghost" onClick={() => modal({ table: 'topics' })} />
          </div>
          {db.topics.map((t) => (
            <button
              className={cx('navitem', t.id === topicNow?.id && 'current')}
              key={t.id}
              onClick={() => go('topics', t)}
            >
              <Hash size={17} strokeWidth={2.2} color={t.color} />
              <span>{t.name}</span>
            </button>
          ))}
        </section>
        <div className="bottom">
          {link('runs')}
          {link('settings')}
          <button className="agent line" onClick={() => go('settings')}>
            <svg viewBox="0 0 30 30">
              {Array.from({ length: 12 }, (_, i) => (
                <path
                  key={i}
                  d="M14 15L13 2L16 1L16 15Z"
                  transform={'rotate(' + i * 30 + ' 15 15)'}
                  fill="#cd7754"
                />
              ))}
            </svg>
            <strong>Claude Code</strong>
            <span className={cx(db.versionInfo && 'ok')} />
            {db.versionInfo ? '本地' : '未检测'}
          </button>
        </div>
      </aside>
      <main>
        {!entry && (
          <header className="row">
            <div className="line">
              <Btn i={PanelLeft} title="切换侧栏" kind="ghost" onClick={() => collapse(!collapsed)} />
              <em />
              {topicNow?.name || nav[key][1]}
            </div>
            <AddressBar ctx={ctx} />
            <div className="line">
              <button className="line search" onClick={() => modal('search')}>
                <Search size={16} />
                搜索<kbd>⌘ K</kbd>
              </button>
              <em />
              <Btn i={History} title="历史简报" kind="ghost" onClick={() => modal('history')} />
            </div>
          </header>
        )}
        {entry ? (
          <Reader key={entry.key || entry.a.id} ctx={ctx} entry={entry} back={back} />
        ) : (
          <div className="scroll mainScroll" ref={scroll}>
            <div className="content">
              {(page === 'home' || topicNow) && (
                <Digest
                  key={topicNow?.id || selection.id || selection.date}
                  ctx={ctx}
                  topic={topicNow}
                />
              )}
              {['lists', 'tasks'].includes(page) && <Manager key={page} table={page} ctx={ctx} />}
              {page === 'runs' && <Runs ctx={ctx} />}
              {page === 'library' && <LibraryPage ctx={ctx} />}
              {page === 'write' && (
                <Writer key={draft?.id || (draft ? 'new' : 'items')} draft={draft} ctx={ctx} />
              )}
              {page === 'settings' && <SettingsPage ctx={ctx} />}
            </div>
          </div>
        )}
      </main>
      {popup &&
        (typeof popup === 'string' ? (
          <Chooser ctx={ctx} what={popup} />
        ) : popup.review ? (
          <Modal title={'查看公众号 · ' + popup.review.account.name} close={close}>
            <WechatReview ctx={ctx} {...popup.review} />
          </Modal>
        ) : popup.space ? (
          <Modal title={popup.parent ? '新建子文件夹' : spaceTitles[popup.space]} close={close}>
            <SpaceForm ctx={ctx} config={popup} />
          </Modal>
        ) : popup.filename ? (
          <Modal title="恢复备份" close={close}>
            <p>
              将用 {popup.filename} 替换当前资料。原数据会在本地自动保留一份 .bak
              副本。已开启的计划会恢复执行。
            </p>
            <div className="line submit">
              <Btn onClick={close}>取消</Btn>
              <Btn
                kind="primary"
                onClick={async () => {
                  if (await act({ op: 'import', backup: popup.backup })) {
                    go('home')
                    setSelection({ date: dayKey() })
                    toast('备份已恢复')
                  }
                }}
              >
                恢复备份
              </Btn>
            </div>
          </Modal>
        ) : (
          <Form config={popup} ctx={ctx} />
        ))}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </div>
  )
}
createRoot(document.querySelector('#root')).render(<App />)
