//! Built-in actions: what each id of `contract/actions.json` does here. Their names and pictures
//! belong to the window.

use evdev::KeyCode as K;

use super::MouseButton;
use crate::env::Desktop;

/// Desktop specific operations, resolved at run time for the current desktop.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DesktopOp {
    Overview,
    ShowDesktop,
    /// The windows of the app in front.
    PresentApp,
    PresentAllWindows,
    DesktopGrid,
    WorkspaceLeft,
    WorkspaceRight,
    WorkspaceUp,
    WorkspaceDown,
    WindowToNextWorkspace,
    WindowToPreviousWorkspace,
    CloseWindow,
    MaximizeWindow,
    MinimizeWindow,
    FullscreenWindow,
    TileLeft,
    TileRight,
    ToggleFloating,
    AppLauncher,
    Search,
    LockScreen,
    Screenshot,
    ScreenshotRegion,
    EmojiPicker,
    ClipboardHistory,
    NightLight,
    DoNotDisturb,
    ScreenOff,
}

/// Device side operations, handled by the device the action came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeviceOp {
    DpiCycle,
    DpiUp,
    DpiDown,
    WheelModeToggle,
    SmartShiftToggle,
    SmoothScrollToggle,
    InvertScrollToggle,
    ShowBattery,
    NextHost,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Impl {
    /// Press and release a key combination.
    Keys(&'static [K]),
    /// Click a mouse button.
    Click(MouseButton),
    DoubleClick,
    /// Scroll by high resolution units (120 per notch).
    Scroll {
        vertical: i32,
        horizontal: i32,
    },
    /// Ctrl + scroll wheel, the most widely supported zoom gesture.
    ZoomWheel(i32),
    Desktop(DesktopOp),
    Device(DeviceOp),
    /// Launch the Mouse Master app.
    OpenApp,
    /// Run a fixed command.
    Command(&'static str),
}

use Impl::*;

const CTRL: K = K::KEY_LEFTCTRL;
const SHIFT: K = K::KEY_LEFTSHIFT;

pub static BUILTINS: &[(&str, Impl)] = &[
    ("left-click", Click(MouseButton::Left)),
    ("right-click", Click(MouseButton::Right)),
    ("middle-click", Click(MouseButton::Middle)),
    ("double-click", DoubleClick),
    ("back", Click(MouseButton::Back)),
    ("forward", Click(MouseButton::Forward)),
    ("scroll-up", Scroll { vertical: 120, horizontal: 0 }),
    ("scroll-down", Scroll { vertical: -120, horizontal: 0 }),
    ("scroll-left", Scroll { vertical: 0, horizontal: -120 }),
    ("scroll-right", Scroll { vertical: 0, horizontal: 120 }),
    ("page-up", Keys(&[K::KEY_PAGEUP])),
    ("page-down", Keys(&[K::KEY_PAGEDOWN])),
    ("home", Keys(&[K::KEY_HOME])),
    ("end", Keys(&[K::KEY_END])),
    ("return", Keys(&[K::KEY_ENTER])),
    ("escape", Keys(&[K::KEY_ESC])),
    ("app-switcher", Keys(&[K::KEY_LEFTALT, K::KEY_TAB])),
    ("copy", Keys(&[CTRL, K::KEY_C])),
    ("cut", Keys(&[CTRL, K::KEY_X])),
    ("paste", Keys(&[CTRL, K::KEY_V])),
    ("paste-plain", Keys(&[CTRL, SHIFT, K::KEY_V])),
    ("undo", Keys(&[CTRL, K::KEY_Z])),
    ("redo", Keys(&[CTRL, SHIFT, K::KEY_Z])),
    ("select-all", Keys(&[CTRL, K::KEY_A])),
    ("find", Keys(&[CTRL, K::KEY_F])),
    ("save", Keys(&[CTRL, K::KEY_S])),
    ("new", Keys(&[CTRL, K::KEY_N])),
    ("print", Keys(&[CTRL, K::KEY_P])),
    ("delete", Keys(&[K::KEY_DELETE])),
    ("new-tab", Keys(&[CTRL, K::KEY_T])),
    ("close-tab", Keys(&[CTRL, K::KEY_W])),
    ("reopen-tab", Keys(&[CTRL, SHIFT, K::KEY_T])),
    ("next-tab", Keys(&[CTRL, K::KEY_TAB])),
    ("previous-tab", Keys(&[CTRL, SHIFT, K::KEY_TAB])),
    ("refresh", Keys(&[K::KEY_F5])),
    ("zoom-in", ZoomWheel(120)),
    ("zoom-out", ZoomWheel(-120)),
    ("zoom-reset", Keys(&[CTRL, K::KEY_0])),
    ("play-pause", Keys(&[K::KEY_PLAYPAUSE])),
    ("next-track", Keys(&[K::KEY_NEXTSONG])),
    ("previous-track", Keys(&[K::KEY_PREVIOUSSONG])),
    ("stop-media", Keys(&[K::KEY_STOPCD])),
    ("volume-up", Keys(&[K::KEY_VOLUMEUP])),
    ("volume-down", Keys(&[K::KEY_VOLUMEDOWN])),
    ("mute", Keys(&[K::KEY_MUTE])),
    ("mic-mute", Keys(&[K::KEY_MICMUTE])),
    ("brightness-up", Keys(&[K::KEY_BRIGHTNESSUP])),
    ("brightness-down", Keys(&[K::KEY_BRIGHTNESSDOWN])),
    ("mission-control", Desktop(DesktopOp::Overview)),
    ("app-expose", Desktop(DesktopOp::PresentApp)),
    ("present-all-windows", Desktop(DesktopOp::PresentAllWindows)),
    ("show-desktop", Desktop(DesktopOp::ShowDesktop)),
    ("desktop-grid", Desktop(DesktopOp::DesktopGrid)),
    ("space-left", Desktop(DesktopOp::WorkspaceLeft)),
    ("space-right", Desktop(DesktopOp::WorkspaceRight)),
    ("workspace-up", Desktop(DesktopOp::WorkspaceUp)),
    ("workspace-down", Desktop(DesktopOp::WorkspaceDown)),
    ("apps", Desktop(DesktopOp::AppLauncher)),
    ("spotlight", Desktop(DesktopOp::Search)),
    ("emoji", Desktop(DesktopOp::EmojiPicker)),
    ("clipboard-history", Desktop(DesktopOp::ClipboardHistory)),
    ("screenshot", Desktop(DesktopOp::Screenshot)),
    ("screenshot-region", Desktop(DesktopOp::ScreenshotRegion)),
    ("close-window", Desktop(DesktopOp::CloseWindow)),
    ("tile-fill", Desktop(DesktopOp::MaximizeWindow)),
    ("minimize", Desktop(DesktopOp::MinimizeWindow)),
    ("fullscreen", Desktop(DesktopOp::FullscreenWindow)),
    ("tile-left", Desktop(DesktopOp::TileLeft)),
    ("tile-right", Desktop(DesktopOp::TileRight)),
    ("toggle-floating", Desktop(DesktopOp::ToggleFloating)),
    ("window-next-desktop", Desktop(DesktopOp::WindowToNextWorkspace)),
    ("window-previous-desktop", Desktop(DesktopOp::WindowToPreviousWorkspace)),
    ("lock-screen", Desktop(DesktopOp::LockScreen)),
    ("display-sleep", Desktop(DesktopOp::ScreenOff)),
    ("night-light", Desktop(DesktopOp::NightLight)),
    ("do-not-disturb", Desktop(DesktopOp::DoNotDisturb)),
    ("calculator", Keys(&[K::KEY_CALC])),
    ("finder", Command("xdg-open \"$HOME\"")),
    ("mouse-master", OpenApp),
    ("dpi-cycle", Device(DeviceOp::DpiCycle)),
    ("dpi-up", Device(DeviceOp::DpiUp)),
    ("dpi-down", Device(DeviceOp::DpiDown)),
    ("wheel-mode-toggle", Device(DeviceOp::WheelModeToggle)),
    ("smartshift-toggle", Device(DeviceOp::SmartShiftToggle)),
    ("smooth-scroll-toggle", Device(DeviceOp::SmoothScrollToggle)),
    ("scroll-direction-toggle", Device(DeviceOp::InvertScrollToggle)),
    ("show-battery", Device(DeviceOp::ShowBattery)),
    ("next-host", Device(DeviceOp::NextHost)),
];

pub fn find(id: &str) -> Option<Impl> {
    BUILTINS.iter().find(|b| b.0 == id).map(|b| b.1)
}

/// The mouse button that an id stands for: it means the same as `{ type = "mouse" }`.
pub fn button(id: &str) -> Option<MouseButton> {
    match find(id) {
        Some(Click(button)) => Some(button),
        _ => None,
    }
}

/// What an id of 0.1.0 is called now. `present-windows` showed the windows of every app.
pub fn now_called(id: &str) -> &str {
    match id {
        "overview" => "mission-control",
        "present-windows" => "present-all-windows",
        "workspace-left" => "space-left",
        "workspace-right" => "space-right",
        "app-launcher" => "apps",
        "search" => "spotlight",
        "enter" => "return",
        "maximize-window" => "tile-fill",
        "minimize-window" => "minimize",
        "fullscreen-window" => "fullscreen",
        "emoji-picker" => "emoji",
        "screen-off" => "display-sleep",
        "file-manager" => "finder",
        "invert-scroll-toggle" => "scroll-direction-toggle",
        same => same,
    }
}

/// Whether a desktop operation can be performed on the given desktop.
pub fn desktop_op_available(op: DesktopOp, desktop: Desktop) -> bool {
    use DesktopOp::*;
    match desktop {
        Desktop::Kde => !matches!(op, ToggleFloating),
        // Hyprland's `dpms off` does not wake up on input by default, so screen off is not offered.
        Desktop::Hyprland => !matches!(
            op,
            ScreenOff
                | ShowDesktop
                | PresentApp
                | PresentAllWindows
                | DesktopGrid
                | WorkspaceUp
                | WorkspaceDown
                | MinimizeWindow
                | EmojiPicker
                | ClipboardHistory
                | NightLight
                | DoNotDisturb
        ),
        Desktop::Gnome => !matches!(
            op,
            PresentApp
                | DesktopGrid
                | TileLeft
                | TileRight
                | ToggleFloating
                | EmojiPicker
                | ClipboardHistory
                | NightLight
                | DoNotDisturb
                | ScreenOff
        ),
        Desktop::Sway => matches!(
            op,
            WorkspaceLeft
                | WorkspaceRight
                | WindowToNextWorkspace
                | WindowToPreviousWorkspace
                | CloseWindow
                | FullscreenWindow
                | ToggleFloating
                | LockScreen
                | AppLauncher
        ),
        Desktop::Other => matches!(op, LockScreen | CloseWindow | FullscreenWindow),
    }
}

/// The ids that do something on this desktop.
pub fn available(desktop: Desktop) -> Vec<&'static str> {
    let works = |imp: Impl| match imp {
        Impl::Desktop(op) => desktop_op_available(op, desktop),
        _ => true,
    };
    BUILTINS.iter().filter(|b| works(b.1)).map(|b| b.0).collect()
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;

    /// The ids of the contract that are there on Linux, and all others of it.
    fn contract() -> (BTreeSet<String>, BTreeSet<String>) {
        let text = include_str!("../../../../../contract/actions.json");
        let all: Vec<serde_json::Value> = serde_json::from_str(text).unwrap();
        let here = |a: &serde_json::Value| a["on"].as_array().unwrap().iter().any(|on| on == "linux");
        let id = |a: &serde_json::Value| a["id"].as_str().unwrap().to_string();
        (all.iter().filter(|a| here(a)).map(id).collect(), all.iter().filter(|a| !here(a)).map(id).collect())
    }

    #[test]
    fn ids_are_those_of_the_contract() {
        let mine: BTreeSet<String> = BUILTINS.iter().map(|b| b.0.to_string()).collect();
        assert_eq!(mine.len(), BUILTINS.len(), "every id once");
        assert_eq!(mine, contract().0);
    }

    #[test]
    fn every_id_works_somewhere() {
        use Desktop::*;
        let somewhere: BTreeSet<&str> = [Kde, Hyprland, Gnome, Sway, Other].into_iter().flat_map(available).collect();
        assert_eq!(somewhere.len(), BUILTINS.len());
    }

    #[test]
    fn ids_of_0_1_0_still_do_something() {
        const THEN: &str = "left-click right-click middle-click double-click scroll-up scroll-down scroll-left \
            scroll-right back forward page-up page-down home end enter escape app-switcher copy cut paste undo redo \
            select-all find save delete new-tab close-tab reopen-tab next-tab previous-tab refresh fullscreen zoom-in \
            zoom-out zoom-reset play-pause next-track previous-track stop-media volume-up volume-down mute mic-mute \
            overview show-desktop present-windows present-all-windows desktop-grid workspace-left workspace-right \
            workspace-up workspace-down app-launcher search emoji-picker clipboard-history screenshot \
            screenshot-region close-window maximize-window minimize-window fullscreen-window tile-left tile-right \
            toggle-floating window-next-desktop window-previous-desktop brightness-up brightness-down lock-screen \
            screen-off night-light do-not-disturb calculator file-manager mouse-master dpi-cycle dpi-up dpi-down \
            wheel-mode-toggle smartshift-toggle invert-scroll-toggle show-battery next-host";
        let only_mac = contract().1;
        for id in THEN.split_whitespace() {
            let now = now_called(id);
            assert!(find(now).is_some(), "{id}");
            assert!(!only_mac.contains(now), "{id}");
        }
    }
}
