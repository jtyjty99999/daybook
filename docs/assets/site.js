const select = (selector) => document.querySelector(selector)
const menu = select('.mobile')
const nav = select('nav')
function toggleMenu(open) {
  nav.classList.toggle('open', open)
  menu.setAttribute('aria-expanded', String(open))
  menu.setAttribute('aria-label', open ? '关闭导航' : '展开导航')
  menu.querySelector('use').setAttribute('href', open ? '#close' : '#menu')
}
menu.addEventListener('click', () => toggleMenu(!nav.classList.contains('open')))
document.addEventListener('click', (e) => {
  if (!menu.contains(e.target)) toggleMenu(false)
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') toggleMenu(false)
})
const panels = document.querySelectorAll('.platforms button')
function switchPanel(active) {
  panels.forEach((tab) => {
    tab.setAttribute('aria-pressed', String(tab === active))
    document.getElementById(tab.getAttribute('aria-controls')).hidden = tab !== active
  })
}
panels.forEach((tab) => tab.addEventListener('click', () => switchPanel(tab)))
switchPanel(panels[0])
const copy = select('.copy')
copy.addEventListener('click', async () => {
  const code = select('pre code')
  try {
    await navigator.clipboard.writeText(code.textContent)
    copy.querySelector('span').textContent = '已复制'
  } catch {
    const range = document.createRange()
    range.selectNodeContents(code)
    window.getSelection().removeAllRanges()
    window.getSelection().addRange(range)
    copy.querySelector('span').textContent = '请手动复制'
  }
  setTimeout(() => (copy.querySelector('span').textContent = '复制'), 2400)
})
const slides = [
  ['sources', '抓取任务', '为每个来源选择解析方式。任务可以独立定时，也可以编入同一份阅读清单。'],
  ['daily-digest', '每日简报', '先看今日要点，再按专题筛选。点击文章标题读原文，点击书签保存正文。'],
  ['writing', '写作空间', '插入文章摘要和原文链接，预览 Markdown 稿件，按需请求 Claude Code 辅写。'],
  ['library', '资料库', '在系统空间按日期找回文章，复制到个人空间，在可折叠的目录树中浏览和整理素材。'],
]
const dialog = select('dialog')
const viewer = select('.showcase')
const picture = select('.showcase img')
let position = 0
function show(index) {
  position = (index + slides.length) % slides.length
  const [file, title, text] = slides[position]
  picture.src = 'images/' + file + '.png'
  picture.alt = title + '界面示例'
  viewer.classList.remove('full')
  select('.controls h3').textContent = title
  select('.controls p').textContent = text
  select('.number').textContent = '0' + (position + 1) + ' / 04'
  if (!dialog.open) dialog.showModal()
}
for (const btn of document.querySelectorAll('.watch,.screen,.enlarge,[data-slide]')) {
  btn.addEventListener('click', (e) => {
    e.preventDefault()
    show(Number(btn.dataset.slide ?? 1))
  })
}
select('.close').addEventListener('click', () => dialog.close())
select('.prev').addEventListener('click', () => show(position - 1))
select('.next').addEventListener('click', () => show(position + 1))
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) dialog.close()
})
dialog.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') show(position - 1)
  if (e.key === 'ArrowRight') show(position + 1)
})
picture.addEventListener('click', () => viewer.classList.toggle('full'))
