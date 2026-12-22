# 拾页技术架构设计

[项目首页](../README.md) · [产品使用手册](user-guide.md) · [#harness 配置实例](user-guide.md#harness)

本文描述仓库中已实现的单用户版本。核心约束是**一份数据目录由一个 Node.js 进程写入**。浏览器与 macOS 桌面窗口是同一服务的客户端。抓取、调度、模型调用和持久化均在服务端执行，客户端负责交互、分组、检索和导出。

## 1. 系统边界

```mermaid
flowchart LR
  subgraph Local["用户电脑"]
    UI["React 工作台"]
    Mac["macOS 宿主"]
    API["Node.js 回环 HTTP 服务"]
    Work["工作区与调度器"]
    Parse["抓取器与站点脚本"]
    X["X 话题搜索"]
    CLI["Claude Code 子进程"]
    JSON[("daybook.json")]
    Mac -->|承载界面| UI
    UI -->|状态和操作| API
    API --> Work
    Work --> Parse
    Work --> X
    Work -->|标准输入| CLI
    Work --> JSON
    Work --> Media[("media/ 本地图片")]
  end
  Parse --> Web["网页、订阅源、RSSHub"]
  X --> Search["X Recent Search"]
  CLI --> Model["用户配置的模型服务"]
  Mac -->|独立网页视图| Web
```

| 模块 | 职责与入口 |
| --- | --- |
| [Desktop.swift](../Desktop.swift) | 管理窗口和服务生命周期，隔离本机 UI 与第三方网页，处理原生下载和文件选择。 |
| [src/app.jsx](../src/app.jsx) | 页面导航、配置表单、阅读和写作、搜索、资料库、备份。React 本地状态配合 HTTP 轮询。 |
| [server.mjs](../server.mjs) | 静态资源白名单、请求校验、状态查询、操作分发、定时器。 |
| [src/workspace.mjs](../src/workspace.mjs) | 工作区状态、校验、执行记录、任务编排、正文缓存、导入与原子替换。 |
| [src/data.mjs](../src/data.mjs) | 本地日期、清单匹配、初始化数据、X 模板和排序函数，供浏览器和服务端复用。 |
| [src/fetch.mjs](../src/fetch.mjs) | HTTP 下载、地址检查、链接发现、订阅解析、正文提取及脚本加载。 |
| [src/x-topic.mjs](../src/x-topic.mjs) | X 令牌读取、近期搜索、作者映射和帖子标准化。 |
| [src/agent.mjs](../src/agent.mjs) | 调用本机 Claude Code、解析批量摘要、处理超时和返回格式异常。 |

### 启动和退出

- **浏览器版**　`npm start` 调用 [build.mjs](../build.mjs) 将 JSX 打包到 `public/app.js`，再监听 `127.0.0.1:4317`。可用 `PORT` 修改独立服务端口。
- **桌面版**　[mac-build.sh](../mac-build.sh) 预构建前端、编译 Swift、生成图标并本地签名。应用先检查默认端口的 `/health`，若已有就绪的 Daybook 则复用。否则运行 [启动拾页.command](../启动拾页.command) 的 `--service` 分支，以 `--prebuilt` 启动服务，缺少前端产物时才重新构建。
- **退出**　桌面宿主仅终止自己启动的服务。独立启动的服务继续运行。没有后台守护进程或系统级计划任务。
- **渲染**　桌面端本地 WKWebView 负责界面，通过消息桥传递阅读区位置和 URL。原网页由另一个 WKWebView 加载。浏览器端使用沙箱 iframe，并提供外部打开和纯净阅读入口。

## 2. 从计划触发到生成简报

```mermaid
sequenceDiagram
  participant U as 工作台
  participant W as 工作区
  participant F as 来源适配器
  participant C as Claude Code
  participant D as 本地 JSON
  alt 用户手动触发
    U->>W: POST /action 运行清单或任务
  else 服务启动或每 20 秒检查
    W->>W: tick 检查本地日期、时间与历史记录
  end
  W->>W: 展开任务集合并检查 busy
  W->>D: 保存 running 记录
  opt 手动请求
    W-->>U: 返回运行 ID
  end
  loop 依次处理清单中的每个任务
    W->>F: 抓取网页或搜索 X
    F-->>W: 文章数组或来源错误
    opt 取得文章
      W->>C: 任务提示词与文章批次
      C-->>W: 摘要数组或错误
      W->>W: 保留摘要，失败时改用摘录
    end
    W->>W: 追加任务日志
  end
  opt 至少取得一篇文章
    W->>C: 合并标题与摘要生成今日要点
    C-->>W: 要点或错误
  end
  W->>D: 写入最终状态与简报
  U->>W: GET /state
  W-->>U: 返回最新工作区
```

### 调度不变量

1. `tick(now)` 在初始化后立即运行，以后每 20 秒执行。按本机日期和 `HH:mm` 比较。只检查当天已到时间、已启用且未在执行的目标。没有匹配任务的清单会跳过。
2. 同一目标在当日已有开始时间不早于计划时间的记录时，跳过自动运行。`interrupted` 例外。手动运行也写同一类记录，因此到点前的试跑不会抵扣稍后的定时运行。
3. 清单按 `taskIds` 直接命中或 `topics` 包含任务所属专题来筛选任务表。每个任务最多进入本次清单一次。任务的 `enabled` 仅控制其独立计划。不同任务即使抓到同一 URL，也可能分别出现在简报中。
4. `busy` 以目标 ID 阻止同一目标并发启动。单次清单内串行执行，不同清单和独立任务之间没有全局队列。共享任务可能被多个运行分别调用。
5. 服务重启或导入时，遗留的 `running` 变为 `interrupted`。符合补跑条件时从头执行，不续接未完成的批次。

| 最终状态 | 判定与输出 |
| --- | --- |
| `done` | 无任务级错误日志。公众号搜索成功但没有匹配项也记为完成。具体来源的部分候选链接仍可能被丢弃。 |
| `partial` | 有文章，但至少一次来源、批量摘要或要点生成报错。保留可用内容。 |
| `failed` | 未取得文章或执行出现未处理异常。正常处理完但零结果的清单保留空简报和原因，零结果的独立任务仅保留运行记录。 |
| `interrupted` | 上次服务结束前未完成。用户可在运行记录中重新运行仍存在的目标。 |

## 3. 来源适配与内容生命周期

### 通用网页

`download` 支持 HTTP(S)，拒绝 URL 内嵌用户名和密码。对解析得到的 IP 做地址检查并固定本次连接使用的地址，重定向目标重新检查。最多跟随 5 次重定向，每次 HTTP 请求使用 18 秒超时信号，响应体上限为 6,000,000 字节。

`discover` 先选择同名站点脚本，再识别 RSS、Atom、GitHub、列表链接或单篇网页。`collect` 解析相对 URL、去掉片段标识并在任务内去重。任务上限为 1–10 篇，最多尝试上限加 2 个不同链接。普通页面不运行站点 JavaScript。

正文提取使用 Cheerio 移除脚本、导航等元素。手动指定选择器时取首个匹配，否则结合 Readability、LinkeDOM 和页面主体元素提取。正文过短或疑似验证页面会报错。有订阅摘录可用时，抓正文失败可降为 `partial: true` 的文章。**文章的摘录状态与整次运行的 partial 状态是两个独立概念。**

<a id="parsers"></a>

### 站点解析器接口

启动时枚举 `parsers/` 下的 `.mjs`，文件名仅含字母、数字、下划线和短横线。文件名去掉扩展名即任务的 `kind`。避免与 `auto`、`links`、`feed`、`page`、`twitter`、`x-topic` 等内置类型重名。

脚本默认导出同步或异步函数。输入为 `{ html, url, $, limit }`，其中 `$` 是加载了当前页面的 Cheerio。返回数组，每项应有 `url`，推荐提供 `title`。若有 `body` 会跳过二次请求，`excerpt` 供请求失败时使用。具体实现见 [GitHub 解析器](../parsers/github.mjs)。

```js
export default function parse({ $, limit }) {
  return $('main article').slice(0, limit).map((_, row) => ({
    url: $(row).find('h2 a').attr('href'),
    title: $(row).find('h2').text().trim(),
    excerpt: $(row).find('p').first().text().trim()
  })).get()
}
```

脚本与服务在同一 Node.js 进程执行，具有本机用户权限。只安装可信代码。修改后重启服务。备份引用了缺失的脚本时，校验会拒绝加载，需先迁移脚本。

### 微信公众号

[微信适配器](../src/wechat.mjs)为预览和定时任务提供同一个搜索入口。任务类型为 `wechat`，保存 `accounts[]`、`query` 和 `limit`，主地址与首个账号一致。一次读取 1–6 个账号，关键词在本机按空格拆分，所有词都要命中。按链接去重并按发布时间倒序保留 1–10 篇。目录缓存 6 小时，搜索结果、正文和订阅内容缓存 10 分钟，最多保留 16 项。并发请求共用同一个 Promise，失败时移除缓存。

- **名称**。带 `mode: 'name'` 的账号使用固定的搜狗微信入口，按名称构造并校验 URL。[搜索页解析器](../src/wechat-search.mjs)解析结果卡片，过滤非微信文章链接、发布者不符的文章和重复项，最多尝试读取前 10 个匹配候选。正文可读时再次核对公众号署名。遇到微信验证页时暂停自动读取微信原文 10 分钟。只有搜索摘录时保留 `partial` 标记，并给预览、简报和运行日志标注范围。
- **RSS**。旧账号沿用 [Wechat2RSS 公开目录](https://wechat2rss.xlab.app/list/all.html)的 XML 地址，逐源检查前 50 项，解析 `content:encoded` 或 `content`。不同账号可以采用不同来源。

优先保存规范化的微信原文链接。搜狗返回的临时微信地址只在内存中使用，找不到永久链接时保存按账号和标题回搜的地址，禁止将搜索页当作正文补全。简报记录 `account`、`published`、`wechatText` 和可用的版式。补全已存档摘录前备份本地数据，保留文章 ID 和专题。

Mac 版经 [WechatCapture.swift](../WechatCapture.swift) 打开临时 WebKit 窗口。搜索与正文分别限制到指定的搜狗和微信域名。此窗口不共享其他浏览器的登录态，不注册工作台消息桥。用户手动验证并点击提取后，隔离脚本仅读取结果卡片或选定文章的标题、账号和正文。列表走与自动搜索相同的解析器，文章走现有图文存档流程，无需桌面辅助功能权限。

### X 话题热门

`twitter` 用于作者订阅，主页转换为 RSSHub 的用户路由。`x-topic` 单独调用 [X 近期搜索接口](https://docs.x.com/x-api/posts/search-recent-posts)。前者不提供按话题互动数排名，后者不依赖 RSSHub。

| 步骤 | 实现 |
| --- | --- |
| 输入 | `query` 最多 400 个字符，`hours` 为 24、72 或 168，`limit` 为 1–10。`url` 由关键词构造，用于浏览器预览。 |
| 查询 | 在关键词后附加 `-is:retweet`，按相关性取一页最多 20 条候选。7 天窗口留出 1 分钟边界余量。请求作者、发帖时间、互动数据和长帖内容。 |
| 排序 | `rankPosts` 按帖子 ID 去重，排除转推和缺失必要数据的记录。`popularity` 累加点赞、转发、回复及引用数，按总数降序、时间降序取前 N。 |
| 标准化 | 生成原帖链接、作者与正文标题，保存 `interactions`、`postedAt` 和 `postText`。摘要与今日要点复用通用流程。 |
| 异常 | 缺少令牌时本地返回提示。授权失败、限流、空结果或缺少互动指标时记录错误。离线试算复用排序函数，其样本不会进入生产运行。 |

令牌优先读取 `X_BEARER_TOKEN`，其次读取数据目录中的 `x-bearer-token`。设置页新建的凭据文件权限为 `0600`，内容仍为明文。请求固定发往 `api.x.com`，禁止自动重定向。`/state` 仅返回是否配置的布尔值，导出 JSON 不包含该凭据，调用 Claude Code 时移除子进程环境中的 `X_BEARER_TOKEN`。

### 文章与存档

工作区将正文和版式暂存在最多 100 项的内存 Map 中。简报保留文章元数据、摘要及可用的 `layout`，以便重启后存档仍能保留结构。微信正文、来源摘录和 X 帖子文本另存为文本字段。读取正文时依次考虑已存档的同 URL 正文、微信正文、帖子文本、完整缓存、作者订阅摘录，再尝试重新下载。下载失败时仍可使用已有摘录。

点击存档后按 URL 去重，写入当日日期和正文。按日期和专题划分的目录仅由客户端渲染。网页内容可能在首次阅读和重新抓取之间变更。需要可重复查阅时应尽早存档。

[正文解析](../src/article.mjs)把 HTML 转成受限的语义节点树。代码块保留换行和缩进，图片解析懒加载属性、响应式候选和相对地址。[存档阅读器](../src/archive.jsx)按节点创建 React 元素，不执行源站脚本。手动微信提取把正文 HTML 交给同一解析器处理。旧存档补全按文章 URL 匹配公众号订阅内容，缺失时再尝试原始页面，成功替换前写入备份。

[图片存储](../src/media.mjs)复用网页下载器的公网地址和重定向检查。单张图片上限 12 MiB，按文件头识别栅格格式。每次存档最多处理 120 个不同的图片地址，并发数为 3，新图片总计不超过 64 MiB。图片按 SHA-256 摘要命名，写入数据目录下的 `media/`，重复图片共用一个文件。失败时保留来源地址和替代文字供重试。正常状态轮询不传输这些图片文件。

JSON 备份按引用收集图片并以 Base64 存入 `media` 字段。导入时检查结构、图片摘要及格式，再恢复文件和工作区。手动迁移须携带 `daybook.json` 和 `media/`。仍支持没有版式字段的旧备份。

### 翻译和原文恢复

[阅读翻译控制器](../src/reader-translation.jsx) 负责目标语言、批次进度、视图切换和会话缓存。不同视图共用 [分批与校验逻辑](../src/translation.mjs)。每批最多 42 个文本片段、4,200 个 UTF-16 单元。服务检查语言白名单和返回数组的长度、元素类型，避免错行覆盖。已完成的批次按语言及原文复用，译文不写入工作区 JSON。

- macOS 使用带回复的 WKScriptMessageHandler 和独立的 WKContentWorld。构建阶段将 [文本节点操作](../src/page-text.mjs) 打入应用资源。仅本地工作台主框架可发起收集、应用和恢复请求。模型输出写入文本节点，不当作 HTML 执行。节点已变更或导航后旧请求失效。
- 浏览器版保留原始跨域 iframe。点击翻译后，服务根据文章 ID 抓取公开网页，去掉脚本、表单及可执行属性，返回禁止脚本的同源沙箱 iframe。控制器在静态副本中复用同一文本节点算法。恢复时移除副本并显示原始 iframe。
- 纯净阅读按标题和段落翻译。图文存档只翻译正文文本节点，跳过代码与图片。停止操作会使当前请求失效，不再提交后续批次，已经启动的 CLI 子进程可继续运行到结束或超时。

## 4. Claude Code 调用边界

`ask` 通过 `spawn` 启动本机 CLI。工作目录为系统临时目录，提示词经标准输入传递，输出从标准输出读取。使用 `-p`、空工具列表、`--strict-mcp-config`、`--no-session-persistence` 和用户级配置。每次调用超时 120 秒。系统提示要求将来源内容视作不可信资料。

| 调用点 | 输入上限 | 返回与失败处理 |
| --- | --- | --- |
| 每任务批量摘要 | 每篇正文前 11,000 个 JS 字符串单位 | 校验 JSON 字符串数组长度和非空项。失败时用每篇正文前 150 个单位生成摘录。 |
| 今日要点 | 标题和摘要合计前 45,000 | 失败时拼接前 3 条摘要各 75 个单位。 |
| 阅读翻译 | 每批 4,200 个单位 | 逐项校验 JSON 数组，失败保留原文。 |
| 侧栏详细总结 | 正文前 60,000 | 结果写回文章及已有同 URL 存档，失败则向界面返回错误。 |
| AI 辅写 | 稿件标题和正文合计前 70,000 | 返回 Markdown 建议，由用户选择是否追加。 |

以上截断按 JavaScript `String.slice` 计算，与模型 token 数不同。一次成功取得 K 个任务批次的运行通常调用 K 次摘要加 1 次要点。正文解析本身不需要模型。模型服务的网络、授权和费用依赖用户的 Claude Code 配置。

## 5. 数据模型与一致性

[初始化数据](../src/data.mjs) 和 [校验逻辑](../src/workspace.mjs) 定义 `version: 1` 的 JSON。每张表均为数组，表内 ID 唯一。导入时校验版本、表结构、字段类型、URL 和可用解析器等。

| 表 | 关键关系 |
| --- | --- |
| `topics` | 专题名称和颜色。删除专题会移除清单引用并将当前任务移至未分类。 |
| `tasks` | `topic` 是单个专题 ID 或空串。记录解析方式、上限、提示词和独立定时。 |
| `lists` | `taskIds[]` 和 `topics[]` 保存选择条件，运行时展开。 |
| `runs` | `table + target` 指向清单或任务，`logs` 保存进度及错误，`digest` 指向结果。 |
| `digests` | `runId` 关联运行，`listId` 保存触发目标 ID，单任务简报中它也是任务 ID。`articles[]` 内嵌当时的文章信息。 |
| `archive` | 正文快照按 URL 去重，日期取首次存档日，保留当时的专题信息。 |
| `folders` | 个人空间目录树。通过 `parentId` 指向上级，空串表示根目录。重命名保留 ID。 |
| `copies` | 文章快照。独立 ID，`folderId` 表示位置，`sourceId` 记录系统存档 ID，`copiedOn` 记录复制日期。 |
| `drafts` | 保存 Markdown、标题和更新时间。`date` 使用最后一次保存的本地日期。 |

[个人空间](../src/personal.mjs)校验父目录、循环引用、同级名称，以及每个目录内的来源 ID 唯一性。旧版数据缺少的表在加载时补为空数组。复制时深拷贝文章内容，图片通过摘要共享，备份收集两个空间的图片引用并去重。读取、AI 总结、导出和修复按副本 ID 定位。删除目录时核对目录和副本数量，确认后只移除指定子树。

`folderTree` 通过 ID 索引把文件夹与副本组装成树，从叶子向根汇总篇数，保留同级顺序。[个人空间视图](../src/personal.jsx)只渲染展开的分支，按资料库路径将折叠的目录 ID 保存到本机 `localStorage`，不改变备份格式。新建、复制、移动和搜索定位时自动展开目标路径，保留其他分支的折叠状态。

工作区在内存中维护状态。每次保存先将完整 JSON 同步写到同目录 `daybook.json.tmp`，再通过重命名替换正式文件。此设计方便迁移，但没有跨进程锁、增量写入或事务日志。不同端口的服务也不能同时写同一个数据目录。

恢复时禁止有抓取任务正在执行。先校验备份，再保留 `daybook.json.<时间戳>.bak`，标记中断记录、清空内存缓存并替换正式文件。该流程不会迁移凭据、解析脚本或旧备份。

## 6. 本地接口

| 方法与路径 | 用途 |
| --- | --- |
| `GET /health` | 返回 `app` 与 `ready`。仅用于判断服务就绪，不检查模型授权。 |
| `GET /snapshot/{id}` | 仅限同源 iframe 请求。按已有文章 ID 返回静态副本，供浏览器网页翻译。 |
| `GET /state` | 返回工作区以及版本、数据路径、解析器名称和 X 配置状态。空闲时约 25 秒轮询一次，运行中约 1.8 秒一次。 |
| `GET /export` | 下载含本地图片的工作区 JSON 备份。 |
| `GET /media/{sha256}` | 按图片摘要读取本地二进制文件。 |
| `POST /action` | 接收 JSON 操作。要求 `Content-Type: application/json` 和 `X-Daybook: 1`。请求体上限 256 MiB。 |

```json
{
  "op": "run",
  "table": "lists",
  "id": "l0"
}
```

示例中的 `l0` 为内置清单 ID。真实调用会触发抓取并可能消耗额度。成功响应的 `result` 为运行 ID，客户端通过 `/state` 跟踪结果。无返回值的操作响应为空对象。业务错误通常返回 HTTP 400 和 `error`。

| 操作 | 主要入参 | 效果 |
| --- | --- | --- |
| `edit` / `delete` | `table, row`，专题可附 `members` | 修改任务、专题、清单或稿件。 |
| `folder-create` / `folder-rename` / `folder-delete` | 名称、上级 ID，或目标 ID 与确认数量 | 在个人空间新增、重命名或删除目录树。 |
| `article-copy` / `copy-move` / `copy-remove` | 文章来源或副本 ID，目标 `row.folderId`，可选 `row.newName` | 从系统空间复制、移动或删除个人副本。可同时新建目标目录。 |
| `run` | `table, id` | 异步启动目标。 |
| `read` / `content` / `summary` / `archive` | 文章 `id` | 标为已读、取正文、生成侧栏总结、保存快照。 |
| `repair` / `markdown` | 存档 `id` | 补全旧版图文或重试图片，导出含内嵌图片的 Markdown 正文。 |
| `translate` | `texts, language` | 返回同序译文数组，不改变文章。 |
| `write` | `prompt, text` | 返回写作建议。 |
| `import` | `backup` | 完整恢复工作区。 |
| `wechat-directory` / `wechat-search` | 目录无需参数，搜索使用 `row.accounts, row.query, row.limit` | 返回账号列表或匹配文章和来源警告，预览不落盘。 |
| `wechat-results` / `wechat-original` | 手动搜索的账号和结果卡片，或文章 ID | 缓存验证后的结果，或取当前可用的阅读地址。 |
| `wechat-fetch` / `wechat-save` | `row.url`，保存时附标题、正文、账号和专题 | 提取微信单篇文本，或按链接去重存档。 |
| `x-token` | `token` | 保存本地令牌，空串清除文件内容。环境变量优先时拒绝从界面覆盖。 |

服务校验 Host 与请求携带的 Origin，写入操作还要求自定义请求头。界面用 DOMPurify 清洗 Markdown 渲染结果。当前没有多用户鉴权，任何有本机访问权限的进程都可能读取工作区。请勿将服务直接暴露在公网。

## 7. 验证和运维

- `npm test` 运行[工作区测试](../test/daybook.test.mjs)、[个人空间测试](../test/personal.test.mjs)、[图文存档测试](../test/archive.test.mjs)、[公众号测试](../test/wechat.test.mjs)、[按名称搜索测试](../test/wechat-name.test.mjs)、[翻译测试](../test/translation.test.mjs)和 [X 话题测试](../test/x-topic.test.mjs)。用临时数据目录、模拟来源及模型响应验证调度、去重、失败处理、存档、迁移、互动排序与凭据隔离。测试不会证明线上账号有接口权限。
- `npm run doctor` 检查本机构建、缓存、存储、脚本、签名和 Git 隔离。运行服务后执行 `npm run doctor -- --live` 追加网络和远端只读检查。实现见 [scripts/doctor.mjs](../scripts/doctor.mjs)。
- `npm run mac` 重新生成桌面应用。本地启动日志在 `bin/startup.log`，最近一次宿主状态在 `bin/desktop-status.json`。这两个文件不进入版本库。
- `DAYBOOK_DATA` 控制数据目录，`CLAUDE_BIN` 指定 CLI，`RSSHUB_URL` 配置作者订阅实例。桌面版固定使用 4317 端口。自定义服务环境时可先在终端启动服务，再打开桌面版复用。

### 当前设计的适用范围

JSON 存储和整库轮询适合单人、中小规模的本地资料库。随着存档正文增加，同步写入、响应体积及客户端全文检索成本会同步增长。如果这些成本影响阅读体验，可优先分离正文与索引、增加分页和增量同步。引入多进程或多人访问前，需要先解决写入协调和身份验证。
