import CoreGraphics
import XCTest
@testable import MouseMasterKit

/// Nothing here comes from a real mouse, and nothing is posted.
final class TapTests: XCTestCase {
    private func mouse(_ buttons: [Int: Action], wheel: TapPlan.Wheel = .asItCame, told: Set<Int> = []) -> TapMouse {
        TapMouse(plan: TapPlan(buttons: buttons, wheel: wheel, told: told, dpi: 1000))
    }

    private let gestures: GestureSet = {
        var set = GestureSet()
        set.thresholdMM = 5
        return set
    }()

    /// Five millimetres and a bit, at 1000 counts an inch.
    private let far = 220.0

    // MARK: What isn't set stays as it came

    func testATapIsOnlyThereForSomething() {
        XCTAssertTrue(TapPlan().isEmpty)
        XCTAssertTrue(TapPlan(buttons: [1: .default, 2: .builtin("middle-click"), 3: .mouse(.back)]).isEmpty)
        XCTAssertTrue(TapPlan(wheel: TapPlan.Wheel(DeviceSettings(), turned: false, smooth: false)).isEmpty)
        XCTAssertFalse(TapPlan(buttons: [3: .mouse(.forward)]).isEmpty)
        XCTAssertFalse(TapPlan(wheel: TapPlan.Wheel(DeviceSettings(), turned: true, smooth: false)).isEmpty)
        XCTAssertFalse(TapPlan(told: [1]).isEmpty)
    }

    func testOtherButtonsPass() {
        var m = mouse([3: .builtin("copy")], told: [1, 2, 3])
        let down = m.take(.down(2), time: 0)
        XCTAssertEqual(down.verdict, .pass)
        XCTAssertEqual(down.orders, [.tell(button: 2, pressed: true)])
        XCTAssertEqual(m.take(.move(dx: 9, dy: 9, dragging: 2), time: 0).verdict, .pass)
        XCTAssertEqual(m.take(.up(2), time: 0).verdict, .pass)
        XCTAssertFalse(m.isHeld)
    }

    // MARK: Buttons

    func testAButtonDoesSomethingElse() {
        var m = mouse([3: .builtin("copy")])
        let down = m.take(.down(3), time: 0)
        XCTAssertEqual(down.verdict, .swallow)
        XCTAssertEqual(down.orders, [.press(button: 3, .builtin("copy"))])
        // Nothing may look as if it were dragged with a button that nobody has seen.
        XCTAssertEqual(m.take(.move(dx: 9, dy: 9, dragging: 3), time: 0).verdict, .drag(nil))
        let up = m.take(.up(3), time: 0)
        XCTAssertEqual(up.verdict, .swallow)
        XCTAssertEqual(up.orders, [.release(button: 3, .builtin("copy"))])
        XCTAssertFalse(m.isHeld)
    }

    func testAButtonStandsForAnother() {
        var m = mouse([4: .mouse(.middle), 3: .builtin("left-click")])
        _ = m.take(.down(4), time: 0)
        XCTAssertEqual(m.take(.move(dx: 1, dy: 1, dragging: 4), time: 0).verdict, .drag(.middle))
        _ = m.take(.up(4), time: 0)
        _ = m.take(.down(3), time: 0)
        XCTAssertEqual(m.take(.move(dx: 1, dy: 1, dragging: 3), time: 0).verdict, .drag(.left))
    }

    func testWhatWasPressedIsLetGoEvenIfSomethingElseIsSetMeanwhile() {
        var m = mouse([3: .shiftDPI(400)])
        _ = m.take(.down(3), time: 0)
        m.plan = TapPlan(buttons: [3: .builtin("paste")])
        XCTAssertEqual(m.take(.up(3), time: 0).orders, [.release(button: 3, .shiftDPI(400))])
        _ = m.take(.down(3), time: 0)
        m.plan = TapPlan()
        let up = m.take(.up(3), time: 0)
        XCTAssertEqual(up.verdict, .swallow, "nobody has seen it go down, so nobody sees it go up")
        XCTAssertEqual(up.orders, [.release(button: 3, .builtin("paste"))])
    }

