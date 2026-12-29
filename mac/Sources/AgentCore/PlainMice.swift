import Foundation
import HIDPP
import IOKit
import IOKit.hid
import IOKit.hidsystem
import MouseMasterKit

/// A mouse that speaks no language of its own. What the hand does with it comes through the
/// tap, and how fast its pointer goes is up to the system.
@MainActor
final class PlainMouse: Mouse {
    unowned let agent: Agent
    let key: String
    let facts: PointerFacts
    /// The HID devices that it is made of, by their numbers in the registry.
    fileprivate(set) var parts: Set<UInt64>
    let performer: Performer
    private(set) var snapshot: DeviceSnapshot?
    private var bindings = Bindings()
    private var profile: AppProfile?
    private var battery: BatteryInfo?
    private var lowBattery = LowBattery()

    var id: String? { key }
    private var config: DeviceConfig { agent.store.config.devices[key] ?? DeviceConfig() }
    private var settings: DeviceSettings { config.settings }
    private var natural: Bool { settings.scrollDirection.map { $0 == .natural } ?? agent.systemNatural }
    /// It scrolls as it came until somebody wants it otherwise.
    private var glides: Bool { settings.smoothScroll ?? false }

    init(agent: Agent, key: String, facts: PointerFacts, parts: Set<UInt64>) {
        self.agent = agent
        self.key = key
        self.facts = facts
        self.parts = parts
        performer = Performer(agent: agent)
        performer.mouse = self
        if agent.store.config.devices[key]?.name != facts.title {
            agent.store.update { $0.devices[key, default: DeviceConfig()].name = facts.title }
        }
        Log.info("\(facts.title) (\(key)) is here")
        lookAtBattery()
    }

    func close() {
        performer.scroller.stop()
        remember()
        snapshot?.online = false
        snapshot.map(agent.wentAway)
    }

    /// It is still known when it isn't here.
    func remember() {
        guard let snapshot else { return }
        agent.memory.update { $0.mice[key] = snapshot }
    }

    func adapt(force: Bool) {
        let act = agent.canPerformActions
        let config = config
        profile = agent.store.config.general.appProfiles ? config.profile(for: agent.apps.current?.bundleID) : nil
        bindings = profile.map { config.bindings.overlay($0.bindings) } ?? config.bindings
        // Its events come as the system has turned them.
        performer.turned = natural != agent.systemNatural
        performer.glide(unitsPerNotch: act && glides ? 1 : nil, settings)
        agent.plain.speed(of: self, act ? settings.effectivePointerSpeed : 1, force: force)
        publish()
        agent.tapChanged()
    }

    var tapPlan: TapPlan {
        let act = agent.canPerformActions
        let buttons = Dictionary(uniqueKeysWithValues: bindings.buttons.compactMap { key, action in SystemButton.number(key).map { ($0, action) } })
        return TapPlan(buttons: act ? buttons : [:],
                       wheel: act && !facts.isTouchMouse ? TapPlan.Wheel(settings, turned: performer.turned, smooth: glides) : .asItCame,
                       told: agent.monitoring ? Set(1...31) : [])
    }

    private func publish() {
        var s = DeviceSnapshot(id: key, name: facts.title)
        s.maker = facts.brand
        s.plain = true
        s.connection = facts.connection
        s.online = true
        s.battery = battery
        s.capabilities = facts.capabilities
        s.capabilities.battery = battery != nil
        s.state.smoothScrolling = agent.canPerformActions && glides
        s.controls = facts.controls(seen: agent.memory.now.buttons[key] ?? [])
        s.activeProfile = profile?.id
        snapshot = s
        agent.changed(self)
    }

    // MARK: What only the mouse can do

    func perform(_ request: DeviceRequest) {
        switch request {
        case .scroll(let dx, let dy):
            performer.scroller.add(dx: dx, dy: dy)
        case .toggleSmoothScroll:
            agent.toggleSmooth(key, now: glides)
            adapt()
        case .toggleScrollDirection:
            agent.turnScrolling(key, now: natural)
            adapt()
        case .showBattery:
            agent.showBattery(battery, of: config.title(of: facts.title))
        default:
            break // This one has nothing of that kind.
        }
    }

    func noticed(button: Int) {
        guard !facts.controls(seen: agent.memory.now.buttons[key] ?? []).contains(where: { $0.key == SystemButton.key(button) }) else { return }
        agent.memory.update { $0.buttons[key, default: []].append(button) }
        publish()
    }

    func listeningChanged() {
        if agent.monitoring { lookAtBattery() }
    }

