import CoreGraphics
import Foundation

// What happens to the events of a mouse on their way through the system: to all of them for a
// plain mouse, and for a Logitech mouse to those that it can't hand over itself. Only the
// decisions are made here. `EventTap` in the agent carries them out.

/// What is set for one mouse at the moment.
public struct TapPlan: Equatable, Sendable {
    public enum Wheel: Equatable, Sendable {
        case asItCame
        /// Still in steps, but the other way round, farther, or with more or less of a pull
        /// when it turns fast (1 is as much as the system gives it).
        case steps(turned: Bool, pace: Double, pull: Double)
        /// It glides: every notch is taken away, and comes back as many small ones.
        case smooth

        /// `turned`: this mouse scrolls the other way round than the system does.
        public init(_ settings: DeviceSettings, turned: Bool, smooth: Bool) {
            self = smooth ? .smooth : .steps(turned: turned, pace: settings.effectiveScrollSpeed, pull: settings.effectiveScrollAcceleration)
        }
    }

    /// By the number that the system gives a button: 1 is the right one, 2 the wheel, 3 and 4
    /// are at the side. Whatever isn't here does what it always did.
    public let buttons: [Int: Action]
    public let wheel: Wheel
    /// The buttons whose presses are told to the window. None: nobody listens.
    public let told: Set<Int>
    /// How many counts of the mouse make an inch, as far as anybody knows.
    public let dpi: Int

    public init(buttons: [Int: Action] = [:], wheel: Wheel = .asItCame, told: Set<Int> = [], dpi: Int = 1000) {
        self.buttons = buttons.filter { !Self.isNative($0.value, button: $0.key) }
        self.wheel = wheel == .steps(turned: false, pace: 1, pull: 1) ? .asItCame : wheel
        self.told = told
        self.dpi = dpi
    }

    /// Nothing has to be done to its events.
    public var isEmpty: Bool { buttons.isEmpty && wheel == .asItCame && told.isEmpty }

    private static func isNative(_ action: Action, button: Int) -> Bool {
        action == .default || (button != 0 && action.heldButton?.number == button)
    }
}

/// An event of the system, without anything that isn't needed to decide.
public enum TapEvent: Equatable, Sendable {
    case down(Int)
    case up(Int)
    /// In counts of the mouse. `dragging`: the button that the system thinks is held.
    case move(dx: Double, dy: Double, dragging: Int?)
    /// In lines: up and left are positive. `glides`: a trackpad or a Magic Mouse, which need no help.
    case wheel(vertical: Double, sideways: Double, glides: Bool, shift: Bool)
}

/// What becomes of the event.
public enum TapVerdict: Equatable, Sendable {
    case pass
    case swallow
    /// Swallowed, and the pointer stays where it is.
    case hold
    /// The hand holds a button that stands for another one, or for none.
    case drag(MouseButton?)
    /// So many times as far, along and across.
    case scale(vertical: Double, sideways: Double)
}

/// What the agent has to do.
public enum TapOrder: Equatable, Sendable {
    case tell(button: Int, pressed: Bool)
    case press(button: Int, Action)
    case release(button: Int, Action)
    /// While a button with gestures is held: how far the hand went, in counts of the mouse.
    case moved(dx: Int, dy: Int)
    case gesture(button: Int, GestureSet, [GestureOutput])
    case gestureEnded(button: Int, GestureSet)
    /// The wheel has turned by one notch: 1 is what the system calls up, or left.
    case notch(Int, sideways: Bool, time: Double)
}

/// One mouse, as the tap knows it.
public struct TapMouse: Sendable {
    public var plan: TapPlan
    /// The buttons whose press nobody else has seen, and what each of them does until it is let
    /// go, even if something else is set for it meanwhile.
    private var held: [Int: Action] = [:]
    private var gesture: (button: Int, tracker: GestureTracker)?
    private var pull = WheelPull()

    public init(plan: TapPlan) {
        self.plan = plan
    }

    public var isHeld: Bool { !held.isEmpty }
    public var isGesturing: Bool { gesture != nil }

