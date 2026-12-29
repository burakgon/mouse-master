//! The action model: what a button, gesture direction or wheel step does.
//!
//! In JSON and in the configuration file an action is what `contract/types.ts` says it is. The names
//! that 0.1.0 used are still read (the aliases here, and [`catalog::now_called`]) and never written.

pub mod catalog;
pub mod exec;
pub mod keys;

use serde::{Deserialize, Deserializer, Serialize};

/// Something a control can do. Serialized with a `type` tag, e.g.
/// `{ type = "builtin", id = "copy" }` or `{ type = "keys", keys = ["KEY_LEFTCTRL", "KEY_C"] }`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum Action {
    /// Do nothing (disables the control).
    None,
    /// A built-in action from the [`catalog`].
    Builtin {
        #[serde(deserialize_with = "builtin_id")]
        id: String,
    },
    /// A key combination. Keys are pressed in order and held while the control is held.
    Keys {
        #[serde(default)]
        keys: Vec<String>,
        /// How the window writes it, e.g. `Ctrl+C`.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        display: Option<String>,
    },
    /// A mouse button, held while the control is held.
    Mouse { button: MouseButton },
    /// A shell command.
    Command { command: String },
    /// A URL, a file or folder, or an application (desktop file id).
    Open { target: String },
    /// Types a text.
    Text { text: String },
    /// One of the Shortcuts app of a Mac. Kept, but it does nothing here.
    Shortcut { name: String },
    /// Sets the pointer resolution.
    SetDpi { dpi: u16 },
    /// Uses another resolution while the control is held ("precision mode").
    ShiftDpi { dpi: u16 },
    /// Switches the device to another Easy-Switch channel (0 based).
    SwitchHost { host: u8 },
    /// Hold the control and move the mouse.
    Gestures(GestureSet),
    /// A sequence of steps.
    Macro { steps: Vec<MacroStep> },
    /// The control's native function; the control is not diverted. Also whatever a later version may
    /// have written that this one does not know.
    #[default]
    #[serde(other)]
    Default,
}

fn builtin_id<'de, D: Deserializer<'de>>(d: D) -> Result<String, D::Error> {
    let id = String::deserialize(d)?;
    Ok(catalog::now_called(&id).to_string())
}

impl Action {
    pub fn builtin(id: &str) -> Action {
        Action::Builtin { id: id.to_string() }
    }

    /// The mouse button that is held while the control is, if that is what it does.
    pub fn mouse_button(&self) -> Option<MouseButton> {
        match self {
            Action::Mouse { button } => Some(*button),
            Action::Builtin { id } => catalog::button(id),
            _ => None,
        }
    }

    /// Whether the control must be taken over to run this action.
    pub fn needs_divert(&self) -> bool {
        !matches!(self, Action::Default)
    }

