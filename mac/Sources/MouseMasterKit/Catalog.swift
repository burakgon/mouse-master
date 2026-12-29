import Foundation

/// What Mouse Master can do on a Mac by itself: every id and what the window calls it, as in
/// contract/actions.json (a test compares the two).
public enum Catalog {
    public static let actions: [(id: String, name: String)] = [
        ("mission-control", "Mission Control"),
        ("app-expose", "Windows of this app"),
        ("show-desktop", "Show desktop"),
        ("space-left", "Previous desktop"),
        ("space-right", "Next desktop"),
        ("apps", "All apps"),
        ("app-switcher", "Next app"),
        ("notification-center", "Notifications"),
        ("spotlight", "Search"),
        ("back", "Back"),
        ("forward", "Forward"),
        ("page-up", "Page up"),
        ("page-down", "Page down"),
        ("home", "Top of page"),
        ("end", "End of page"),
        ("return", "Return"),
        ("escape", "Escape"),
        ("copy", "Copy"),
        ("cut", "Cut"),
        ("paste", "Paste"),
        ("paste-plain", "Paste as plain text"),
        ("undo", "Undo"),
        ("redo", "Redo"),
        ("select-all", "Select all"),
        ("find", "Find"),
        ("save", "Save"),
        ("new", "New document"),
        ("print", "Print"),
        ("new-tab", "New tab"),
        ("close-tab", "Close tab"),
        ("reopen-tab", "Reopen tab"),
        ("next-tab", "Next tab"),
        ("previous-tab", "Previous tab"),
        ("refresh", "Reload"),
        ("zoom-in", "Zoom in"),
        ("zoom-out", "Zoom out"),
        ("zoom-reset", "Actual size"),
        ("fullscreen", "Full screen"),
        ("tile-left", "Left half"),
        ("tile-right", "Right half"),
        ("tile-fill", "Fill the screen"),
        ("tile-center", "Centre"),
        ("minimize", "Minimise"),
        ("close-window", "Close window"),
        ("hide-app", "Hide app"),
        ("new-window", "New window"),
        ("quit-app", "Quit app"),
        ("finder", "Finder"),
        ("terminal", "Terminal"),
        ("calculator", "Calculator"),
        ("play-pause", "Play / pause"),
        ("next-track", "Next song"),
        ("previous-track", "Previous song"),
        ("volume-up", "Louder"),
        ("volume-down", "Quieter"),
        ("mute", "Mute"),
        ("brightness-up", "Brighter"),
        ("brightness-down", "Darker"),
        ("screenshot-region", "Screenshot area"),
        ("screenshot-screen", "Screenshot"),
        ("screenshot", "Record screen"),
        ("lock-screen", "Lock screen"),
        ("display-sleep", "Display off"),
        ("emoji", "Emoji"),
        ("look-up", "Look up"),
        ("quick-note", "Quick note"),
        ("input-source", "Next language"),
        ("left-click", "Click"),
        ("right-click", "Right-click"),
        ("middle-click", "Middle click"),
        ("double-click", "Double click"),
        ("scroll-up", "Scroll up"),
        ("scroll-down", "Scroll down"),
        ("scroll-left", "Scroll left"),
        ("scroll-right", "Scroll right"),
        ("dpi-cycle", "Next speed"),
        ("dpi-up", "Faster pointer"),
        ("dpi-down", "Slower pointer"),
        ("wheel-mode-toggle", "Free wheel"),
        ("smartshift-toggle", "Let go when spun"),
        ("smooth-scroll-toggle", "Smooth scrolling"),
        ("scroll-direction-toggle", "Turn scrolling round"),
        ("show-battery", "Battery level"),
        ("next-host", "Next computer"),
        ("mouse-master", "Mouse Master"),
    ]

    private static let names = Dictionary(uniqueKeysWithValues: actions.map { ($0.id, $0.name) })

    public static func name(_ id: String) -> String? { names[id] }
}

public extension Action {
    /// A short description, for the command line.
    var title: String {
        switch self {
        case .default: return "as it came"
        case .nothing: return "nothing"
        case .builtin(let id): return Catalog.name(id) ?? id
        case .keys(let k): return k.label
        case .mouse(let b): return "\(b.rawValue) mouse button"
        case .command(let c): return "runs \(c)"
        case .open(let target): return "opens \(target)"
        case .shortcut(let name): return "Shortcut \(name)"
        case .text: return "types a text"
        case .setDPI(let d): return "\(d) dpi"
        case .shiftDPI(let d): return "\(d) dpi while held"
        case .switchHost(let h): return "computer \(h + 1)"
        case .gestures(let set): return "hold and move (\(set.mode.rawValue))"
        case .macro(let steps): return "\(steps.count) steps"
        }
    }
}

/// What the thumb wheel can be set to by name (`mmctl bind thumbwheel volume`).
public enum ThumbwheelPresets {
    public static let all: [(id: String, binding: ThumbwheelBinding)] = [
        ("native", .native),
        ("scroll", .scroll(speed: 1)),
        ("zoom", .zoom(speed: 1)),
        ("volume", .actions(left: .builtin("volume-down"), right: .builtin("volume-up"), stepDegrees: 15)),
        ("brightness", .actions(left: .builtin("brightness-down"), right: .builtin("brightness-up"), stepDegrees: 15)),
        ("tabs", .actions(left: .builtin("previous-tab"), right: .builtin("next-tab"), stepDegrees: 25)),
        ("spaces", .actions(left: .builtin("space-left"), right: .builtin("space-right"), stepDegrees: 40)),
        ("undo", .actions(left: .builtin("undo"), right: .builtin("redo"), stepDegrees: 20)),
        ("tracks", .actions(left: .builtin("previous-track"), right: .builtin("next-track"), stepDegrees: 40)),
    ]

    /// The name of what is set, or nil for actions of one's own.
    public static func name(of binding: ThumbwheelBinding) -> String? {
        switch binding {
        case .native: return "native"
        case .scroll: return "scroll"
        case .zoom: return "zoom"
        case .actions: return all.first { $0.binding == binding }?.id
        }
    }
}

public enum DefaultBindings {
    /// What a Logitech mouse does when it is seen for the first time: gestures on the gesture
    /// button, Back and Forward that work in every app, and smooth sideways scrolling with the
    /// thumb wheel. A plain mouse stays as it came.
    public static func make(controls: [ControlInfo], thumbwheel: Bool) -> Bindings {
        var b = Bindings()
        for c in controls {
            switch c.role {
            case "gesture" where c.gestures: b.buttons[c.key] = .gestures(GestureSet())
            case "back": b.buttons[c.key] = .builtin("back")
            case "forward": b.buttons[c.key] = .builtin("forward")
            default: break
            }
        }
        if thumbwheel { b.thumbwheel = .scroll(speed: 1) }
        return b
    }
}
