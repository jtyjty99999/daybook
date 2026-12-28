import AppKit
import UniformTypeIdentifiers
import Vision

// Only analyze images explicitly selected by the user. Return title candidates
// for review, never screenshot bytes or other recognized interface text.
enum WechatTitles {
    static func identify(_ url: URL, account: String) throws -> [String] {
        let request = VNRecognizeTextRequest()
        request.recognitionLanguages = ["zh-Hans", "en-US"]
        request.recognitionLevel = .accurate
        try VNImageRequestHandler(url: url).perform([request])
        let lines = (request.results ?? []).compactMap { observation -> (text: String, rect: CGRect)? in
            guard let text = observation.topCandidates(1).first?.string else { return nil }
            return (text, observation.boundingBox)
        }
        let cleaned: (String) -> String = { value in
            value.lowercased().filter { !$0.isWhitespace }
        }
        guard let tab = lines.first(where: { $0.text == "文章" }),
              lines.contains(where: { $0.rect.midY > tab.rect.midY &&
                  cleaned($0.text).contains(cleaned(account)) }) else { return [] }
        var titles = [String]()
        for line in lines where line.text.range(of: #"^阅读\s*[0-9一万]"#, options: .regularExpression) != nil {
            let box = line.rect
            let above = lines.filter {
                let gap = ($0.rect.midY - box.midY) / box.height
                return gap > 0.65 && gap < 3.2 && $0.rect.midY < tab.rect.midY &&
                    abs($0.rect.minX - box.minX) < 0.025
            }
            if let title = above.min(by: { $0.rect.midY < $1.rect.midY }) {
                titles.append(String(title.text.prefix(80)))
            }
        }
        return titles
    }

    static func choose(parent: NSWindow, account: String, reply: @escaping (Any?, String?) -> Void) {
        let panel = NSOpenPanel()
        panel.message = "选择「" + account + "」的文章列表截图，保留顶部账号名、「文章」标签和阅读数。最多 8 张。"
        panel.allowedContentTypes = [.png, .jpeg, .heic]
        panel.allowsMultipleSelection = true
        panel.beginSheetModal(for: parent) { response in
            guard response == .OK else { reply([], nil); return }
            let urls = panel.urls
            guard urls.count <= 8 else { reply(nil, "一次最多选择 8 张截图"); return }
            DispatchQueue.global(qos: .userInitiated).async {
                let titles = urls.flatMap { url in
                    autoreleasepool { (try? identify(url, account: account)) ?? [] }
                }
                DispatchQueue.main.async {
                    if titles.isEmpty { reply(nil, "未识别到文章。请保留账号名、文章标签、标题和阅读数，或手动输入标题片段。") }
                    else { reply(titles, nil) }
                }
            }
        }
    }
}
