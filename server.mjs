import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { workspace } from './src/workspace.mjs'
import { xToken } from './src/x-topic.mjs'
import { version } from './src/agent.mjs'
import { parsers } from './src/fetch.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
if (!process.argv.includes('--prebuilt') || !existsSync(root + 'public/app.js')) {
  const { bundle } = await import('./build.mjs')
  await bundle()
}
const dir = resolve(process.env.DAYBOOK_DATA || root + 'data')
const host = '127.0.0.1:' + (process.env.PORT || 4317)
const origin = 'http://' + host
const types = {
  '/': 'text/html',
  '/app.js': 'text/javascript',
  '/style.css': 'text/css',
  '/icon.svg': 'image/svg+xml',
  '/ridge.svg': 'image/svg+xml',
}
let store
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src https: http:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
  )
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin)) {
    res.writeHead(403).end()
    return
  }
  try {
    if (req.method === 'GET' && Object.hasOwn(types, req.url)) {
      res.setHeader('Content-Type', types[req.url] + '; charset=utf-8')
      res.end(readFileSync(root + 'public' + (req.url === '/' ? '/index.html' : req.url)))
      return
    }
    if (req.method === 'GET' && /^\/media\/[a-f0-9]{64}$/.test(req.url)) {
      try {
        const { bytes, type } = store.media(req.url.slice(7))
        res.setHeader('Content-Type', type)
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
        res.end(bytes)
      } catch {
        res.writeHead(404).end()
      }
      return
    }
    if (req.method === 'GET' && /^\/snapshot\/[a-zA-Z0-9_-]+$/.test(req.url)) {
      if (req.headers['sec-fetch-dest'] !== 'iframe' || req.headers['sec-fetch-site'] !== 'same-origin')
        return res.writeHead(403).end()
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader(
        'Content-Security-Policy',
        "sandbox allow-same-origin; default-src 'none'; style-src 'unsafe-inline' https:; img-src https: data:; font-src https: data:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'"
      )
      try {
        res.end(await store.snapshot(req.url.split('/').pop()))
      } catch {
        res.writeHead(422).end('<body data-daybook-error></body>')
      }
      return
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    if (req.url === '/health' && req.method === 'GET')
      return res.end(JSON.stringify({ app: 'daybook', ready: !!store }))
    if (req.url === '/export' && req.method === 'GET') {
      res.setHeader('Content-Disposition', 'attachment; filename="daybook.json"')
      return res.end(JSON.stringify(store.backup(), null, 2))
    }
    if (req.url === '/state' && req.method === 'GET')
      return res.end(
        JSON.stringify({ ...store.db, xReady: !!xToken(dir), versionInfo: version || '', dir, parsers })
      )
    if (
      req.method !== 'POST' ||
      req.url !== '/action' ||
      req.headers['content-type'] !== 'application/json' ||
      req.headers['x-daybook'] !== '1'
    ) {
      res.writeHead(404).end()
      return
    }
    let size = 0
    const body = []
    for await (const chunk of req) {
      size += chunk.length
      if (size > 256 * 1024 * 1024) throw Error('备份超过 256 MB，请直接迁移 data 文件')
      body.push(chunk)
    }
    const result = await store.action(JSON.parse(Buffer.concat(body).toString()))
    res.end(JSON.stringify({ result }))
  } catch (e) {
    res.writeHead(400).end(JSON.stringify({ error: e.message }))
  }
})
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? '端口已被占用，请检查 ' + origin : e.message)
  process.exit(1)
})
server.listen(Number(process.env.PORT || 4317), '127.0.0.1', () => {
  store = workspace(dir)
  console.log('拾页 Daybook · ' + origin + ' · ' + dir)
  store.tick()
  setInterval(() => store.tick(), 20000)
})
