import ApplicationServices
import IOKit.hidsystem
import XCTest
@testable import AgentCore
import MouseMasterKit

/// Real events of a real macOS: from its driver, through the tap, to what a program gets to see. They press
/// buttons and move the pointer, so they only run where nobody sits (`MOUSE_MASTER_LIVE=1`, see the workflow).
@MainActor
final class LiveTapTests: XCTestCase {
    private var hand: Hand!
    private var program: Witness!
    private var tap: EventTap!
    private var orders: [TapOrder] = []

    override func setUp() async throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["MOUSE_MASTER_LIVE"] == "1", "it would move the pointer")
        hand = try XCTUnwrap(Hand(), "the driver doesn't let anybody in")
        program = try XCTUnwrap(Witness(), "nobody may listen here")
        tap = EventTap(hand: Int64(getpid())) { [weak self] _, orders in self?.orders += orders }
    }

    override func tearDown() async throws {
        guard tap != nil else { return }
        tap.set([:], owners: [:])
        program.close()
        await settle()
    }

    /// The hand belongs to no device, which has the number 0.
    private func set(_ plan: TapPlan?) async {
        tap.set(plan.map { ["mouse": $0] } ?? [:], owners: [0: "mouse"])
        await settle()
        orders = []
        program.saw = []
    }

    private func settle() async { try? await Task.sleep(for: .milliseconds(120)) }

    private let gestures: GestureSet = {
        var set = GestureSet()
        set.thresholdMM = 5
        return set
    }()

    func testWithoutAnythingSetEverythingArrives() async {
        await set(nil)
        hand.press(1)
        hand.press(3)
        hand.turn(1)
        await settle()
        XCTAssertEqual(program.saw, [.down(1), .up(1), .down(3), .up(3), .wheel(program.saw.last?.lines ?? 0)])
        XCTAssertTrue(orders.isEmpty)
    }

    func testAButtonDoesSomethingElseAndTheOthersStayAsTheyAre() async {
        await set(TapPlan(buttons: [3: .builtin("copy")]))
        hand.press(0)
        hand.press(1)
        hand.press(3)
        hand.press(4)
        await settle()
        XCTAssertEqual(program.saw, [.down(0), .up(0), .down(1), .up(1), .down(4), .up(4)])
        XCTAssertEqual(orders, [.press(button: 3, .builtin("copy")), .release(button: 3, .builtin("copy"))])
    }

    func testHeldAndMovedItIsAGestureAndThePointerRests() async throws {
        await set(TapPlan(buttons: [1: .gestures(gestures)], dpi: 1000))
        let before = try XCTUnwrap(CGEvent(source: nil)?.location)
        hand.down(1)
        for _ in 0..<30 { hand.move(12, 0, holding: 1) }
        await settle()
        let after = try XCTUnwrap(CGEvent(source: nil)?.location)
        hand.up(1)
        await settle()
        XCTAssertEqual(orders, [.gesture(button: 1, gestures, [.fire(.right)]), .gesture(button: 1, gestures, []), .gestureEnded(button: 1, gestures)])
        XCTAssertEqual(program.saw, [], "nobody sees a right click")
        XCTAssertEqual(before.x, after.x, accuracy: 1)
        XCTAssertEqual(before.y, after.y, accuracy: 1)
        // And it goes with the hand again.
        hand.move(20, 0)
        await settle()
        XCTAssertEqual(program.saw, [.move])
        XCTAssertNotEqual(CGEvent(source: nil)?.location.x, after.x)
    }

    func testAShortPressIsStillAClick() async {
        await set(TapPlan(buttons: [1: .gestures(gestures)]))
        hand.press(1)
        await settle()
        XCTAssertEqual(orders, [.gesture(button: 1, gestures, [.click]), .gestureEnded(button: 1, gestures)])
        XCTAssertEqual(program.saw, [])
    }

    func testTheWheelGoesTheOtherWayAndTwiceAsFar() async throws {
        await set(nil)
        hand.turn(1)
        await settle()
        let came = try XCTUnwrap(program.saw.last?.lines)
        await set(TapPlan(wheel: .steps(turned: true, pace: 2, pull: 1)))
        hand.turn(1)
        await settle()
        XCTAssertEqual(try XCTUnwrap(program.saw.last?.lines), -2 * came, accuracy: 0.01)
        await set(TapPlan(wheel: .smooth))
        hand.turn(1)
        await settle()
        XCTAssertEqual(program.saw, [], "it comes back as many small steps, from somebody else")
        guard case .notch(let way, sideways: false, _)? = orders.first, orders.count == 1 else { return XCTFail("\(orders)") }
        XCTAssertEqual(Double(way), came.sign == .minus ? -1 : 1)
    }

    func testWhatIsHeldIsLetGoWhenNothingIsSetAnyMore() async {
        await set(TapPlan(buttons: [3: .mouse(.middle)]))
        hand.down(3)
        await settle()
        XCTAssertEqual(orders, [.press(button: 3, .mouse(.middle))])
        orders = []
        tap.set([:], owners: [:])
        await settle()
        XCTAssertEqual(orders, [.release(button: 3, .mouse(.middle))])
        hand.up(3)
    }

    /// While a button is held every bit of the way goes through the tap: it mustn't hold anything up.
    func testItIsFast() async throws {
        await set(nil)
        let without = try await way()
        await set(TapPlan(buttons: [3: .mouse(.middle)]))
        hand.down(3)
        await settle()
        let with = try await way(holding: 3)
        hand.up(3)
        await settle()
        print("from the driver to a program a move takes \(with), and \(without) without the tap")
        XCTAssertLessThan(with - without, .milliseconds(1))
    }

    private struct Lost: Error { var move: Int }

    /// How long a move is under way: the one in the middle of 300 that go one by one.
    private func way(holding button: Int? = nil) async throws -> Duration {
        var took: [Duration] = []
        for i in 0..<300 {
            let start = ContinuousClock.now
            hand.move(i % 2 == 0 ? 3 : -3, 0, holding: button, rest: 0)
            guard await program.next() else { throw Lost(move: i) }
            took.append(ContinuousClock.now - start)
        }
        return took.sorted()[took.count / 2]
    }
}

