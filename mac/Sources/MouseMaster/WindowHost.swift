import AppKit
import MouseMasterKit
import WebKit

/// The window and the page in it. What the page asks for goes to the agent, except for the
/// few things that belong to the window itself (`HostRequest` in contract/types.ts).
@MainActor
final class WindowHost: NSObject, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply {
    /// The page's own night (`--night` in ui/src/style.css), so that nothing flashes.
    private static let night = NSColor(srgbRed: 11 / 255, green: 11 / 255, blue: 11 / 255, alpha: 1)

    private let window: PageWindow
    private let page: PageView
    private let agent = AgentLink()
    private let keys = KeyRecorder()
    private let mac = ThisMac()
    private let inBackground = Launch.has("--background")
    /// What the page is to show once it is there.
    private var showFirst = Launch.value("--show")
    private var isReady = false
    private var shown = false

    override init() {
        let settings = WKWebViewConfiguration()
        settings.setURLSchemeHandler(InterfaceFiles(), forURLScheme: InterfaceFiles.scheme)
        // The page only keeps whether the two have met. Tests and pictures begin anew each time.
        if MMPaths.ownHome != nil { settings.websiteDataStore = .nonPersistent() }
        settings.mediaTypesRequiringUserActionForPlayback = []
        settings.preferences.drawAsOftenAsTheDisplay()
        settings.userContentController.addUserScript(WKUserScript(
            source: "for (const e of ['dragstart', 'contextmenu']) addEventListener(e, (x) => x.preventDefault(), true);",
            injectionTime: .atDocumentStart, forMainFrameOnly: true))

        let room = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1240, height: 820)
        var size = NSSize(width: min(1240, room.width), height: min(820, room.height))
        if let wanted = Launch.value("--window-size")?.split(separator: "x").compactMap({ Double($0) }), wanted.count == 2 {
            size = NSSize(width: wanted[0], height: wanted[1])
        }
        window = PageWindow(contentRect: NSRect(origin: .zero, size: size),
                            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                            backing: .buffered, defer: false)
        page = PageView(frame: NSRect(origin: .zero, size: size), configuration: settings)
        super.init()

        settings.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "mm")
        page.navigationDelegate = self
        page.uiDelegate = self
        page.showNothingWhite(Self.night)
        page.isInspectable = Launch.has("--inspect")
        if inBackground { page.drawEvenBehindOthers() }

        window.title = "Mouse Master"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        // Makes room at the top as the system does it: the three lights stand where the page expects them.
        let bar = NSToolbar(identifier: "top")
        bar.showsBaselineSeparator = false
        window.toolbar = bar
        window.toolbarStyle = .unified
        window.backgroundColor = Self.night
        window.contentMinSize = NSSize(width: 640, height: 600)
        window.isReleasedWhenClosed = false
        window.tabbingMode = .disallowed
        window.contentView = page
        window.delegate = self
        window.center()
        // The place is remembered, but not for tests and pictures.
        if MMPaths.ownHome == nil { window.setFrameAutosaveName("Window") }

        agent.onEvent = { [weak self] in self?.push($0) }
        agent.onGone = { [weak self] in self?.push(["event": "gone"]) }
        keys.onKey = { [weak self] in self?.push($0) }
    }

    func start() {
        agent.start()
        page.load(URLRequest(url: InterfaceFiles.start))
        // The page draws only in a window that is there, so it is, but nobody sees it yet.
        window.alphaValue = 0
        arrange()
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in self?.appear() }
    }

    func stop() { agent.stop() }

    func show(_ name: String? = nil) {
        if let name { isReady ? push(["event": "show", "name": name]) : (showFirst = name) }
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
    }

    private func arrange() {
        inBackground ? window.orderBack(nil) : window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(page)
    }

    /// The first picture is there, or it takes too long.
    private func appear() {
        guard !shown else { return }
        shown = true
        window.alphaValue = 1
        window.invalidateShadow()
    }

    // MARK: To the page

    private var waiting: [[String: Any]] = []
    private var sending = false

    /// Goes to the page as soon as it has taken what came before. Until then a newer state
    /// takes the place of an older one, and movements add up.
    private func push(_ message: [String: Any]) {
        switch message["event"] as? String {
        case "state":
            var message = message
            message["state"] = (message["state"] as? [String: Any]).map(complete)
            waiting.removeAll { $0["event"] as? String == "state" }
            waiting.append(message)
        case "motion":
            if let last = waiting.last, last["event"] as? String == "motion", last["device"] as? String == message["device"] as? String {
                for axis in ["dx", "dy"] {
                    waiting[waiting.count - 1][axis] = (last[axis] as? Int ?? 0) + (message[axis] as? Int ?? 0)
                }
            } else {
                waiting.append(message)
            }
        default:
            waiting.append(message)
        }
        if !sending {
            sending = true
            DispatchQueue.main.async { self.send() }
        }
    }

    private func send() {
        guard !waiting.isEmpty, let data = try? JSONSerialization.data(withJSONObject: waiting) else {
            waiting = []
            sending = false
            return
        }
        waiting = []
        let all = String(decoding: data, as: UTF8.self)
        page.evaluateJavaScript("for (const m of \(all)) window.__mm?.(m); 0") { [weak self] _, _ in
            MainActor.assumeIsolated { self?.send() }
        }
    }

    /// Only the window knows whether Mouse Master opens at login.
    private func complete(_ state: [String: Any]) -> [String: Any] {
        state.merging(["start": AgentLauncher.opensAtLogin]) { $1 }
    }

    // MARK: From the page

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor (Any?, String?) -> Void) {
        guard let request = message.body as? [String: Any], let command = request["cmd"] as? String else {
            return replyHandler(Self.no("That wasn’t understood."), nil)
        }
        answer(command, request) { replyHandler($0, nil) }
    }

    private static let ok: [String: Any] = ["ok": true]
    private static func no(_ error: String) -> [String: Any] { ["ok": false, "error": error] }

    private func answer(_ command: String, _ request: [String: Any], _ reply: @escaping @MainActor ([String: Any]) -> Void) {
        let name = request["name"] as? String ?? ""
        let flag = request["flag"] as? Bool ?? false
        func text(_ text: String?) { reply(text.map { ["ok": true, "text": $0] } ?? Self.ok) }
        switch command {
        case "ready":
            isReady = true
            appear()
            if let showFirst { push(["event": "show", "name": showFirst]) }
            showFirst = nil
            told = nil
            tellWindow()
            reply(Self.ok)
        case "set-start":
            AgentLauncher.setOpensAtLogin(flag) { [weak self] problem in
                self?.agent.askForState()
                reply(problem.map(Self.no) ?? Self.ok)
            }
        case "open-url":
            guard let url = URL(string: name), url.scheme == "https", url.host != nil else { return reply(Self.no("Only links that begin with https: are opened.")) }
            NSWorkspace.shared.open(url)
            reply(Self.ok)
        case "apps":
            Task { text(await mac.apps()) }
        case "icon":
            let icon = mac.icon(of: name)
            reply(icon.map { ["ok": true, "text": $0] } ?? Self.no("There is no such app."))
        case "shortcuts":
            Task { text(await mac.shortcuts()) }
        case "pick":
            mac.pick(name == "app" ? .app : .file, over: window) { text($0) }
        case "save":
            mac.save(request["text"] as? String ?? "", as: name, over: window) { saved, problem in reply(problem.map(Self.no) ?? ["ok": saved]) }
        case "open":
            mac.open(over: window) { content, problem in problem.map { reply(Self.no($0)) } ?? text(content) }
        case "record":
            flag ? keys.start() : keys.stop()
            reply(Self.ok)
        case "drag":
            if NSEvent.pressedMouseButtons & 1 == 1, let press = page.lastPress { window.performDrag(with: press) }
            reply(Self.ok)
        case "zoom":
            window.doAsForADoubleClick()
            reply(Self.ok)
        default:
            agent.say(request) { [weak self] answer in
                var answer = answer
                if let state = answer["state"] as? [String: Any] { answer["state"] = self?.complete(state) ?? state }
                reply(answer)
            }
        }
    }

    // MARK: The window

    private var told: [Bool]?

    private func tellWindow() {
        // For pictures of a window behind others the page goes on as if it could be seen.
        let now = [window.isKeyWindow, inBackground || window.occlusionState.contains(.visible)]
        guard isReady, now != told else { return }
        told = now
        push(["event": "window", "active": now[0], "visible": now[1]])
    }

    func windowDidBecomeKey(_ notification: Notification) {
        AgentLauncher.lookAgain { [weak self] in self?.agent.askForState() }
        tellWindow()
    }

    func windowDidResignKey(_ notification: Notification) {
        keys.stop()
        tellWindow()
    }

    func windowDidChangeOcclusionState(_ notification: Notification) { tellWindow() }

    // MARK: The page stays where it is

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.scheme == InterfaceFiles.scheme && action.targetFrame?.isMainFrame == true ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? { nil }

    /// The system has taken the page's process away: it begins again.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        isReady = false
        webView.load(URLRequest(url: InterfaceFiles.start))
    }
}

