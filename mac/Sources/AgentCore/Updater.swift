import AppKit
import MouseMasterKit
import Security

/// Keeps Mouse Master up to date from its GitHub releases. It looks for a newer version a few
/// times a day, fetches the zipped app of that release, checks that the same team signed it,
/// and puts it in the place of this one as soon as nobody would notice: the window is closed
/// and the hand rests. A tampered download, or anybody else's app, never replaces this one.
@MainActor
final class Updater {
    unowned let agent: Agent
    private(set) var status = UpdateStatus()
    private var release: GitHubRelease?
    /// The new version: fetched, checked and next to this one.
    private var staged: (version: String, app: URL)?
    /// What is going on already. It isn't begun a second time.
    private var looking: Task<String?, Never>?
    private var fetching: Task<String?, Never>?
    /// The version that couldn't take over by itself. It isn't tried again and again.
    private var stubborn: String?
    private var lookTimer: Timer?
    private var restTimer: Timer?

    /// "owner/name" of the GitHub repository that publishes the releases.
    nonisolated static let repository = Bundle.main.object(forInfoDictionaryKey: "MMUpdateRepository") as? String
    /// The team that signs the releases (Developer ID).
    nonisolated static let teamID = Bundle.main.object(forInfoDictionaryKey: "MMUpdateTeamIdentifier") as? String
    static let interval: TimeInterval = 6 * 3600

    init(agent: Agent) {
        self.agent = agent
    }

    /// Only an app bundle that knows where its releases are can update itself.
    var isAvailable: Bool {
        Bundle.main.bundleURL.pathExtension == "app" && Self.repository != nil && Self.teamID != nil
    }

    private var byItself: Bool { agent.store.config.general.checkForUpdates }
    /// Whether this copy can be replaced at all.
    private var canReplace: Bool { FileManager.default.isWritableFile(atPath: Bundle.main.bundleURL.deletingLastPathComponent().path) }

