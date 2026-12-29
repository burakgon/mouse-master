import MouseMasterKit

/// A mouse that is here, and what takes care of it: `DeviceController` for those that speak
/// HID++, `PlainMouse` for all others.
@MainActor
protocol Mouse: AnyObject {
    var id: String? { get }
    var snapshot: DeviceSnapshot? { get }
    /// What the tap does for it.
    var tapPlan: TapPlan { get }
    var performer: Performer { get }
    func perform(_ request: DeviceRequest)
    /// Its settings, the app in front, a permission or something else that counts has changed.
    /// `force`: whatever was written to the mouse may be gone.
    func adapt(force: Bool)
    /// Somebody wants to know what the hand does, or nobody does any more.
    func listeningChanged()
    /// One of its buttons was pressed that only the system knows.
    func noticed(button: Int)
    /// Everything as it came: pause, quit.
    func restoreNative() async
}

extension Mouse {
    var isOnline: Bool { snapshot?.online == true }
    func adapt() { adapt(force: false) }
}

/// Carries out what the buttons, the gestures and the wheel of a mouse mean, whoever reports
/// them: the mouse itself or the tap.
@MainActor
final class Performer {
    unowned let agent: Agent
    weak var mouse: Mouse?
    let scroller: SmoothScroller
    private var accelerator: WheelAccelerator?
    /// The mouse scrolls the other way round than whoever reports it says.
    var turned = false

    init(agent: Agent) {
        self.agent = agent
        scroller = SmoothScroller(synth: agent.synth)
    }

    func press(_ action: Action) { agent.executor.press(action, by: mouse) }
    func release(_ action: Action) { agent.executor.release(action, by: mouse) }
    func run(_ action: Action) { agent.executor.run(action, by: mouse) }

    // MARK: Gestures

    /// `ownClick`: what the button does by itself.
    func gesture(_ outputs: [GestureOutput], of key: String, _ set: GestureSet, ownClick: () -> Void) {
        for o in outputs {
            switch o {
            case .fire(let d):
                tell(key, d.rawValue)
                run(set.action(d))
            case .click:
                tell(key, "click")
                set.click == .default ? ownClick() : run(set.click)
            case .scroll(let dx, let dy):
                scroller.direct(dx: dx, dy: dy)
            case .magnify(let amount):
                // Held like fingers on a trackpad: the pinch lasts until the button is released.
                agent.zoomer.add(amount, idleEnd: 2)
            }
        }
    }

    func gestureEnded(_ set: GestureSet) {
        if set.mode == .zoom { agent.zoomer.finish() }
    }

    private func tell(_ key: String, _ gesture: String) {
        if let id = mouse?.id { agent.emitGesture(device: id, control: key, gesture: gesture) }
    }

    // MARK: The wheel

    /// The wheel glides from now on, or doesn't any more (`unitsPerNotch` is nil).
    func glide(unitsPerNotch: Int?, _ settings: DeviceSettings) {
        guard let unitsPerNotch else {
            if accelerator != nil { scroller.stop() }
            accelerator = nil
            return
        }
        let new = WheelAccelerator(unitsPerNotch: unitsPerNotch, speed: settings.effectiveScrollSpeed,
                                   acceleration: settings.effectiveScrollAcceleration)
        if accelerator?.speed != new.speed || accelerator?.acceleration != new.acceleration || accelerator?.unitsPerNotch != new.unitsPerNotch {
            accelerator = new
        }
    }

    /// Rolling away from you is positive, and scrolls up (reveals what is above).
    func roll(_ units: Int, sideways: Bool = false, time: Double) {
        guard let points = accelerator?.points(delta: units, time: time), points != 0 else { return }
        let way = points * (Tuning.pointsPerNotch / WheelAccelerator.pointsPerNotch) * (turned ? 1 : -1)
        scroller.add(dx: sideways ? way : 0, dy: sideways ? 0 : way)
    }

    // MARK: The tap

    func carryOut(_ orders: [TapOrder]) {
        for order in orders {
            switch order {
            case .tell(let button, let pressed):
                if pressed { mouse?.noticed(button: button) }
                if let id = mouse?.id { agent.emitButton(device: id, control: SystemButton.key(button), pressed: pressed) }
            case .press(_, let action):
                press(action)
            case .release(_, let action):
                release(action)
            case .moved(let dx, let dy):
                if let id = mouse?.id { agent.emitMotion(device: id, dx: dx, dy: dy) }
            case .gesture(let button, let set, let outputs):
                gesture(outputs, of: SystemButton.key(button), set) { agent.synth.click(button) }
            case .gestureEnded(_, let set):
                gestureEnded(set)
            case .notch(let n, let sideways, let time):
                roll(n, sideways: sideways, time: time)
            }
        }
    }
}