    func lookAtBattery() {
        let percent = parts.lazy.compactMap(Registry.battery).first
        guard percent != battery?.percent else { return }
        battery = percent.map { BatteryInfo(percent: $0) }
        if snapshot != nil { publish() }
        if lowBattery.warns(battery, below: agent.store.config.general.lowBatteryPercent), let percent {
            agent.lowBattery(config.title(of: facts.title), percent: percent)
        }
    }

    func restoreNative() async { performer.scroller.stop() }
}

/// Every mouse that macOS knows. The devices are only asked what they are, and never opened.
/// Those that `DeviceManager` doesn't take care of are plain ones.
@MainActor
final class PlainMice {
    unowned let agent: Agent
    private(set) var mice: [PlainMouse] = []
    /// Whose events the HID devices send, by their numbers in the registry.
    private(set) var owners: [UInt64: String] = [:]
    private var found: [UInt64: PointerFacts] = [:]
    private var manager: IOHIDManager?
    private var timer: Timer?
    private let speeds = PointerSpeeds()

    init(agent: Agent) {
        self.agent = agent
    }

    func start() {
        let m = IOHIDManagerCreate(kCFAllocatorDefault, IOOptionBits(kIOHIDOptionsTypeNone))
        let kinds = [kHIDUsage_GD_Mouse, kHIDUsage_GD_Pointer].map { [kIOHIDDeviceUsagePageKey: kHIDPage_GenericDesktop, kIOHIDDeviceUsageKey: $0] }
        IOHIDManagerSetDeviceMatchingMultiple(m, kinds as CFArray)
        let me = Unmanaged.passUnretained(self).toOpaque()
        IOHIDManagerRegisterDeviceMatchingCallback(m, { me, _, _, device in
            let mice = Unmanaged<PlainMice>.fromOpaque(me!).takeUnretainedValue()
            MainActor.assumeIsolated { mice.added(device) }
        }, me)
        IOHIDManagerRegisterDeviceRemovalCallback(m, { me, _, _, device in
            let mice = Unmanaged<PlainMice>.fromOpaque(me!).takeUnretainedValue()
            MainActor.assumeIsolated { mice.removed(device) }
        }, me)
        IOHIDManagerScheduleWithRunLoop(m, CFRunLoopGetMain(), CFRunLoopMode.commonModes.rawValue)
        manager = m
        // Nobody says so when a battery gets lower.
        let t = Timer(timeInterval: 600, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.mice.forEach { $0.lookAtBattery() } }
        }
        t.tolerance = 120
        RunLoop.main.add(t, forMode: .common)
        timer = t
    }

    private func added(_ device: IOHIDDevice) {
        guard let id = Registry.number(of: IOHIDDeviceGetService(device)), found[id] == nil else { return }
        let facts = PointerFacts(device)
        guard facts.isMouse else { return Log.debug("\(facts.title) isn't a mouse") }
        found[id] = facts
        // One that speaks HID++ shows that a moment later.
        DispatchQueue.main.asyncAfter(deadline: .now() + (facts.vendor == logitechVendorID ? 1.5 : 0.05)) { [weak self] in
            MainActor.assumeIsolated { self?.refresh() }
        }
    }

    private func removed(_ device: IOHIDDevice) {
        guard let id = Registry.number(of: IOHIDDeviceGetService(device)), found.removeValue(forKey: id) != nil else { return }
        refresh()
    }

    /// Finds out again which of them are plain, and whose the others are.
    func refresh() {
        var all: [String: (facts: PointerFacts, parts: Set<UInt64>)] = [:]
        owners = [:]
        for (part, facts) in found {
            switch agent.devices.owner(of: part, facts) {
            case .mouse(let c):
                owners[part] = c.id
                c.buttons = facts.buttons
            case .unknownYet:
                break
            case .nobody:
                // Some have several HID devices in one.
                all[facts.mark, default: (facts, [])].parts.insert(part)
                if let had = all[facts.mark]?.facts, facts.buttons > had.buttons { all[facts.mark]?.facts = facts }
            }
        }
        var taken: Set<String> = [], still: [PlainMouse] = [], grown: [PlainMouse] = []
        for (mark, mouse) in all.sorted(by: { $0.key < $1.key }) {
            // A second one of the same kind needs a name of its own.
            let key = taken.contains(mouse.facts.id) ? "\(mouse.facts.id)-\(mark)" : mouse.facts.id
            guard taken.insert(key).inserted else { continue }
            for part in mouse.parts { owners[part] = key }
            if let had = mice.first(where: { $0.key == key && $0.facts == mouse.facts }) {
                if had.parts != mouse.parts { grown.append(had) }
                had.parts = mouse.parts
                still.append(had)
            } else {
                still.append(PlainMouse(agent: agent, key: key, facts: mouse.facts, parts: mouse.parts))
            }
        }
        let gone = mice.filter { m in !still.contains { $0 === m } }
        let new = still.filter { s in !mice.contains { $0 === s } }
        mice = still
        for m in gone {
            Log.info("\(m.facts.title) has gone")
            m.close()
        }
        for m in new + grown {
            m.adapt(force: true)
            m.remember()
        }
        agent.tapChanged()
    }

    // MARK: How fast the pointer goes

    func speed(of mouse: Mouse, _ speed: Double, force: Bool) {
        guard let id = mouse.id else { return }
        speeds.set(speed, for: Set(owners.filter { $0.value == id }.keys), force: force)
    }

    // MARK: Quitting

    func stop() {
        speeds.restore()
        for m in mice { m.remember() }
    }
}