    func testNothingStaysPressed() {
        var m = mouse([2: .mouse(.left), 3: .shiftDPI(400), 1: .gestures(gestures)])
        for b in [2, 3, 1] { _ = m.take(.down(b), time: 0) }
        // Only the button at the side is still down.
        XCTAssertEqual(m.letGo { $0 == 3 }, [.gestureEnded(button: 1, gestures), .release(button: 2, .mouse(.left))])
        XCTAssertTrue(m.isHeld)
        XCTAssertFalse(m.isGesturing)
        XCTAssertEqual(m.letGo(), [.release(button: 3, .shiftDPI(400))])
        XCTAssertFalse(m.isHeld)
        XCTAssertEqual(m.take(.up(2), time: 0).verdict, .pass)
    }

    func testPressedAgainWithoutBeingLetGo() {
        var m = mouse([3: .mouse(.left)])
        _ = m.take(.down(3), time: 0)
        XCTAssertEqual(m.take(.down(3), time: 0).orders, [.release(button: 3, .mouse(.left)), .press(button: 3, .mouse(.left))])
    }

    // MARK: Holding a button and moving

    func testAShortPressIsAClick() {
        var m = mouse([1: .gestures(gestures)])
        let down = m.take(.down(1), time: 0)
        XCTAssertEqual(down.verdict, .swallow)
        XCTAssertTrue(down.orders.isEmpty, "held back until it is clear what it becomes")
        XCTAssertEqual(m.take(.move(dx: 3, dy: 1, dragging: 1), time: 0).verdict, .hold)
        let up = m.take(.up(1), time: 0)
        XCTAssertEqual(up.verdict, .swallow)
        XCTAssertEqual(up.orders, [.gesture(button: 1, gestures, [.click]), .gestureEnded(button: 1, gestures)])
        XCTAssertFalse(m.isHeld)
    }

    func testMovedFarItIsAGestureAndNoClick() {
        var m = mouse([1: .gestures(gestures)])
        _ = m.take(.down(1), time: 0)
        let move = m.take(.move(dx: -far, dy: 0, dragging: 1), time: 0)
        XCTAssertEqual(move.verdict, .hold)
        XCTAssertEqual(move.orders, [.gesture(button: 1, gestures, [.fire(.left)])])
        XCTAssertEqual(m.take(.up(1), time: 0).orders, [.gesture(button: 1, gestures, []), .gestureEnded(button: 1, gestures)])
        XCTAssertEqual(m.take(.move(dx: 5, dy: 5, dragging: nil), time: 0).verdict, .pass, "the pointer is free again")
    }

    func testTheWindowIsToldHowFarTheHandWent() {
        var m = mouse([2: .gestures(gestures)], told: [2])
        XCTAssertEqual(m.take(.down(2), time: 0).orders, [.tell(button: 2, pressed: true)])
        XCTAssertEqual(m.take(.move(dx: 4, dy: -2, dragging: 2), time: 0).orders, [.moved(dx: 4, dy: -2)])
        XCTAssertEqual(m.take(.up(2), time: 0).orders.first, .tell(button: 2, pressed: false))
    }

    func testScrollingAndZoomingWithTheHand() {
        for mode in [GestureMode.pan, .zoom] {
            var set = GestureSet()
            set.mode = mode
            var m = mouse([2: .gestures(set)])
            _ = m.take(.down(2), time: 0)
            var outputs: [GestureOutput] = []
            for _ in 0..<10 {
                for case .gesture(_, _, let o) in m.take(.move(dx: 0, dy: 60, dragging: 2), time: 0).orders { outputs += o }
            }
            XCTAssertFalse(outputs.isEmpty)
            for o in outputs {
                switch o {
                case .scroll: XCTAssertEqual(mode, .pan)
                case .magnify(let m):
                    XCTAssertEqual(mode, .zoom)
                    XCTAssertLessThan(m, 0)
                default: XCTFail("\(o)")
                }
            }
            XCTAssertEqual(m.take(.up(2), time: 0).orders.last, .gestureEnded(button: 2, set))
        }
    }

