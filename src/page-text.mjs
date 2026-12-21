// This function also runs in an isolated WKContentWorld. Never insert model HTML.
export function pageText(doc, command, ticket, values) {
  const win = doc.defaultView
  const key = '__daybookTranslation'
  const saved = win[key]
  if (command === 'collect') {
    if (saved) pageText(doc, 'restore', saved.ticket, [])
    const nodes = []
    const root = doc.querySelector('main,[role="main"]') || doc.body
    if (!root) throw Error('请等待原网页加载完成')
    const walker = doc.createTreeWalker(root, 4)
    let size = 0,
      node
    while ((node = walker.nextNode())) {
      const parent = node.parentElement,
        value = node.nodeValue
      if (!parent || !value.trim() || !/[\p{L}]/u.test(value)) continue
      if (
        parent.closest(
          'script,style,noscript,svg,math,code,pre,kbd,samp,template,textarea,form,select,button,nav,footer,aside,iframe,[contenteditable],[hidden],[aria-hidden="true"],[translate="no"],.notranslate'
        )
      )
        continue
      if (!parent.getClientRects().length || win.getComputedStyle(parent).visibility === 'hidden')
        continue
      size += value.length
      if (size > 200000 || nodes.length > 3500) throw Error('网页内容过长，请切换到纯净阅读后翻译')
      nodes.push({ node, value })
    }
    if (!nodes.length) throw Error('网页没有可翻译的正文，请等待加载或切换到纯净阅读')
    win[key] = { nodes, ticket }
    return nodes.map(({ value }) => value.trim())
  }
  if (!saved || saved.ticket !== ticket) return false
  if (command === 'restore') {
    for (const { node, value, replacement } of saved.nodes)
      if (node.isConnected && node.nodeValue === replacement) node.nodeValue = value
    delete win[key]
    return true
  }
  if (command !== 'apply' || values.length !== saved.nodes.length) return false
  let changed = 0
  for (const [i, entry] of saved.nodes.entries()) {
    if (!entry.node.isConnected || entry.node.nodeValue !== entry.value) continue
    entry.replacement = entry.value.replace(entry.value.trim(), () => values[i])
    entry.node.nodeValue = entry.replacement
    changed++
  }
  return changed > 0
}
