import XCTest
@testable import MouseMasterKit

/// The window, the Mac and Linux speak one language. Its words are in ../contract.
final class ContractTests: XCTestCase {
    private static let mac = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    private static let contract = mac.deletingLastPathComponent().appendingPathComponent("contract")

    private func json(_ data: Data) throws -> Any { try JSONSerialization.jsonObject(with: data) }

    /// Everything that `old` says, `new` says as well. Nothing at all and null are the same.
    private func assertKeeps(_ old: Any, _ new: Any?, _ path: String = "", file: StaticString = #filePath, line: UInt = #line) {
        switch old {
        case is NSNull:
            XCTAssertTrue(new == nil || new is NSNull, "\(path) wasn't there", file: file, line: line)
        case let old as [String: Any]:
            let new = new as? [String: Any]
            for (key, value) in old { assertKeeps(value, new?[key], "\(path).\(key)", file: file, line: line) }
        case let old as [Any]:
            let new = new as? [Any] ?? []
            XCTAssertEqual(old.count, new.count, path, file: file, line: line)
            for (i, value) in old.enumerated() where i < new.count { assertKeeps(value, new[i], "\(path)[\(i)]", file: file, line: line) }
        default:
            XCTAssertEqual(old as? NSObject, new as? NSObject, path, file: file, line: line)
        }
    }

    func testEveryActionOfTheMacIsKnown() throws {
        struct Word: Decodable {
            let id, name: String
            let mac: String?
            let on: [String]
        }
        let words = try JSONDecoder().decode([Word].self, from: Data(contentsOf: Self.contract.appendingPathComponent("actions.json")))
            .filter { $0.on.contains("mac") }
        XCTAssertEqual(words.map(\.id), Catalog.actions.map(\.id))
        XCTAssertEqual(words.map { $0.mac ?? $0.name }, Catalog.actions.map(\.name))
    }

    func testTheExampleOfAMacIsUnderstoodAndSaidTheSameWay() throws {
        let data = try Data(contentsOf: Self.contract.appendingPathComponent("examples/mac.json"))
        let state = try JSONDecoder().decode(AgentState.self, from: data)
        XCTAssertEqual(state.devices.count, 2)
        XCTAssertEqual(state.devices.last?.plain, true)
        XCTAssertEqual(state.config.devices["b042-4A1C22E0"]?.title, "Desk mouse")
        XCTAssertEqual(state.config.devices["b042-4A1C22E0"]?.settings.slowDpi, 400)
        XCTAssertEqual(state.config.devices["plain-1bcf-0053"]?.settings.pointerSpeed, 1.2)
        var said = try XCTUnwrap(try json(try XCTUnwrap(IPCCoding.encode(state))) as? [String: Any])
        // Whether it opens at login is what the window adds.
        XCTAssertNil(said["start"])
        said["start"] = true
        assertKeeps(try json(data), said)
    }

    /// Setups can be taken from one system to the other.
    func testTheExampleOfLinuxIsUnderstood() throws {
        let data = try Data(contentsOf: Self.contract.appendingPathComponent("examples/linux.json"))
        let state = try JSONDecoder().decode(AgentState.self, from: data)
        XCTAssertFalse(state.devices.isEmpty)
        XCTAssertFalse(state.config.devices.isEmpty)
    }

    func testRequests() throws {
        for request in [
            #"{"id":1,"cmd":"hello","flag":true}"#, #"{"id":2,"cmd":"monitor","flag":false}"#,
            #"{"id":3,"cmd":"set-device-config","device":"x","deviceConfig":{"name":"M","title":"Mine","look":"2","settings":{"dpiPresets":[]},"bindings":{"buttons":{}},"profiles":[]}}"#,
            #"{"id":4,"cmd":"set-general","general":{"sounds":false}}"#, #"{"id":5,"cmd":"set-config","name":"{}"}"#,
            #"{"id":6,"cmd":"switch-host","device":"x","host":1}"#, #"{"id":7,"cmd":"set-host-name","device":"x","host":1,"name":"Studio"}"#,
            #"{"id":8,"cmd":"run-action","action":{"type":"open","target":"https://example.com"}}"#,
            #"{"id":9,"cmd":"play-haptic","device":"x","name":"knock"}"#, #"{"id":10,"cmd":"allow","name":"press"}"#,
        ] {
            let r = try JSONDecoder().decode(IPCRequest.self, from: Data(request.utf8))
            assertKeeps(try json(Data(request.utf8)), try json(try XCTUnwrap(IPCCoding.encode(r))), r.cmd)
        }
    }