    func start() {
        guard isAvailable else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { MainActor.assumeIsolated { self.lookByItself() } }
        let t = Timer(timeInterval: Self.interval, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.lookByItself() }
        }
        t.tolerance = 600
        RunLoop.main.add(t, forMode: .common)
        lookTimer = t
    }

    func lookByItself() {
        guard isAvailable, byItself else { return }
        Task {
            var problem = await look()
            if problem == nil, fetchesByItself { problem = await fetch() }
            waitForRest()
            // Offline right after login, say: try again sooner than the next round.
            guard problem != nil else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 30 * 60) {
                MainActor.assumeIsolated { if self.status.error != nil { self.lookByItself() } }
            }
        }
    }

    private var fetchesByItself: Bool { status.available && byItself && canReplace && stubborn != status.latestVersion }

    /// Somebody wants to know. Answers with what there is to say, or with what went wrong.
    func lookNow() async -> (sentence: String?, problem: String?) {
        if let problem = await look() { return (nil, problem) }
        guard status.available, let version = status.latestVersion else { return ("This is the newest", nil) }
        guard fetchesByItself, status.phase != .ready else { return ("There is Mouse Master \(version)", nil) }
        Task {
            _ = await fetch()
            waitForRest()
        }
        return ("Mouse Master \(version) is on its way", nil)
    }

    // MARK: Looking

    /// Looks for a newer release. Answers with what went wrong, or nil.
    private func look() async -> String? {
        if let looking { return await looking.value }
        guard isAvailable, let repository = Self.repository else { return "This copy of Mouse Master can’t update itself" }
        guard status.phase == .idle || status.phase == .ready else { return nil }
        let work = Task { await self.look(at: repository) }
        looking = work
        defer { looking = nil }
        return await work.value
    }

    private func look(at repository: String) async -> String? {
        change { $0.phase = .checking }
        do {
            let found = try await Self.latestRelease(of: repository, userAgent: userAgent)
            // A release that has nothing for a Mac isn't one here.
            let isNewer = found.map { AppVersion.isNewer($0.version, than: agent.version) && $0.archive != nil } ?? false
            release = found
            if staged?.version != found?.version { staged = nil }
            change {
                $0.phase = staged == nil ? .idle : .ready
                $0.error = nil
                $0.checkedAt = (Date().timeIntervalSince1970 * 1000).rounded()
                $0.latestVersion = found?.version
                $0.available = isNewer
                $0.notes = found?.notes
                $0.pageURL = found?.page.absoluteString
            }
            if isNewer, let found { Log.info("Mouse Master \(found.version) is available (running \(agent.version))") }
            return nil
        } catch {
            return failed("can’t look for updates", error)
        }
    }

    nonisolated static func latestRelease(of repository: String, userAgent: String) async throws -> GitHubRelease? {
        // UpdateFeedURL (defaults) stands in for GitHub when trying out updates; what it
        // offers still has to be signed by the team.
        let other = UserDefaults.standard.string(forKey: "UpdateFeedURL")
        let feed = other ?? "https://api.github.com/repos/\(repository)/releases/latest"
        guard let url = URL(string: feed) else {
            throw UpdateError.message("Invalid update feed \(feed).")
        }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        request.setValue("2022-11-28", forHTTPHeaderField: "X-GitHub-Api-Version")
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        let (data, response) = try await URLSession.shared.data(for: request)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        // Nothing published yet.
        if code == 404 { return nil }
        if other == nil, code == 403 || code == 429 { return try await releaseByItsPage(of: repository, userAgent: userAgent) }
        guard code == 200 else { throw UpdateError.http(code) }
        let release = try JSONDecoder().decode(GitHubRelease.self, from: data)
        return release.draft || release.prerelease ? nil : release
    }

    /// All who share one address, a whole office or street, may ask GitHub 60 times an hour
    /// together. After that the page of the newest release still says which one it is.
    nonisolated static func releaseByItsPage(of repository: String, userAgent: String) async throws -> GitHubRelease? {
        guard let latest = URL(string: "https://github.com/\(repository)/releases/latest") else { return nil }
        var request = URLRequest(url: latest, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        request.httpMethod = "HEAD"
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        let (_, response) = try await URLSession.shared.data(for: request)
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200, let page = response.url else { throw UpdateError.http(code) }
        return GitHubRelease(at: page)
    }

    // MARK: Fetching

    /// Fetches the newest release and checks it, unless that is done already.
    private func fetch() async -> String? {
        if let fetching { return await fetching.value }
        guard let release, status.available, staged?.version != release.version else { return nil }
        let work = Task { await self.fetch(release) }
        fetching = work
        defer { fetching = nil }
        return await work.value
    }

    private func fetch(_ release: GitHubRelease) async -> String? {
        guard let archive = release.archive, let team = Self.teamID else { return nil }
        change {
            $0.phase = .downloading
            $0.progress = 0
            $0.error = nil
        }
        do {
            let current = agent.version
            let app = try await Self.download(archive, near: Bundle.main.bundleURL, userAgent: userAgent) { [weak self] part in
                DispatchQueue.main.async { MainActor.assumeIsolated { self?.progressed(to: part) } }
            }
            // Off the main actor: checking the signature of the whole bundle takes a moment, and
            // the main run loop handles the mouse.
            try await Task.detached(priority: .utility) { try Self.verify(app, team: team, newerThan: current) }.value
            staged = (release.version, app)
            Log.info("Mouse Master \(release.version) is here and checked")
            change {
                $0.phase = .ready
                $0.progress = 1
            }
            return nil
        } catch {
            return failed("can’t get Mouse Master \(release.version)", error)
        }
    }

    private func progressed(to part: Double) {
        guard status.phase == .downloading, part - status.progress >= 0.01 else { return }
        change { $0.progress = part }
    }

    nonisolated private static func download(_ asset: GitHubRelease.Asset, near installed: URL, userAgent: String,
                                             progress: @escaping @Sendable (Double) -> Void) async throws -> URL {
        let fm = FileManager.default
        // On the volume of the installed copy, so putting the new one in place is a rename.
        let work = (try? fm.url(for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: installed, create: true))
            ?? fm.temporaryDirectory.appendingPathComponent("Mouse Master Update \(UUID().uuidString)")
        try fm.createDirectory(at: work, withIntermediateDirectories: true)
        var request = URLRequest(url: asset.url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 120)
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        let (file, response) = try await URLSession.shared.download(for: request, delegate: DownloadProgress(progress))
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard code == 200 else { throw UpdateError.http(code) }
        let zip = work.appendingPathComponent("update.zip")
        try fm.moveItem(at: file, to: zip)
        if asset.size > 0, let size = (try? fm.attributesOfItem(atPath: zip.path))?[.size] as? Int, size != asset.size {
            throw UpdateError.message("The download is incomplete (\(size) of \(asset.size) bytes).")
        }
        let unpacked = work.appendingPathComponent("unpacked")
        try run("/usr/bin/ditto", "-x", "-k", zip.path, unpacked.path)
        try? fm.removeItem(at: zip)
        guard let name = try fm.contentsOfDirectory(atPath: unpacked.path).first(where: { $0.hasSuffix(".app") }) else {
            throw UpdateError.message("The download does not contain the app.")
        }
        return unpacked.appendingPathComponent(name)
    }

    /// The update must be Mouse Master, signed by `team` and intact, and newer than this copy.
    nonisolated static func verify(_ app: URL, team: String, newerThan current: String) throws {
        var code: SecStaticCode?
        guard SecStaticCodeCreateWithPath(app as CFURL, [], &code) == errSecSuccess, let code else {
            throw UpdateError.message("The downloaded app is not signed.")
        }
        let text = "anchor apple generic and identifier \"\(MMPaths.appBundleID)\" and certificate leaf[subject.OU] = \"\(team)\""
        var requirement: SecRequirement?
        guard SecRequirementCreateWithString(text as CFString, [], &requirement) == errSecSuccess, let requirement else {
            throw UpdateError.message("Cannot check the signature of the download.")
        }
        var error: Unmanaged<CFError>?
        let flags = SecCSFlags(rawValue: kSecCSCheckAllArchitectures | kSecCSStrictValidate | kSecCSCheckNestedCode)
        let status = SecStaticCodeCheckValidityWithErrors(code, flags, requirement, &error)
        error?.release()
        guard status == errSecSuccess else {
            throw UpdateError.message(status == errSecCSReqFailed
                ? "The download is not signed by the Mouse Master developer."
                : "The download is damaged (signature error \(status)).")
        }
        let info = NSDictionary(contentsOf: app.appendingPathComponent("Contents/Info.plist"))
        guard let version = info?["CFBundleShortVersionString"] as? String, AppVersion.isNewer(version, than: current) else {
            throw UpdateError.message("The download is not newer than version \(current).")
        }
    }

    // MARK: Taking over

    /// Somebody wants the newest version now. Answers with what went wrong, or nil.
    func install() async -> String? {
        if !status.available, let error = await look() { return error }
        guard status.available else { return "This is the newest" }
        if let error = await fetch() { return error }
        return await takeOver()
    }

    func windowChanged() { waitForRest() }

    /// The new version takes over by itself when nobody would notice.
    private func waitForRest() {
        guard status.phase == .ready, restTimer == nil else { return }
        let t = Timer(timeInterval: 2, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.takeOverIfAtRest() }
        }
        t.tolerance = 1
        RunLoop.main.add(t, forMode: .common)
        restTimer = t
    }

    private func takeOverIfAtRest() {
        guard status.phase == .ready, byItself, !agent.server.hasWindow else {
            restTimer?.invalidate()
            restTimer = nil
            return
        }
        guard UpdateMoment.isGood(buttonHeld: (0..<8).contains { CGEventSource.buttonState(.hidSystemState, button: CGMouseButton(rawValue: $0)!) },
                                  resting: CGEventSource.secondsSinceLastEventType(.hidSystemState, eventType: CGEventType(rawValue: ~0)!)) else { return }
        restTimer?.invalidate()
        restTimer = nil
        Task { await takeOver() }
    }

    @discardableResult
    private func takeOver() async -> String? {
        guard let staged, let team = Self.teamID, status.phase == .ready else { return "This is the newest" }
        change { $0.phase = .installing }
        do {
            let installed = Bundle.main.bundleURL, current = agent.version
            try await Task.detached(priority: .userInitiated) {
                // It has been lying around for a while.
                try Self.verify(staged.app, team: team, newerThan: current)
                try Self.replace(installed, with: staged.app)
            }.value
            Log.info("installed Mouse Master \(staged.version); restarting")
            restart()
            return nil
        } catch {
            // The system clears away what has been waiting for days. Everything else would only happen again.
            if FileManager.default.fileExists(atPath: staged.app.path) { stubborn = staged.version }
            self.staged = nil
            return failed("can’t put Mouse Master \(staged.version) in place", error)
        }
    }

    /// Moves the new app to where this one is; puts this one back if that fails.
    nonisolated static func replace(_ installed: URL, with app: URL) throws {
        let fm = FileManager.default
        let folder = installed.deletingLastPathComponent()
        guard fm.isWritableFile(atPath: folder.path) else {
            throw UpdateError.message("Mouse Master cannot write to \(folder.path). Download the new version from GitHub instead.")
        }
        let previous = app.deletingLastPathComponent().appendingPathComponent("Previous \(installed.lastPathComponent)")
        try fm.moveItem(at: installed, to: previous)
        do {
            try fm.moveItem(at: app, to: installed)
        } catch {
            try? fm.moveItem(at: previous, to: installed)
            throw error
        }
        // Running processes keep the old files until they exit.
        try? fm.removeItem(at: previous)
    }

    /// The window runs the old version too: it is closed, and the new agent opens it again.
    /// launchd starts the new agent once this one has given the mouse back.
    private func restart() {
        let window = agent.server.windowPID
        if window != nil { FileManager.default.createFile(atPath: Agent.reopenMarker.path, contents: nil) }
        // A moment for replies to reach the clients that asked.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
            MainActor.assumeIsolated {
                window.map { _ = kill($0, SIGTERM) }
                self?.agent.relaunch()
            }
        }
    }

    // MARK: Helpers

    private func failed(_ what: String, _ error: Error) -> String {
        let message = Self.describe(error)
        Log.error("\(what): \(message)")
        change {
            $0.phase = staged == nil ? .idle : .ready
            $0.error = message
        }
        return message
    }

    private func change(_ change: (inout UpdateStatus) -> Void) {
        change(&status)
        agent.setNeedsPublish()
    }

    private var userAgent: String { "MouseMaster/\(agent.version)" }

    nonisolated private static func run(_ path: String, _ arguments: String...) throws {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: path)
        p.arguments = arguments
        p.standardOutput = FileHandle.nullDevice
        p.standardError = FileHandle.nullDevice
        try p.run()
        p.waitUntilExit()
        guard p.terminationStatus == 0 else {
            throw UpdateError.message("The download could not be unpacked.")
        }
    }

    nonisolated static func describe(_ error: Error) -> String {
        switch error {
        case let e as UpdateError: return e.text
        case let e as URLError where e.code == .notConnectedToInternet: return "You are offline"
        case is DecodingError: return "GitHub sent an answer that Mouse Master can’t read"
        default: return error.localizedDescription
        }
    }
}

/// Tells how much of a download is here, from 0 to 1.
private final class DownloadProgress: NSObject, URLSessionTaskDelegate {
    private let tell: @Sendable (Double) -> Void
    private var watch: NSKeyValueObservation?

    init(_ tell: @escaping @Sendable (Double) -> Void) {
        self.tell = tell
    }

    func urlSession(_ session: URLSession, didCreateTask task: URLSessionTask) {
        watch = task.progress.observe(\.fractionCompleted) { [tell] progress, _ in tell(progress.fractionCompleted) }
    }
}

enum UpdateError: Error {
    case message(String)
    case http(Int)

    var text: String {
        switch self {
        case .message(let m): return m
        case .http(403), .http(429): return "GitHub is too busy to answer. Try again later"
        case .http(let code): return "GitHub answered with an error (\(code))"
        }
    }
}