    /// Whether the motion of the mouse must be followed while the control is held.
    pub fn needs_motion(&self) -> bool {
        matches!(self, Action::Gestures(_))
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum MouseButton {
    Left,
    Right,
    Middle,
    Back,
    Forward,
}

impl MouseButton {
    pub fn code(self) -> evdev::KeyCode {
        use evdev::KeyCode;
        match self {
            MouseButton::Left => KeyCode::BTN_LEFT,
            MouseButton::Right => KeyCode::BTN_RIGHT,
            MouseButton::Middle => KeyCode::BTN_MIDDLE,
            MouseButton::Back => KeyCode::BTN_SIDE,
            MouseButton::Forward => KeyCode::BTN_EXTRA,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "step", rename_all = "kebab-case")]
pub enum MacroStep {
    /// Press and release a key combination.
    Keys {
        #[serde(default)]
        keys: Vec<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        display: Option<String>,
    },
    /// Run a built-in action.
    Builtin {
        #[serde(deserialize_with = "builtin_id")]
        id: String,
    },
    /// Click a mouse button.
    Click { button: MouseButton },
    /// Wait.
    Delay { ms: u32 },
    /// Run a command.
    Command { command: String },
    /// Open a URL, a file or folder, or an application.
    Open { target: String },
    /// Type a text.
    Text { text: String },
    /// One of the Shortcuts app of a Mac. Kept, but it does nothing here.
    Shortcut { name: String },
    /// Switch to another Easy-Switch channel (0 based).
    SwitchHost { host: u8 },
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum GestureMode {
    /// Up/down/left/right/click, each with its own action.
    #[default]
    Directional,
    /// Moving the mouse scrolls in any direction.
    Pan,
    /// Moving the mouse up zooms in and down zooms out, like a touchpad pinch.
    Zoom,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum GestureTrigger {
    /// Fire as soon as the movement passes the threshold, while still holding.
    #[default]
    Move,
    /// Fire when the button is released.
    Release,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Direction {
    Up,
    Down,
    Left,
    Right,
}

impl Direction {
    pub fn name(self) -> &'static str {
        match self {
            Direction::Up => "up",
            Direction::Down => "down",
            Direction::Left => "left",
            Direction::Right => "right",
        }
    }
}

/// What is missing here is as in [`GestureSet::default`]; it is always written out in full.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct GestureSet {
    pub mode: GestureMode,
    pub up: Box<Action>,
    pub down: Box<Action>,
    pub left: Box<Action>,
    pub right: Box<Action>,
    /// Pressing and releasing without moving.
    pub click: Box<Action>,
    /// Distance in millimetres the mouse must travel to recognise a direction.
    #[serde(rename = "thresholdMM", alias = "threshold_mm")]
    pub threshold_mm: f64,
    pub trigger: GestureTrigger,
    /// Keep firing up/down actions every threshold while held (volume, zoom, ...).
    #[serde(alias = "repeat_vertical")]
    pub repeat_vertical: bool,
    /// Keep firing left/right actions every threshold while held.
    #[serde(alias = "repeat_horizontal")]
    pub repeat_horizontal: bool,
    /// Pan mode: scroll speed multiplier.
    #[serde(alias = "pan_speed")]
    pub pan_speed: f64,
    /// Pan mode: invert scrolling (drag the content instead of the view).
    #[serde(alias = "pan_invert")]
    pub pan_invert: bool,
    /// Zoom mode: speed multiplier.
    #[serde(alias = "zoom_speed")]
    pub zoom_speed: f64,
}

impl Default for GestureSet {
    fn default() -> Self {
        let b = |id: &str| Box::new(Action::builtin(id));
        GestureSet {
            mode: GestureMode::Directional,
            up: b("mission-control"),
            down: b("show-desktop"),
            left: b("space-left"),
            right: b("space-right"),
            click: b("mission-control"),
            threshold_mm: 7.0,
            trigger: GestureTrigger::Move,
            repeat_vertical: false,
            repeat_horizontal: false,
            pan_speed: 1.0,
            pan_invert: false,
            zoom_speed: 1.0,
        }
    }
}

impl GestureSet {
    pub fn action(&self, dir: Direction) -> &Action {
        match dir {
            Direction::Up => &self.up,
            Direction::Down => &self.down,
            Direction::Left => &self.left,
            Direction::Right => &self.right,
        }
    }

    pub fn repeats(&self, dir: Direction) -> bool {
        match dir {
            Direction::Up | Direction::Down => self.repeat_vertical,
            Direction::Left | Direction::Right => self.repeat_horizontal,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn action(json: &str) -> Action {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn json_shapes_are_stable() {
        let json = r#"{"type":"builtin","id":"copy"}"#;
        assert_eq!(serde_json::to_string(&action(json)).unwrap(), json);
        let json = r#"{"type":"keys","keys":["KEY_LEFTCTRL","KEY_C"],"display":"Ctrl+C"}"#;
        assert_eq!(serde_json::to_string(&action(json)).unwrap(), json);
        assert!(action(json).needs_divert() && !action(json).needs_motion());
        let Action::Gestures(set) = action(r#"{"type":"gestures","mode":"pan","panSpeed":2}"#) else { panic!() };
        assert_eq!((set.mode, set.pan_speed), (GestureMode::Pan, 2.0));
        assert_eq!(*set.click, Action::builtin("mission-control"));
        assert!(serde_json::to_string(&set).unwrap().contains(r#""thresholdMM":7.0"#));
    }

    #[test]
    fn names_of_0_1_0_are_read_and_not_written() {
        assert_eq!(action(r#"{"type":"builtin","id":"workspace-left"}"#), Action::builtin("space-left"));
        let Action::Gestures(set) = action(
            r#"{"type":"gestures","threshold_mm":5.0,"repeat_vertical":true,"pan_invert":true,"zoom_speed":2.0,
                "down":{"type":"builtin","id":"minimize-window"}}"#,
        ) else {
            panic!()
        };
        assert!(set.repeat_vertical && set.pan_invert);
        assert_eq!((set.threshold_mm, set.zoom_speed), (5.0, 2.0));
        assert_eq!(*set.down, Action::builtin("minimize"));
        assert!(!serde_json::to_string(&set).unwrap().contains('_'));
    }

    #[test]
    fn what_a_later_version_wrote_is_left_alone() {
        assert_eq!(action(r#"{"type":"teleport","where":"home"}"#), Action::Default);
    }
}