    public mutating func take(_ event: TapEvent, time: Double) -> (verdict: TapVerdict, orders: [TapOrder]) {
        switch event {
        case .down(let button): return down(button)
        case .up(let button): return up(button)
        case .move(let dx, let dy, let dragging): return move(dx, dy, dragging)
        case .wheel(let vertical, let sideways, let glides, let shift):
            return glides ? (.pass, []) : wheel(vertical, sideways, shift: shift, time: time)
        }
    }

    private func told(_ button: Int, _ pressed: Bool) -> [TapOrder] {
        plan.told.contains(button) ? [.tell(button: button, pressed: pressed)] : []
    }

    private mutating func down(_ button: Int) -> (TapVerdict, [TapOrder]) {
        // Pressed twice: that it was let go in between has got lost.
        var orders = letGo(button) + told(button, true)
        guard let action = plan.buttons[button] else { return (.pass, orders) }
        held[button] = action
        if case .gestures(let set) = action {
            if gesture == nil { gesture = (button, GestureTracker(set: set, skipFirst: false)) }
        } else {
            orders.append(.press(button: button, action))
        }
        return (.swallow, orders)
    }

    private mutating func up(_ button: Int) -> (TapVerdict, [TapOrder]) {
        let orders = told(button, false)
        guard let action = held[button] else { return (.pass, orders) }
        if case .gestures(let set) = action, var tracker = gesture?.tracker, gesture?.button == button {
            held[button] = nil
            gesture = nil
            return (.swallow, orders + [.gesture(button: button, set, tracker.release()), .gestureEnded(button: button, set)])
        }
        return (.swallow, orders + letGo(button))
    }

    private mutating func move(_ dx: Double, _ dy: Double, _ dragging: Int?) -> (TapVerdict, [TapOrder]) {
        if var g = gesture {
            let x = Int(dx.rounded()), y = Int(dy.rounded())
            let outputs = g.tracker.motion(dx: x, dy: y, dpi: plan.dpi)
            gesture = g
            var orders: [TapOrder] = plan.told.isEmpty ? [] : [.moved(dx: x, dy: y)]
            if !outputs.isEmpty { orders.append(.gesture(button: g.button, g.tracker.set, outputs)) }
            return (.hold, orders)
        }
        // Nobody has seen that button go down, so nothing may look as if it were dragged with it.
        guard let action = dragging.flatMap({ held[$0] }) else { return (.pass, []) }
        return (.drag(action.heldButton), [])
    }

    private mutating func wheel(_ vertical: Double, _ sideways: Double, shift: Bool, time: Double) -> (TapVerdict, [TapOrder]) {
        switch plan.wheel {
        case .asItCame:
            return (.pass, [])
        case .steps(let turned, let pace, let pull):
            let way = turned ? -1.0 : 1.0
            return (.scale(vertical: way * pace * self.pull.factor(pull, up: vertical > 0, time: time), sideways: way), [])
        case .smooth:
            guard vertical != 0 else { return (.pass, []) }
            // One event is one notch, however far the system would go with it. Shift turns it aside.
            return (.swallow, [.notch(vertical > 0 ? 1 : -1, sideways: shift, time: time)])
        }
    }

    /// Lets go of a button without doing what a gesture on it would do.
    private mutating func letGo(_ button: Int) -> [TapOrder] {
        guard let action = held.removeValue(forKey: button) else { return [] }
        guard case .gestures(let set) = action else { return [.release(button: button, action)] }
        guard gesture?.button == button else { return [] }
        gesture = nil
        return [.gestureEnded(button: button, set)]
    }

    /// The mouse has gone, or some events have got lost: what isn't down any more doesn't stay pressed.
    public mutating func letGo(exceptIf isDown: (Int) -> Bool = { _ in false }) -> [TapOrder] {
        held.keys.sorted().filter { !isDown($0) }.flatMap { letGo($0) }
    }
}

/// The system goes farther with a wheel that turns fast. This makes more or less of it.
struct WheelPull: Sendable {
    private var usual = WheelAccelerator(unitsPerNotch: 1, speed: 1, acceleration: 1)

    /// 0: hardly any, 1: as the system has it, 2: twice as much.
    mutating func factor(_ pull: Double, up: Bool, time: Double) -> Double {
        _ = usual.points(delta: up ? 1 : -1, time: time)
        return (1 + (usual.gain - 1) * max(pull, 0)) / usual.gain
    }
}

