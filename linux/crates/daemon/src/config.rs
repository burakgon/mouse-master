//! Persistent configuration, stored as TOML in `$XDG_CONFIG_HOME/mouse-master/config.toml`.
//!
//! It has the shape of `Config` in `contract/types.ts`, and the same names. Those of 0.1.0 are still
//! read (the aliases here, and [`Config::parse`]) and written as they are called now.
//!
//! Hardware settings are `Option`s: `None` means "leave whatever the device has", so Mouse Master
//! never changes anything the user did not touch.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context, Result};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tracing::{info, warn};

use crate::actions::Action;

pub const CONFIG_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Config {
    pub version: u32,
    pub general: General,
    pub devices: BTreeMap<String, DeviceConfig>,
}

impl Default for Config {
    fn default() -> Self {
        Config { version: CONFIG_VERSION, general: General::default(), devices: BTreeMap::new() }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct General {
    /// A symbol in the tray.
    pub show_menu_bar_icon: bool,
    /// The battery level next to it.
    pub show_battery_in_menu_bar: bool,
    /// On screen display when DPI or SmartShift change from the device.
    pub osd: bool,
    /// Desktop notifications for a low battery.
    pub notifications: bool,
    /// Battery percentage below which a low battery notification is shown.
    #[serde(alias = "low_battery_percent")]
    pub low_battery_percent: u8,
    /// Switch bindings automatically based on the focused application.
    #[serde(alias = "app_profiles")]
    pub app_profiles: bool,
    /// Every mouse is as it came for now.
    pub paused: bool,
    /// Look for newer versions, fetch them and put them in place.
    pub check_for_updates: bool,
    /// The window makes sounds.
    pub sounds: bool,
}

impl Default for General {
    fn default() -> Self {
        General {
            show_menu_bar_icon: true,
            show_battery_in_menu_bar: false,
            osd: true,
            notifications: true,
            low_battery_percent: 15,
            app_profiles: true,
            paused: false,
            check_for_updates: true,
            sounds: true,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct DeviceConfig {
    /// The last name the mouse has said itself.
    pub name: String,
    /// What its owner calls it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// What its owner says it looks like. Only for the window.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub look: Option<String>,
    pub settings: DeviceSettings,
    /// Bindings used when no application profile matches.
    pub bindings: Bindings,
    /// Application specific overrides, checked in order.
    pub profiles: Vec<AppProfile>,
}

impl DeviceConfig {
    /// All bindings that can ever count: those of everywhere, and those of the apps.
    pub fn all_bindings(&self) -> impl Iterator<Item = &Bindings> {
        std::iter::once(&self.bindings).chain(self.profiles.iter().filter(|p| p.enabled).map(|p| &p.bindings))
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum WheelModeSetting {
    Ratchet,
    FreeSpin,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct DeviceSettings {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dpi: Option<u16>,
    /// DPI values cycled through by the DPI cycle actions.
    #[serde(alias = "dpi_presets")]
    pub dpi_presets: Vec<u16>,
    /// What "Slow pointer" goes down to. Only for the window, which writes it into the buttons.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slow_dpi: Option<u16>,
    /// How much of the motion gets through, for mice that know only one speed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pointer_speed: Option<f64>,
    /// In times a second.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub report_rate: Option<u32>,
    /// Keep gaming mice in host mode so settings take effect.
    #[serde(alias = "host_mode", skip_serializing_if = "Option::is_none")]
    pub host_mode: Option<bool>,
    /// Wheel mode the device starts in.
    #[serde(alias = "wheel_mode", skip_serializing_if = "Option::is_none")]
    pub wheel_mode: Option<WheelModeSetting>,
    /// SmartShift on (automatic switch to free spin when scrolling fast) or off.
    #[serde(alias = "smartshift", skip_serializing_if = "Option::is_none")]
    pub smart_shift: Option<bool>,
    /// SmartShift sensitivity, 1 (very sensitive) ..= 50 (almost never).
    #[serde(alias = "smartshift_threshold", skip_serializing_if = "Option::is_none")]
    pub smart_shift_threshold: Option<u8>,
    /// Ratchet force in percent (devices with tunable torque).
    #[serde(alias = "smartshift_torque", skip_serializing_if = "Option::is_none")]
    pub smart_shift_torque: Option<u8>,
    /// High resolution wheel reports.
    #[serde(alias = "hires_scroll", skip_serializing_if = "Option::is_none")]
    pub smooth_scroll: Option<bool>,
    /// `natural` or `standard`. Only a Mac has it; kept.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scroll_direction: Option<String>,
    #[serde(alias = "invert_scroll", skip_serializing_if = "Option::is_none")]
    pub invert_scroll: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scroll_speed: Option<f64>,
    /// Only a Mac has it; kept.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scroll_acceleration: Option<f64>,
    #[serde(alias = "thumbwheel_invert", skip_serializing_if = "Option::is_none")]
    pub thumbwheel_invert: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub haptics: Option<bool>,
    #[serde(alias = "haptics_level", skip_serializing_if = "Option::is_none")]
    pub haptics_level: Option<u8>,
}

/// What the thumb wheel does.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "kebab-case", rename_all_fields = "camelCase")]
pub enum ThumbwheelBinding {
    /// Horizontal scrolling with a custom speed. Direction follows `thumbwheelInvert`.
    Scroll {
        #[serde(default = "one")]
        speed: f64,
    },
    /// Smooth zoom like a touchpad pinch: right zooms in, left zooms out.
    Zoom {
        #[serde(default = "one")]
        speed: f64,
    },
    /// Run one action per step to the left and another per step to the right.
    Actions {
        left: Action,
        right: Action,
        /// Rotation (in degrees of the wheel) per step.
        #[serde(default = "default_step_degrees", alias = "step_degrees")]
        step_degrees: f64,
    },
    /// Horizontal scrolling by the device itself (not diverted). `default` in 0.1.0.
    #[default]
    #[serde(other)]
    Native,
}

fn one() -> f64 {
    1.0
}

fn default_step_degrees() -> f64 {
    20.0
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Bindings {
    /// Button bindings keyed by control key (`gesture`, `middle`, `back`, `cid-01a0`, ...).
    pub buttons: BTreeMap<String, Action>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumbwheel: Option<ThumbwheelBinding>,
    /// Action for a single tap on the thumb wheel (touch sensitive wheels only).
    #[serde(alias = "thumbwheel_tap", skip_serializing_if = "Option::is_none")]
    pub thumbwheel_tap: Option<Action>,
}

impl Bindings {
    /// Overlays `other` on top of `self`: entries in `other` win.
    pub fn overlay(&self, other: &Bindings) -> Bindings {
        let mut buttons = self.buttons.clone();
        for (k, v) in &other.buttons {
            buttons.insert(k.clone(), v.clone());
        }
        Bindings {
            buttons,
            thumbwheel: other.thumbwheel.clone().or_else(|| self.thumbwheel.clone()),
            thumbwheel_tap: other.thumbwheel_tap.clone().or_else(|| self.thumbwheel_tap.clone()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct AppProfile {
    /// Stable identifier (generated).
    pub id: String,
    /// Display name, usually the application's name.
    pub name: String,
    /// Application ids (desktop file ids, Wayland app ids or X11 classes, case insensitive).
    pub apps: Vec<String>,
    pub enabled: bool,
    pub bindings: Bindings,
    /// Optional DPI while the application is focused.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dpi: Option<u16>,
}

impl Default for AppProfile {
    fn default() -> Self {
        AppProfile {
            id: String::new(),
            name: String::new(),
            apps: Vec::new(),
            enabled: true,
            bindings: Bindings::default(),
            dpi: None,
        }
    }
}

impl AppProfile {
    pub fn matches(&self, app: &crate::window::ActiveApp) -> bool {
        self.enabled && self.apps.iter().any(|a| app.matches(a))
    }
}

pub fn config_dir() -> PathBuf {
    dirs::config_dir().unwrap_or_else(|| PathBuf::from(".config")).join("mouse-master")
}

pub fn config_path() -> PathBuf {
    config_dir().join("config.toml")
}

/// The two things of 0.1.0 that have another meaning now, and not only another name: the report rate
/// was a time, and `fullscreen` pressed F11 (what the desktop does was `fullscreen-window`).
fn from_0_1(value: &mut Value) {
    match value {
        Value::Object(map) => {
            if let Some(us) = map.remove("report_rate_us").and_then(|v| v.as_u64()).filter(|us| *us > 0) {
                map.insert("reportRate".into(), json!(1_000_000 / us));
            }
            if map.get("id").is_some_and(|id| id == "fullscreen") {
                for tag in ["type", "step"] {
                    if map.get(tag).is_some_and(|t| t == "builtin") {
                        *map = serde_json::Map::from_iter([
                            (tag.to_string(), json!("keys")),
                            ("keys".to_string(), json!(["KEY_F11"])),
                            ("display".to_string(), json!("F11")),
                        ]);
                        return;
                    }
                }
            }
            map.values_mut().for_each(from_0_1);
        }
        Value::Array(list) => list.iter_mut().for_each(from_0_1),
        _ => {}
    }
}

impl Config {
    /// Reads a configuration: TOML or JSON, of this version or of 0.1.0.
    pub fn parse(text: &str) -> Result<Config> {
        let mut value: Value =
            if text.trim_start().starts_with('{') { serde_json::from_str(text)? } else { toml::from_str(text)? };
        // 0.1.0 always wrote these two.
        let general = &value["general"];
        if general.get("app_profiles").is_some() || general.get("low_battery_percent").is_some() {
            from_0_1(&mut value);
        }
        Ok(serde_json::from_value(value)?)
    }

    pub fn load(path: &Path) -> Result<Config> {
        match std::fs::read_to_string(path) {
            Ok(text) => Config::parse(&text).with_context(|| format!("parsing {}", path.display())),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Config::default()),
            Err(e) => Err(e).with_context(|| format!("reading {}", path.display())),
        }
    }

    pub fn save(&self, path: &Path) -> Result<()> {
        let text = toml::to_string_pretty(self)?;
        write_file(
            path,
            &format!(
                "# Mouse Master configuration. Edit with the app, or by hand while the service is stopped.\n\n{text}"
            ),
        )
    }
}

/// Writes a file whole or not at all.
pub fn write_file(path: &Path, text: &str) -> Result<()> {
    let dir = path.parent().context("the path has no parent")?;
    std::fs::create_dir_all(dir)?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir)?;
    std::io::Write::write_all(&mut tmp, text.as_bytes())?;
    tmp.persist(path)?;
    Ok(())
}

/// Shared, debounced-persisted configuration.
#[derive(Clone)]
pub struct ConfigStore {
    inner: Arc<Mutex<Config>>,
    path: Arc<PathBuf>,
    dirty: tokio::sync::mpsc::UnboundedSender<()>,
}

impl ConfigStore {
    pub fn open(path: PathBuf) -> ConfigStore {
        let config = match Config::load(&path) {
            Ok(c) => c,
            Err(e) => {
                // Keep the broken file for the user and start fresh.
                warn!("{e:#}; starting with defaults");
                let backup = path.with_extension("toml.broken");
                let _ = std::fs::rename(&path, &backup);
                Config::default()
            }
        };
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<()>();
        let store = ConfigStore { inner: Arc::new(Mutex::new(config)), path: Arc::new(path), dirty: tx };
        let writer = store.clone();
        tokio::spawn(async move {
            while rx.recv().await.is_some() {
                // Coalesce bursts of changes (slider drags) into one write.
                tokio::time::sleep(Duration::from_millis(400)).await;
                while rx.try_recv().is_ok() {}
                writer.flush();
            }
        });
        store
    }

    pub fn get(&self) -> Config {
        self.inner.lock().clone()
    }

    pub fn general(&self) -> General {
        self.inner.lock().general.clone()
    }

    pub fn device(&self, id: &str) -> DeviceConfig {
        self.inner.lock().devices.get(id).cloned().unwrap_or_default()
    }

    pub fn has_device(&self, id: &str) -> bool {
        self.inner.lock().devices.contains_key(id)
    }

    /// Mutates the configuration and schedules a save.
    pub fn update<R>(&self, f: impl FnOnce(&mut Config) -> R) -> R {
        let r = f(&mut self.inner.lock());
        let _ = self.dirty.send(());
        r
    }

    pub fn update_device<R>(&self, id: &str, f: impl FnOnce(&mut DeviceConfig) -> R) -> R {
        self.update(|c| f(c.devices.entry(id.to_string()).or_default()))
    }

    pub fn flush(&self) {
        let snapshot = self.get();
        match snapshot.save(&self.path) {
            Ok(()) => info!("saved configuration to {}", self.path.display()),
            Err(e) => warn!("failed to save configuration: {e:#}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::actions::{GestureSet, MacroStep};

    #[test]
    fn roundtrip_toml() {
        let mut cfg = Config::default();
        let mut dev = DeviceConfig { name: "MX Master 3S".into(), title: Some("Desk".into()), ..Default::default() };
        dev.settings.dpi = Some(1600);
        dev.settings.smart_shift = Some(true);
        dev.settings.pointer_speed = Some(1.2);
        dev.bindings.buttons.insert("gesture".into(), Action::Gestures(GestureSet::default()));
        dev.bindings.buttons.insert("middle".into(), Action::builtin("mission-control"));
        dev.bindings.thumbwheel = Some(ThumbwheelBinding::Scroll { speed: 1.5 });
        dev.profiles.push(AppProfile {
            id: "p1".into(),
            name: "Firefox".into(),
            apps: vec!["firefox".into()],
            ..Default::default()
        });
        cfg.devices.insert("b034-1A2B3C4D".into(), dev);
        let text = toml::to_string_pretty(&cfg).unwrap();
        assert!(text.contains("pointerSpeed = 1.2\n"), "{text}");
        assert_eq!(Config::parse(&text).unwrap(), cfg);
    }

    /// What the documentation shows is understood, down to the last word.
    #[test]
    fn examples_of_the_documentation() {
        fn compare(shown: &Value, read: &Value, at: &str) {
            match shown {
                Value::Object(map) => map.iter().for_each(|(k, v)| compare(v, &read[k], &format!("{at}.{k}"))),
                Value::Array(list) => {
                    list.iter().zip(0..).for_each(|(v, i)| compare(v, &read[i], &format!("{at}.{i}")))
                }
                _ => assert_eq!(shown, read, "{at}"),
            }
            if shown["type"] == "builtin" {
                let id = shown["id"].as_str().unwrap();
                assert!(crate::actions::catalog::find(id).is_some(), "{at}: there is no {id}");
            }
        }
        let text = include_str!("../../../docs/configuration.md");
        let examples: String = text.split("```").filter_map(|part| part.strip_prefix("toml\n")).collect();
        let shown: Value = toml::from_str(&examples).unwrap();
        let read = Config::parse(&examples).unwrap();
        compare(&shown, &json!(read), "");
        // It says that these are the values it starts with.
        assert_eq!(read.general, General::default());
        let gestures = &read.devices["plain-1bcf-0053"].bindings.buttons["right"];
        assert_eq!(*gestures, Action::Gestures(GestureSet::default()));
    }

    #[test]
    fn empty_file_is_default() {
        assert_eq!(Config::parse("").unwrap(), Config::default());
    }

    #[test]
    fn overlay_prefers_profile() {
        let mut base = Bindings::default();
        base.buttons.insert("back".into(), Action::Default);
        base.buttons.insert("forward".into(), Action::None);
        let mut over = Bindings::default();
        over.buttons.insert("back".into(), Action::builtin("copy"));
        let merged = base.overlay(&over);
        assert_eq!(merged.buttons["back"], Action::builtin("copy"));
        assert_eq!(merged.buttons["forward"], Action::None);
    }

    /// Written by mouse-masterd 0.1.0, with something set in every place.
    #[test]
    fn a_file_of_0_1_0_loses_nothing() {
        let old = include_str!("../tests/config-0.1.0.toml");
        let cfg = Config::parse(old).unwrap();
        assert!(!cfg.general.osd && !cfg.general.app_profiles && cfg.general.notifications);
        assert_eq!(cfg.general.low_battery_percent, 22);
        assert!(cfg.general.show_menu_bar_icon && cfg.general.check_for_updates && !cfg.general.paused);

        let dev = &cfg.devices["b034-5C8F7AF8"];
        assert_eq!(dev.name, "MX Master 3S");
        let s = &dev.settings;
        assert_eq!((s.dpi, s.dpi_presets.as_slice()), (Some(1600), &[800, 1600, 3200][..]));
        assert_eq!(s.wheel_mode, Some(WheelModeSetting::Ratchet));
        assert_eq!((s.smart_shift, s.smart_shift_threshold, s.smart_shift_torque), (Some(true), Some(12), Some(70)));
        assert_eq!((s.smooth_scroll, s.invert_scroll), (Some(true), Some(true)));
        assert_eq!((s.thumbwheel_invert, s.haptics, s.haptics_level), (Some(false), Some(true), Some(55)));
        assert_eq!((s.report_rate, s.host_mode), (Some(500), Some(true)));

        let b = &dev.bindings.buttons;
        let Action::Gestures(set) = &b["gesture"] else { panic!() };
        assert_eq!((&*set.up, &*set.left), (&Action::builtin("mission-control"), &Action::builtin("space-left")));
        assert_eq!((&*set.right, &*set.click), (&Action::builtin("space-right"), &Action::builtin("spotlight")));
        assert_eq!((set.threshold_mm, set.pan_speed, set.zoom_speed), (9.0, 1.5, 2.0));
        assert!(set.repeat_vertical && set.pan_invert && !set.repeat_horizontal);
        assert_eq!(b["back"], Action::builtin("tile-fill"));
        let f11 = Action::Keys { keys: vec!["KEY_F11".into()], display: Some("F11".into()) };
        assert_eq!((&b["forward"], &b["mode-shift"]), (&f11, &Action::builtin("fullscreen")));
        let Action::Macro { steps } = &b["middle"] else { panic!() };
        assert_eq!(steps[0], MacroStep::Builtin { id: "return".into() });
        assert_eq!(steps[1], MacroStep::Delay { ms: 100 });
        let Some(ThumbwheelBinding::Actions { left, step_degrees, .. }) = &dev.bindings.thumbwheel else { panic!() };
        assert_eq!((left, *step_degrees), (&Action::builtin("space-left"), 30.0));
        assert_eq!(dev.bindings.thumbwheel_tap, Some(Action::builtin("play-pause")));

        let profile = &dev.profiles[0];
        assert_eq!((profile.name.as_str(), profile.enabled, profile.dpi), ("Firefox", true, Some(800)));
        assert_eq!(profile.bindings.thumbwheel, Some(ThumbwheelBinding::Native));

        // Written again, everything is called as it is now, and nothing else changes.
        let new = toml::to_string_pretty(&cfg).unwrap();
        assert!(!new.lines().filter_map(|l| l.split_once(" = ")).any(|(key, _)| key.contains('_')), "{new}");
        assert_eq!(Config::parse(&new).unwrap(), cfg);
    }
}
