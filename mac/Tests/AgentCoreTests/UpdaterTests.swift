import XCTest
@testable import AgentCore

final class UpdaterTests: XCTestCase {
    private var folder: URL!

    override func setUpWithError() throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("mm-update-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    override func tearDown() { try? FileManager.default.removeItem(at: folder) }

    private func app(_ name: String, saying text: String) throws -> URL {
        let app = folder.appendingPathComponent("\(name)/Mouse Master.app")
        try FileManager.default.createDirectory(at: app, withIntermediateDirectories: true)
        try text.write(to: app.appendingPathComponent("version"), atomically: true, encoding: .utf8)
        return app
    }

    private func text(_ app: URL) -> String? { try? String(contentsOf: app.appendingPathComponent("version"), encoding: .utf8) }

    func testPutsTheNewOneInPlace() throws {
        let old = try app("Applications", saying: "old"), new = try app("work", saying: "new")
        try Updater.replace(old, with: new)
        XCTAssertEqual(text(old), "new")
        XCTAssertFalse(FileManager.default.fileExists(atPath: new.path))
    }

    func testKeepsTheOldOneWhenThatFails() throws {
        let old = try app("Applications", saying: "old")
        try FileManager.default.createDirectory(at: folder.appendingPathComponent("work"), withIntermediateDirectories: true)
        XCTAssertThrowsError(try Updater.replace(old, with: folder.appendingPathComponent("work/Missing.app")))
        XCTAssertEqual(text(old), "old")
    }

    /// Only an app that the same team has signed takes over: not one without a signature, and
    /// not one that somebody else has signed, Apple included.
    func testNobodyElsesAppTakesOver() throws {
        let unsigned = try app("work", saying: "new")
        XCTAssertThrowsError(try Updater.verify(unsigned, team: "QCB78CL77T", newerThan: "1.0"))
        let other = URL(fileURLWithPath: "/System/Applications/Calculator.app")
        XCTAssertThrowsError(try Updater.verify(other, team: "QCB78CL77T", newerThan: "1.0")) {
            XCTAssertEqual(Updater.describe($0), "The download is not signed by the Mouse Master developer.")
        }
    }
}
