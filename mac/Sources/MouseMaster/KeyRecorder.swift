import AppKit
import Carbon
import MouseMasterKit

/// Hears every key for the page while it records a shortcut, also those that the menu bar or
/// the system would take.
@MainActor
final class KeyRecorder {
    var onKey: ([String: Any]) -> Void = { _ in }
    private var monitor: Any?
    private var systemKeys: UnsafeMutableRawPointer?

    func start() {
        guard monitor == nil else { return }
        // Takes ⌘Space and the like away from the system (only with the Accessibility permission).
        systemKeys = PushSymbolicHotKeyMode(OptionBits(kHIHotKeyModeAllDisabled))
        monitor = NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .keyUp, .flagsChanged]) { [weak self] event in
            MainActor.assumeIsolated { _ = Self.message(for: event).map { self?.onKey($0) } }
            return nil
        }
    }

    func stop() {
        guard let monitor else { return }
        NSEvent.removeMonitor(monitor)
        self.monitor = nil
        if let systemKeys { PopSymbolicHotKeyMode(systemKeys) }
        systemKeys = nil
    }

    /// What the page is told about it, if anything.
    static func message(for event: NSEvent) -> [String: Any]? {
        let held = Modifiers(event.modifierFlags)
        switch event.type {
        case .flagsChanged:
            return ["event": "key", "modifiers": held.names, "display": held.symbols, "only": true]
        case .keyDown where !event.isARepeat:
            let combo = KeyCombo(recorded: Int(event.keyCode), held: held)
            return ["event": "key", "keyCode": Int(event.keyCode), "modifiers": combo.modifiers.names, "display": combo.label]
        default:
            return nil
        }
    }
}

extension Modifiers {
    init(_ flags: NSEvent.ModifierFlags) {
        self = []
        for (flag, own) in [(NSEvent.ModifierFlags.control, Modifiers.control), (.option, .option), (.shift, .shift),
                            (.command, .command), (.function, .function)] where flags.contains(flag) { insert(own) }
    }
}

/// Names of keys on the current keyboard layout (so a Turkish Q keyboard shows "Ş", not ";").
enum KeyboardLayout {
    static func name(for code: Int) -> String? {
        guard let source = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue(),
              let raw = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData) else { return nil }
        let data = Unmanaged<CFData>.fromOpaque(raw).takeUnretainedValue() as Data
        return data.withUnsafeBytes { buffer -> String? in
            guard let layout = buffer.bindMemory(to: UCKeyboardLayout.self).baseAddress else { return nil }
            var dead: UInt32 = 0
            var chars = [UniChar](repeating: 0, count: 4)
            var length = 0
            let err = UCKeyTranslate(layout, UInt16(code), UInt16(kUCKeyActionDisplay), 0, UInt32(LMGetKbdType()),
                                     OptionBits(kUCKeyTranslateNoDeadKeysBit), &dead, chars.count, &length, &chars)
            guard err == noErr, length > 0 else { return nil }
            let s = String(utf16CodeUnits: chars, count: length).trimmingCharacters(in: .controlCharacters)
            return s.isEmpty ? nil : s
        }
    }
}
