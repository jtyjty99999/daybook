import { readerLinks } from './reader-links.mjs'
import { changePersonal, validatePersonal } from './personal.mjs'
import { articleLayout, articleText, checkLayout } from './article.mjs'
import { mediaStore } from './media.mjs'
import { load } from 'cheerio'
import { checkSearch, wechatPage, wechatService } from './wechat.mjs'
import { translateBatch } from './translation.mjs'
import { searchTopic, saveToken, xToken } from './x-topic.mjs'
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  dayKey,
  clock,
  matches,
  seed,
  topicURL,
  wechatSummary,
  wechatResultURL,
  wechatArticleURL,
} from './data.mjs'
import { collect, download, extract, web, parsers, staticPage } from './fetch.mjs'
import { recentSearches } from './wechat-recent.mjs'
import { articleHistory } from './freshness.mjs'
import { ask, summarize } from './agent.mjs'

function ensure(ok, msg) {
  if (!ok) throw Error(msg)
}
const str = (x) => typeof x === 'string'
const validId = (id) => str(id) && /^[a-zA-Z0-9_-]{1,80}$/.test(id)
const tables = ['tasks', 'topics', 'lists', 'drafts']
export function validate(state) {
  ensure(state.version === 1, '不支持的备份格式')
  if (state.folders === undefined) state.folders = []
  if (state.copies === undefined) state.copies = []
  for (const key of [...tables, 'digests', 'archive', 'runs', 'folders', 'copies']) {
    const stored = key === 'archive' || key === 'copies'
    const rows = state[key]
    ensure(
      Array.isArray(rows) &&
        new Set(rows.map((r) => r.id)).size === rows.length &&
        rows.every((r) => validId(r.id)),
      '无效的数据表 ' + key
    )
    for (const r of rows) {
      if (!stored) ensure(str(r.name) && r.name.trim(), '请填写名称')
      if (['tasks', 'lists'].includes(key))
        ensure(
          /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) && typeof r.enabled === 'boolean',
          '请选择每日触发时间'
        )
      if (key === 'tasks') {
        web(r.url)
        ensure(
          ['auto', 'page', 'feed', 'links', 'twitter', 'x-topic', 'wechat', ...parsers].includes(r.kind),
          '解析器不可用，请先迁移 parsers 目录'
        )
        ensure(
          str(r.selector) &&
            str(r.prompt) &&
            str(r.topic) &&
            Number.isInteger(r.limit) &&
            r.limit > 0 &&
            r.limit <= 10,
          '每次抓取 1 到 10 篇'
        )
        if (r.kind === 'wechat') {
          checkSearch(r)
          ensure(r.url === r.accounts[0].url, '微信订阅地址不一致')
        }
        if (r.kind === 'x-topic') {
          ensure(
            str(r.query) && r.query.trim() && r.query.length <= 400 && [24, 72, 168].includes(r.hours),
            '请检查 X 话题和时间范围'
          )
          ensure(r.url === topicURL(r.query), 'X 搜索链接与关键词不一致')
        }
        if (r.kind === 'links') ensure(r.selector.trim(), '请填写列表链接选择器')
      }
      if (key === 'lists')
        ensure(
          [r.taskIds, r.topics].every((a) => Array.isArray(a) && a.every(validId)),
          '清单配置错误'
        )
      if (key === 'topics') ensure(/^#[0-9a-f]{6}$/i.test(r.color), '无效的专题颜色')
      if (key === 'drafts') ensure(str(r.body) && str(r.date), '稿件数据错误')
      if (key === 'runs')
        ensure(
          ['lists', 'tasks'].includes(r.table) &&
            validId(r.target) &&
            Array.isArray(r.logs) &&
            str(r.date) &&
            str(r.time) &&
            str(r.status) &&
            r.logs.every(
              (l) => str(l.name) && str(l.message) && (l.notice === undefined || str(l.notice))
            ),
          '运行记录错误'
        )
      if (key === 'digests' || stored) {
        ensure(
          str(r.date) &&
            (stored ? str(r.body) : Array.isArray(r.articles) && str(r.lead) && str(r.time)),
          '资料格式错误'
        )
        for (const a of stored ? [r] : r.articles) {
          ensure(
            validId(a.id) && str(a.url) && str(a.title) && str(a.summary) && str(a.task) && str(a.topic),
            '文章格式错误'
          )
          ensure(
            (a.wechatText === undefined || str(a.wechatText)) &&
              (a.account === undefined || str(a.account)) &&
              (a.published === undefined || Number.isFinite(a.published)),
            '无效的微信公众号文章'
          )
          ensure(a.postText === undefined || str(a.postText), '无效的帖子内容')
          ensure(a.interactions === undefined || Number.isFinite(a.interactions), '无效的互动数')
          if (a.layout !== undefined) checkLayout(a.layout)
          web(a.url)
        }
      }
    }
  }
  validatePersonal(state, validId)
  return state
}

