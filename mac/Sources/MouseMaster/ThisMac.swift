import AppKit
import MouseMasterKit
import UniformTypeIdentifiers

/// What the page wants to know about this Mac: its apps, its Shortcuts, and files that
/// somebody chooses.
@MainActor
final class ThisMac {
    enum Pick { case app, file }

    private struct App: Encodable {
        let id: String
        let name: String
    }

    private var icons: [String: String] = [:]

    private nonisolated static func json<T: Encodable>(_ value: T) -> String {
        (IPCCoding.encode(value)).map { String(decoding: $0, as: UTF8.self) } ?? "[]"
    }

    /// Every app, by name.
    func apps() async -> String {
        let running = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }.compactMap(\.bundleURL)
        return await Task.detached(priority: .userInitiated) {
            let files = FileManager.default
            let folders = ["/Applications", "/Applications/Utilities", "/Applications/Setapp", "/System/Applications",
                           "/System/Applications/Utilities", NSHomeDirectory() + "/Applications"]
            let found = folders.flatMap { folder in
                ((try? files.contentsOfDirectory(atPath: folder)) ?? []).filter { $0.hasSuffix(".app") }
                    .map { URL(fileURLWithPath: folder).appendingPathComponent($0) }
            }
            var all: [String: String] = [:]
            for url in found + [URL(fileURLWithPath: "/System/Library/CoreServices/Finder.app")] + running {
                guard let id = Bundle(url: url)?.bundleIdentifier, all[id] == nil else { continue }
                let name = files.displayName(atPath: url.path)
                all[id] = name.hasSuffix(".app") ? String(name.dropLast(4)) : name
            }
            return Self.json(all.map { App(id: $0.key, name: $0.value) }
                .sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending })
        }.value
    }

    /// 128 px, as a data URL.
    func icon(of id: String) -> String? {
        if let icon = icons[id] { return icon }
        guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: id),
              let picture = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 128, pixelsHigh: 128, bitsPerSample: 8, samplesPerPixel: 4,
                                             hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)
        else { return nil }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: picture)
        NSWorkspace.shared.icon(forFile: url.path).draw(in: NSRect(x: 0, y: 0, width: 128, height: 128))
        NSGraphicsContext.restoreGraphicsState()
        guard let data = picture.representation(using: .png, properties: [:]) else { return nil }
        let icon = "data:image/png;base64," + data.base64EncodedString()
        icons[id] = icon
        return icon
    }

    /// The names in the Shortcuts app.
    func shortcuts() async -> String {
        await Task.detached(priority: .userInitiated) {
            let p = Process()
            p.executableURL = URL(fileURLWithPath: "/usr/bin/shortcuts")
            p.arguments = ["list"]
            let pipe = Pipe()
            p.standardOutput = pipe
            p.standardError = FileHandle.nullDevice
            guard (try? p.run()) != nil else { return "[]" }
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            p.waitUntilExit()
            return Self.json(String(decoding: data, as: UTF8.self).split(separator: "\n").map(String.init).sorted())
        }.value
    }

    // MARK: Files

    /// Where it is, or nil if nobody chose anything.
    func pick(_ what: Pick, over window: NSWindow, done: @escaping @MainActor (String?) -> Void) {
        let panel = NSOpenPanel()
        if what == .app {
            panel.directoryURL = URL(fileURLWithPath: "/Applications")
            panel.allowedContentTypes = [.application]
        } else {
            panel.canChooseDirectories = true
        }
        panel.beginSheetModal(for: window) { answer in
            done(answer == .OK ? panel.url?.path : nil)
        }
    }

    /// Answers whether it is written, and with what went wrong. Whoever has changed their mind gets neither.
    func save(_ text: String, as name: String, over window: NSWindow, done: @escaping @MainActor (Bool, String?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = name
        panel.beginSheetModal(for: window) { answer in
            guard answer == .OK, let url = panel.url else { return done(false, nil) }
            do {
                try Data(text.utf8).write(to: url, options: .atomic)
                done(true, nil)
            } catch {
                done(false, error.localizedDescription)
            }
        }
    }

    /// Answers with what is in the file, or with what went wrong, or with neither.
    func open(over window: NSWindow, done: @escaping @MainActor (String?, String?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.json, .plainText]
        panel.beginSheetModal(for: window) { answer in
            guard answer == .OK, let url = panel.url else { return done(nil, nil) }
            do {
                done(try String(contentsOf: url, encoding: .utf8), nil)
            } catch {
                done(nil, error.localizedDescription)
            }
        }
    }
}
