import AppKit
import WebKit

// The local UI and third-party articles live in separate web views.
// Only the trusted loopback view owns the message handler.
final class Daybook: NSObject, NSApplicationDelegate, WKScriptMessageHandlerWithReply, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    let origin = URL(string: "http://127.0.0.1:4317")!
    var service: Process?
    var attempts = 0

    func report(_ state:String) {
        let target = Bundle.main.bundleURL.deletingLastPathComponent().appendingPathComponent("bin/desktop-status.json")
        let record = ["state":state, "time":ISO8601DateFormatter().string(from: Date())]
        try? JSONEncoder().encode(record).write(to:target,options:.atomic)
    }
    func startWhenReady() {
        var request = URLRequest(url:origin.appendingPathComponent("health"))
        request.timeoutInterval = 1
        URLSession.shared.dataTask(with:request){ data,_,_ in
            DispatchQueue.main.async {
                if let data = data, let reply = try? JSONSerialization.jsonObject(with:data) as? [String:Any], reply["app"] as? String == "daybook", reply["ready"] as? Bool == true {
                    self.report("服务已就绪")
                    self.appView.load(URLRequest(url:self.origin))
                    return
                }
                if self.service == nil {
                    let root = Bundle.main.bundleURL.deletingLastPathComponent()
                    let proc = Process()
                    proc.currentDirectoryURL = root
                    proc.executableURL = root.appendingPathComponent("启动拾页.command")
                    proc.arguments = ["--service"]
                    var env = ProcessInfo.processInfo.environment
                    env["PORT"] = "4317"
                    proc.environment = env
                    self.service = proc
                    do {try proc.run()} catch {self.fail(error.localizedDescription);return}
                }
                self.attempts += 1
                if self.attempts > 120 || self.service?.isRunning == false {
                    self.fail("请查看 daybook/bin/startup.log 中的启动记录。将拾页.app 保留在项目目录里，双击「启动拾页.command」可重新构建应用。")
                    return
                }
                DispatchQueue.main.asyncAfter(deadline:.now()+0.4){self.startWhenReady()}
            }
        }.resume()
    }
    func fail(_ reason:String) {
        report("服务启动失败")
        let alert = NSAlert()
        alert.messageText = "拾页启动失败"
        alert.informativeText = reason
        alert.runModal()
        NSApp.terminate(nil)
    }
    func applicationWillTerminate(_ notification:Notification){
        report("已退出")
        if service?.isRunning == true {service?.terminate()}
    }
    var window: NSWindow!
    var appView: WKWebView!
    var article: WKWebView?
    var articleURL: URL?
    var capture: WechatCapture?

    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu()
        let mainMenu = NSMenu()
        let location = mainMenu.addItem(withTitle: "定位到地址栏", action: #selector(focusAddress), keyEquivalent: "l")
        location.target = self
        mainMenu.addItem(withTitle: "退出拾页", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        menu.addItem(withTitle: "", action: nil, keyEquivalent: "").submenu = mainMenu
        let edit = NSMenu(title: "编辑")
        for (name, action, key) in [("撤销","undo:","z"),("重做","redo:","Z"),("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] {
            edit.addItem(withTitle: name, action: Selector(action), keyEquivalent: key)
        }
        menu.addItem(withTitle: "", action: nil, keyEquivalent: "").submenu = edit
        NSApp.mainMenu = menu

        window = NSWindow(contentRect: NSRect(x:0,y:0,width:1340,height:860), styleMask:[.titled,.closable,.miniaturizable,.resizable], backing:.buffered, defer:false)
        window.title = "拾页 · Daybook"
        window.minSize = NSSize(width:920,height:620)
        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name:"reader")
        config.userContentController.addScriptMessageHandler(self, contentWorld:.page, name:"translation")
        config.userContentController.addScriptMessageHandler(self, contentWorld:.page, name:"wechat")
        appView = WKWebView(frame:window.contentView!.bounds, configuration:config)
        appView.autoresizingMask = [.width,.height]
        appView.navigationDelegate = self
        appView.uiDelegate = self
        window.contentView!.addSubview(appView)
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        report("启动中")
        startWhenReady()
    }
    @objc private func focusAddress() {
        window.makeFirstResponder(appView)
        appView.evaluateJavaScript("if (!document.querySelector('[role=dialog]')) document.querySelector('.address input')?.select(); void 0")
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication) -> Bool { true }

    // Call only the bundled text-node helper, never page-provided JavaScript.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        if message.name == "wechat" {
            guard message.frameInfo.isMainFrame, message.webView === appView, capture == nil,
                  let input = message.body as? [String:Any]
            else { replyHandler(nil, "请先关闭已有窗口"); return }
            if input["action"] as? String == "titles", let name = input["account"] as? String,
               !name.isEmpty, name.count <= 100 {
                WechatTitles.choose(parent:window, account:name, reply:replyHandler)
                return
            }
            guard let address = input["url"] as? String,
                  let url = URL(string:address), WechatCapture.isArticle(url) || WechatCapture.isSearch(url)
            else { replyHandler(nil, "请检查微信文章链接或关闭已有窗口"); return }
            capture = WechatCapture(parent:window,url:url) { [weak self] value, error in
                self?.capture = nil
                replyHandler(value,error)
            }
            return
        }
        guard message.name == "translation", message.frameInfo.isMainFrame, message.webView === appView,
              let article = self.article,
              let input = message.body as? [String:Any],
              let command = input["command"] as? String, ["collect","apply","restore"].contains(command),
              let ticket = input["ticket"] as? String, let values = input["values"] as? [String],
              let path = Bundle.main.url(forResource:"page-text",withExtension:"js"),
              let script = try? String(contentsOf:path,encoding:.utf8)
        else { replyHandler(nil,"原网页未就绪"); return }
        if command == "collect" && article.isLoading {
            replyHandler(nil,"请等原网页加载完成后再翻译")
            return
        }
        article.callAsyncJavaScript(script, arguments:["command":command,"ticket":ticket,"values":values],
                                    in:nil, in:.defaultClient) { result in
            switch result {
            case .success(let value): replyHandler(value,nil)
            case .failure: replyHandler(nil,"无法读取网页正文，请等待加载或切换到纯净阅读")
            }
        }
    }

    func webView(_ webView:WKWebView,didCommit navigation:WKNavigation!) {
        if webView === article {
            appView.evaluateJavaScript("window.dispatchEvent(new Event('daybook-article-navigation')); void 0")
        }
    }

    func userContentController(_ userContentController:WKUserContentController, didReceive message:WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.webView === appView,
              let data = message.body as? [String:Any] else { return }
        if data["state"] as? String == "ready" {report("工作台已加载"); return}
        guard let address = data["url"] as? String, let url = URL(string:address),
              ["http","https"].contains(url.scheme),
              let x = data["x"] as? Double, let y = data["y"] as? Double,
              let w = data["width"] as? Double, let h = data["height"] as? Double else {
            article?.stopLoading()
            article?.removeFromSuperview()
            article = nil
            articleURL = nil
            return
        }
        if article == nil {
            let view = WKWebView()
            article = view
            view.navigationDelegate = self
            view.uiDelegate = self
            view.allowsBackForwardNavigationGestures = true
            window.contentView!.addSubview(view)
        }
        article?.frame = NSRect(x:x,y:appView.bounds.height-y-h,width:w,height:h)
        if articleURL != url {
            articleURL = url
            article?.load(URLRequest(url:url))
        }
    }
    func webView(_ webView:WKWebView, decidePolicyFor action:WKNavigationAction, decisionHandler:@escaping (WKNavigationActionPolicy)->Void){
        guard let url = action.request.url else {decisionHandler(.cancel); return}
        if webView === appView && action.shouldPerformDownload && url.scheme == "blob" {
            decisionHandler(.download)
        } else if action.targetFrame == nil, ["https","http"].contains(url.scheme) {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
        } else if webView === appView {
            decisionHandler(url.host == origin.host && url.port == origin.port && url.scheme == "http" ? .allow : .cancel)
        } else {
            decisionHandler(["https","http","about","blob","data"].contains(url.scheme) ? .allow : .cancel)
        }
    }
    func webView(_ webView:WKWebView, navigationAction:WKNavigationAction, didBecome download:WKDownload) {
        download.delegate = self
    }
    func download(_ download:WKDownload, decideDestinationUsing response:URLResponse, suggestedFilename:String, completionHandler:@escaping (URL?)->Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.beginSheetModal(for:window){result in completionHandler(result == .OK ? panel.url : nil)}
    }
    func webView(_ webView:WKWebView, runOpenPanelWith parameters:WKOpenPanelParameters, initiatedByFrame frame:WKFrameInfo, completionHandler:@escaping ([URL]?)->Void) {
        guard webView === appView else {completionHandler(nil);return}
        let panel = NSOpenPanel()
        panel.beginSheetModal(for:window){result in completionHandler(result == .OK ? panel.urls : nil)}
    }
}
let app = NSApplication.shared
let delegate = Daybook()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
