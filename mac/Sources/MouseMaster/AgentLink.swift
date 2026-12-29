import Foundation
import MouseMasterKit

/// The line to the agent. What the page says goes over it word for word, and so does what
/// comes back. When the agent is away it is started, and asked for the state once it is there.
@MainActor
final class AgentLink {
    var onEvent: ([String: Any]) -> Void = { _ in }
    var onGone: () -> Void = {}

    private var line: LineConnection?
    private var answers: [Int: ([String: Any]) -> Void] = [:]
    private var next = 1
    private var attempts = 0
    private var timer: Timer?
    /// How the page has greeted the agent: a new one is greeted the same way.
    private var hello: [String: Any]?

    func start() { connect() }

    func stop() {
        timer?.invalidate()
        line?.close()
        AgentLauncher.stopDemo()
    }

    func say(_ request: [String: Any], reply: @escaping ([String: Any]) -> Void) {
        var request = request
        switch request["cmd"] as? String {
        case "hello":
            // The agent has to know when the window is open: it doesn't replace itself then.
            request["name"] = "window"
            hello = request
        case "monitor":
            hello?["flag"] = request["flag"]
        default:
            break
        }
        guard let line else {
            reply(["ok": false, "error": "Mouse Master isn’t running in the background yet."])
            return onGone()
        }
        request["id"] = next
        guard let data = try? JSONSerialization.data(withJSONObject: request, options: .withoutEscapingSlashes) else {
            return reply(["ok": false, "error": "That wasn’t understood."])
        }
        answers[next] = reply
        next += 1
        line.send(data)
    }

    /// The state comes as if the agent had said it by itself.
    func askForState() {
        guard hello != nil, line != nil else { return }
        say(["cmd": "state"]) { [weak self] in self?.passOn($0) }
    }

    private func passOn(_ answer: [String: Any]) {
        if let state = answer["state"] { onEvent(["event": "state", "state": state]) }
    }

    private func connect() {
        guard line == nil else { return }
        guard let fd = connectUnixSocket(MMPaths.socketPath) else {
            if attempts == 0 {
                AgentLauncher.ensureRunning()
            } else if attempts == 12 || attempts % 80 == 0 {
                AgentLauncher.reregister()
            }
            attempts += 1
            if timer == nil {
                timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
                    MainActor.assumeIsolated { self?.connect() }
                }
            }
            return
        }
        timer?.invalidate()
        timer = nil
        attempts = 0
        let line = LineConnection(fd: fd, queue: .main)
        line.onLine = { [weak self] data in MainActor.assumeIsolated { self?.heard(data) } }
        line.onClose = { [weak self] in MainActor.assumeIsolated { self?.lost() } }
        self.line = line
        line.start()
        if let hello { say(hello) { [weak self] in self?.passOn($0) } }
    }

    private func heard(_ data: Data) {
        guard let message = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return }
        if let answer = (message["re"] as? Int).flatMap({ answers.removeValue(forKey: $0) }) {
            answer(message.filter { $0.key != "re" })
        } else if message["event"] != nil {
            onEvent(message)
        }
    }

    private func lost() {
        line = nil
        let open = answers.values
        answers = [:]
        for answer in open { answer(["ok": false, "error": "Mouse Master has just stopped in the background."]) }
        onGone()
        // It may be on its way back already: after an update, say.
        attempts = 1
        connect()
    }
}
