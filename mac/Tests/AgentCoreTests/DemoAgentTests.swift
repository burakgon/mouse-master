import XCTest
@testable import AgentCore
import MouseMasterKit

private let root = (0..<4).reduce(URL(fileURLWithPath: #filePath)) { url, _ in url.deletingLastPathComponent() }
private let example = root.appendingPathComponent("contract/examples/mac.json")

/// The agent that only pretends does everything that is asked of the real one.
@MainActor
final class DemoAgentTests: XCTestCase {
    private var agent: DemoAgent!
    private let mx = "b042-4A1C22E0"

    override func setUp() async throws {
        agent = DemoAgent(try JSONDecoder().decode(AgentState.self, from: Data(contentsOf: example)))
    }

    private func ask(_ request: IPCRequest) -> IPCMessage {
        var answer: IPCMessage?
        agent.answer(request) { answer = $0 }
        return answer ?? IPCMessage(ok: false, error: "no answer")
    }

    private var mouse: DeviceSnapshot? { agent.makeState().devices.first { $0.id == mx } }

    func testTheMouseDoesWhatIsSet() {
        var config = agent.makeState().config.devices[mx]!
        config.title = "Mine"
        config.settings.dpi = 1610
        config.settings.wheelMode = .freeSpin
        config.settings.smartShift = false
        config.settings.smoothScroll = false
        XCTAssertEqual(ask(IPCRequest(cmd: "set-device-config", device: mx, deviceConfig: config)).ok, true)
        XCTAssertEqual(agent.makeState().config.devices[mx]?.title, "Mine")
        XCTAssertEqual(mouse?.state.dpi, 1600, "as near as the mouse can")
        XCTAssertEqual(mouse?.state.wheelMode, "free-spin")
        XCTAssertEqual(mouse?.state.smartShiftThreshold, 255)
        XCTAssertEqual(mouse?.state.smoothScrolling, false)
        _ = ask(IPCRequest(cmd: "reset-device", device: mx))
        XCTAssertEqual(agent.makeState().config.devices[mx]?.title, "Desk mouse")
    }

    func testForgetsAndRenames() {
        _ = ask(IPCRequest(cmd: "set-host-name", device: mx, host: 1, name: "Loft"))
        XCTAssertEqual(mouse?.state.hosts[1].name, "Loft")
        _ = ask(IPCRequest(cmd: "forget-device", device: mx))
        XCTAssertNil(mouse)
        XCTAssertNil(agent.makeState().config.devices[mx])
    }

    func testSaysWhatItDoesNotUnderstand() {
        XCTAssertEqual(ask(IPCRequest(cmd: "make-coffee")).ok, false)
        XCTAssertEqual(ask(IPCRequest(cmd: "set-general")).ok, false)
        XCTAssertEqual(ask(IPCRequest(cmd: "check-updates")).text, "This is the newest")
    }
}

/// The program itself, over its socket, in a home of its own.
final class AgentProcessTests: XCTestCase {
    func testAnswersOverTheSocketAndEndsWithTheWindow() throws {
        let program = Bundle(for: Self.self).bundleURL.deletingLastPathComponent().appendingPathComponent("MouseMaster")
        let home = FileManager.default.temporaryDirectory.appendingPathComponent("mm-\(UUID().uuidString.prefix(8))")
        defer { try? FileManager.default.removeItem(at: home) }
        let p = Process()
        p.executableURL = program
        p.arguments = ["--agent", "--demo", "--until-closed", "--state", example.path]
        p.environment = ProcessInfo.processInfo.environment.merging(["MOUSE_MASTER_HOME": home.path]) { $1 }
        let input = Pipe()
        p.standardInput = input
        try p.run()
        defer { p.terminate() }

        let socket = home.appendingPathComponent("agent.sock").path
        var fd: Int32?
        for _ in 0..<200 where fd == nil {
            fd = connectUnixSocket(socket)
            if fd == nil { usleep(10_000) }
        }
        let line = LineConnection(fd: try XCTUnwrap(fd, "nobody listens at \(socket)"), queue: DispatchQueue(label: "test"))
        let answered = expectation(description: "answers"), told = expectation(description: "says what has changed")
        line.onLine = { data in
            guard let m = IPCCoding.decode(IPCMessage.self, data) else { return XCTFail(String(decoding: data, as: UTF8.self)) }
            if m.re == 1 {
                XCTAssertEqual(m.state?.devices.count, 2)
                line.send(Data(#"{"id":2,"cmd":"set-general","general":{"paused":true}}"#.utf8))
            }
            if m.re == 2 {
                XCTAssertEqual(m.ok, true)
                line.send(Data(#"{"id":3,"cmd":7}"#.utf8))
            }
            // Whoever has asked gets an answer, whatever it was.
            if m.re == 3 {
                XCTAssertEqual(m.ok, false)
                answered.fulfill()
            }
            if m.event == "state", m.state?.config.general.paused == true { told.fulfill() }
        }
        line.start()
        line.send(Data(#"{"id":1,"cmd":"hello","flag":true,"name":"window"}"#.utf8))
        wait(for: [answered, told], timeout: 5)

        try input.fileHandleForWriting.close()
        for _ in 0..<200 where p.isRunning { usleep(10_000) }
        XCTAssertFalse(p.isRunning, "it goes when the window has gone")
    }
}
