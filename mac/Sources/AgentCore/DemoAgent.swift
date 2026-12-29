import Foundation
import MouseMasterKit

/// `--agent --demo`: answers the window like the real agent, but knows no mouse, changes
/// nothing on this Mac and presses no key. For pictures, for tests and for work on the window.
/// Everything is forgotten when it ends.
@MainActor
final class DemoAgent: Answering {
    /// How it is at the beginning: `--state FILE`, or the example that is in the app.
    private var state: AgentState
    private let first: AgentState
    private lazy var server = IPCServer(owner: self)
    private var scheduled = false
    private static var only: DemoAgent?

    static func run() -> Never {
        MMPaths.ensureSupportDirectory()
        guard SingleInstance.acquire() else {
            Log.info("another Mouse Master agent is already running")
            exit(0)
        }
        let arguments = CommandLine.arguments
        let file = arguments.firstIndex(of: "--state").flatMap { arguments.indices.contains($0 + 1) ? URL(fileURLWithPath: arguments[$0 + 1]) : nil }
            ?? Bundle.main.url(forResource: "demo", withExtension: "json")
        guard let data = file.flatMap({ try? Data(contentsOf: $0) }), let state = IPCCoding.decode(AgentState.self, data) else {
            FileHandle.standardError.write(Data("Mouse Master: there is no state to show; name a file with --state\n".utf8))
            exit(1)
        }
        only = DemoAgent(state)
        only?.server.start()
        if arguments.contains("--until-closed") { endWithInput() }
        CFRunLoopRun()
        exit(0)
    }

    init(_ state: AgentState) {
        self.state = state
        first = state
    }

    /// Whoever has started it is gone when nothing can come from there any more.
    private static func endWithInput() {
        Thread.detachNewThread {
            while !FileHandle.standardInput.availableData.isEmpty {}
            exit(0)
        }
    }

    func makeState() -> AgentState { state }
    func listeningChanged() {}
    func windowChanged() {}

    private func publish() {
        guard !scheduled else { return }
        scheduled = true
        DispatchQueue.main.async {
            MainActor.assumeIsolated {
                self.scheduled = false
                self.server.tell(self.state)
            }
        }
    }

    /// Something that takes a while.
    private func after(_ seconds: Double, _ change: @escaping @MainActor (DemoAgent) -> Void) {
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) {
            MainActor.assumeIsolated {
                change(self)
                self.publish()
            }
        }
    }

    private func change(_ id: String, _ change: (inout DeviceSnapshot) -> Void) {
        if let i = state.devices.firstIndex(where: { $0.id == id }) { change(&state.devices[i]) }
    }

    func answer(_ r: IPCRequest, reply: @escaping @MainActor (IPCMessage) -> Void) {
        let id = r.device ?? state.devices.first?.id ?? ""
        var answer = IPCMessage(ok: true)
        func missing(_ what: String) { answer = IPCMessage(ok: false, error: "\(what) is missing.") }
        switch r.cmd {
        case "set-device-config":
            if let config = r.deviceConfig { set(id, config) } else { missing("The deviceConfig") }
        case "set-general":
            if let general = r.general { state.config.general = general } else { missing("The general settings") }
        case "set-config":
            if let config = r.name.flatMap({ IPCCoding.decode(Config.self, Data($0.utf8)) }) {
                state.config = config
                for (id, config) in config.devices { set(id, config) }
            } else {
                missing("The configuration")
            }
        case "switch-host":
            // Like a real one: it is with another computer then, and not here any more.
            let here = state.devices.first { $0.id == id }?.state.currentHost
            if let host = r.host, host != here { after(0.4) { $0.change(id) { $0.online = false } } }
        case "set-host-name":
            change(id) { d in
                if let i = d.state.hosts.firstIndex(where: { $0.index == r.host }), let name = r.name { d.state.hosts[i].name = name }
            }
        case "reset-device":
            set(id, first.config.devices[id] ?? DeviceConfig())
        case "forget-device":
            state.devices.removeAll { $0.id == id }
            state.config.devices[id] = nil
        case "allow":
            let hear = r.name == "hear"
            after(1) { if hear { $0.state.permissions.hear = true } else { $0.state.permissions.press = true } }
        case "quit-conflict":
            state.conflicts.removeAll { $0.id == r.name }
        case "check-updates":
            state.update?.checkedAt = Date().timeIntervalSince1970 * 1000
            answer.text = state.update?.available == true ? "There is Mouse Master \(state.update?.latestVersion ?? "")" : "This is the newest"
        case "install-update":
            install()
        case "seen-news":
            state.news = nil
        case "pretend":
            // Any message to the window, as text: a button that goes down, say.
            if let message = r.name { server.tellWindow(Data(message.utf8)) } else { missing("The message") }
        case "set-state":
            if let new = r.name.flatMap({ IPCCoding.decode(AgentState.self, Data($0.utf8)) }) { state = new } else { missing("The state") }
        case "run-action", "play-haptic", "reapply", "request-accessibility", "request-input-monitoring":
            break
        case "quit":
            after(0.05) { _ in exit(0) }
        default:
            answer = IPCMessage(ok: false, error: "Nobody knows what \(r.cmd) means.")
        }
        reply(answer)
        publish()
    }

    /// The mouse does what is set.
    private func set(_ id: String, _ config: DeviceConfig) {
        state.config.devices[id] = config
        let s = config.settings
        change(id) { d in
            if let dpi = d.capabilities.dpi { d.state.dpi = dpi.snap(s.dpi ?? d.state.dpi ?? dpi.defaultValue) }
            if d.capabilities.smartShift {
                d.state.wheelMode = s.wheelMode?.rawValue ?? d.state.wheelMode
                d.state.smartShiftThreshold = s.smartShift == false ? 255 : s.smartShiftThreshold ?? d.state.smartShiftThreshold
                d.state.smartShiftTorque = s.smartShiftTorque ?? d.state.smartShiftTorque
            }
            if d.capabilities.haptics {
                d.state.haptics = s.haptics ?? d.state.haptics
                d.state.hapticsLevel = s.hapticsLevel ?? d.state.hapticsLevel
            }
            if d.capabilities.smoothScroll { d.state.smoothScrolling = s.smoothScroll ?? (d.plain != true) }
        }
    }

    private func install() {
        guard let version = state.update?.latestVersion, state.update?.available == true else { return }
        let before = state.agentVersion
        for step in 0...10 {
            after(Double(step) * 0.15) {
                $0.state.update?.phase = .downloading
                $0.state.update?.progress = Double(step) / 10
            }
        }
        after(1.8) { $0.state.update?.phase = .ready }
        after(2) { $0.state.update?.phase = .installing }
        after(3) {
            $0.state.agentVersion = version
            $0.state.news = before
            $0.state.update?.phase = .idle
            $0.state.update?.available = false
        }
    }
}
