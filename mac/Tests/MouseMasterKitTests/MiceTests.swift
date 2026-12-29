import XCTest
@testable import MouseMasterKit

final class PointerTests: XCTestCase {
    private func facts(_ name: String, _ change: (inout PointerFacts) -> Void = { _ in }) -> PointerFacts {
        var f = PointerFacts()
        f.name = name
        f.vendor = 0x1BCF
        f.product = 0x53
        f.transport = "USB"
        f.buttons = 3
        change(&f)
        return f
    }

    func testWhatIsAMouse() {
        XCTAssertTrue(facts("USB Optical Mouse").isMouse)
        XCTAssertTrue(facts("").isMouse)
        XCTAssertTrue(facts("Kensington Expert Trackball").isMouse)
        XCTAssertTrue(facts("2.4G Wireless Receiver") { $0.types = true }.isMouse, "a keyboard and a mouse in one receiver")
        XCTAssertTrue(facts("Magic Mouse") { $0.touches = true }.isMouse)
        XCTAssertFalse(facts("Apple Internal Keyboard / Trackpad") { $0.builtIn = true }.isMouse)
        XCTAssertFalse(facts("Magic Trackpad") { $0.touches = true }.isMouse)
        XCTAssertFalse(facts("Karabiner DriverKit VirtualHIDPointing").isMouse)
        XCTAssertFalse(facts("USB Optical Mouse") { $0.virtual = true }.isMouse)
        XCTAssertFalse(facts("Wacom Intuos").isMouse)
        XCTAssertFalse(facts("Gaming Board") { $0.types = true }.isMouse)
    }

    func testWhatItIsCalled() {
        let f = facts("  USB Optical Mouse ") { $0.maker = "PixArt" }
        XCTAssertEqual(f.id, "plain-1bcf-0053")
        XCTAssertEqual(f.title, "USB Optical Mouse")
        XCTAssertEqual(f.brand, "PixArt")
        XCTAssertEqual(facts("") { $0.vendor = 0x1532 }.title, "Razer mouse")
        XCTAssertEqual(facts("").title, "Mouse")
        XCTAssertNil(facts("").brand)
    }

    func testTwoOfTheSameKindAreToldApart() {
        let a = facts("Mouse") { $0.serial = "ABC-123" }, b = facts("Mouse") { $0.location = 0x14200000 }
        XCTAssertEqual(a.mark, "abc123")
        XCTAssertEqual(b.mark, "14200000")
        XCTAssertEqual(facts("Mouse") { $0.serial = "0000"; $0.location = 1 }.mark, "00000001", "a serial of zeros is none")
    }

    func testHowItIsConnected() {
        XCTAssertEqual(facts("Mouse").connection.transport, "usb")
        XCTAssertEqual(facts("Mouse") { $0.transport = "Bluetooth Low Energy" }.connection.transport, "bluetooth")
        XCTAssertEqual(facts("USB Receiver").connection.transport, "receiver")
    }

    func testWhichButtonsItHas() {
        XCTAssertEqual(facts("Mouse").controls(seen: []).map(\.key), ["right", "middle"])
        XCTAssertEqual(facts("Mouse") { $0.buttons = 8 }.controls(seen: []).map(\.key), ["right", "middle", "back", "forward"])
        XCTAssertEqual(facts("Mouse") { $0.buttons = 8 }.controls(seen: [6, 5]).map(\.key),
                       ["right", "middle", "back", "forward", "button-6", "button-7"])
        XCTAssertEqual(facts("Mouse").controls(seen: [3]).map(\.key), ["right", "middle", "back"])
        let magic = facts("Magic Mouse") { $0.vendor = 0x05AC }
        XCTAssertEqual(magic.controls(seen: [2]).map(\.key), ["right"])
        XCTAssertFalse(magic.capabilities.smoothScroll)
        XCTAssertTrue(magic.capabilities.pointerSpeed)
        XCTAssertTrue(facts("Mouse").capabilities.scrollDirection)
        XCTAssertNil(facts("Mouse").capabilities.dpi)
    }

