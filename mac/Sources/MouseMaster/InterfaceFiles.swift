import Foundation
import MouseMasterKit
import WebKit

/// Gives the page its own files, out of the app. There is no other place it could get
/// anything from.
final class InterfaceFiles: NSObject, WKURLSchemeHandler {
    static let scheme = "mouse-master"
    static let start = URL(string: "\(scheme)://window/index.html")!

    /// `--ui <folder>` shows another build of the interface.
    private let root = Launch.value("--ui").map { URL(fileURLWithPath: $0, isDirectory: true) }
        ?? Bundle.main.resourceURL!.appendingPathComponent("ui", isDirectory: true)

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return task.didFailWithError(URLError(.badURL)) }
        let file = PageFiles.file(for: url, in: root)
        let data = file.flatMap { try? Data(contentsOf: $0, options: .mappedIfSafe) }
        let headers = PageFiles.headers(type: file?.pathExtension ?? "", length: data?.count ?? 0)
        task.didReceive(HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data ?? Data())
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
