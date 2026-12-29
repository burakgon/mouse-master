import Foundation

/// Everything the window shows (`AgentState` in contract/types.ts), pushed by the agent
/// whenever something changes. Reading it is lenient: what is missing is as if it were off.
public struct AgentState: Codable, Equatable, Sendable {
    public var agentVersion = ""
    public var os = "mac"
    public var devices: [DeviceSnapshot] = []
    public var config = Config()
    public var permissions = Permissions()
    public var activeApp: ActiveApp?
    public var conflicts: [ConflictInfo] = []
    /// The system setting for trackpads and mice; mice can override it per device.
    public var systemNaturalScrolling = true
    /// Newer versions; nil when this copy cannot update itself.
    public var update: UpdateStatus?
    /// The version that was here before, until somebody has looked at what is new since.
    public var news: String?

    public init() {}

    enum CodingKeys: String, CodingKey {
        case agentVersion, os, devices, config, permissions, activeApp, conflicts, systemNaturalScrolling, update, news
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        agentVersion = c.value(.agentVersion, "")
        os = c.value(.os, "mac")
        devices = try c.decodeIfPresent([DeviceSnapshot].self, forKey: .devices) ?? []
        config = c.value(.config, Config())
        permissions = c.value(.permissions, Permissions())
        activeApp = c.optional(.activeApp)
        conflicts = c.value(.conflicts, [])
        systemNaturalScrolling = c.value(.systemNaturalScrolling, true)
        update = c.optional(.update)
        news = c.optional(.news)
    }
}

public struct Permissions: Codable, Equatable, Sendable {
    /// It may hear the mouse, and press keys.
    public var hear = true
    public var press = true
    /// The same as macOS calls them. Accessibility: keys, clicks and scrolling. Input
    /// Monitoring: only needed when macOS refuses to open a device without it.
    public var accessibility = true
    public var inputMonitoringNeeded = false
    public var inputMonitoring = false

    public init() {}

    public init(accessibility: Bool, inputMonitoringNeeded: Bool, inputMonitoring: Bool) {
        hear = !inputMonitoringNeeded || inputMonitoring
        press = accessibility
        self.accessibility = accessibility
        self.inputMonitoringNeeded = inputMonitoringNeeded
        self.inputMonitoring = inputMonitoring
    }
}

public struct ActiveApp: Codable, Equatable, Sendable {
    public var bundleID: String
    public var name: String

    public init(bundleID: String, name: String) {
        self.bundleID = bundleID
        self.name = name
    }
}

/// Another program that takes over the mouse too.
public struct ConflictInfo: Codable, Equatable, Identifiable, Sendable {
    public var id: String
    public var name: String
    public var pid: Int32

    public init(id: String, name: String, pid: Int32) {
        self.id = id
        self.name = name
        self.pid = pid
    }
}

public struct DeviceSnapshot: Codable, Equatable, Identifiable, Sendable {
    /// `<model id>-<unit id>` for a Logitech mouse, the same over Bluetooth and receivers;
    /// `plain-<vendor>-<product>` for any other.
    public var id = ""
    public var name = ""
    public var maker: String?
    public var kind = "mouse"
    /// It speaks no language of its own: the system passes on what it does.
    public var plain: Bool?
    public var modelID = ""
    public var unitID = ""
    public var serial: String?
    public var firmware: [FirmwareInfo] = []
    public var protocolVersion = ""
    public var connection = ConnectionInfo(transport: "usb")
    public var online = false
    /// Settings are being read or written.
    public var busy = false
    public var battery: BatteryInfo?
    public var capabilities = Capabilities()
    public var state = HardwareState()
    /// Every button that something can be set for.
    public var controls: [ControlInfo] = []
    public var features: [FeatureInfo] = []
    /// Id of the application profile in effect.
    public var activeProfile: String?
    public var error: String?

    public init(id: String, name: String) {
        self.id = id
        self.name = name
    }

    enum CodingKeys: String, CodingKey {
        case id, name, maker, kind, plain, modelID, unitID, serial, firmware, protocolVersion, connection, online, busy
        case battery, capabilities, state, controls, features, activeProfile, error
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = c.value(.name, "")
        maker = c.optional(.maker)
        kind = c.value(.kind, "mouse")
        plain = c.optional(.plain)
        modelID = c.value(.modelID, "")
        unitID = c.value(.unitID, "")
        serial = c.optional(.serial)
        firmware = c.value(.firmware, [])
        protocolVersion = c.value(.protocolVersion, "")
        connection = c.value(.connection, ConnectionInfo(transport: "usb"))
        online = c.value(.online, false)
        busy = c.value(.busy, false)
        battery = c.optional(.battery)
        capabilities = c.value(.capabilities, Capabilities())
        state = c.value(.state, HardwareState())
        controls = c.value(.controls, [])
        features = c.value(.features, [])
        activeProfile = c.optional(.activeProfile)
        error = c.optional(.error)
    }