    func testTwoButtonsWithGestures() {
        var m = mouse([1: .gestures(gestures), 2: .gestures(gestures)])
        _ = m.take(.down(1), time: 0)
        _ = m.take(.down(2), time: 0)
        XCTAssertEqual(m.take(.up(2), time: 0).verdict, .swallow)
        XCTAssertTrue(m.isGesturing, "the first one goes on")
        XCTAssertEqual(m.take(.up(1), time: 0).orders.last, .gestureEnded(button: 1, gestures))
        XCTAssertFalse(m.isHeld)
    }

    // MARK: The wheel

    private func wheel(_ m: inout TapMouse, _ lines: Double, _ sideways: Double = 0, glides: Bool = false, shift: Bool = false,
                       at time: Double = 0) -> (verdict: TapVerdict, orders: [TapOrder]) {
        m.take(.wheel(vertical: lines, sideways: sideways, glides: glides, shift: shift), time: time)
    }

    func testTheWheelTurnedRoundAndFarther() {
        var m = mouse([:], wheel: .steps(turned: true, pace: 2, pull: 1))
        XCTAssertEqual(wheel(&m, 1).verdict, .scale(vertical: -2, sideways: -1))
        XCTAssertEqual(wheel(&m, 1, glides: true).verdict, .pass, "a trackpad needs no help")
    }

    func testTheWheelGlides() {
        var m = mouse([:], wheel: .smooth)
        let up = wheel(&m, 3, at: 7)
        XCTAssertEqual(up.verdict, .swallow)
        XCTAssertEqual(up.orders, [.notch(1, sideways: false, time: 7)])
        XCTAssertEqual(wheel(&m, -0.1, shift: true, at: 8).orders, [.notch(-1, sideways: true, time: 8)])
        XCTAssertEqual(wheel(&m, 0, 1).verdict, .pass, "to the side the system does it")
    }

    func testMoreAndLessOfAPull() {
        /// How many times as far as the system the wheel goes after a fast flick.
        func fast(_ pull: Double) -> Double {
            var m = mouse([:], wheel: .steps(turned: false, pace: 1, pull: pull)), last = 0.0
            for i in 0..<30 {
                // With the usual pull and pace there is nothing to do.
                if case .scale(let vertical, _) = wheel(&m, 1, at: Double(i) * 0.012).verdict { last = vertical }
            }
            return last
        }
        XCTAssertLessThan(fast(0), 0.5)
        XCTAssertGreaterThan(fast(2), 1.5)
        var slow = mouse([:], wheel: .steps(turned: false, pace: 1, pull: 2))
        XCTAssertEqual(wheel(&slow, 1, at: 1).verdict, .scale(vertical: 1, sideways: 1))
        XCTAssertEqual(wheel(&slow, 1, at: 2).verdict, .scale(vertical: 1, sideways: 1))
    }

    // MARK: Events of the system