extension Action {
    /// The button that is down for as long as this one is held.
    var heldButton: MouseButton? {
        switch self {
        case .mouse(let b): return b
        case .builtin("left-click"): return .left
        case .builtin("right-click"): return .right
        case .builtin("middle-click"): return .middle
        default: return nil
        }
    }
}

/// How the buttons that the system knows are called in the contract.
public enum SystemButton {
    public static func key(_ number: Int) -> String {
        MouseButton(number: number)?.rawValue ?? "button-\(number + 1)"
    }

    public static func number(_ key: String) -> Int? {
        if let b = MouseButton(rawValue: key) { return b.number }
        guard key.hasPrefix("button-"), let n = Int(key.dropFirst(7)), n > 5, n <= 32 else { return nil }
        return n - 1
    }

    public static func control(_ number: Int) -> ControlInfo {
        let key = key(number), own = MouseButton(number: number) != nil
        return ControlInfo(key: key, name: own ? "\(key.capitalized) button" : "Button \(number + 1)", role: own ? key : "other", gestures: true)
    }
}

// MARK: - Events of the system

public extension CGEventField {
    /// Who sent it: the number of its event service in the registry. (No name for it is public.)
    static let sender = CGEventField(rawValue: 87)!
}

public extension TapEvent {
    init?(_ type: CGEventType, _ event: CGEvent) {
        let button = Int(event.getIntegerValueField(.mouseEventButtonNumber))
        switch type {
        case .rightMouseDown, .otherMouseDown: self = .down(button)
        case .rightMouseUp, .otherMouseUp: self = .up(button)
        case .mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged:
            // What the hand did, before the system has made it faster. Where it doesn't say so,
            // a point is about two counts.
            var dx = event.getDoubleValueField(.eventUnacceleratedPointerMovementX)
            var dy = event.getDoubleValueField(.eventUnacceleratedPointerMovementY)
            if dx == 0, dy == 0 {
                dx = 2 * event.getDoubleValueField(.mouseEventDeltaX)
                dy = 2 * event.getDoubleValueField(.mouseEventDeltaY)
            }
            self = .move(dx: dx, dy: dy, dragging: type == .mouseMoved ? nil : button)
        case .scrollWheel:
            self = .wheel(vertical: event.lines(.vertical), sideways: event.lines(.sideways),
                          glides: event.getIntegerValueField(.scrollWheelEventIsContinuous) != 0,
                          shift: event.flags.contains(.maskShift))
        default: return nil
        }
    }
}

public extension CGEvent {
    /// The hand holds another button than the event says.
    func drag(with button: MouseButton?) {
        switch button {
        case nil: type = .mouseMoved
        case .left?: type = .leftMouseDragged
        case .right?: type = .rightMouseDragged
        default: type = .otherMouseDragged
        }
        setIntegerValueField(.mouseEventButtonNumber, value: Int64(button?.number ?? 0))
    }

    /// The wheel goes so many times as far.
    func scaleWheel(vertical: Double, sideways: Double) {
        scale(.vertical, vertical)
        scale(.sideways, sideways)
    }

    fileprivate struct Axis {
        let lines, exact, points: CGEventField
        static let vertical = Axis(lines: .scrollWheelEventDeltaAxis1, exact: .scrollWheelEventFixedPtDeltaAxis1, points: .scrollWheelEventPointDeltaAxis1)
        static let sideways = Axis(lines: .scrollWheelEventDeltaAxis2, exact: .scrollWheelEventFixedPtDeltaAxis2, points: .scrollWheelEventPointDeltaAxis2)
    }

    fileprivate func lines(_ axis: Axis) -> Double {
        let exact = getDoubleValueField(axis.exact)
        return exact != 0 ? exact : getDoubleValueField(axis.lines)
    }

    private func scale(_ axis: Axis, _ factor: Double) {
        let lines = getDoubleValueField(axis.lines) * factor
        let exact = getDoubleValueField(axis.exact) * factor, points = getDoubleValueField(axis.points) * factor
        // A step stays a step, however small. This one goes first: it changes the other two.
        setIntegerValueField(axis.lines, value: lines == 0 ? 0 : Int64(abs(lines) < 1 ? (lines < 0 ? -1 : 1) : lines.rounded()))
        setDoubleValueField(axis.exact, value: exact)
        setDoubleValueField(axis.points, value: points)
    }
}
