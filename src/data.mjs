export const dayKey = (d = new Date()) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
export const clock = (d = new Date()) => d.toTimeString().slice(0, 5)
export const matches = (list, task) => list.taskIds.includes(task.id) || list.topics.includes(task.topic)
export const colors = ['#418264', '#587db5', '#c48541', '#9a72b2', '#bd6156', '#5496a1']

// Keep parser-specific settings (including nested account lists) independent.
export function taskCopy(source, tasks) {
  const draft = structuredClone(source)
  delete draft.id
  draft.enabled = false
  const names = new Set(tasks.map((t) => t.name))
  for (let i = 1; ; i++) {
    const suffix = i === 1 ? ' · 副本' : ' · 副本 ' + i
    const base = source.name
      .slice(0, 90 - suffix.length)
      .replace(/[\uD800-\uDBFF]$/, '')
      .trimEnd()
    draft.name = base + suffix
    if (!names.has(draft.name)) return draft
  }
}

export function seed() {
  const date = dayKey()
  const topics = ['AI 与大模型', '开源项目', '工程实践'].map((name, i) => ({
    id: 't' + i,
    name,
    color: colors[i],
  }))
  const tasks = [
    [
      'Anthropic Engineering',
      'https://www.anthropic.com/engineering',
      0,
      'links',
      'a[href*="/engineering/"], a[href^="/research/"]:not([href^="/research/team/"])',
    ],
    ['OpenAI Blog', 'https://openai.com/news/rss.xml', 0, 'feed'],
    ['Hugging Face', 'https://huggingface.co/blog/feed.xml', 0, 'feed'],
    ['GitHub Trending', 'https://github.com/trending', 1, 'github'],
    ['Simon Willison', 'https://simonwillison.net/atom/everything/', 2, 'feed'],
    ['Cloudflare Blog', 'https://blog.cloudflare.com/rss/', 2, 'feed'],
    ['GitHub Blog', 'https://github.blog/feed/', 2, 'feed'],
  ].map(([name, url, i, kind, selector = ''], j) => ({
    id: 's' + j,
    name,
    url,
    topic: topics[i].id,
    kind,
    selector,
    prompt: '',
    limit: 2,
    enabled: false,
    time: '08:00',
  }))
  const list = {
    id: 'l0',
    name: 'Daily Tech Digest',
    time: '08:00',
    enabled: false,
    taskIds: [],
    topics: topics.map((t) => t.id),
  }
  const articles = [
    [
      0,
      '构建高效 AI Agent，Anthropic 的五种实践模式',
      'https://www.anthropic.com/engineering/building-effective-agents',
      '从提示链、路由到并行执行，Anthropic 拆解了五种常用的工作流模式。先用简单、可组合的步骤解决问题，再判断哪些环节值得交给自主智能体。',
    ],
    [
      1,
      '从反馈中学习：让语言模型更好地遵循指令',
      'https://openai.com/index/instruction-following/',
      'InstructGPT 如何用人类示范和偏好排序改进回答？实验发现，在遵循用户意图这件事上，参数量更小的模型也能赢得评审者的青睐。',
    ],
    [
      2,
      '用 1.8B 参数的 SmolVLM 在本地读懂图像',
      'https://huggingface.co/blog/smolvlm',
      'Hugging Face 介绍了轻量视觉语言模型的设计与取舍，以及如何在有限的显存下完成图像问答和文档理解。',
    ],
    [
      3,
      'Ollama：在本地运行和管理大语言模型',
      'https://github.com/ollama/ollama',
      '从下载模型到在终端对话，再到接入本地 API，Ollama 把模型管理收进了一组简短的命令。',
    ],
    [
      3,
      'SQLite 的向量搜索扩展 sqlite-vec',
      'https://github.com/asg017/sqlite-vec',
      '这个用 C 编写的扩展让 SQLite 可以存储和检索向量，为本地笔记和离线搜索提供轻量的实现路径。',
    ],
    [
      4,
      '如何把大型项目拆成可以验证的小步骤',
      'https://simonwillison.net/2025/Mar/11/using-llms-for-code/',
      'Simon Willison 分享使用大模型写代码的过程，重点是提供可复现的上下文、反复测试，以及对最终结果负责。',
    ],
    [
      5,
      'Pingora：Cloudflare 为什么用 Rust 重写代理服务',
      'https://blog.cloudflare.com/how-we-built-pingora-the-proxy-that-connects-cloudflare-to-the-internet/',
      '通过重新设计并发模型和连接池，Cloudflare 提高了连接复用率，并降低了维护代理服务的成本。',
    ],
    [
      6,
      '从 GitHub 远程开发环境看工程效率',
      'https://github.blog/engineering/engineering-principles/githubs-engineering-team-moved-codespaces/',
      'GitHub 团队讲述了迁移到 Codespaces 的过程，以及如何用预构建环境缩短新成员第一次运行项目的时间。',
    ],
  ].map(([n, title, url, summary], i) => ({
    id: 'a' + i,
    title,
    url,
    summary,
    task: tasks[n].name,
    topic: tasks[n].topic,
    taskId: tasks[n].id,
  }))
  return {
    version: 1,
    topics,
    tasks,
    lists: [list],
    drafts: [],
    archive: [],
    folders: [],
    copies: [],
    runs: [],
    digests: [
      {
        id: 'demo',
        demo: true,
        name: list.name,
        date,
        time: '08:00',
        listId: list.id,
        articles,
        lead: '今天的阅读从如何构建可靠的 AI Agent 开始。Anthropic 总结了五种工作流模式，OpenAI 回顾了人类反馈如何改善模型表现。开源社区里，Ollama 和 sqlite-vec 为搭建本地知识库提供了两块实用的积木。',
      },
    ],
  }
}

