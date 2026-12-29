import AppKit
import MouseMasterKit
import ServiceManagement

/// Registers, starts and restarts the background agent.
@MainActor
enum AgentLauncher {
    private nonisolated static var service: SMAppService { SMAppService.agent(plistName: MMPaths.agentPlistName) }
    private static let work = DispatchQueue(label: "agent-launcher")

    /// The launch agent's definition is inside of the app; there is none when it runs from a
    /// build folder. Whoever has a home of their own leaves the real agent alone.
    private nonisolated static let isInstalled = MMPaths.ownHome == nil && FileManager.default.fileExists(
        atPath: Bundle.main.bundleURL.appendingPathComponent("Contents/Library/LaunchAgents/\(MMPaths.agentPlistName)").path)

    // MARK: Opens at login

    /// Asking the system takes a moment, so what it said last is kept.
    private(set) static var opensAtLogin = MMPaths.isDemo || (isInstalled && service.status == .enabled)

    /// Its owner doesn't want it at login: starting it must not register it again.
    private nonisolated static let unwantedKey = "NotAtLogin"

    /// It may have been changed in System Settings meanwhile.
    static func lookAgain(changed: @escaping @MainActor () -> Void) {
        guard isInstalled else { return }
        work.async {
            let now = service.status == .enabled
            DispatchQueue.main.async {
                guard now != opensAtLogin else { return }
                opensAtLogin = now
                changed()
            }
        }
    }

    /// Answers with what went wrong, or nil.
    static func setOpensAtLogin(_ wanted: Bool, done: @escaping @MainActor (String?) -> Void) {
        guard isInstalled else {
            if MMPaths.isDemo { opensAtLogin = wanted }
            return done(MMPaths.isDemo ? nil : "This copy of Mouse Master can’t open at login.")
        }
        UserDefaults.standard.set(!wanted, forKey: unwantedKey)
        work.async {
            var problem: String?
            do {
                if wanted {
                    try service.register()
                    if service.status == .requiresApproval {
                        problem = "macOS wants you to allow it first: System Settings, General, Login Items."
                        SMAppService.openSystemSettingsLoginItems()
                    } else {
                        kickstart()
                    }
                } else {
                    // That ends the agent too: it goes on until logout without launchd.
                    try service.unregister()
                    startForThisSession(after: 0.8)
                }
            } catch {
                problem = error.localizedDescription
            }
            let now = service.status == .enabled
            DispatchQueue.main.async {
                opensAtLogin = now
                done(problem)
            }
        }
    }

    // MARK: Starting

    /// Registers the launch agent if needed and makes sure that it runs.
    static func ensureRunning() {
        if MMPaths.isDemo { return startDemo() }
        guard isInstalled else { return work.async { startForThisSession() } }
        let wanted = !UserDefaults.standard.bool(forKey: unwantedKey)
        work.async {
            if wanted, service.status != .enabled {
                do { try service.register() } catch { NSLog("Mouse Master: cannot register the agent: \(error)") }
            }
            service.status == .enabled ? kickstart() : startForThisSession()
            DispatchQueue.main.async { lookAgain {} }
        }
    }

    /// Registers the launch agent again. macOS ties the registration to the app's signature,
    /// so it has to be renewed whenever the app is replaced.
    static func reregister(then done: @escaping @Sendable () -> Void = {}) {
        guard isInstalled, !UserDefaults.standard.bool(forKey: unwantedKey) else {
            ensureRunning()
            return work.async(execute: done)
        }
        work.async {
            try? service.unregister()
            // Let launchd forget the old job before the new one is submitted.
            Thread.sleep(forTimeInterval: 0.4)
            do { try service.register() } catch { NSLog("Mouse Master: cannot register the agent: \(error)") }
            service.status == .enabled ? kickstart() : startForThisSession()
            done()
        }
    }

    private nonisolated static func kickstart() {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/launchctl")
        p.arguments = ["kickstart", "gui/\(getuid())/\(MMPaths.agentLabel)"]
        p.standardOutput = FileHandle.nullDevice
        p.standardError = FileHandle.nullDevice
        if (try? p.run()) != nil { p.waitUntilExit() }
    }

    /// Runs the agent without launchd: a second instance of this app.
    private nonisolated static func startForThisSession(after delay: TimeInterval = 0) {
        Thread.sleep(forTimeInterval: delay)
        let config = NSWorkspace.OpenConfiguration()
        config.createsNewApplicationInstance = true
        config.arguments = ["--agent"]
        config.activates = false
        config.addsToRecentItems = false
        if let home = MMPaths.ownHome { config.environment = ["MOUSE_MASTER_HOME": home.path] }
        NSWorkspace.shared.openApplication(at: Bundle.main.bundleURL, configuration: config)
    }

    // MARK: The agent that only pretends

    private static var demo: Process?

    private static func startDemo() {
        guard demo?.isRunning != true else { return }
        let p = Process()
        p.executableURL = Bundle.main.executableURL
        // It ends with this window: the line to it closes then.
        p.arguments = ["--agent", "--demo", "--until-closed"] + (Launch.value("--state").map { ["--state", $0] } ?? [])
        p.standardInput = Pipe()
        try? p.run()
        demo = p
    }

    static func stopDemo() { demo?.terminate() }
}