final class PageWindow: NSWindow {
    /// A key that the page has no use for is no reason to beep.
    override func noResponder(for selector: Selector) {
        if selector != #selector(keyDown(with:)) { super.noResponder(for: selector) }
    }

    /// What a double click on a title bar does is a setting of the system.
    func doAsForADoubleClick() {
        switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") {
        case "Minimize": performMiniaturize(nil)
        case "None": break
        default: performZoom(nil)
        }
    }
}

final class PageView: WKWebView {
    /// The last time that the left button went down here: the window can be moved with it.
    private(set) var lastPress: NSEvent?

    override var mouseDownCanMoveWindow: Bool { false }

    override func mouseDown(with event: NSEvent) {
        lastPress = event
        super.mouseDown(with: event)
    }

    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) { menu.removeAllItems() }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        // A file that is dropped here has nowhere to go.
        unregisterDraggedTypes()
    }

    func showNothingWhite(_ color: NSColor) {
        underPageBackgroundColor = color
        if responds(to: NSSelectorFromString("_setDrawsBackground:")) { setValue(false, forKey: "drawsBackground") }
    }

    /// For pictures of a window that lies behind others.
    func drawEvenBehindOthers() {
        let setter = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:")
        guard responds(to: setter), let method = method(for: setter) else { return }
        unsafeBitCast(method, to: (@convention(c) (NSObject, Selector, Bool) -> Void).self)(self, setter, false)
    }
}

extension WKPreferences {
    /// WebKit holds a page at 60 pictures a second. Where it still has the switch for that,
    /// a ProMotion display gets all of its 120.
    func drawAsOftenAsTheDisplay() {
        let list = NSSelectorFromString("_features"), setter = NSSelectorFromString("_setEnabled:forFeature:")
        guard WKPreferences.responds(to: list), responds(to: setter), let method = method(for: setter),
              let features = WKPreferences.perform(list)?.takeUnretainedValue() as? [NSObject] else { return }
        let set = unsafeBitCast(method, to: (@convention(c) (NSObject, Selector, Bool, NSObject) -> Void).self)
        for feature in features where feature.responds(to: NSSelectorFromString("key"))
            && feature.value(forKey: "key") as? String == "PreferPageRenderingUpdatesNear60FPSEnabled" {
            set(self, setter, false, feature)
        }
    }
}