    public func control(_ key: String) -> ControlInfo? { controls.first { $0.key == key } }
}

public struct ConnectionInfo: Codable, Equatable, Sendable {
    /// "bluetooth", "usb" or "receiver".
    public var transport: String
    public var receiverName: String?
    public var slot: Int?

    public init(transport: String, receiverName: String? = nil, slot: Int? = nil) {
        self.transport = transport
        self.receiverName = receiverName
        self.slot = slot
    }

    public var label: String {
        switch transport {
        case "bluetooth": return "Bluetooth"
        case "usb": return "USB"
        default: return receiverName ?? "Receiver"
        }
    }
}

public struct BatteryInfo: Codable, Equatable, Sendable {
    public var percent: Int?
    /// "critical", "low", "good" or "full".
    public var level: String?
    public var charging = false
    public var full = false

    public init(percent: Int?, level: String? = nil, charging: Bool = false, full: Bool = false) {
        self.percent = percent
        self.level = level
        self.charging = charging
        self.full = full
    }

    enum CodingKeys: String, CodingKey { case percent, level, charging, full }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(percent: c.optional(.percent), level: c.optional(.level), charging: c.value(.charging, false), full: c.value(.full, false))
    }
}

public struct FirmwareInfo: Codable, Equatable, Sendable {
    public var kind: Int
    public var name: String
    public var version: String

    public init(kind: Int, name: String, version: String) {
        self.kind = kind
        self.name = name
        self.version = version
    }
}

public struct FeatureInfo: Codable, Equatable, Sendable {
    public var id: Int
    public var name: String
    public var version: Int
    public var hidden: Bool

    public init(id: Int, name: String, version: Int, hidden: Bool) {
        self.id = id
        self.name = name
        self.version = version
        self.hidden = hidden
    }
}

public struct ControlInfo: Codable, Equatable, Identifiable, Sendable {
    /// What Logitech calls it; 0 where only the system knows it.
    public var cid: Int
    public var key: String
    public var name: String
    public var role: String
    /// Holding it and moving can mean something.
    public var gestures: Bool

    public var id: String { key }

    public init(cid: Int = 0, key: String, name: String, role: String, gestures: Bool) {
        self.cid = cid
        self.key = key
        self.name = name
        self.role = role
        self.gestures = gestures
    }

    enum CodingKeys: String, CodingKey { case cid, key, name, role, gestures }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let key = try c.decode(String.self, forKey: .key)
        self.init(cid: c.value(.cid, 0), key: key, name: c.value(.name, key), role: c.value(.role, key), gestures: c.value(.gestures, false))
    }
}

public struct DPICaps: Codable, Equatable, Sendable {
    public var min: Int
    public var max: Int
    public var step: Int?
    public var values: [Int]?
    public var defaultValue: Int

    public init(min: Int, max: Int, step: Int?, values: [Int]?, defaultValue: Int) {
        self.min = min
        self.max = max
        self.step = step
        self.values = values
        self.defaultValue = defaultValue
    }

    public func snap(_ v: Int) -> Int {
        if let values, !values.isEmpty { return values.min { abs($0 - v) < abs($1 - v) } ?? v }
        let s = Swift.max(step ?? 1, 1)
        let c = Swift.min(Swift.max(v, self.min), self.max)
        return Swift.min(self.min + ((c - self.min + s / 2) / s) * s, self.max)
    }

    /// Where a speed is between the slowest and the fastest, as a hand feels it: from 0 to 1.
    public func share(of dpi: Int) -> Double {
        guard self.min > 0, self.max > self.min, dpi > 0 else { return 0 }
        return Swift.min(Swift.max(log(Double(dpi) / Double(self.min)) / log(Double(self.max) / Double(self.min)), 0), 1)
    }
}

/// Says once that a battery is low, and again only after it was charged.
public struct LowBattery: Equatable, Sendable {
    private var warned = false

    public init() {}

    public mutating func warns(_ battery: BatteryInfo?, below limit: Int) -> Bool {
        guard let battery, let percent = battery.percent else { return false }
        if battery.charging || percent > limit + 2 { warned = false }
        guard !battery.charging, percent <= limit, !warned else { return false }
        warned = true
        return true
    }
}

