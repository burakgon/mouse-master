import AppKit
import MouseMasterKit

/// The process that has the window: an ordinary app with a Dock icon and a menu bar, for as
/// long as the window is open. The agent does the work.
@MainActor
final class WindowApp: NSObject, NSApplicationDelegate {
    private static let shared = WindowApp()
    static let repository = URL(string: "https://github.com/burakgon/mouse-master")!

    private var host: WindowHost?

    nonisolated static func run() -> Never {
        MainActor.assumeIsolated {
            NSApplication.shared.delegate = shared
            NSApplication.shared.run()
        }
        exit(0)
    }

    func applicationWillFinishLaunching(_ notification: Notification) {
        if Launch.has("--register-agent") {
            // Used by the installer: (re)register the background agent and leave.
            AgentLauncher.reregister { exit(0) }
            return
        }
        KeyNames.layoutName = KeyboardLayout.name(for:)
        // The bundle is a UI element so that the agent stays out of the Dock; the window doesn't.
        NSApp.setActivationPolicy(.regular)
        NSApp.appearance = NSAppearance(named: .darkAqua)
        if Launch.has("--pretend-active") { Launch.drawWindowsAsActive() }
        makeMenus()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard !Launch.has("--register-agent") else { return }
        let host = WindowHost()
        self.host = host
        host.start()
        if !Launch.has("--background") { NSApp.activate() }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) { host?.stop() }

    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        host?.show()
        return false
    }

    // MARK: Menu bar

    private func makeMenus() {
        let bar = NSMenu()
        func menu(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
            let m = NSMenu(title: title)
            items.forEach(m.addItem)
            let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            item.submenu = m
            bar.addItem(item)
            return m
        }
        func item(_ title: String, _ action: Selector, _ key: String = "", _ modifiers: NSEvent.ModifierFlags = .command,
                  to target: AnyObject? = nil) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
            i.keyEquivalentModifierMask = modifiers
            i.target = target
            return i
        }

        _ = menu("Mouse Master", [
            item("About Mouse Master", #selector(about), to: self),
            .separator(),
            item("Settings…", #selector(settings), ",", to: self),
            .separator(),
            item("Hide Mouse Master", #selector(NSApplication.hide(_:)), "h"),
            item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            item("Show All", #selector(NSApplication.unhideAllApplications(_:))),
            .separator(),
            item("Quit Mouse Master", #selector(NSApplication.terminate(_:)), "q"),
        ])
        // The page types, copies and pastes through these.
        _ = menu("Edit", [
            item("Undo", Selector(("undo:")), "z"),
            item("Redo", Selector(("redo:")), "z", [.command, .shift]),
            .separator(),
            item("Cut", #selector(NSText.cut(_:)), "x"),
            item("Copy", #selector(NSText.copy(_:)), "c"),
            item("Paste", #selector(NSText.paste(_:)), "v"),
            item("Paste and Match Style", #selector(NSTextView.pasteAsPlainText(_:)), "v", [.command, .option, .shift]),
            item("Delete", #selector(NSText.delete(_:))),
            item("Select All", #selector(NSText.selectAll(_:)), "a"),
        ])
        NSApp.windowsMenu = menu("Window", [
            item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("Zoom", #selector(NSWindow.performZoom(_:))),
            item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
            .separator(),
            item("Close", #selector(NSWindow.performClose(_:)), "w"),
            .separator(),
            item("Bring All to Front", #selector(NSApplication.arrangeInFront(_:))),
        ])
        NSApp.helpMenu = menu("Help", [item("Mouse Master on GitHub", #selector(gitHub), to: self)])
        NSApp.mainMenu = bar
    }

    @objc private func about() {
        let credits = NSAttributedString(string: "BGN Research", attributes: [
            .link: URL(string: "https://bgnresearch.com")!, .font: NSFont.systemFont(ofSize: NSFont.smallSystemFontSize),
        ])
        NSApp.orderFrontStandardAboutPanel(options: [.credits: credits])
    }

    @objc private func settings() { host?.show("settings") }

    @objc private func gitHub() { NSWorkspace.shared.open(Self.repository) }
}

/// What the program was started with.
enum Launch {
    static func has(_ flag: String) -> Bool { CommandLine.arguments.contains(flag) }

    /// The word after a flag: `--show settings`.
    static func value(_ flag: String) -> String? {
        let a = CommandLine.arguments
        guard let i = a.firstIndex(of: flag), i + 1 < a.count else { return nil }
        return a[i + 1]
    }

    /// `--pretend-active`: draws the window as if it were in front, for pictures that are
    /// taken while another app is in use.
    @MainActor static func drawWindowsAsActive() {
        for (original, replacement) in [(#selector(getter: NSWindow.isKeyWindow), #selector(getter: NSWindow.mm_yes)),
                                        (#selector(getter: NSWindow.isMainWindow), #selector(getter: NSWindow.mm_yes))] {
            guard let a = class_getInstanceMethod(NSWindow.self, original),
                  let b = class_getInstanceMethod(NSWindow.self, replacement) else { continue }
            method_setImplementation(a, method_getImplementation(b))
        }
    }
}

extension NSWindow {
    @objc fileprivate var mm_yes: Bool { true }
}
