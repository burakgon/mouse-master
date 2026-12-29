import AppKit
import XCTest
@testable import MouseMaster
import MouseMasterKit

/// What the page hears while it records a shortcut. The events are made up and go nowhere.
@MainActor
final class KeyRecorderTests: XCTestCase {
    private func heard(_ type: NSEvent.EventType, _ code: Int = 0, _ flags: NSEvent.ModifierFlags = [], again: Bool = false) throws -> NSDictionary? {
        let event = try XCTUnwrap(NSEvent.keyEvent(with: type, location: .zero, modifierFlags: flags, timestamp: 0, windowNumber: 0, context: nil,
                                                   characters: "", charactersIgnoringModifiers: "", isARepeat: again, keyCode: UInt16(code)))
        return KeyRecorder.message(for: event).map { $0 as NSDictionary }
    }

    func testAKeyWithWhatIsHeld() throws {
        XCTAssertEqual(try heard(.keyDown, KeyCode.space, [.command, .shift]),
                       ["event": "key", "keyCode": KeyCode.space, "modifiers": ["shift", "command"], "display": "⇧⌘Space"])
        XCTAssertEqual(try heard(.keyDown, KeyCode.f5), ["event": "key", "keyCode": KeyCode.f5, "modifiers": [String](), "display": "F5"])
    }

    /// The system says that fn is held with every arrow and function key.
    func testFnIsOnlyToldWhereItWasMeant() throws {
        XCTAssertEqual(try heard(.keyDown, KeyCode.leftArrow, [.function, .numericPad, .control])?["modifiers"] as? [String], ["control"])
        XCTAssertEqual(try heard(.keyDown, KeyCode.space, [.function])?["modifiers"] as? [String], ["fn"])
    }

    func testOnlyModifiers() throws {
        XCTAssertEqual(try heard(.flagsChanged, 0x37, [.command, .option]),
                       ["event": "key", "modifiers": ["option", "command"], "display": "⌥⌘", "only": true])
        XCTAssertEqual(try heard(.flagsChanged, 0x37), ["event": "key", "modifiers": [String](), "display": "", "only": true])
    }

    func testOnePressIsOneKey() throws {
        XCTAssertNil(try heard(.keyDown, KeyCode.space, again: true))
        XCTAssertNil(try heard(.keyUp, KeyCode.space))
    }
}
