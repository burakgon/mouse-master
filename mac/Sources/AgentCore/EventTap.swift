import CoreGraphics
import Foundation
import IOKit
import IOKit.hid
import MouseMasterKit

/// The place where the events of all mice come by on their way into the system. It is only there
/// while something has to be done to them. What becomes of an event is decided at once
/// (`TapMouse`), on a thread that does nothing else; what follows from it is done on the main one.
final class EventTap: @unchecked Sendable {
    private let lock = NSLock()
    /// The mice whose events matter, and by the number of a HID device in the registry whose it is.
    private var mice: [String: TapMouse] = [:]
    private var owners: [UInt64: String] = [:]
    /// The HID device behind everybody who sends events.
    private var homes: [UInt64: UInt64] = [:]
    /// The mouse that was used last, for events that don't say who sent them.
    private var last: String?
    /// Where the pointer has to stay during a gesture, and that it has been stopped there.
    private var origin = CGPoint.zero
    private var stopped = false

    /// Presses and the wheel; and the way of the pointer, which only matters while a button is held.
    private var port: CFMachPort?
    private var moves: CFMachPort?
    /// The events that come by now, and those that should.
    private var mask: CGEventMask = 0
    private var wanted: CGEventMask = 0
    private var following = false

    /// Whose events are those of a hand: the system's own, which has the number 0.
    private let hand: Int64
    private let carryOut: @MainActor (String, [TapOrder]) -> Void
    private lazy var loop: CFRunLoop = startThread()

    init(hand: Int64 = 0, carryOut: @escaping @MainActor (String, [TapOrder]) -> Void) {
        self.hand = hand
        self.carryOut = carryOut
    }

    // MARK: What is wanted

    /// Tells what is set for every mouse now. Whatever is held goes on as it was until it is let go.
    @MainActor
    func set(_ plans: [String: TapPlan], owners: [UInt64: String]) {
        lock.lock()
        defer { lock.unlock() }
        self.owners = owners
        for id in Array(mice.keys) where plans[id] == nil {
            var gone = mice.removeValue(forKey: id)
            pass(id, gone?.letGo() ?? [])
        }
        for (id, plan) in plans { mice[id, default: TapMouse(plan: plan)].plan = plan }
        if let known = last, !owners.values.contains(known) { last = nil }
        wanted = Self.mask(for: plans.values)
        follow()
    }

    private static func mask(for plans: some Collection<TapPlan>) -> CGEventMask {
        var types: [CGEventType] = []
        let buttons = Set(plans.flatMap { $0.told.union($0.buttons.keys) })
        if buttons.contains(1) { types += [.rightMouseDown, .rightMouseUp] }
        if buttons.contains(where: { $0 > 1 }) { types += [.otherMouseDown, .otherMouseUp] }
        if plans.contains(where: { $0.wheel != .asItCame }) { types.append(.scrollWheel) }
        return mask(types)
    }

    private static func mask(_ types: [CGEventType]) -> CGEventMask { types.reduce(0) { $0 | 1 << CGEventMask($1.rawValue) } }

    // MARK: Its thread

    private func startThread() -> CFRunLoop {
        let ready = DispatchSemaphore(value: 0)
        nonisolated(unsafe) var loop: CFRunLoop!
        let thread = Thread {
            loop = CFRunLoopGetCurrent()
            // Without anything to wait for a run loop ends.
            RunLoop.current.add(NSMachPort(), forMode: .common)
            ready.signal()
            CFRunLoopRun()
        }
        thread.name = "event tap"
        thread.qualityOfService = .userInteractive
        thread.start()
        ready.wait()
        return loop
    }

    private func onItsThread(_ work: @escaping () -> Void) {
        CFRunLoopPerformBlock(loop, CFRunLoopMode.commonModes.rawValue, work)
        CFRunLoopWakeUp(loop)
    }

    private func open(_ mask: CGEventMask) {
        lock.lock()
        defer { lock.unlock() }
        // The new one is there before the old one goes, so that nothing slips through.
        let old = [port, moves].compactMap { $0 }
        port = nil
        moves = nil
        following = false
        if mask != 0 {
            port = makeTap(mask)
            moves = makeTap(Self.mask([.mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged]))
            moves.map { CGEvent.tapEnable(tap: $0, enable: false) }
            if port == nil { Log.error("macOS doesn't let Mouse Master see the events of the mice") }
            follow()
        }
        for tap in old {
            CGEvent.tapEnable(tap: tap, enable: false)
            CFMachPortInvalidate(tap)
        }
    }

