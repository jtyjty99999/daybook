import AppKit
import WebKit

// A temporary sheet for a public search or a single article. No Daybook handlers,
// persistent website data, or access to the user's other browser sessions.
final class WechatCapture: NSObject, WKNavigationDelegate, NSWindowDelegate {
    private let sheet = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 780, height: 550),
                                 styleMask: [.titled, .resizable], backing: .buffered, defer: false)
    private let search: Bool
    private let page: WKWebView
    private let hint = NSTextField(labelWithString: "如需验证，请手动完成。确认文章已显示后点「提取正文」。")
    private var complete: ((Any?, String?) -> Void)?

    static func isArticle(_ url: URL) -> Bool {
        url.scheme == "https" && url.host == "mp.weixin.qq.com" && url.port == nil &&
        url.user == nil && url.password == nil && (url.path == "/s" || url.path.hasPrefix("/s/"))
    }

    static func isSearch(_ url: URL) -> Bool {
        url.scheme == "https" && url.host == "www.sogou.com" && url.port == nil &&
        url.user == nil && url.password == nil && ["/iweixin", "/isearch"].contains(url.path) &&
        URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.contains(where: {
            $0.name == "tab" && $0.value == "weixin_vertical"
        }) == true
    }

    init(parent: NSWindow, url: URL, completion: @escaping (Any?, String?) -> Void) {
        search = Self.isSearch(url)
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        page = WKWebView(frame: NSRect(x: 0, y: 52, width: 780, height: 498), configuration: config)
        complete = completion
        super.init()
        sheet.title = search ? "搜狗微信 · 按公众号名称抓取" : "微信文章 · 手动提取"
        if search { hint.stringValue = "如需验证，请手动完成。显示搜索结果后点「提取列表」。" }
        sheet.delegate = self
        sheet.isReleasedWhenClosed = false
        sheet.minSize = NSSize(width: 680, height: 380)
        page.navigationDelegate = self
        page.autoresizingMask = [.width, .height]
        sheet.contentView?.addSubview(page)
        hint.frame = NSRect(x: 15, y: 14, width: 540, height: 23)
        hint.autoresizingMask = [.width]
        sheet.contentView?.addSubview(hint)
        let cancel = NSButton(title: "取消", target: self, action: #selector(cancelCapture))
        let capture = NSButton(title: search ? "提取列表" : "提取正文", target: self, action: #selector(extract))
        cancel.frame = NSRect(x: 560, y: 9, width: 84, height: 32)
        capture.frame = NSRect(x: 648, y: 9, width: 120, height: 32)
        for button in [cancel, capture] {
            button.autoresizingMask = [.minXMargin]
            sheet.contentView?.addSubview(button)
        }
        parent.beginSheet(sheet)
        page.load(URLRequest(url: url))
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, url.scheme == "https", let target = action.targetFrame,
              url.user == nil, url.password == nil, url.port == nil
        else { decisionHandler(.cancel); return }
        let allowed = search ? (url.host == "www.sogou.com" || url.host == "weixin.sogou.com")
                             : url.host == "mp.weixin.qq.com"
        decisionHandler(!target.isMainFrame || allowed ? .allow : .cancel)
    }

    private func finish(_ value: Any?, _ error: String?) {
        guard let reply = complete else { return }
        complete = nil
        page.stopLoading()
        sheet.sheetParent?.endSheet(sheet)
        reply(value, error)
    }

    @objc private func cancelCapture() { finish(nil, "已取消网页提取") }
    func windowWillClose(_ notification: Notification) { cancelCapture() }

    @objc private func extract() {
        if search {
            guard let url = page.url, Self.isSearch(url), !page.isLoading else {
                hint.stringValue = "请先完成验证并等待搜索页加载。"
                return
            }
            // Copy only public result cards, not forms, page scripts or cookies.
            page.callAsyncJavaScript("""
            if (location.origin !== 'https://www.sogou.com') return null
            return Array.from(document.querySelectorAll('article.result-card')).slice(0,100).map(el=>{
              const card = el.cloneNode(true)
              card.querySelectorAll('script,style,form,input,iframe,img,svg').forEach(node=>node.remove())
              return card.outerHTML
            }).join('')
            """, arguments: [:], in: nil, in: .defaultClient) { [weak self] result in
                guard let self = self else { return }
                guard self.page.url == url, case .success(let value) = result,
                      let html = value as? String, !html.isEmpty, html.utf8.count <= 2000000 else {
                    self.hint.stringValue = "尚未找到文章列表，请核对搜索结果或稍后重试。"
                    return
                }
                self.finish(["html": html], nil)
            }
            return
        }
        guard let url = page.url, Self.isArticle(url), !page.isLoading else {
            hint.stringValue = "请先完成验证并等待文章加载。也可取消后粘贴正文。"
            return
        }
        page.callAsyncJavaScript("""
        const text = selector => document.querySelector(selector)?.innerText?.trim() || ''
        if (location.origin !== 'https://mp.weixin.qq.com') return null
        const root = document.getElementById('js_content')
        if (!root?.getClientRects().length) return null
        const copy = root.cloneNode(true)
        copy.querySelectorAll('style,script,iframe,form').forEach(el => el.remove())
        return {html: copy.innerHTML, title: (text('#activity-name') || document.title).slice(0,300),
                body: text('#js_content').slice(0,200000), account: text('#js_name').slice(0,100)}
        """, arguments: [:], in: nil, in: .defaultClient) { [weak self] result in
            guard let self = self else { return }
            guard self.page.url == url, case .success(let value) = result,
                  var article = value as? [String:String], article["body"]?.isEmpty == false,
                  article["title"]?.isEmpty == false else {
                self.hint.stringValue = "未找到正文，请检查文章或取消后手动粘贴。"
                return
            }
            article["url"] = url.absoluteString
            self.finish(article, nil)
        }
    }
}
