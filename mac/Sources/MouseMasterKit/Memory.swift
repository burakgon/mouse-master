import Foundation

/// What the agent keeps besides the settings, in `memory.json` next to them.
public struct Memory: Codable, Equatable, Sendable {
    /// The version that ran last.
    public var version: String?
    /// The version that was here before, until somebody has looked at what is new since.
    public var news: String?
    /// The plain mice that were here, as they were last.
    public var mice: [String: DeviceSnapshot] = [:]
    /// Which of the buttons beyond the fifth were pressed once: they are there, then.
    public var buttons: [String: [Int]] = [:]

    public init() {}

    enum CodingKeys: String, CodingKey { case version, news, mice, buttons }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        version = c.optional(.version)
        news = c.optional(.news)
        mice = c.entries(.mice)
        buttons = c.entries(.buttons)
    }

    /// Another version may have started. Whoever missed what was new the last time sees that too.
    public mutating func starts(_ now: String, before: String?) {
        let before = version ?? before
        if let before, AppVersion.isNewer(now, than: before) {
            news = news.map { AppVersion.isNewer(before, than: $0) ? $0 : before } ?? before
        }
        version = now
    }
}