/// Does what a hand does, by way of the driver that every mouse goes through.
private final class Hand {
    private var driver: io_connect_t = 0

    init?() {
        let service = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching(kIOHIDSystemClass))
        defer { IOObjectRelease(service) }
        guard IOServiceOpen(service, mach_task_self_, UInt32(kIOHIDParamConnectType), &driver) == KERN_SUCCESS else { return nil }
    }

    deinit { IOServiceClose(driver) }

    private func post(_ type: Int32, options: Int = 0, rest: useconds_t = 500, _ fill: (inout NXEventData) -> Void) {
        var data = NXEventData()
        fill(&data)
        let at = CGEvent(source: nil)?.location ?? .zero
        IOHIDPostEvent(driver, UInt32(type), IOGPoint(x: Int16(at.x), y: Int16(at.y)), &data, UInt32(kNXEventDataVersion), 0, IOOptionBits(options))
        if rest > 0 { usleep(rest) }
    }

    func down(_ button: Int) { click(button, [NX_LMOUSEDOWN, NX_RMOUSEDOWN, NX_OMOUSEDOWN]) }
    func up(_ button: Int) { click(button, [NX_LMOUSEUP, NX_RMOUSEUP, NX_OMOUSEUP]) }
    func press(_ button: Int) {
        down(button)
        usleep(20000)
        up(button)
        usleep(20000)
    }

    private func click(_ button: Int, _ types: [Int32]) {
        post(types[min(button, 2)]) {
            $0.mouse.buttonNumber = UInt8(button)
            $0.mouse.click = 1
        }
    }

    func move(_ dx: Int, _ dy: Int, holding button: Int? = nil, rest: useconds_t = 500) {
        let type = button.map { [NX_LMOUSEDRAGGED, NX_RMOUSEDRAGGED, NX_OMOUSEDRAGGED][min($0, 2)] } ?? NX_MOUSEMOVED
        post(type, options: Int(kIOHIDSetRelativeCursorPosition), rest: rest) {
            $0.mouseMove.dx = Int32(dx)
            $0.mouseMove.dy = Int32(dy)
        }
    }

    func turn(_ notches: Int) {
        post(NX_SCROLLWHEELMOVED) {
            $0.scrollWheel.deltaAxis1 = Int16(notches)
            $0.scrollWheel.fixedDeltaAxis1 = Int32(notches * 65536)
        }
    }
}

/// What a program gets to see, behind everybody who changes it.
@MainActor
private final class Witness {
    enum Saw: Equatable {
        case down(Int), up(Int), move, wheel(Double)
        var lines: Double? { if case .wheel(let l) = self { l } else { nil } }
    }
    var saw: [Saw] = []
    private var port: CFMachPort?
    private var count = 0
    private var waits: CheckedContinuation<Bool, Never>?

    init?() {
        let types: [CGEventType] = [.leftMouseDown, .leftMouseUp, .rightMouseDown, .rightMouseUp, .otherMouseDown, .otherMouseUp,
                                    .mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged, .scrollWheel]
        let callback: CGEventTapCallBack = { _, type, event, me in
            let witness = Unmanaged<Witness>.fromOpaque(me!).takeUnretainedValue()
            MainActor.assumeIsolated { witness.take(type, event) }
            return Unmanaged.passUnretained(event)
        }
        guard let port = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .tailAppendEventTap, options: .listenOnly,
                                           eventsOfInterest: types.reduce(0) { $0 | 1 << CGEventMask($1.rawValue) },
                                           callback: callback, userInfo: Unmanaged.passUnretained(self).toOpaque()) else { return nil }
        self.port = port
        CFRunLoopAddSource(CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(nil, port, 0), .commonModes)
    }

    func close() {
        port.map(CFMachPortInvalidate)
        port = nil
    }

    /// Whether something comes within a second.
    func next() async -> Bool {
        let before = count
        return await withCheckedContinuation { on in
            waits = on
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { if self.count == before { self.goes(on: false) } }
        }
    }

    private func goes(on came: Bool) {
        waits?.resume(returning: came)
        waits = nil
    }

    private func take(_ type: CGEventType, _ event: CGEvent) {
        count += 1
        goes(on: true)
        let button = Int(event.getIntegerValueField(.mouseEventButtonNumber))
        switch type {
        case .leftMouseDown, .rightMouseDown, .otherMouseDown: saw.append(.down(button))
        case .leftMouseUp, .rightMouseUp, .otherMouseUp: saw.append(.up(button))
        case .scrollWheel: saw.append(.wheel(event.getDoubleValueField(.scrollWheelEventFixedPtDeltaAxis1)))
        default: if saw.last != .move { saw.append(.move) }
        }
    }
}
