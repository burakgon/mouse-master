import AppKit
import MouseMasterKit

/// The menu bar item: the mice and their batteries, and the way to the window.
@MainActor
final class StatusMenu: NSObject, NSMenuDelegate {
    unowned let agent: Agent
    private var item: NSStatusItem?
    private let menu = NSMenu()
    private var lastTitle = ""
    private var lastSymbol = ""

    init(agent: Agent) {
        self.agent = agent
        super.init()
        menu.delegate = self
        menu.autoenablesItems = false
    }

    private var mice: [DeviceSnapshot] { agent.mice.filter(\.isOnline).compactMap(\.snapshot) }

    /// What its owner calls it.
    private func title(_ s: DeviceSnapshot) -> String {
        agent.store.config.devices[s.id]?.title(of: s.name) ?? s.name
    }

    /// macOS doesn't let Mouse Master do its work yet.
    private var isLocked: Bool {
        !agent.permissions.accessibility || (agent.permissions.inputMonitoringNeeded && !agent.permissions.inputMonitoring)
    }

    func update() {
        let general = agent.store.config.general
        guard general.showMenuBarIcon else {
            item.map(NSStatusBar.system.removeStatusItem)
            item = nil
            lastTitle = ""
            lastSymbol = ""
            return
        }
        if item == nil {
            let i = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
            i.menu = menu
            i.button?.imagePosition = .imageLeading
            i.autosaveName = "MouseMasterStatusItem"
            item = i
        }
        guard let button = item?.button else { return }
        let mouse = mice.first { $0.battery?.percent != nil } ?? mice.first
        let percent = mouse?.battery?.percent.map { "\($0)%" }
        let symbol = isLocked ? "exclamationmark.triangle" : general.paused ? "computermouse" : "computermouse.fill"
        if symbol != lastSymbol {
            let image = NSImage(systemSymbolName: symbol, accessibilityDescription: "Mouse Master")
            image?.isTemplate = true
            button.image = image?.withSymbolConfiguration(.init(pointSize: 13, weight: .regular))
            lastSymbol = symbol
        }
        let title = general.showBatteryInMenuBar ? percent.map { " \($0)" } ?? "" : ""
        if title != lastTitle {
            button.attributedTitle = NSAttributedString(string: title, attributes: [
                .font: NSFont.monospacedDigitSystemFont(ofSize: NSFont.systemFontSize - 1, weight: .regular),
            ])
            lastTitle = title
        }
        button.appearsDisabled = general.paused
        button.toolTip = mouse.map { [self.title($0), percent].compactMap { $0 }.joined(separator: "  ") } ?? "Mouse Master"
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        func add(_ title: String, _ action: Selector? = nil, _ key: String = "") -> NSMenuItem {
            let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
            i.target = self
            i.isEnabled = action != nil
            menu.addItem(i)
            return i
        }

        if isLocked {
            _ = add("macOS asks you first", #selector(openWindow))
            menu.addItem(.separator())
        }
        for s in mice {
            let i = add(title(s), #selector(openMouse(_:)))
            i.representedObject = s.id
            i.image = NSImage(systemSymbolName: "computermouse", accessibilityDescription: nil)
            if let percent = s.battery?.percent {
                i.badge = NSMenuItemBadge(string: "\(percent)%\(s.battery?.charging == true ? " ⚡︎" : "")")
            }
        }
        if mice.isEmpty { _ = add("No mouse here") }
        menu.addItem(.separator())

        _ = add("Open Mouse Master", #selector(openWindow), "o")
        _ = add(agent.store.config.general.paused ? "Resume" : "Pause", #selector(togglePause), "p")
        addNews(add)
        menu.addItem(.separator())
        _ = add("Quit Mouse Master", #selector(quit), "q")
    }

    /// What an update is doing, or what was new in the last one.
    private func addNews(_ add: (String, Selector?, String) -> NSMenuItem) {
        let update = agent.updater.status
        let name = "Mouse Master \(update.latestVersion ?? "")".trimmingCharacters(in: .whitespaces)
        switch update.phase {
        case .ready: _ = add("Restart: \(name) is here", #selector(install), "")
        case .downloading: _ = add("\(name) is on its way, \(Int(update.progress * 100))%", nil, "")
        case .installing: _ = add("\(name) takes over…", nil, "")
        case .idle, .checking:
            if update.available {
                _ = add("Get \(name)", #selector(install), "")
            } else if agent.memory.now.news != nil {
                _ = add("What is new in \(agent.version)", #selector(openNews), "")
            }
        }
    }

    @objc private func openWindow() { agent.openWindow() }
    @objc private func openNews() { agent.openWindow(show: "news") }
    @objc private func openMouse(_ sender: NSMenuItem) { agent.openWindow(show: sender.representedObject as? String) }

    @objc private func togglePause() {
        var general = agent.store.config.general
        general.paused.toggle()
        agent.setGeneral(general)
    }

    @objc private func install() {
        Task {
            // The window tells what went wrong.
            if await agent.updater.install() != nil { agent.openWindow(show: "settings") }
        }
    }

    @objc private func quit() { agent.terminate() }
}