    private func makeTap(_ mask: CGEventMask) -> CFMachPort? {
        let callback: CGEventTapCallBack = { _, type, event, context in
            Unmanaged<EventTap>.fromOpaque(context!).takeUnretainedValue().handle(type, event)
        }
        let me = Unmanaged.passUnretained(self).toOpaque()
        guard let tap = CGEvent.tapCreate(tap: .cghidEventTap, place: .headInsertEventTap, options: .defaultTap,
                                          eventsOfInterest: mask, callback: callback, userInfo: me) else { return nil }
        CFRunLoopAddSource(CFRunLoopGetCurrent(), CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0), .commonModes)
        return tap
    }

    // MARK: Events

    private func handle(_ type: CGEventType, _ event: CGEvent) -> Unmanaged<CGEvent>? {
        let asItIs = Unmanaged.passUnretained(event)
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if isOff { goOn() }
            return asItIs
        }
        // What a program has made up, Mouse Master included, isn't the hand.
        guard event.getIntegerValueField(.eventSourceUnixProcessID) == hand, let what = TapEvent(type, event) else { return asItIs }
        lock.lock()
        defer { lock.unlock() }
        guard let id = mouse(of: event), let (verdict, orders) = mice[id]?.take(what, time: ProcessInfo.processInfo.systemUptime) else { return asItIs }
        pass(id, orders)
        if case .down = what, verdict == .swallow { origin = event.location }
        follow()
        switch verdict {
        case .pass:
            return asItIs
        case .swallow:
            return nil
        case .hold:
            // Put somewhere, the pointer stands still for a moment, whatever the hand does.
            CGWarpMouseCursorPosition(origin)
            stopped = true
            return nil
        case .drag(let button):
            event.drag(with: button)
            return asItIs
        case .scale(let vertical, let sideways):
            event.scaleWheel(vertical: vertical, sideways: sideways)
            return asItIs
        }
    }

    private func pass(_ id: String, _ orders: [TapOrder]) {
        guard !orders.isEmpty else { return }
        DispatchQueue.main.async { MainActor.assumeIsolated { self.carryOut(id, orders) } }
    }

    /// What there is to do after a button went down or up, or after something else was set.
    private func follow() {
        let isHeld = mice.values.contains(where: \.isHeld)
        // What is held has to be let go where it was pressed: a smaller tap waits for that.
        if wanted != mask, !isHeld || wanted & mask == mask {
            mask = wanted
            onItsThread { [wanted] in self.open(wanted) }
        }
        // The way of the pointer matters while something is held.
        if isHeld != following, let moves {
            following = isHeld
            CGEvent.tapEnable(tap: moves, enable: isHeld)
        }
        if stopped, !mice.values.contains(where: \.isGesturing) {
            stopped = false
            // The pointer goes with the hand again, at once.
            CGAssociateMouseAndMouseCursorPosition(1)
        }
    }

    /// One of the two isn't on that should be. It is told as well when `follow` has switched
    /// off the way of the pointer, and then there is nothing to do.
    private var isOff: Bool {
        lock.withLock { [port, following ? moves : nil].contains { $0.map { !CGEvent.tapIsEnabled(tap: $0) } ?? false } }
    }

    /// macOS takes a tap out that was too slow once. It goes in again, and what was let go in
    /// the meantime doesn't stay pressed.
    private func goOn() {
        Log.info("the event tap was switched off; on again")
        lock.lock()
        defer { lock.unlock() }
        port.map { CGEvent.tapEnable(tap: $0, enable: true) }
        for id in Array(mice.keys) {
            pass(id, mice[id]!.letGo { CGEventSource.buttonState(.hidSystemState, button: CGMouseButton(rawValue: UInt32($0))!) })
        }
        following = false
        follow()
    }

    private func mouse(of event: CGEvent) -> String? {
        guard let sender = Registry.sender(of: event) else { return last ?? (owners.count == 1 ? owners.values.first : nil) }
        if homes[sender] == nil { homes[sender] = Registry.hidDevice(above: sender) ?? 0 }
        guard let id = homes[sender].flatMap({ owners[$0] }) else { return nil }
        last = id
        return id
    }
}

/// Where the system writes down what is attached to it.
enum Registry {
    private typealias CopyHIDEvent = @convention(c) (CGEvent) -> Unmanaged<CFTypeRef>?
    private typealias GetSender = @convention(c) (CFTypeRef) -> UInt64

    private static let copyHIDEvent = function("CGEventCopyIOHIDEvent", CopyHIDEvent.self)
    private static let getSender = function("IOHIDEventGetSenderID", GetSender.self)

    /// A function of the system that isn't in its headers.
    static func function<T>(_ name: String, _ type: T.Type) -> T? {
        dlsym(UnsafeMutableRawPointer(bitPattern: -2), name).map { unsafeBitCast($0, to: type) } // RTLD_DEFAULT
    }

    /// The number of the service that has sent an event.
    static func sender(of event: CGEvent) -> UInt64? {
        let sender = UInt64(bitPattern: event.getIntegerValueField(.sender))
        if sender != 0 { return sender }
        guard let hid = copyHIDEvent?(event)?.takeRetainedValue(), let id = getSender?(hid), id != 0 else { return nil }
        return id
    }

    /// The HID device that a service belongs to.
    static func hidDevice(above id: UInt64) -> UInt64? {
        var entry = IOServiceGetMatchingService(kIOMainPortDefault, IORegistryEntryIDMatching(id))
        while entry != 0 {
            defer { IOObjectRelease(entry) }
            if IOObjectConformsTo(entry, "IOHIDDevice") != 0 { return number(of: entry) }
            var parent: io_registry_entry_t = 0
            IORegistryEntryGetParentEntry(entry, kIOServicePlane, &parent)
            entry = parent
        }
        return nil
    }

    static func number(of entry: io_registry_entry_t) -> UInt64? {
        var id: UInt64 = 0
        return IORegistryEntryGetRegistryEntryID(entry, &id) == KERN_SUCCESS ? id : nil
    }

    /// How full the battery of a HID device is, if it was written down.
    static func battery(of id: UInt64) -> Int? {
        let entry = IOServiceGetMatchingService(kIOMainPortDefault, IORegistryEntryIDMatching(id))
        guard entry != 0 else { return nil }
        defer { IOObjectRelease(entry) }
        let found = IORegistryEntrySearchCFProperty(entry, kIOServicePlane, "BatteryPercent" as CFString, kCFAllocatorDefault,
                                                    IOOptionBits(kIORegistryIterateRecursively))
        return (found as? Int).flatMap { (1...100).contains($0) ? $0 : nil }
    }
}