    private func event(_ type: CGEventType, button: CGMouseButton) throws -> CGEvent {
        try XCTUnwrap(CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: .zero, mouseButton: button))
    }

    func testReadsButtonsAndMoves() throws {
        XCTAssertEqual(TapEvent(.rightMouseDown, try event(.rightMouseDown, button: .right)), .down(1))
        XCTAssertEqual(TapEvent(.otherMouseUp, try event(.otherMouseUp, button: XCTUnwrap(CGMouseButton(rawValue: 5)))), .up(5))
        let move = try event(.rightMouseDragged, button: .right)
        move.setIntegerValueField(.mouseEventDeltaX, value: 3)
        move.setIntegerValueField(.mouseEventDeltaY, value: -4)
        XCTAssertEqual(TapEvent(.rightMouseDragged, move), .move(dx: 6, dy: -8, dragging: 1), "a point is about two counts")
        move.setDoubleValueField(.eventUnacceleratedPointerMovementX, value: 11)
        XCTAssertEqual(TapEvent(.rightMouseDragged, move), .move(dx: 11, dy: 0, dragging: 1), "what the hand did counts")
        XCTAssertNil(TapEvent(.leftMouseDown, try event(.leftMouseDown, button: .left)))
    }

    func testDragsWithAnotherButton() throws {
        let e = try event(.otherMouseDragged, button: .center)
        e.drag(with: .left)
        XCTAssertEqual(e.type, .leftMouseDragged)
        XCTAssertEqual(e.getIntegerValueField(.mouseEventButtonNumber), 0)
        e.drag(with: .forward)
        XCTAssertEqual(e.type, .otherMouseDragged)
        XCTAssertEqual(e.getIntegerValueField(.mouseEventButtonNumber), 4)
        e.drag(with: nil)
        XCTAssertEqual(e.type, .mouseMoved)
    }

    private func scroll(_ unit: CGScrollEventUnit, _ up: Int32, _ left: Int32) throws -> CGEvent {
        try XCTUnwrap(CGEvent(scrollWheelEvent2Source: nil, units: unit, wheelCount: 2, wheel1: up, wheel2: left, wheel3: 0))
    }

    func testReadsAndScalesTheWheel() throws {
        let e = try scroll(.line, 2, -1)
        XCTAssertEqual(TapEvent(.scrollWheel, e), .wheel(vertical: 2, sideways: -1, glides: false, shift: false))
        e.scaleWheel(vertical: -1.5, sideways: 1)
        XCTAssertEqual(e.getIntegerValueField(.scrollWheelEventDeltaAxis1), -3)
        XCTAssertEqual(e.getDoubleValueField(.scrollWheelEventFixedPtDeltaAxis1), -3, accuracy: 0.001)
        XCTAssertEqual(e.getIntegerValueField(.scrollWheelEventDeltaAxis2), -1)
        XCTAssertLessThan(e.getDoubleValueField(.scrollWheelEventPointDeltaAxis1), 0)

        let small = try scroll(.line, 1, 0)
        small.scaleWheel(vertical: 0.25, sideways: 1)
        XCTAssertEqual(small.getIntegerValueField(.scrollWheelEventDeltaAxis1), 1, "a step stays a step")
        XCTAssertEqual(small.getDoubleValueField(.scrollWheelEventFixedPtDeltaAxis1), 0.25, accuracy: 0.001)

        guard case .wheel(_, _, let glides, _)? = TapEvent(.scrollWheel, try scroll(.pixel, 9, 0)) else { return XCTFail() }
        XCTAssertTrue(glides)
    }

    func testNamesOfButtons() {
        XCTAssertEqual((1...6).map(SystemButton.key), ["right", "middle", "back", "forward", "button-6", "button-7"])
        XCTAssertEqual(["left", "right", "button-6", "button-32"].map(SystemButton.number), [0, 1, 5, 31])
        XCTAssertEqual(["gesture", "button-4", "button-99", "button-x"].compactMap(SystemButton.number), [])
        XCTAssertEqual(SystemButton.control(5).name, "Button 6")
        XCTAssertEqual(SystemButton.control(3).role, "back")
    }

    // MARK: Speed

    /// The system takes a tap away that is slow, and the hand feels it long before that.
    func testDecidesInNoTime() {
        var m = mouse([1: .gestures(gestures)], wheel: .smooth, told: [1])
        let start = DispatchTime.now().uptimeNanoseconds
        for i in 0..<10_000 {
            _ = m.take(.down(1), time: Double(i))
            for _ in 0..<8 { _ = m.take(.move(dx: 40, dy: 3, dragging: 1), time: Double(i)) }
            _ = m.take(.up(1), time: Double(i))
        }
        let each = Double(DispatchTime.now().uptimeNanoseconds - start) / 100_000
        XCTAssertLessThan(each, 50_000, "nanoseconds for an event")
    }
}