export function workspace(dir, services = {}) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = join(dir, 'daybook.json')
  const media = mediaStore(dir, services.downloadImage)
  const agent = services.agent || ask
  const fetchPage = services.download || download
  const links = readerLinks(fetchPage)
  let db = existsSync(file) ? validate(JSON.parse(readFileSync(file, 'utf8'))) : seed()
  const wechat = wechatService(
    fetchPage,
    (url) => db.archive.find((a) => a.url === url),
    services.readWechatFeed,
    recentSearches(dir)
  )
  const busy = new Set()
  const pendingTasks = new Map()
  const cache = new Map()
  function remember(id, body, layout) {
    cache.set(id, { body, layout })
    if (cache.size > 100) cache.delete(cache.keys().next().value)
  }
  function save(next = db) {
    writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600 })
    renameSync(file + '.tmp', file)
    db = next
  }
  for (const run of db.runs) if (run.status === 'running') run.status = 'interrupted'
  save()
  const find = (table, id) => {
    const r = db[table].find((x) => x.id === id)
    ensure(r, '记录不存在')
    return r
  }
  function edit(table, row, remove = false, members) {
    ensure(tables.includes(table), '不支持的操作')
    const next = {
      ...db,
      tasks: structuredClone(db.tasks),
      lists: structuredClone(db.lists),
      topics: [...db.topics],
      drafts: [...db.drafts],
    }
    const i = next[table].findIndex((r) => r.id === row.id)
    if (row.id) ensure(i >= 0, '记录已删除')
    if (remove) {
      ensure(i >= 0, '记录不存在')
      ensure(!busy.size || table === 'drafts', '运行期间请暂缓删除配置')
      next[table].splice(i, 1)
      if (table === 'topics') {
        for (const t of next.tasks) if (t.topic === row.id) t.topic = ''
        for (const l of next.lists) l.topics = l.topics.filter((id) => id !== row.id)
      }
      if (table === 'tasks')
        for (const l of next.lists) l.taskIds = l.taskIds.filter((id) => id !== row.id)
      for (const l of next.lists) if (!l.taskIds.length && !l.topics.length) l.enabled = false
    } else {
      if (table === 'lists') ensure(row.taskIds.length + row.topics.length, '请至少选择一个专题或任务')
      if (table === 'topics')
        ensure(!db.topics.some((t) => t.id !== row.id && t.name === row.name), '专题已存在')
      if (table === 'drafts') Object.assign(row, { date: dayKey(), updated: Date.now() })
      if (i < 0) {
        row.id = randomUUID()
        next[table].unshift(row)
      } else next[table][i] = row
      if (table === 'topics' && Array.isArray(members)) {
        for (const task of next.tasks) {
          if (members.includes(task.id)) task.topic = row.id
          else if (task.topic === row.id) task.topic = ''
        }
      }
    }
    save(validate(next))
    return row.id
  }
  function start(table, id, now = new Date()) {
    ensure(['tasks', 'lists'].includes(table), '运行类型错误')
    const target = find(table, id)
    ensure(!busy.has(id), '正在运行中')
    const tasks = table === 'tasks' ? [target] : db.tasks.filter((t) => matches(target, t))
    ensure(tasks.length, '清单尚未包含任何任务')
    const run = {
      id: randomUUID(),
      name: target.name,
      target: id,
      table,
      date: dayKey(now),
      time: clock(now),
      status: 'running',
      total: tasks.length,
      logs: [],
    }
    db.runs.unshift(run)
    busy.add(id)
    save()
    // Concurrent list and standalone triggers sharing a task must see each
    // other's committed articles before selecting a new batch.
    const prior = tasks.map((t) => pendingTasks.get(t.id)).filter(Boolean)
    const work = prior.length ? Promise.all(prior).then(() => execute(run, tasks)) : execute(run, tasks)
    const promise = work
      .catch((err) => {
        run.status = 'failed'
        run.logs.push({ name: run.name, message: err.message, error: true })
      })
      .finally(() => {
        for (const t of tasks) if (pendingTasks.get(t.id) === promise) pendingTasks.delete(t.id)
        busy.delete(id)
        save()
      })
    for (const t of tasks) pendingTasks.set(t.id, promise)
    return { run, promise }
  }
  async function execute(run, tasks) {
    const articles = []
    for (const t of tasks) {
      run.current = t.name
      save()
      try {
        let batch,
          warning = ''
        const history = articleHistory(db.digests, run.target, t, articles, run.date)
        const wechatLog = {}
        let checked = []
        if (t.kind === 'wechat') {
          const result = await wechat.run(t, history)
          batch = result.batch
          checked = result.checked
          warning = result.warning
          wechatLog.taskId = t.id
          if (result.review.length) wechatLog.review = result.review
        } else if (t.kind === 'x-topic') {
          batch = await searchTopic(t, xToken(dir), services.xRequest, Date.now(), history)
        } else {
          batch = services.collect ? await services.collect(t) : await collect(t, fetchPage, history)
        }
        batch = batch.filter((a) => {
          if (history.skip(a)) return false
          history.remember(a)
          return true
        })
        const skipped = history.summary()
        if (!batch.length) {
          run.logs.push({
            name: t.name,
            ...wechatLog,
            ...(warning ? { notice: warning } : {}),
            message: skipped
              ? ['未发现新文章，' + skipped, ...checked].join(' · ')
              : warning
              ? '可检索内容中没有匹配的文章'
              : '所选公众号近期没有匹配的文章',
            error: !!warning,
          })
          continue
        }
        try {
          await summarize(batch, t.prompt, agent)
        } catch (e) {
          warning = [warning, e.message + '，已保留原文摘录'].filter(Boolean).join(' · ')
          for (const a of batch) a.summary = a.body.slice(0, 150) + '…'
        }
        for (const a of batch) {
          remember(a.id, a.body, a.layout)
          const { body, ...meta } = a
          if (a.partial) meta.excerpt = body
          if (t.kind === 'wechat') meta.wechatText = body
          meta.topicName = db.topics.find((t) => t.id === a.topic)?.name || ''
          articles.push(meta)
        }
        run.logs.push({
          name: t.name,
          ...wechatLog,
          ...(t.kind === 'wechat' && warning ? { notice: warning } : {}),
          message: [
            t.kind === 'wechat'
              ? wechatSummary(batch)
              : batch.length + ' 篇' + (warning ? ' · ' + warning : ''),
            skipped,
          ]
            .filter(Boolean)
            .join(' · '),
          error: !!warning,
        })
      } catch (e) {
        run.logs.push({
          name: t.name,
          ...(t.kind === 'wechat' ? { taskId: t.id } : {}),
          message: e.message,
          error: true,
        })
      }
    }
    run.current = '今日要点'
    save()
    let lead = ''
    if (articles.length) {
      try {
        lead = await agent(
          '把这些摘要综合为一段约 130 字的中文今日要点。只输出段落，不加标题、不加 Markdown。原始资料：\n' +
            articles
              .map((a) => a.title + ' ' + a.summary)
              .join('\n')
              .slice(0, 45000)
        )
      } catch (e) {
        lead = articles
          .slice(0, 3)
          .map((a) => a.summary.slice(0, 75))
          .join(' ')
        run.logs.push({ name: '今日要点', message: e.message + '，改用摘要摘录', error: true })
      }
    }
    run.status = run.logs.some((l) => l.error) ? (articles.length ? 'partial' : 'failed') : 'done'
    if (articles.length || run.table === 'lists') {
      run.digest = randomUUID()
      db.digests.unshift({
        id: run.digest,
        name: run.name,
        date: run.date,
        time: run.time,
        listId: run.target,
        articles,
        lead:
          lead ||
          (!articles.length && run.status === 'done'
            ? '本次未发现符合条件的新文章。'
            : '本次没有抓到可阅读的文章，请查看运行记录。'),
        runId: run.id,
      })
    }
  }
  function tick(now = new Date()) {
    for (const table of ['lists', 'tasks'])
      for (const item of db[table]) {
        if (!item.enabled || item.time > clock(now) || busy.has(item.id)) continue
        if (table === 'lists' && !db.tasks.some((t) => matches(item, t))) continue
        if (
          !db.runs.some(
            (r) =>
              r.target === item.id &&
              r.date === dayKey(now) &&
              r.time >= item.time &&
              r.status !== 'interrupted'
          )
        )
          start(table, item.id, now)
      }
  }
  function storedArticle(id) {
    return db.copies.find((a) => a.id === id) || find('archive', id)
  }
  function article(id) {
    const link = links.find(id)
    if (link) return link
    for (const d of db.digests) {
      const a = d.articles.find((a) => a.id === id)
      if (a) return a
    }
    return storedArticle(id)
  }
  async function content(a) {
    if (db.copies.includes(a)) return a.body
    const saved = db.archive.find((b) => b.url === a.url)
    if (saved) return saved.body
    if (links.find(a.id) === a) return links.content(a)
    if (a.wechatText) return a.wechatText
    if (a.postText) return a.postText
    if (cache.has(a.id) && !a.partial) return cache.get(a.id).body
    if (a.layout && !a.partial) return articleText(a.layout)
    if (a.partial && a.excerpt && db.tasks.find((t) => t.id === a.taskId)?.kind === 'twitter')
      return a.excerpt
    try {
      const t = db.tasks.find((t) => t.id === a.taskId)
      const { body, layout } = extract(
        await (services.download || download)(a.url),
        t?.kind === 'page' ? t.selector : ''
      )
      remember(a.id, body, layout)
      return body
    } catch (e) {
      if (a.excerpt) return a.excerpt
      throw e
    }
  }
  async function recoverLayout(a) {
    if (a.account && a.url === wechatResultURL(a.account, a.title))
      throw Error('仅有搜索链接，请从公众号搜索预览中打开微信原文提取')
    const task = db.tasks.find((t) => t.id === a.taskId)
    if (a.account) {
      const item = await wechat.lookup(a, task).catch(() => null)
      if (item?.layout) return item.layout
    }
    const full = extract(await fetchPage(a.url), task?.kind === 'page' ? task.selector : '')
    return full.layout
  }
  function archiveInfo(a) {
    return { partial: !!a.partial, ...media.stats(a.layout) }
  }
  async function action({
    op,
    table,
    row,
    id,
    prompt,
    text,
    backup,
    members,
    token,
    texts,
    language,
    copyFrom,
  }) {
    if (
      [
        'folder-create',
        'folder-rename',
        'folder-delete',
        'article-copy',
        'copy-move',
        'copy-remove',
      ].includes(op)
    ) {
      const { next, folderId } = changePersonal(db, op, id, row)
      save(validate(next))
      return { folderId }
    }
    if (op === 'open-link') return links.open(row?.url, db.archive)
    if (op === 'link-content') {
      const a = article(id)
      const body = await content(a)
      return { body, title: a.title, summary: a.summary, account: a.account, ai: a.ai }
    }
    if (op === 'wechat-directory') return wechat.accounts()
    if (op === 'wechat-search') return wechat.search(row)
    if (op === 'wechat-verify') return wechat.verify(row)
    if (op === 'wechat-results') return wechat.acceptPage(row.account, row.html)
    if (op === 'wechat-original') return wechat.original(article(id).url)
    if (op === 'wechat-fetch') {
      const url = wechatArticleURL(row.url)
      return wechatPage(await fetchPage(url))
    }
    if (op === 'markdown') {
      const stored = storedArticle(id)
      return stored.layout ? media.markdown(stored) : stored.body
    }
    if (op === 'repair') {
      const stored = storedArticle(id)
      const source = stored.layout || (await recoverLayout(stored))
      ensure(source?.length, '未找到可恢复的正文，已保留原存档')
      const layout = await media.localize(source)
      ensure(db.archive.includes(stored) || db.copies.includes(stored), '资料已更改，请重新打开')
      if (!stored.layout) {
        const fresh = articleText(layout)
        ensure(fresh.length >= stored.body.length * 0.7, '新正文不完整，已保留原存档')
        copyFileSync(file, file + '.' + Date.now() + '.bak')
        stored.body = fresh
        stored.partial = false
      }
      stored.layout = layout
      save()
      return archiveInfo(stored)
    }
    if (op === 'wechat-save') {
      const searchLink =
        str(row.account) &&
        row.account.trim() &&
        row.account.length <= 100 &&
        str(row.title) &&
        row.url === wechatResultURL(row.account, row.title)
      const url = searchLink ? row.url : wechatArticleURL(row.url)
      const saved = db.archive.find((a) => a.url === url)
      if (saved && (!saved.partial || row.partial)) return { existing: true, id: saved.id }
      ensure(
        str(row.title) &&
          row.title.trim() &&
          row.title.length <= 300 &&
          str(row.body) &&
          row.body.trim() &&
          row.body.length <= 200000,
        '请填写标题和正文，正文限 20 万字'
      )
      const source = row.html ? articleLayout(load(row.html)('body'), url) : row.layout
      const layout = source ? await media.localize(source) : undefined
      const existing = db.archive.find((a) => a.url === url)
      if (existing) {
        if (existing.partial && !row.partial && layout?.length && existing.account === row.account) {
          copyFileSync(file, file + '.' + Date.now() + '.bak')
          existing.layout = layout
          existing.body = row.body.trim()
          existing.partial = false
          existing.summary = existing.body.slice(0, 150)
          delete existing.ai
          delete existing.excerpt
          save()
          return { id: existing.id, ...media.stats(layout) }
        }
        return { existing: true, id: existing.id }
      }
      const topic = row.topic ? find('topics', row.topic) : null
      const id = randomUUID()
      db.archive.unshift({
        id,
        url,
        title: row.title.trim(),
        body: row.body.trim(),
        ...(layout ? { layout } : {}),
        account: str(row.account) ? row.account.trim().slice(0, 100) : '',
        ...(row.partial ? { partial: true } : {}),
        published: Number.isFinite(row.published) ? row.published : 0,
        task: '微信公众号',
        summary: row.body.trim().slice(0, 150),
        date: dayKey(),
        topic: topic?.id || '',
        topicName: topic?.name || '',
      })
      save()
      return { id, partial: !!row.partial, ...media.stats(layout) }
    }
    if (op === 'translate') return translateBatch(texts, language, agent)
    if (op === 'x-token') return saveToken(dir, token)
    if (copyFrom) ensure(op === 'edit' && table === 'tasks' && !row.id, '复制任务必须创建新记录')
    if (op === 'edit' && table === 'tasks' && row.kind === 'wechat') {
      checkSearch(row)
      // Reuse only the original task's unchanged, previously checked publishers.
      const previous = row.id
        ? find('tasks', row.id)
        : copyFrom
        ? db.tasks.find((t) => t.id === copyFrom)
        : null
      for (const account of row.accounts) {
        if (account.mode !== 'name') continue
        if (
          previous?.kind === 'wechat' &&
          previous.accounts.some(
            (a) =>
              a.mode === 'name' &&
              a.url === account.url &&
              (!account.localFeed || account.localFeed === a.localFeed)
          )
        )
          continue
        await wechat.verify(account)
      }
    }
    if (op === 'edit' || op === 'delete') return edit(table, row, op === 'delete', members)
    if (op === 'run') return start(table, id).run.id
    if (op === 'import') {
      ensure(!busy.size, '请等待当前任务完成')
      validate(backup)
      media.restore(backup, backup.media)
      delete backup.media
      copyFileSync(file, file + '.' + Date.now() + '.bak')
      for (const run of backup.runs) if (run.status === 'running') run.status = 'interrupted'
      cache.clear()
      links.clear()
      save(backup)
      return
    }
    if (op === 'write')
      return agent(
        '写作要求：' + prompt + '。只返回可直接使用的 Markdown 文稿。原始资料：\n' + text.slice(0, 70000)
      )
    const a = article(id)
    if (op === 'read') {
      if (links.find(id)) return
      a.read = true
      save()
      return
    }
    if (op === 'content') return content(a)
    if (op === 'summary') {
      const body = await content(a)
      const answer = await agent(
        (a.partial && body === (a.excerpt || a.body) ? '仅有摘录，注明依据有限，不推测原文。' : '') +
          '用中文总结下文，先写一句结论，再分点概括论据和实践启发。使用 Markdown。补充要求：' +
          (db.tasks.find((t) => t.id === a.taskId)?.prompt || '无') +
          '\n原始资料：\n' +
          a.title +
          '\n' +
          body.slice(0, 60000)
      )
      const target = article(id)
      target.ai = answer
      if (!db.copies.includes(target)) {
        const stored = db.archive.find((b) => b.url === a.url)
        if (stored) stored.ai = answer
      }
      if (!links.find(id) || db.archive.some((b) => b.url === a.url)) save()
      return answer
    }
    if (op === 'archive') {
      ensure(!db.copies.includes(a), '个人副本已存档')
      let body = await content(a)
      const existing = db.archive.find((b) => b.url === a.url)
      if (existing) return archiveInfo(existing)
      let source = cache.get(a.id)?.layout || a.layout
      if (!source && a.wechatText) {
        source = await recoverLayout(a).catch(() => null)
        if (source?.length) body = articleText(source)
      }
      const layout = source ? await media.localize(source) : undefined
      ensure(
        links.find(id) === a || db.digests.some((d) => d.articles.includes(a)) || db.archive.includes(a),
        '资料已更改，请重新打开'
      )
      if (!db.archive.some((b) => b.url === a.url)) {
        const { wechatText, ...meta } = a
        db.archive.unshift({
          ...meta,
          ...(layout ? { layout } : {}),
          body,
          date: dayKey(),
          topicName: a.topicName || db.topics.find((t) => t.id === a.topic)?.name || '',
          partial: body === a.excerpt,
        })
        save()
        links.close(id)
      }
      return archiveInfo(db.archive.find((b) => b.url === a.url))
    }
    throw Error('未知操作')
  }
  return {
    get db() {
      return db
    },
    start,
    action,
    tick,
    backup: () => media.backup(db),
    media: (key) => media.read(key),
    snapshot: async (id) => staticPage(await (services.download || download)(article(id).url)),
  }
}