    func testHowFastThePointerGoes() {
        let usual = PointerResolution.usual
        XCTAssertEqual(usual, 26_214_400)
        XCTAssertEqual(PointerResolution.value(speed: 1, from: nil), usual)
        XCTAssertEqual(PointerResolution.value(speed: 2, from: usual), usual / 2, "fewer counts an inch: each goes farther")
        XCTAssertEqual(PointerResolution.value(speed: 0.5, from: 1600 * 65536), 3200 * 65536)
        XCTAssertEqual(PointerResolution.value(speed: 0, from: nil), usual * 10)
        XCTAssertEqual(PointerResolution.value(speed: 99, from: nil), Int((Double(usual) / 3).rounded()))
    }
}

final class MemoryTests: XCTestCase {
    private func news(_ versions: [String], before: String? = nil) -> String? {
        var m = Memory()
        for v in versions { m.starts(v, before: before) }
        return m.news
    }

    func testTellsWhatIsNew() {
        XCTAssertNil(news(["2.0.0"]), "somebody new has missed nothing")
        XCTAssertEqual(news(["2.0.0"], before: "1.1.0"), "1.1.0")
        XCTAssertEqual(news(["2.0.0", "2.0.0"], before: "1.1.0"), "1.1.0", "until somebody has looked")
        XCTAssertEqual(news(["2.0.0", "2.1.0"], before: "1.1.0"), "1.1.0", "and what was missed before that")
        XCTAssertNil(news(["2.1.0", "2.0.0"]), "an older one has nothing new")
    }

    func testGoesOnAfterItWasSeen() {
        var m = Memory()
        m.starts("2.0.0", before: "1.1.0")
        m.news = nil
        m.starts("2.0.0", before: "1.1.0")
        XCTAssertNil(m.news)
        m.starts("2.0.1", before: "1.1.0")
        XCTAssertEqual(m.news, "2.0.0")
    }

    func testLooksForANewerVersionFirstWhenItFallsAgainAndAgain() throws {
        var m = Memory()
        XCTAssertEqual((1...5).map { _ in m.begins() }, [false, false, false, true, true])
        m = try JSONDecoder().decode(Memory.self, from: JSONEncoder().encode(m))
        XCTAssertTrue(m.begins(), "it is remembered from one start to the next")
        m.falls = 0
        XCTAssertFalse(m.begins(), "it stood for a while")
    }

    func testOneBrokenEntryDoesNotCostTheOthers() throws {
        let json = #"{"version":"2.0.0","buttons":{"a":[5,6],"b":"?"},"mice":{"x":{"id":"x","name":"Mouse"},"y":3}}"#
        let m = try JSONDecoder().decode(Memory.self, from: Data(json.utf8))
        XCTAssertEqual(m.buttons, ["a": [5, 6]])
        XCTAssertEqual(m.mice.keys.sorted(), ["x"])
        XCTAssertEqual(m.version, "2.0.0")
    }
}

final class BatteryTests: XCTestCase {
    func testWarnsOnceUntilItWasCharged() {
        var low = LowBattery()
        func warns(_ percent: Int?, charging: Bool = false) -> Bool { low.warns(BatteryInfo(percent: percent, charging: charging), below: 15) }
        XCTAssertFalse(low.warns(nil, below: 15))
        XCTAssertFalse(warns(nil))
        XCTAssertFalse(warns(40))
        XCTAssertTrue(warns(15))
        XCTAssertFalse(warns(14))
        XCTAssertFalse(warns(16), "it wavers a little")
        XCTAssertFalse(warns(15))
        XCTAssertFalse(warns(14, charging: true))
        XCTAssertTrue(warns(13))
    }

    func testWhereASpeedIsBetweenTheSlowestAndTheFastest() {
        let caps = DPICaps(min: 200, max: 3200, step: 50, values: nil, defaultValue: 1000)
        XCTAssertEqual([200, 800, 3200, 9000, 0].map(caps.share), [0, 0.5, 1, 1, 0])
    }
}