    // MARK: What came before

    /// The fixture has everything that 1.1.0 could write down, and was written by it.
    func testNothingIsLostFromVersion1_1() throws {
        let data = try Data(contentsOf: Self.mac.appendingPathComponent("Tests/MouseMasterKitTests/Fixtures/config-1.1.0.json"))
        let config = try JSONDecoder().decode(Config.self, from: data)
        assertKeeps(try json(data), try json(try XCTUnwrap(IPCCoding.encode(config))))
        XCTAssertTrue(config.general.sounds)
        XCTAssertNil(config.devices["b034-00C0FFEE"]?.title)
    }

    func testOneBrokenEntryDoesNotCostTheOthers() throws {
        let json = #"""
        {"devices":{"a":{"name":"A","bindings":{"buttons":{"back":{"type":"from-the-future"},"middle":{"type":"builtin","id":"copy"}}},
         "profiles":[{"name":"broken"},{"id":"1","name":"Safari","apps":["com.apple.Safari"]}]},"b":7}}
        """#
        let config = try JSONDecoder().decode(Config.self, from: Data(json.utf8))
        XCTAssertEqual(config.devices["a"]?.bindings.buttons, ["middle": .builtin("copy")])
        XCTAssertEqual(config.devices["a"]?.profiles.last?.name, "Safari")
        XCTAssertNil(config.devices["b"])
    }

    func testStepsOfAMacro() throws {
        let steps = #"[{"step":"open","target":"com.apple.Safari"},{"step":"shortcut","name":"Desk"},{"step":"switch-host","host":2},{"step":"delay","ms":50}]"#
        let macro = try JSONDecoder().decode([MacroStep].self, from: Data(steps.utf8))
        XCTAssertEqual(macro, [.open("com.apple.Safari"), .shortcut("Desk"), .switchHost(2), .delay(50)])
        XCTAssertEqual(macro.map(\.action), [.open("com.apple.Safari"), .shortcut("Desk"), .switchHost(2), nil])
        assertKeeps(try json(Data(steps.utf8)), try json(try JSONEncoder().encode(macro)))
    }

    func testATitleOfItsOwn() {
        var d = DeviceConfig()
        XCTAssertEqual(d.title(of: "MX Master 4"), "MX Master 4")
        d.title = "Desk mouse"
        XCTAssertEqual(d.title(of: "MX Master 4"), "Desk mouse")
        d.title = "  "
        XCTAssertEqual(d.title(of: "MX Master 4"), "MX Master 4")
    }
}

final class PageFilesTests: XCTestCase {
    private let root = URL(fileURLWithPath: "/app/ui", isDirectory: true)

    private func file(_ address: String) -> String? { URL(string: "mouse-master://window\(address)").flatMap { PageFiles.file(for: $0, in: root)?.path } }

    func testOnlyFilesOfThePage() {
        XCTAssertEqual(file(""), "/app/ui/index.html")
        XCTAssertEqual(file("/"), "/app/ui/index.html")
        XCTAssertEqual(file("/assets/index.js?v=1#x"), "/app/ui/assets/index.js")
        XCTAssertNil(file("/../secrets"))
        XCTAssertNil(file("/assets/%2e%2e/%2e%2e/%2e%2e/etc/passwd"))
        XCTAssertNil(file("/../uinteresting/x"))
    }

    func testHandsThemOverAsWhatTheyAre() {
        XCTAssertEqual(PageFiles.headers(type: "JS", length: 3)["Content-Type"], "text/javascript; charset=utf-8")
        XCTAssertEqual(PageFiles.headers(type: "webp", length: 3)["Content-Type"], "image/webp")
        XCTAssertEqual(PageFiles.headers(type: "", length: 3)["Content-Length"], "3")
        XCTAssertTrue(PageFiles.headers(type: "html", length: 3)["Content-Security-Policy"]?.hasPrefix("default-src 'none'") == true)
    }
}