// Shared by the form, the local example and the X collector.
export function topicURL(query) {
  return (
    'https://x.com/search?q=' +
    encodeURIComponent(query.trim() + ' -filter:retweets') +
    '&src=typed_query'
  )
}
export const harnessTask = {
  name: 'X 热门 · #harness',
  kind: 'x-topic',
  query: '#harness',
  url: topicURL('#harness'),
  topic: '',
  selector: '',
  limit: 5,
  hours: 24,
  time: '08:30',
  enabled: false,
  prompt:
    '用中文概括作者观点和证据，指出与 AI Agent、测试或开发工具的关系。若与软件无关，明确标注。不要补写原文没有的数据。',
}
export function popularity(post) {
  const m = post.public_metrics || {}
  return (
    (m.like_count || 0) +
    (m.retweet_count ?? m.repost_count ?? 0) +
    (m.reply_count || 0) +
    (m.quote_count || 0)
  )
}
export function rankPosts(posts, limit) {
  const unique = new Map()
  for (const post of posts) {
    if (
      !/^\d+$/.test(post.id) ||
      !post.text ||
      !post.public_metrics ||
      (post.referenced_tweets || post.referenced_posts)?.some((r) =>
        ['retweeted', 'reposted'].includes(r.type)
      )
    )
      continue
    if (!unique.has(post.id)) unique.set(post.id, post)
  }
  return [...unique.values()]
    .sort(
      (a, b) => popularity(b) - popularity(a) || String(b.created_at).localeCompare(String(a.created_at))
    )
    .slice(0, limit)
}

export const wechatDirectory = 'https://wechat2rss.xlab.app/list/all.html'
export const wechatDefaults = [
  ['机器之心', '51e92aad2728acdd1fda7314be32b16639353001'],
  ['量子位', '7131b577c61365cb47e81000738c10d872685908'],
  ['腾讯技术工程', '9685937b45fe9c7a526dbc32e4f24ba879a65b9a'],
].map(([name, id]) => ({ name, url: 'https://wechat2rss.xlab.app/feed/' + id + '.xml' }))

export function wechatArticleURL(raw) {
  const url = new URL(raw)
  if (
    url.origin !== 'https://mp.weixin.qq.com' ||
    url.username ||
    url.password ||
    !(
      /^\/s\/[\w-]+\/?$/.test(url.pathname) ||
      (url.pathname === '/s' && url.searchParams.get('__biz') && url.searchParams.get('mid'))
    )
  )
    throw Error('请粘贴 https://mp.weixin.qq.com/s 开头的微信文章链接')
  url.hash = ''
  // Only retain article identifiers, never share parameters or session tokens.
  if (url.pathname === '/s') {
    const keep = new URLSearchParams()
    for (const key of ['__biz', 'mid', 'idx', 'sn']) {
      if (url.searchParams.has(key)) keep.set(key, url.searchParams.get(key))
    }
    url.search = keep.toString()
  } else url.search = ''
  return url.href
}

// The search URL is derived locally. A task can never substitute a different host.
export function wechatByName(input) {
  const name = input.trim()
  return {
    name,
    mode: 'name',
    url: 'https://www.sogou.com/iweixin?tab=weixin_vertical&query=' + encodeURIComponent(name),
  }
}
export const wechatResultURL = (account, title) => wechatByName(account + ' ' + title).url
export const accountKey = (name) => name.normalize('NFKC').replace(/\s+/g, '').toLowerCase()

export function wechatNameIssue(input) {
  const name = input.trim()
  if (!name || name.length > 100 || !/[\p{L}\p{N}]/u.test(name) || /[\p{Cc}\p{Cf}]/u.test(name))
    return '请输入公众号全名，不能只填符号或包含不可见字符'
  if (/^(?:[a-z]+:\/\/|www\.|mp\.weixin\.qq\.com\/)/i.test(name))
    return '请填写公众号全名。微信文章链接可在「导入单篇」中使用'
  return ''
}

export function wechatSummary(items) {
  const excerpts = items.filter((a) => a.partial).length
  const counts = new Map()
  for (const a of items) counts.set(a.account, (counts.get(a.account) || 0) + 1)
  const totals = [
    items.length > excerpts && items.length - excerpts + ' 篇全文',
    excerpts && excerpts + ' 篇摘录',
  ].filter(Boolean)
  return (
    '收录 ' +
    totals.join('、') +
    '（' +
    [...counts].map(([name, n]) => name + ' ' + n + ' 篇').join('、') +
    '）'
  )
}

// Optional public searches are separate from the private, local article filter.
export function extraSearches(account) {
  return [
    ...new Set(
      (account.supplement || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  ]
}
export function titleKey(value) {
  return accountKey(value).replace(/[^\p{L}\p{N}]/gu, '')
}
export const localWechatFeed = /^http:\/\/127\.0\.0\.1:8080\/feeds\/[1-9]\d{0,17}\.xml$/

// Suggest an editable short phrase, excluding a repeated publisher prefix.
export function titleFragment(title, name) {
  const clean = title.replace(/[.…]+$/u, '').trim()
  const text = clean.toLowerCase().startsWith(name.toLowerCase())
    ? clean.slice(name.length).trim()
    : clean
  const parts = text.split(/[，,。！？!?:：|｜]/u).map((s) => s.trim())
  return parts.find((s) => titleKey(s).length >= 4) || text || clean
}
