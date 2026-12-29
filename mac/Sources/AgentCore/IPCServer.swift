import Foundation
import MouseMasterKit

/// Whoever answers the window and mmctl: the agent, or the one that only pretends.
@MainActor
protocol Answering: AnyObject {
    func makeState() -> AgentState
    /// Everything that isn't about the line itself. Every request gets exactly one answer.
    func answer(_ request: IPCRequest, reply: @escaping @MainActor (IPCMessage) -> Void)
    /// Somebody wants to know what the hand does, or nobody does any more.
    func listeningChanged()
    /// The window was opened or closed.
    func windowChanged()
}

/// Serves the window and mmctl over a Unix domain socket (one JSON message a line).
@MainActor
final class IPCServer {
    unowned let owner: Answering

    private final class Client {
        let connection: LineConnection
        /// It wants every new state; what the hand does as well; and it is the window.
        var subscribed = false
        var monitor = false
        var isWindow = false

        init(connection: LineConnection) {
            self.connection = connection
        }
    }

    private var server: LineServer?
    private var clients: [ObjectIdentifier: Client] = [:]

    init(owner: Answering) {
        self.owner = owner
    }

    var hasSubscribers: Bool { clients.values.contains { $0.subscribed } }
    var monitoring: Bool { clients.values.contains { $0.monitor } }
    var hasWindow: Bool { clients.values.contains { $0.isWindow } }
    /// The process that has the window.
    var windowPID: pid_t? { clients.values.first { $0.isWindow }?.connection.peerPID }

    func start() {
        let s = LineServer(path: MMPaths.socketPath, queue: .main)
        s.onConnection = { [weak self] connection in
            MainActor.assumeIsolated { self?.accept(connection) }
        }
        do {
            try s.start()
            server = s
        } catch {
            Log.error("cannot listen on \(MMPaths.socketPath): \(error)")
        }
    }

    func stop() {
        server?.stop()
        server = nil
    }

    private func accept(_ connection: LineConnection) {
        let client = Client(connection: connection)
        let key = ObjectIdentifier(connection)
        clients[key] = client
        connection.onLine = { [weak self, weak client] data in
            MainActor.assumeIsolated {
                guard let self, let client else { return }
                self.handle(data, from: client)
            }
        }
        connection.onClose = { [weak self] in
            MainActor.assumeIsolated {
                self?.watching { $0.clients.removeValue(forKey: key) }
            }
        }
    }

    /// Does something that may change who listens, and says so.
    private func watching(_ change: (IPCServer) -> Void) {
        let before = (monitoring, hasWindow)
        change(self)
        if monitoring != before.0 { owner.listeningChanged() }
        if hasWindow != before.1 { owner.windowChanged() }
    }

    private func handle(_ data: Data, from client: Client) {
        guard let r = IPCCoding.decode(IPCRequest.self, data) else {
            // Whoever has asked still waits for an answer.
            let id = ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["id"] as? Int
            return send(IPCMessage(re: id, ok: false, error: "That wasn’t understood."), to: client)
        }
        switch r.cmd {
        case "hello", "subscribe":
            watching { _ in
                client.subscribed = true
                if let flag = r.flag { client.monitor = flag }
                if r.name == "window" { client.isWindow = true }
            }
            send(IPCMessage(re: r.id, ok: true, state: owner.makeState()), to: client)
        case "state":
            send(IPCMessage(re: r.id, ok: true, state: owner.makeState()), to: client)
        case "monitor":
            watching { _ in client.monitor = r.flag ?? true }
            send(IPCMessage(re: r.id, ok: true), to: client)
        default:
            owner.answer(r) { [weak self, weak client] answer in
                guard let self, let client else { return }
                var answer = answer
                answer.re = r.id
                answer.ok = answer.ok ?? (answer.error == nil)
                self.send(answer, to: client)
            }
        }
    }

    private func send(_ message: IPCMessage, to client: Client) {
        if let data = IPCCoding.encode(message) { client.connection.send(data) }
    }

    func tell(_ state: AgentState) {
        guard hasSubscribers, let data = IPCCoding.encode(IPCMessage(event: "state", state: state)) else { return }
        for c in clients.values where c.subscribed { c.connection.send(data) }
    }

    /// What the hand does.
    func tell(_ message: IPCMessage) {
        guard monitoring, let data = IPCCoding.encode(message) else { return }
        for c in clients.values where c.monitor { c.connection.send(data) }
    }

    /// Any message, word for word.
    func tellWindow(_ message: Data) {
        for c in clients.values where c.isWindow { c.connection.send(message) }
    }
}
