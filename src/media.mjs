import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, existsSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { images, assetKey, checkLayout, articleText } from './article.mjs'
import { downloadImage } from './fetch.mjs'

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
function mime(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > 12 * 1024 * 1024) throw Error('图片大小无效')
  const head = bytes.subarray(0, 16)
  const hex = head.toString('hex')
  if (hex.startsWith('89504e470d0a1a0a')) return 'image/png'
  if (hex.startsWith('ffd8ff')) return 'image/jpeg'
  if (/^GIF8[79]a/.test(head.toString('latin1'))) return 'image/gif'
  if (hex.startsWith('52494646') && head.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  if (['ftypavif', 'ftypavis'].includes(head.toString('latin1', 4, 12))) return 'image/avif'
  if (hex.startsWith('424d')) return 'image/bmp'
  throw Error('图片格式不受支持')
}
export function mediaStore(dir, fetchImage = downloadImage) {
  const folder = join(dir, 'media')
  const path = (key) => {
    if (!assetKey.test(key)) throw Error('无效的图片标识')
    return join(folder, key)
  }
  function read(key) {
    const bytes = readFileSync(path(key))
    return { bytes, type: mime(bytes) }
  }
  function write(bytes) {
    mime(bytes)
    const key = digest(bytes)
    if (!existsSync(path(key))) {
      mkdirSync(folder, { recursive: true, mode: 0o700 })
      const tmp = join(folder, randomUUID() + '.tmp')
      writeFileSync(tmp, bytes, { mode: 0o600 })
      renameSync(tmp, path(key))
    }
    return key
  }
  function stats(layout) {
    const list = images(layout)
    return {
      images: list.length,
      missing: list.filter((i) => !i.asset || !existsSync(path(i.asset))).length,
    }
  }
  async function localize(layout) {
    checkLayout(layout)
    const copy = structuredClone(layout)
    const groups = new Map()
    for (const img of images(copy)) {
      if (img.asset && existsSync(path(img.asset))) continue
      delete img.asset
      if (!groups.has(img.src)) groups.set(img.src, [])
      groups.get(img.src).push(img)
    }
    const queue = [...groups].slice(0, 120)
    let size = 0
    async function worker() {
      while (queue.length && size < 64 * 1024 * 1024) {
        const [url, refs] = queue.shift()
        try {
          const bytes = url.startsWith('data:')
            ? Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
            : await fetchImage(url)
          if (size + bytes.length > 64 * 1024 * 1024) continue
          const key = write(bytes)
          size += bytes.length
          for (const ref of refs) ref.asset = key
        } catch {
          /* Keep the source and alt text for a retry without losing the article. */
        }
      }
    }
    await Promise.all([worker(), worker(), worker()])
    return copy
  }
  const references = (db) =>
    new Set(
      [...db.archive, ...db.copies].flatMap((a) =>
        images(a.layout)
          .map((img) => img.asset)
          .filter(Boolean)
      )
    )
  function backup(db) {
    const media = {}
    for (const key of references(db)) {
      try {
        media[key] = read(key).bytes.toString('base64')
      } catch {
        throw Error('存档图片缺失，请先补全图片或复制整个 data 目录')
      }
    }
    return { ...db, media }
  }
  function restore(db, media) {
    for (const key of references(db)) {
      if (!media?.[key] && existsSync(path(key))) continue
      if (typeof media?.[key] !== 'string') throw Error('备份缺少存档图片')
      const bytes = Buffer.from(media[key], 'base64')
      if (digest(bytes) !== key) throw Error('备份图片损坏')
      write(bytes)
    }
  }
  function markdown(row) {
    return articleText(row.layout, (img) => {
      if (!img.asset) return ''
      const { bytes, type } = read(img.asset)
      return 'data:' + type + ';base64,' + bytes.toString('base64')
    })
  }
  return { read, stats, localize, backup, restore, markdown }
}
