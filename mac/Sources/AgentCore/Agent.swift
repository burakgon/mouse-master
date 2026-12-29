import AppKit
import HIDPP
import MouseMasterKit
@preconcurrency import UserNotifications

/// Ties everything together: settings, mice, actions, the menu bar and the window.
@MainActor
final class Agent: Answering {
    static let shared = Agent()

    let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "dev"
    let store = ConfigStore()
    let memory = MemoryStore()
    let cache = DeviceCache()
    let synth = InputSynth()
    let apps = FrontmostAppWatcher()
    let permissions = PermissionWatcher()
    let conflicts = ConflictWatcher()
    let hud = HUD()
    lazy var executor = ActionExecutor(synth: synth)
    lazy var zoomer = PinchZoomer(synth: synth)
    lazy var devices = DeviceManager(agent: self)
    lazy var plain = PlainMice(agent: self)
    lazy var server = IPCServer(owner: self)
    lazy var statusMenu = StatusMenu(agent: self)
    lazy var updater = Updater(agent: self)
    private lazy var tap = EventTap { [weak self] id, orders in
        self?.mice.first { $0.id == id }?.performer.carryOut(orders)
    }

    private(set) var systemNatural = NaturalScrolling.current
    private var offline: [String: DeviceSnapshot] = [:]
    private var publishScheduled = false
    private var tapScheduled = false
    private var observers: [NSObjectProtocol] = []
    private var signalSources: [DispatchSourceSignal] = []
    private var terminating = false

    /// Actions can only be performed with the Accessibility permission; without it every
    /// control keeps its native function so nothing stops working.
    var canPerformActions: Bool { permissions.accessibility && !store.config.general.paused && !terminating }
    var monitoring: Bool { server.monitoring }

    /// Every mouse that is here, those that are on first.
    var mice: [Mouse] {
        let all: [Mouse] = devices.controllers + plain.mice
        return all.filter(\.isOnline) + all.filter { !$0.isOnline }
    }

    private func mouse(_ id: String?) -> Mouse? {
        if let id, !id.isEmpty { return mice.first { $0.id == id } }
        return mice.first(where: \.isOnline)
    }