/// What this mouse can do. The window hides the rest.
public struct Capabilities: Codable, Equatable, Sendable {
    public var dpi: DPICaps?
    /// The system makes more or less of what the mouse says.
    public var pointerSpeed = false
    public var smartShift = false
    public var smartShiftTorque = false
    public var smartShiftDefaultThreshold: Int?
    public var smoothScroll = false
    public var scrollSpeed = false
    public var scrollAcceleration = false
    public var scrollDirection = false
    /// The mouse itself tells how its wheel turns, in steps finer than a notch.
    public var hiresWheel = false
    public var wheelMultiplier: Int?
    public var thumbwheel = false
    public var thumbwheelTouch = false
    public var thumbwheelTap = false
    public var hosts: Int?
    public var hostNamesWritable = false
    public var haptics = false
    /// The names of the taps it knows, in the order of their numbers.
    public var waveforms: [String]?
    public var gestures = false
    public var battery = false

    public init() {}

    enum CodingKeys: String, CodingKey {
        case dpi, pointerSpeed, smartShift, smartShiftTorque, smartShiftDefaultThreshold
        case smoothScroll, scrollSpeed, scrollAcceleration, scrollDirection, hiresWheel, wheelMultiplier
        case thumbwheel, thumbwheelTouch, thumbwheelTap, hosts, hostNamesWritable, haptics, waveforms, gestures, battery
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        dpi = c.optional(.dpi)
        pointerSpeed = c.value(.pointerSpeed, false)
        smartShift = c.value(.smartShift, false)
        smartShiftTorque = c.value(.smartShiftTorque, false)
        smartShiftDefaultThreshold = c.optional(.smartShiftDefaultThreshold)
        smoothScroll = c.value(.smoothScroll, false)
        scrollSpeed = c.value(.scrollSpeed, false)
        scrollAcceleration = c.value(.scrollAcceleration, false)
        scrollDirection = c.value(.scrollDirection, false)
        hiresWheel = c.value(.hiresWheel, false)
        wheelMultiplier = c.optional(.wheelMultiplier)
        thumbwheel = c.value(.thumbwheel, false)
        thumbwheelTouch = c.value(.thumbwheelTouch, false)
        thumbwheelTap = c.value(.thumbwheelTap, false)
        hosts = c.optional(.hosts)
        hostNamesWritable = c.value(.hostNamesWritable, false)
        haptics = c.value(.haptics, false)
        waveforms = c.optional(.waveforms)
        gestures = c.value(.gestures, false)
        battery = c.value(.battery, false)
    }

    /// Everything about the wheel can be set.
    public mutating func takeWheel() {
        smoothScroll = true
        scrollSpeed = true
        scrollAcceleration = true
        scrollDirection = true
    }
}

public struct HostEntry: Codable, Equatable, Identifiable, Sendable {
    public var index: Int
    public var paired: Bool
    public var bus: String
    public var name: String
    public var current: Bool

    public var id: Int { index }

    public init(index: Int, paired: Bool, bus: String, name: String, current: Bool) {
        self.index = index
        self.paired = paired
        self.bus = bus
        self.name = name
        self.current = current
    }

    enum CodingKeys: String, CodingKey { case index, paired, bus, name, current }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(index: try c.decode(Int.self, forKey: .index), paired: c.value(.paired, false), bus: c.value(.bus, ""),
                  name: c.value(.name, ""), current: c.value(.current, false))
    }
}

/// What the device reports right now.
public struct HardwareState: Codable, Equatable, Sendable {
    public var dpi: Int?
    /// "ratchet" or "free-spin".
    public var wheelMode: String?
    public var smartShiftThreshold: Int?
    public var smartShiftTorque: Int?
    public var currentHost: Int?
    public var hosts: [HostEntry] = []
    public var haptics: Bool?
    public var hapticsLevel: Int?
    /// The main wheel is handled by Mouse Master (smooth scrolling).
    public var smoothScrolling = false
    /// The thumb wheel is handled by Mouse Master.
    public var thumbwheelDiverted = false

    public init() {}

    enum CodingKeys: String, CodingKey {
        case dpi, wheelMode, smartShiftThreshold, smartShiftTorque, currentHost, hosts, haptics, hapticsLevel
        case smoothScrolling, thumbwheelDiverted
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        dpi = c.optional(.dpi)
        wheelMode = c.optional(.wheelMode)
        smartShiftThreshold = c.optional(.smartShiftThreshold)
        smartShiftTorque = c.optional(.smartShiftTorque)
        currentHost = c.optional(.currentHost)
        hosts = c.value(.hosts, [])
        haptics = c.optional(.haptics)
        hapticsLevel = c.optional(.hapticsLevel)
        smoothScrolling = c.value(.smoothScrolling, false)
        thumbwheelDiverted = c.value(.thumbwheelDiverted, false)
    }

    public var smartShiftEnabled: Bool? {
        guard let t = smartShiftThreshold else { return nil }
        return t != 0 && t != 255
    }
}
