// Local checks never run a user task or submit a Claude prompt.
import { spawnSync } from 'node:child_process'
import { lookup } from 'node:dns/promises'
import { existsSync, readFileSync, writeFileSync, unlinkSync, mkdirSync, renameSync } from 'node:fs'
import { createServer } from 'node:net'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'

const root = fileURLToPath(new URL('../', import.meta.url))
process.chdir(root)
const dir = resolve(process.env.DAYBOOK_DATA || 'data')
const live = process.argv.includes('--live')
let failures = 0
function assert(ok, message) {
  if (!ok) throw Error(message)
}
async function check(name, test) {
  try {
    console.log('✓', name, (await test()) || '')
  } catch (err) {
    failures++
    console.error('✗', name, err.cause?.code || err.code || err.message)
  }
}
function exec(bin, args) {
  const r = spawnSync(bin, args, {
    encoding: 'utf8',
    timeout: 20000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  })
  if (r.error) throw r.error
  if (r.status !== 0) throw Error(bin + ' 检查失败（退出码 ' + r.status + '）')
  return r.stdout.trim()
}
function probe(path) {
  mkdirSync(path, { recursive: true, mode: 0o700 })
  const p = join(path, '.probe-' + randomUUID())
  writeFileSync(p, 'test', { flag: 'wx', mode: 0o600 })
  try {
    renameSync(p, p + '.moved')
  } finally {
    unlinkSync(existsSync(p) ? p : p + '.moved')
  }
}
await check('Node.js', () => {
  const [major, minor] = process.versions.node.split('.').map(Number)
  assert(major > 22 || (major === 22 && minor >= 13), '需要 Node.js 22.13 或更新版本')
  return process.version + ' · ' + process.arch
})
await check('npm 项目缓存', () => {
  const cache = exec('npm', ['config', 'get', 'cache'])
  probe(cache)
  return cache === resolve('.npm-cache') ? '项目内独立缓存' : '使用环境指定的缓存'
})
await check('数据目录原子写入', () => probe(dir))
await check('资料库结构', async () => {
  const { validate } = await import('../src/workspace.mjs')
  const db = join(dir, 'daybook.json')
  if (!existsSync(db)) return '尚未初始化'
  validate(JSON.parse(readFileSync(db, 'utf8')))
})
await check('前端构建', async () => {
  const { bundle } = await import('../build.mjs')
  await bundle(false)
  return process.env.ESBUILD_BINARY_PATH?.match(/darwin-(\w+)/)?.[1] || 'esbuild'
})
await check('本机 Claude Code', async () => {
  const { version } = await import('../src/agent.mjs')
  assert(version, '请检查 Claude Code 安装与 CLAUDE_BIN')
  return version
})
if (process.platform === 'darwin') {
  await check('桌面启动脚本', () => exec('zsh', ['-n', '启动拾页.command']))
  if (existsSync('拾页.app'))
    await check('macOS 应用签名', () => exec('codesign', ['--verify', '--strict', '拾页.app']))
  const status = 'bin/desktop-status.json'
  if (existsSync(status)) {
    const last = JSON.parse(readFileSync(status, 'utf8'))
    console.log('· 桌面上次记录', last.state, last.time)
  }
}
const git = existsSync('.git')
if (git) {
  await check('Git 数据隔离', () => {
    assert(exec('git', ['rev-parse', '--show-toplevel']) === process.cwd(), '项目应使用独立仓库')
    for (const name of [
      'data/daybook.json',
      '.env',
      '.npm-cache/_logs/probe',
      'bin/desktop-status.json',
      '拾页.app/Contents/Info.plist',
    ]) {
      exec('git', ['check-ignore', '-q', name])
    }
    assert(
      !exec('git', ['ls-files', '--', 'data', '.env', '.npm-cache', 'bin', '拾页.app']),
      '发现不应跟踪的本地文件'
    )
  })
}
if (live) {
  await check(
    '本机端口监听',
    () =>
      new Promise((ok, fail) => {
        const s = createServer()
        s.on('error', fail)
        s.listen(0, '127.0.0.1', () => s.close(() => ok()))
      })
  )
  const base = 'http://127.0.0.1:' + (process.env.PORT || 4317)
  await check('运行中的拾页服务', async () => {
    const r = await fetch(base + '/health', { signal: AbortSignal.timeout(3000) })
    assert(r.ok && (await r.json()).app === 'daybook', '请检查端口或重启应用')
    return base
  })
  for (const name of ['registry.npmjs.org', 'github.com', 'www.anthropic.com']) {
    await check('DNS ' + name, async () => {
      await lookup(name)
    })
  }
  await check('公开网页 HTTPS', async () => {
    const r = await fetch('https://github.com/', { method: 'HEAD', signal: AbortSignal.timeout(12000) })
    assert(r.ok, 'HTTP ' + r.status)
  })
  if (git && exec('git', ['remote']).split('\n').includes('origin')) {
    await check('Git 远程只读访问', () => {
      const refs = exec('git', ['ls-remote', '--heads', 'origin'])
      return refs ? '可读取分支' : '远端暂无分支'
    })
  }
}
console.log(failures ? '发现 ' + failures + ' 项异常' : '所选检查均通过')
process.exitCode = failures ? 1 : 0
