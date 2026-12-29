import Foundation

/// What a pointing device says about itself. Is it a mouse, and what is it called?
public struct PointerFacts: Equatable, Sendable {
    public var vendor = 0
    public var product = 0
    public var name = ""
    public var maker = ""
    public var serial = ""
    public var transport = ""
    public var location = 0
    /// How many buttons it could have. Most say more than there are.
    public var buttons = 0
    public var builtIn = false
    /// A program pretends to be one.
    public var virtual = false
    /// It has a surface for fingers.
    public var touches = false
    /// It has keys as well, and they come first.
    public var types = false

    public init() {}

    public static func isApple(_ vendor: Int) -> Bool { vendor == 0x05AC || vendor == 0x004C }

    private static let others = ["trackpad", "touchpad", "touch pad", "keyboard", "keypad", "keychron", "tablet", "wacom", "stylus",
                                 "digitizer", "gamepad", "joystick", "virtual", "karabiner"]
    private static let receivers = ["receiver", "dongle", "2.4g", "wireless", "nano"]

    private func says(_ words: [String]) -> Bool {
        let name = name.lowercased()
        return words.contains { name.contains($0) }
    }

    public var isMouse: Bool {
        if builtIn || virtual || transport.lowercased().contains("virtual") { return false }
        if says(["mouse", "trackball"]) { return true }
        // A keyboard that can move the pointer isn't a mouse, but its receiver may have one as well.
        return !touches && !says(Self.others) && (!types || says(Self.receivers))
    }

    /// A Magic Mouse scrolls by itself, and has no button that isn't left or right.
    public var isTouchMouse: Bool { Self.isApple(vendor) && says(["magic mouse"]) }

    /// The same at every start.
    public var id: String { String(format: "plain-%04x-%04x", vendor, product) }

    /// Tells two of the same kind apart.
    public var mark: String {
        let own = serial.lowercased().filter { $0.isASCII && ($0.isLetter || $0.isNumber) }
        return own.contains { $0 != "0" } ? String(own.suffix(12)) : String(format: "%08x", location)
    }

    public var title: String {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if !name.isEmpty { return name }
        return brand.map { "\($0) mouse" } ?? "Mouse"
    }

    /// Who made it: those that are known by their number, as many call themselves something odd.
    public var brand: String? {
        if let known = Self.brands[vendor] { return known }
        let maker = maker.trimmingCharacters(in: .whitespacesAndNewlines)
        return maker.isEmpty ? nil : maker
    }

    private static let brands = [
        0x046D: "Logitech", 0x05AC: "Apple", 0x004C: "Apple", 0x045E: "Microsoft", 0x1532: "Razer", 0x1038: "SteelSeries",
        0x1B1C: "Corsair", 0x413C: "Dell", 0x03F0: "HP", 0x17EF: "Lenovo", 0x0B05: "ASUS", 0x1E7D: "Roccat", 0x047D: "Kensington",
        0x056E: "Elecom", 0x1AF3: "Zowie", 0x0951: "HyperX", 0x2516: "Cooler Master", 0x145F: "Trust", 0x09DA: "A4Tech",
        0x258A: "Glorious", 0x054C: "Sony", 0x04E8: "Samsung", 0x2717: "Xiaomi", 0x1462: "MSI", 0x0D8C: "Turtle Beach",
    ]

    public var connection: ConnectionInfo {
        if transport.lowercased().contains("bluetooth") { return ConnectionInfo(transport: "bluetooth") }
        return ConnectionInfo(transport: says(Self.receivers) ? "receiver" : "usb")
    }

    /// Which of its buttons there is something to set for. Those beyond the five that every
    /// system knows are only there once they were pressed.
    public func controls(seen: [Int]) -> [ControlInfo] {
        let usual = isTouchMouse ? [1] : buttons >= 5 ? [1, 2, 3, 4] : buttons == 2 ? [1] : [1, 2]
        return Set(usual + (isTouchMouse ? [] : seen)).sorted().map(SystemButton.control)
    }

    public var capabilities: Capabilities {
        var can = Capabilities()
        can.pointerSpeed = true
        can.gestures = true
        if !isTouchMouse { can.takeWheel() }
        return can
    }
}

/// How fast the system makes the pointer go for a mouse that knows only one speed. macOS asks
/// how many counts such a mouse has to an inch: with fewer of them each one goes farther.
public enum PointerResolution {
    /// What macOS takes for a mouse that doesn't say, as it writes it down.
    public static let usual = 400 * 65536

    public static func value(speed: Double, from own: Int?) -> Int {
        Int((Double(own ?? usual) / min(max(speed, 0.1), 3)).rounded())
    }
}
