import Foundation

/// Which file of the interface belongs to an address, and how it is handed over.
public enum PageFiles {
    /// The file inside of `root`, or nil if it lies outside.
    public static func file(for url: URL, in root: URL) -> URL? {
        let path = url.path.isEmpty || url.path.hasSuffix("/") ? url.path + "index.html" : url.path
        let base = root.standardizedFileURL
        let file = base.appendingPathComponent(path).standardizedFileURL
        return file.path.hasPrefix(base.path + "/") ? file : nil
    }

    private static let types: [String: String] = [
        "html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
        "json": "application/json; charset=utf-8", "svg": "image/svg+xml", "webp": "image/webp", "png": "image/png",
        "jpg": "image/jpeg", "woff2": "font/woff2", "wasm": "application/wasm", "mp3": "audio/mpeg", "wav": "audio/wav",
    ]

    /// The page may load its own files and make pictures and sounds itself; it reaches nothing else.
    static let policy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
        + "font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; "
        + "base-uri 'self'; form-action 'none'; frame-src 'none'"

    public static func headers(type ending: String, length: Int) -> [String: String] {
        ["Content-Type": types[ending.lowercased()] ?? "application/octet-stream", "Content-Length": "\(length)",
         "Content-Security-Policy": policy, "Cache-Control": "no-store"]
    }
}
