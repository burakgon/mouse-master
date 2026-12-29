import AppKit

/// Says for a moment what has changed: a small pane of dark glass under the menu bar, on the
/// screen where the pointer is. It never takes the focus, and lets every click through.
@MainActor
final class HUD {
    enum Sign: Equatable {
        case speed, wheel, direction, pause, resume
        case battery(charging: Bool)

        fileprivate var symbol: String {
            switch self {
            case .speed: return "gauge.with.needle"
            case .wheel: return "computermouse"
            case .direction: return "arrow.up.arrow.down"
            case .pause: return "pause.fill"
            case .resume: return "play.fill"
            case .battery(let charging): return charging ? "battery.100percent.bolt" : "battery.75percent"
            }
        }
    }

    // The measures of the one in the window (.osd in ui/src/style.css).
    private static let height: CGFloat = 44, gap: CGFloat = 10, sign: CGFloat = 20
    private static let before: CGFloat = 14, after: CGFloat = 20, bar = NSSize(width: 84, height: 4)
    private static let stays: TimeInterval = 1.7

    private let icon = NSImageView()
    private let label = NSTextField(labelWithString: "")
    private let level = LevelBar()
    private lazy var panel = makePanel()
    private var hideItem: DispatchWorkItem?
    private var isShown = false

    init() {
        icon.contentTintColor = .white
        icon.symbolConfiguration = .init(pointSize: 14, weight: .medium)
        label.font = NSFont.monospacedDigitSystemFont(ofSize: 13.5, weight: .medium)
        label.textColor = .white
    }

    /// `level`: how much of what there is, from 0 to 1, or nothing of that kind.
    func show(_ sign: Sign, _ text: String, level share: Double? = nil) {
        icon.image = NSImage(systemSymbolName: sign.symbol, accessibilityDescription: nil)
        label.stringValue = text
        level.isHidden = share == nil
        level.set(share ?? 0, animated: isShown)

        let place = place(for: layOut())
        hideItem?.cancel()
        if !isShown {
            // It comes from a little higher up.
            if !panel.isVisible { panel.alphaValue = 0 }
            panel.setFrame(place.offsetBy(dx: 0, dy: 10), display: true)
            panel.orderFrontRegardless()
        }
        isShown = true
        move(to: place, alpha: 1, in: 0.34)
        let item = DispatchWorkItem { [weak self] in MainActor.assumeIsolated { self?.hide() } }
        hideItem = item
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.stays, execute: item)
    }

    private func hide() {
        isShown = false
        move(to: panel.frame.offsetBy(dx: 0, dy: 10), alpha: 0, in: 0.28) { [weak self] in
            if self?.isShown == false { self?.panel.orderOut(nil) }
        }
    }

    private func move(to frame: NSRect, alpha: CGFloat, in seconds: TimeInterval, then done: @escaping @MainActor () -> Void = {}) {
        let calm = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        NSAnimationContext.runAnimationGroup({ context in
            context.duration = seconds
            // Quick at first, and then it settles without swinging.
            context.timingFunction = CAMediaTimingFunction(controlPoints: 0.2, 0.9, 0.25, 1)
            calm ? panel.setFrame(frame, display: true) : panel.animator().setFrame(frame, display: true)
            panel.animator().alphaValue = alpha
        }, completionHandler: { MainActor.assumeIsolated(done) })
    }

    /// Puts everything in its place, and tells how wide that is.
    private func layOut() -> CGFloat {
        var x = Self.before
        icon.frame = NSRect(x: x, y: (Self.height - Self.sign) / 2, width: Self.sign, height: Self.sign)
        x += Self.sign + Self.gap
        // A label keeps two points free on either side of its text.
        label.sizeToFit()
        label.setFrameOrigin(NSPoint(x: x - 2, y: ((Self.height - label.frame.height) / 2).rounded()))
        x += label.frame.width - 4
        if !level.isHidden {
            x += Self.gap + 6
            level.frame = NSRect(origin: NSPoint(x: x, y: (Self.height - Self.bar.height) / 2), size: Self.bar)
            x += Self.bar.width
        }
        return x + Self.after
    }

    private func place(for width: CGFloat) -> NSRect {
        let pointer = NSEvent.mouseLocation
        let screen = NSScreen.screens.first { NSMouseInRect(pointer, $0.frame, false) } ?? NSScreen.main
        let room = screen?.visibleFrame ?? .zero
        return NSRect(x: (room.midX - width / 2).rounded(), y: room.maxY - 12 - Self.height, width: width, height: Self.height)
    }

    // MARK: The glass

    private func makePanel() -> NSPanel {
        let p = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 200, height: Self.height),
                        styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
        p.isFloatingPanel = true
        p.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.overlayWindow)))
        p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        p.ignoresMouseEvents = true
        p.isOpaque = false
        p.backgroundColor = .clear
        p.hasShadow = true
        p.isReleasedWhenClosed = false
        p.appearance = NSAppearance(named: .darkAqua)
        p.contentView = Self.makeGlass(around: makeContent())
        return p
    }

    private func makeContent() -> NSView {
        let content = NSView(frame: NSRect(x: 0, y: 0, width: 200, height: Self.height))
        [icon, label, level].forEach(content.addSubview)
        return content
    }

    private static func makeGlass(around content: NSView) -> NSView {
        #if compiler(>=6.2)
        if #available(macOS 26.0, *) {
            let glass = NSGlassEffectView()
            glass.cornerRadius = height / 2
            glass.tintColor = NSColor(white: 0.04, alpha: 0.62)
            glass.contentView = content
            return glass
        }
        #endif
        let glass = NSVisualEffectView(frame: content.frame)
        glass.material = .hudWindow
        glass.state = .active
        glass.maskImage = NSImage(size: NSSize(width: height + 1, height: height), flipped: false) {
            NSBezierPath(roundedRect: $0, xRadius: height / 2, yRadius: height / 2).fill()
            return true
        }
        glass.maskImage?.capInsets = NSEdgeInsets(top: 0, left: height / 2, bottom: 0, right: height / 2)
        // Darker than the system's own, with light on its edge.
        content.wantsLayer = true
        content.layer?.backgroundColor = NSColor(white: 0.04, alpha: 0.5).cgColor
        content.layer?.cornerRadius = height / 2
        content.layer?.borderWidth = 1
        content.layer?.borderColor = NSColor(white: 1, alpha: 0.13).cgColor
        content.autoresizingMask = [.width, .height]
        glass.addSubview(content)
        return glass
    }
}

/// How much of what there is.
private final class LevelBar: NSView {
    private let full = CALayer()

    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        layer?.backgroundColor = NSColor(white: 1, alpha: 0.13).cgColor
        layer?.cornerRadius = 2
        layer?.masksToBounds = true
        full.backgroundColor = .white
        full.cornerRadius = 2
        full.anchorPoint = .zero
        layer?.addSublayer(full)
    }

    required init?(coder: NSCoder) { nil }

    func set(_ share: Double, animated: Bool) {
        CATransaction.begin()
        CATransaction.setDisableActions(!animated)
        CATransaction.setAnimationDuration(0.3)
        CATransaction.setAnimationTimingFunction(CAMediaTimingFunction(controlPoints: 0.2, 0.9, 0.25, 1))
        full.bounds = CGRect(x: 0, y: 0, width: 84 * min(max(share, 0), 1), height: 4)
        CATransaction.commit()
    }
}
