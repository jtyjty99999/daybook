// Store only a small tree of semantic elements. Page attributes and active HTML
// never reach the reader, including via a restored backup.
const tags = new Set(
  'p div section article h1 h2 h3 h4 h5 h6 blockquote strong b i em u s del sub sup mark ul ol li dl dt dd figure figcaption table caption thead tbody tfoot tr th td hr br a details summary kbd'.split(
    ' '
  )
)
export const assetKey = /^[a-f0-9]{64}$/
const inlineImage = /^data:image\/(?:png|gif|jpeg|webp|avif|bmp);base64,[a-z0-9+/=\s]+$/i
function address(raw, base, image = false) {
  if (typeof raw !== 'string' || !raw.trim()) return ''
  if (image && inlineImage.test(raw)) return raw
  try {
    const u = new URL(raw, base)
    if (['https:', 'http:'].includes(u.protocol) && !u.username && !u.password) return u.href
  } catch {}
  return ''
}
function imageSource(node, base) {
  const a = node.attribs
  const set =
    a['data-srcset'] ||
    a.srcset ||
    node.parent?.children?.find((n) => n.name === 'source')?.attribs?.srcset ||
    ''
  const candidates = Array.from(set.matchAll(/(\S+?)(?:\s+([\d.]+)[wx])?(?:,\s+|$)/g), (m) => [
    m[1],
    Number(m[2]) || 1,
  ])
  candidates.sort((a, b) => b[1] - a[1])
  for (const src of [
    a['data-src'],
    a['data-original'],
    a['data-lazy-src'],
    a['data-actualsrc'],
    ...candidates.map((c) => c[0]),
    a.src,
  ]) {
    const url = address(src, base, true)
    if (url) return url
  }
  return ''
}
function codeText(node) {
  if (node.type === 'text') return node.data.replace(/\u00a0/g, ' ')
  if (node.name === 'br') return '\n'
  const out = (node.children || []).map(codeText).join('')
  if (['div', 'p', 'li'].includes(node.name) && !out.endsWith('\n')) return out + '\n'
  return out
}
export function articleLayout(root, base) {
  root
    .find(
      'script,style,noscript,svg,template,nav,footer,aside,button,form,input,select,textarea,iframe,object,embed,audio,video,[hidden],.hljs-ln-numbers,.line-numbers-rows'
    )
    .remove()
  function walk(node, depth) {
    if (node.type === 'text') return [node.data.replace(/[\s\u200b]+/g, ' ')]
    if (node.type !== 'tag' || depth > 80) return []
    const tag = node.name,
      a = node.attribs
    if (tag === 'img') {
      const src = imageSource(node, base)
      return src ? [{ tag, src, alt: (a.alt || a.title || '').slice(0, 500) }] : []
    }
    if (tag === 'pre' || tag === 'code') {
      const lang =
        [a.class, node.children.find((n) => n.name === 'code')?.attribs?.class]
          .join(' ')
          .match(/(?:language-|lang-)([\w#+.-]+)/)?.[1] || ''
      return [{ tag, text: codeText(node), lang }]
    }
    const children = node.children.flatMap((n) => walk(n, depth + 1))
    if (!tags.has(tag) || (tag === 'a' && !address(a.href, base))) return children
    if (!children.length && !['br', 'hr', 'th', 'td'].includes(tag)) return []
    if (tag === 'a') return [{ tag, href: address(a.href, base), children }]
    return [{ tag, children }]
  }
  return (root.is('pre,code,img,table') ? root.get() : root.contents().get()).flatMap((n) => walk(n, 0))
}

export function checkLayout(nodes, depth = 0) {
  if (!Array.isArray(nodes) || depth > 82) throw Error('文章结构无效')
  for (const n of nodes) {
    if (typeof n === 'string') continue
    if (!n || typeof n !== 'object') throw Error('文章元素无效')
    if (n.tag === 'img') {
      if (
        typeof n.src !== 'string' ||
        !n.src ||
        address(n.src, undefined, true) !== n.src ||
        typeof n.alt !== 'string' ||
        (n.asset !== undefined && !(typeof n.asset === 'string' && assetKey.test(n.asset)))
      )
        throw Error('图片引用无效')
    } else if (n.tag === 'code' || n.tag === 'pre') {
      if (typeof n.text !== 'string' || typeof n.lang !== 'string' || !/^[\w#+.-]*$/.test(n.lang))
        throw Error('代码块无效')
    } else {
      if (!tags.has(n.tag) || (n.tag === 'a' && (!n.href || address(n.href) !== n.href)))
        throw Error('文章标签无效')
      checkLayout(n.children, depth + 1)
    }
  }
}
export function images(nodes) {
  const result = []
  function visit(list) {
    for (const n of list) {
      if (n.tag === 'img') result.push(n)
      else if (n.children && tags.has(n.tag)) visit(n.children)
    }
  }
  visit(nodes || [])
  return result
}
export function prose(nodes) {
  return nodes.flatMap((n) =>
    typeof n === 'string' ? (n.trim() ? [n.trim()] : []) : tags.has(n.tag) ? prose(n.children) : []
  )
}

export function articleText(nodes, imageURI) {
  const md = !!imageURI
  const tick = String.fromCharCode(96)
  function render(n) {
    if (typeof n === 'string') return md ? n.replace(/([\\*_\x60[\]<>])/g, '\\$1') : n
    const { tag } = n
    if (tag === 'img') {
      if (!md) return n.alt ? ' ' + n.alt + ' ' : ''
      const uri = imageURI(n)
      const alt = n.alt.replace(/[[\]\n]/g, ' ')
      return uri ? '\n\n![' + alt + '](' + uri + ')\n\n' : '\n\n[图片未保存 ' + alt + ']\n\n'
    }
    if (tag === 'pre' || tag === 'code') {
      if (!md) return tag === 'pre' ? '\n\n' + n.text + '\n\n' : n.text
      const width = (n.text.match(/\x60+/g) || []).reduce(
        (max, s) => Math.max(max, s.length + 1),
        tag === 'pre' ? 3 : 1
      )
      const fence = tick.repeat(width)
      return tag === 'pre'
        ? '\n\n' + fence + n.lang + '\n' + n.text + (n.text.endsWith('\n') ? '' : '\n') + fence + '\n\n'
        : fence + ' ' + n.text + ' ' + fence
    }
    const s = n.children.map(render).join('')
    if (tag === 'br') return '\n'
    if (tag === 'hr') return md ? '\n\n---\n\n' : '\n\n'
    if (tag === 'td' || tag === 'th') return s + (md ? ' | ' : '\t')
    if (tag === 'tr') return (md ? '| ' : '') + s.trim() + '\n'
    if (md) {
      if (tag === 'thead')
        return s + '|' + ' --- |'.repeat(Math.max(0, (s.match(/\|/g) || []).length - 1)) + '\n'
      if (tag === 'a') return '[' + s + '](<' + n.href + '>)'
      if (tag === 'strong' || tag === 'b') return '**' + s + '**'
      if (tag === 'li') return '- ' + s.trim() + '\n'
      if (/^h\d$/.test(tag)) return '\n\n' + '#'.repeat(Number(tag[1])) + ' ' + s.trim() + '\n\n'
      if (tag === 'blockquote') return '\n\n> ' + s.trim().replace(/\n/g, '\n> ') + '\n\n'
    }
    return /^(p|h\d|li|div|section|article|figure|figcaption|blockquote|ul|ol|table|dl|dd|dt)$/.test(tag)
      ? s.trim() + '\n\n'
      : s
  }
  return nodes.map(render).join('').trim()
}