    func start() {
        MMPaths.ensureSupportDirectory()
        let isNew = !FileManager.default.fileExists(atPath: MMPaths.configURL.path)
        store.load()
        memory.load()
        cache.load()
        // 1.1 has written its version down somewhere else, and 1.0 not at all.
        let before = MMPaths.ownHome == nil ? UserDefaults.standard.string(forKey: "lastRunVersion") : nil
        var isShaky = false
        memory.update {
            $0.starts(version, before: before ?? (isNew ? nil : "1.0.0"))
            isShaky = $0.begins()
        }

        executor.frontmostBundleID = { [weak self] in self?.apps.current?.bundleID }
        executor.openSettings = { [weak self] in self?.openWindow() }
        zoomer.willBegin = { [weak self] in
            for m in self?.mice ?? [] { m.performer.scroller.stop() }
        }

        permissions.retryDeniedDevices = { [weak self] in self?.devices.retryDenied() ?? false }
        permissions.onNeedsRelaunch = { [weak self] in
            Log.info("Input Monitoring was allowed; restarting to open the devices")
            self?.relaunch()
        }
        permissions.onChange = { [weak self] in self?.adapt() }
        permissions.start()

        server.start()

        apps.onChange = { [weak self] app in
            guard let self else { return }
            Log.debug("frontmost: \(app?.bundleID ?? "none")")
            if self.store.config.general.appProfiles {
                for m in self.mice { m.adapt() }
            }
            self.setNeedsPublish()
        }
        apps.start()

        conflicts.onChange = { [weak self] quit in
            guard let self else { return }
            if !self.conflicts.running.isEmpty {
                Log.info("also running: \(self.conflicts.running.map(\.name).joined(separator: ", "))")
            }
            // It may have left controls diverted; take them back.
            if quit { self.adapt(force: true, after: 1) }
            self.setNeedsPublish()
        }
        conflicts.start()

        let dnc = DistributedNotificationCenter.default()
        observers.append(dnc.addObserver(forName: NSNotification.Name("SwipeScrollDirectionDidChangeNotification"),
                                         object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.systemScrollDirectionChanged() }
        })
        let wnc = NSWorkspace.shared.notificationCenter
        observers.append(wnc.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.permissions.recheck()
                // Devices may have lost their settings while the Mac slept.
                self?.adapt(force: true, after: 1.5)
            }
        })

        // One of the mice here may be more than this version can take. A newer one may know
        // better, and could never come if this one always fell over before it has looked.
        let wait = isShaky ? 20.0 : 0
        if isShaky {
            Log.error("ended \(memory.now.falls - 1) times in a row right after the start: looks for a newer version first")
            updater.lookByItself()
            DispatchQueue.main.asyncAfter(deadline: .now() + wait) { MainActor.assumeIsolated { self.startMice() } }
        } else {
            startMice()
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + wait + 30) { MainActor.assumeIsolated { self.memory.update { $0.falls = 0 } } }
        statusMenu.update()
        // The first look at the window list takes tens of milliseconds: not during the first zoom.
        DispatchQueue.main.async { _ = PointerTarget.windowOwnerUnderPointer() }
        installSignalHandlers()
        updater.start()
        openAgain()
        Log.info("Mouse Master agent \(version) started (accessibility: \(permissions.accessibility))")
    }

    // MARK: State

    func setNeedsPublish() {
        guard !publishScheduled else { return }
        publishScheduled = true
        DispatchQueue.main.async {
            MainActor.assumeIsolated {
                self.publishScheduled = false
                if self.server.hasSubscribers { self.server.tell(self.makeState()) }
                self.statusMenu.update()
            }
        }
    }

    func makeState() -> AgentState {
        var byID: [String: DeviceSnapshot] = [:]
        for s in cache.snapshots + memory.now.mice.values where store.config.devices[s.id] != nil {
            var x = s
            x.online = false
            x.busy = false
            byID[s.id] = x
        }
        for (id, s) in offline { byID[id] = s }
        for m in mice.reversed() {
            if let s = m.snapshot { byID[s.id] = s }
        }
        var state = AgentState()
        state.agentVersion = version
        state.devices = byID.values.sorted { ($0.online ? 0 : 1, $0.name, $0.id) < ($1.online ? 0 : 1, $1.name, $1.id) }
        state.config = store.config
        state.permissions = Permissions(accessibility: permissions.accessibility,
                                        inputMonitoringNeeded: permissions.inputMonitoringNeeded,
                                        inputMonitoring: permissions.inputMonitoring)
        state.activeApp = apps.current
        state.conflicts = conflicts.running
        state.systemNaturalScrolling = systemNatural
        state.update = updater.isAvailable ? updater.status : nil
        state.news = memory.now.news
        return state
    }

    /// A mouse has something new to say about itself.
    func changed(_ mouse: Mouse) {
        if let id = mouse.id { offline.removeValue(forKey: id) }
        setNeedsPublish()
    }

    func wentAway(_ s: DeviceSnapshot) {
        offline[s.id] = s
        setNeedsPublish()
    }

    /// What the tap has to do may be something else now.
    func tapChanged() {
        guard !tapScheduled else { return }
        tapScheduled = true
        DispatchQueue.main.async {
            MainActor.assumeIsolated {
                self.tapScheduled = false
                self.setTap()
            }
        }
    }

    private func setTap() {
        var plans: [String: TapPlan] = [:]
        if permissions.accessibility, !terminating {
            for m in mice where m.isOnline {
                if let id = m.id, !m.tapPlan.isEmpty { plans[id] = m.tapPlan }
            }
        }
        tap.set(plans, owners: plain.owners)
    }

    // MARK: Events for the window

    func emitButton(device: String, control: String, pressed: Bool) {
        server.tell(IPCMessage(event: "button", device: device, control: control, pressed: pressed))
    }

    func emitGesture(device: String, control: String, gesture: String) {
        server.tell(IPCMessage(event: "gesture", device: device, control: control, gesture: gesture))
    }

    func emitMotion(device: String, dx: Int, dy: Int) {
        server.tell(IPCMessage(event: "motion", device: device, dx: dx, dy: dy))
    }

    func listeningChanged() {
        for m in mice { m.listeningChanged() }
        tapChanged()
    }

    func windowChanged() { updater.windowChanged() }

    // MARK: Changes

    /// Everything looks again at what it has to be like.
    func adapt(force: Bool = false, after delay: TimeInterval = 0) {
        guard delay == 0 else {
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) { MainActor.assumeIsolated { self.adapt(force: force) } }
            return
        }
        for m in mice { m.adapt(force: force) }
        tapChanged()
        setNeedsPublish()
    }

    private func setDeviceConfig(_ id: String, _ config: DeviceConfig) {
        store.update {
            let name = $0.devices[id]?.name
            $0.devices[id] = config
            if let name, !name.isEmpty { $0.devices[id]?.name = name }
        }
        mouse(id)?.adapt()
        setNeedsPublish()
    }

    func setGeneral(_ general: General) {
        let before = store.config.general
        store.update { $0.general = general }
        if before.paused != general.paused {
            Log.info(general.paused ? "paused" : "resumed")
            osd(general.paused ? .pause : .resume, general.paused ? "Mouse Master is off" : "Mouse Master is on")
        }
        if before.paused != general.paused || before.appProfiles != general.appProfiles { adapt() }
        if general.checkForUpdates, !before.checkForUpdates { updater.lookByItself() }
        setNeedsPublish()
    }

    private func systemScrollDirectionChanged() {
        let now = NaturalScrolling.current
        guard now != systemNatural else { return }
        systemNatural = now
        Log.info("system scroll direction is now \(now ? "natural" : "standard")")
        adapt()
    }

    private func forgetDevice(_ id: String) {
        guard mouse(id)?.isOnline != true else { return }
        store.update { $0.devices.removeValue(forKey: id) }
        memory.update {
            $0.mice[id] = nil
            $0.buttons[id] = nil
        }
        cache.forget(deviceID: id)
        offline.removeValue(forKey: id)
        setNeedsPublish()
    }

    /// As it was when it was seen for the first time. What it is called stays.
    private func resetDevice(_ id: String) {
        let snapshot = makeState().devices.first { $0.id == id }
        store.update {
            guard let old = $0.devices[id] else { return }
            var new = DeviceConfig()
            new.name = old.name
            new.title = old.title
            new.look = old.look
            if let snapshot, snapshot.plain != true {
                new.bindings = DefaultBindings.make(controls: snapshot.controls, thumbwheel: snapshot.capabilities.thumbwheel)
            }
            $0.devices[id] = new
        }
        mouse(id)?.adapt(force: true)
        setNeedsPublish()
    }

    // MARK: Answers

    func answer(_ r: IPCRequest, reply: @escaping @MainActor (IPCMessage) -> Void) {
        func ok(_ text: String? = nil) { reply(IPCMessage(ok: true, text: text)) }
        func no(_ why: String) { reply(IPCMessage(ok: false, error: why)) }
        /// Something that takes a while.
        func wait(_ work: @escaping @MainActor () async throws -> String?) {
            Task {
                do { ok(try await work()) } catch { no("\(error)") }
            }
        }
        let gone = "This mouse isn’t here."
        switch r.cmd {
        case "set-device-config":
            guard let id = r.device, let config = r.deviceConfig else { return no("A device and its deviceConfig are missing.") }
            setDeviceConfig(id, config)
            ok()
        case "set-general":
            guard let general = r.general else { return no("The general settings are missing.") }
            setGeneral(general)
            ok()
        case "set-config":
            guard let config = r.name.flatMap({ IPCCoding.decode(Config.self, Data($0.utf8)) }) else { return no("These aren’t setups of Mouse Master.") }
            store.replace(config)
            adapt()
            ok()
        case "switch-host":
            guard let host = r.host, let m = mouse(r.device) else { return no(gone) }
            m.perform(.switchHost(host))
            ok()
        case "set-host-name":
            guard let host = r.host, let name = r.name, let c = mouse(r.device) as? DeviceController else { return no(gone) }
            wait { try await c.setHostName(host, name); return nil }
        case "run-action":
            guard let action = r.action else { return no("The action is missing.") }
            guard permissions.accessibility else { return no("macOS doesn’t let Mouse Master press keys yet.") }
            executor.run(action, by: mouse(r.device))
            ok()
        case "play-haptic":
            guard let name = r.name, let c = mouse(r.device) as? DeviceController else { return no(gone) }
            wait { try await c.playHaptic(name); return nil }
        case "reset-device":
            guard let id = r.device else { return no("The device is missing.") }
            resetDevice(id)
            ok()
        case "forget-device":
            guard let id = r.device else { return no("The device is missing.") }
            forgetDevice(id)
            ok()
        case "allow":
            r.name == "hear" ? permissions.askToHear() : permissions.askToPress()
            ok()
        case "request-accessibility":
            permissions.askToPress()
            ok()
        case "request-input-monitoring":
            permissions.askToHear()
            ok()
        case "quit-conflict":
            guard let id = r.name else { return no("Its name is missing.") }
            conflicts.quit(id)
            ok()
        case "check-updates":
            Task {
                let (sentence, problem) = await updater.lookNow()
                problem.map(no) ?? ok(sentence)
            }
        case "install-update":
            Task {
                let error = await updater.install()
                error.map(no) ?? ok("It takes over now.")
            }
        case "seen-news":
            memory.update { $0.news = nil }
            setNeedsPublish()
            ok()
        case "reapply":
            adapt(force: true)
            ok()
        case "raw":
            guard let bytes = r.hex.flatMap({ [UInt8](hexString: $0) }), let c = mouse(r.device) as? DeviceController else {
                return no("A mouse with HID++ and hex (feature index, function, params) are needed.")
            }
            wait { try await c.raw(bytes) }
        case "inject":
            guard let bytes = r.hex.flatMap({ [UInt8](hexString: $0) }), let c = mouse(r.device) as? DeviceController else {
                return no("A mouse with HID++ and a report in hex are needed.")
            }
            c.inject(bytes)
            ok()
        case "osd":
            hud.show(.speed, r.name ?? "Mouse Master", level: r.hex.flatMap(Double.init))
            ok()
        case "quit":
            ok()
            terminate()
        default:
            no("Nobody knows what \(r.cmd) means.")
        }
    }

    // MARK: What is told on the screen

    func osd(_ sign: HUD.Sign, _ text: String, level: Double? = nil) {
        guard store.config.general.osd else { return }
        hud.show(sign, text, level: level)
    }

    func toggleSmooth(_ id: String, now: Bool) {
        store.update { $0.devices[id]?.settings.smoothScroll = !now }
        osd(.wheel, now ? "Scrolling in steps" : "Smooth scrolling")
    }

    func turnScrolling(_ id: String, now natural: Bool) {
        store.update { $0.devices[id]?.settings.scrollDirection = natural ? .standard : .natural }
        osd(.direction, "Scrolling turned round")
    }

    func showBattery(_ battery: BatteryInfo?, of name: String) {
        guard let percent = battery?.percent else { return }
        osd(.battery(charging: battery?.charging == true), "\(name)  \(percent)%", level: Double(percent) / 100)
    }

    func lowBattery(_ name: String, percent: Int) {
        Log.info("\(name) battery low: \(percent)%")
        guard store.config.general.notifications else { return }
        osd(.battery(charging: false), "\(name)  \(percent)%", level: Double(percent) / 100)
        // Notifications need a bundle (not available when run from a terminal).
        guard Bundle.main.bundleIdentifier != nil else { return }
        let content = UNMutableNotificationContent()
        content.title = "The battery of \(name) is low"
        content.body = "\(percent)% is left. Charge it soon."
        let request = UNNotificationRequest(identifier: "low-battery-\(name)", content: content, trigger: nil)
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { granted, _ in
            if granted { UNUserNotificationCenter.current().add(request) }
        }
    }

    // MARK: The window

    /// Left behind when an update closes the window: the new agent opens it again.
    static var reopenMarker: URL { MMPaths.supportDirectory.appendingPathComponent("reopen-settings") }

    private func openAgain() {
        guard FileManager.default.fileExists(atPath: Self.reopenMarker.path) else { return }
        try? FileManager.default.removeItem(at: Self.reopenMarker)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { MainActor.assumeIsolated { self.openWindow() } }
    }

    /// The window is a second instance of this same application. `show`: `settings`, `news` or a mouse.
    func openWindow(show: String? = nil) {
        let isMine = { (app: NSRunningApplication) in app.processIdentifier != getpid() && app.activationPolicy == .regular }
        // It is open already, or just about to be: bring it forward.
        if let app = server.windowPID.flatMap(NSRunningApplication.init(processIdentifier:))
            ?? (MMPaths.ownHome == nil ? NSRunningApplication.runningApplications(withBundleIdentifier: MMPaths.appBundleID).first(where: isMine) : nil) {
            if let show, let message = IPCCoding.encode(IPCMessage(event: "show", name: show)) { server.tellWindow(message) }
            app.activate()
            return
        }
        let url = Bundle.main.bundleURL
        guard url.pathExtension == "app" else { return }
        let config = NSWorkspace.OpenConfiguration()
        config.createsNewApplicationInstance = true
        config.arguments = show.map { ["--show", $0] } ?? []
        if let home = MMPaths.ownHome { config.environment = ["MOUSE_MASTER_HOME": home.path] }
        NSWorkspace.shared.openApplication(at: url, configuration: config)
    }

    // MARK: Quitting

    private func installSignalHandlers() {
        for sig in [SIGTERM, SIGINT, SIGHUP] {
            signal(sig, SIG_IGN)
            let s = DispatchSource.makeSignalSource(signal: sig, queue: .main)
            s.setEventHandler { [weak self] in
                MainActor.assumeIsolated { self?.terminate() }
            }
            s.resume()
            signalSources.append(s)
        }
    }

    /// Starts a fresh copy of the agent and quits this one.
    func relaunch() {
        if ProcessInfo.processInfo.environment["XPC_SERVICE_NAME"] == MMPaths.agentLabel {
            // Under launchd: an unsuccessful exit makes it start the agent again.
            terminate(code: 75)
            return
        }
        SingleInstance.release()
        let config = NSWorkspace.OpenConfiguration()
        config.createsNewApplicationInstance = true
        config.arguments = ["--agent"]
        config.activates = false
        if let home = MMPaths.ownHome { config.environment = ["MOUSE_MASTER_HOME": home.path] }
        NSWorkspace.shared.openApplication(at: Bundle.main.bundleURL, configuration: config) { _, _ in
            DispatchQueue.main.async { MainActor.assumeIsolated { Agent.shared.terminate() } }
        }
    }

    private func startMice() {
        guard !terminating else { return }
        devices.start()
        plain.start()
    }

    /// Gives every control its native function back, then exits.
    func terminate(code: Int32 = 0) {
        guard !terminating else { return }
        terminating = true
        Log.info("stopping")
        memory.update { $0.falls = 0 }
        store.saveNow()
        cache.saveNow()
        server.stop()
        setTap()
        plain.stop()
        let all = mice
        Task {
            await withTaskGroup(of: Void.self) { group in
                for m in all {
                    group.addTask { @MainActor in await m.restoreNative() }
                }
            }
            exit(code)
        }
        // Never hang on a device that does not answer.
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { exit(code) }
    }
}