private extension PointerFacts {
    init(_ device: IOHIDDevice) {
        self.init()
        let info = HIDDeviceInfo(device: device)
        func flag(_ key: String) -> Bool { (IOHIDDeviceGetProperty(device, key as CFString) as? NSNumber)?.boolValue ?? false }
        vendor = info.vendorID
        product = info.productID
        name = info.product
        maker = info.manufacturer
        serial = info.serial
        transport = info.transport
        location = info.locationID
        buttons = info.buttons
        builtIn = flag(kIOHIDBuiltInKey)
        virtual = flag("HIDVirtualDevice")
        touches = info.usagePairs.contains { $0.page == kHIDPage_Digitizer }
        types = info.isKeyboard && info.usagePairs.first.map { $0.page == kHIDPage_GenericDesktop && $0.usage == kHIDUsage_GD_Mouse } != true
    }
}

/// Makes the pointer of a mouse faster or slower that itself knows only one speed (see
/// `PointerResolution`). It lasts until the mouse is unplugged, so whoever quits sets it back.
@MainActor
private final class PointerSpeeds {
    private typealias CreateClient = @convention(c) (CFAllocator?) -> Unmanaged<IOHIDEventSystemClient>?
    private static let resolution = "HIDPointerResolution" as CFString
    /// The simple kind of client, which is the public one, isn't let near the resolution.
    private lazy var client = Registry.function("IOHIDEventSystemClientCreate", CreateClient.self)?(kCFAllocatorDefault)?.takeRetainedValue()
        ?? IOHIDEventSystemClientCreateSimpleClient(kCFAllocatorDefault)
    /// What was written down for a service before: nothing, for most of them.
    private var before: [UInt64: (service: IOHIDServiceClient, own: Int?)] = [:]
    /// How fast the devices are.
    private var now: [UInt64: Double] = [:]

    func set(_ speed: Double, for devices: Set<UInt64>, force: Bool, isSecondTry: Bool = false) {
        // Going through all services takes a moment, and hardly ever is there something to do.
        guard devices.contains(where: { now[$0, default: 1] != speed }) || (force && speed != 1) else { return }
        for device in devices { now[device] = speed }
        var missing = devices
        for service in IOHIDEventSystemClientCopyServices(client) as? [IOHIDServiceClient] ?? [] {
            guard let id = (IOHIDServiceClientGetRegistryID(service) as? NSNumber)?.uint64Value,
                  let device = Registry.hidDevice(above: id), devices.contains(device) else { continue }
            missing.remove(device)
            // Nothing is changed that nobody has touched.
            if before[id] == nil {
                if speed == 1 { continue }
                before[id] = (service, IOHIDServiceClientCopyProperty(service, Self.resolution) as? Int)
            }
            write(PointerResolution.value(speed: speed, from: before[id]?.own), to: service)
        }
        guard !missing.isEmpty, !isSecondTry, speed != 1 else { return }
        // It has only just been connected.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
            MainActor.assumeIsolated {
                guard let self, missing.allSatisfy({ self.now[$0] == speed }) else { return }
                self.set(speed, for: missing, force: true, isSecondTry: true)
            }
        }
    }

    func restore() {
        for (service, own) in before.values { write(own ?? PointerResolution.usual, to: service) }
        before = [:]
        now = [:]
    }

    private func write(_ value: Int, to service: IOHIDServiceClient) {
        guard IOHIDServiceClientCopyProperty(service, Self.resolution) as? Int != value else { return }
        IOHIDServiceClientSetProperty(service, Self.resolution, value as CFNumber)
        // The system only looks at it again when it is told how much to accelerate.
        let acceleration = (IOHIDServiceClientCopyProperty(service, "HIDPointerAccelerationType" as CFString) as? String ?? "HIDMouseAcceleration") as CFString
        if let now = IOHIDServiceClientCopyProperty(service, acceleration) { IOHIDServiceClientSetProperty(service, acceleration, now) }
    }
}
