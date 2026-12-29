//! A device as clients see it: `Device` in `contract/types.ts`. The last picture of each is kept on
//! disk too, so that a mouse that is not connected is still there (see [`crate::memory`]).

use hidpp::features::battery::{Battery, ChargeState};
use hidpp::features::dpi::DpiRange;
use hidpp::features::hosts_info;
use hidpp::features::smartshift::WheelMode;
use serde::{Deserialize, Serialize};

use crate::actions::Action;
use crate::config::{Bindings, DeviceSettings};

/// Above this the wheel hardly ever spins freely by itself.
pub const SMARTSHIFT_MAX_THRESHOLD: u8 = 50;

fn no(b: &bool) -> bool {
    !*b
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Transport {
    Bluetooth,
    #[default]
    Usb,
    Receiver,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Connection {
    pub transport: Transport,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub receiver_name: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Charge {
    pub percent: Option<u8>,
    pub charging: bool,
    pub full: bool,
}

impl From<Battery> for Charge {
    fn from(b: Battery) -> Charge {
        Charge { percent: b.approximate_percent(), charging: b.is_charging(), full: b.state == ChargeState::Full }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Firmware {
    pub kind: u8,
    pub name: String,
    pub version: String,
}

/// A button that something can be set for.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Control {
    /// Configuration key (`gesture`, `middle`, `button-6`, `cid-01a0`, ...).
    pub key: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    pub gestures: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DpiCaps {
    pub min: u16,
    pub max: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub step: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub values: Option<Vec<u16>>,
    pub default_value: u16,
}

impl DpiCaps {
    pub fn new(range: &DpiRange, default_value: u16) -> DpiCaps {
        let (step, values) = match range {
            DpiRange::Range { step, .. } => (Some(*step), None),
            DpiRange::List { values } => (None, Some(values.clone())),
        };
        DpiCaps { min: range.min(), max: range.max(), step, values, default_value }
    }

    /// The closest value that the sensor accepts.
    pub fn snap(&self, dpi: u16) -> u16 {
        match &self.values {
            Some(values) => DpiRange::List { values: values.clone() }.snap(dpi),
            None => DpiRange::Range { min: self.min, max: self.max, step: self.step.unwrap_or(1) }.snap(dpi),
        }
    }
}

/// What this mouse can do here. What is not there cannot be done.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Capabilities {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dpi: Option<DpiCaps>,
    #[serde(skip_serializing_if = "no")]
    pub pointer_speed: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub report_rates: Vec<u32>,
    #[serde(skip_serializing_if = "no")]
    pub onboard: bool,
    pub smart_shift: bool,
    #[serde(skip_serializing_if = "no")]
    pub smart_shift_torque: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub smart_shift_default_threshold: Option<u8>,
    pub smooth_scroll: bool,
    pub scroll_speed: bool,
    pub invert_scroll: bool,
    pub thumbwheel: bool,
    #[serde(skip_serializing_if = "no")]
    pub thumbwheel_tap: bool,
    #[serde(skip_serializing_if = "no")]
    pub thumbwheel_touch: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hosts: Option<u8>,
    #[serde(skip_serializing_if = "no")]
    pub host_names_writable: bool,
    pub haptics: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub waveforms: Vec<String>,
    pub gestures: bool,
    pub battery: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HostEntry {
    pub index: u8,
    pub paired: bool,
    pub name: String,
    pub current: bool,
}

impl HostEntry {
    pub fn list(hosts: &hosts_info::Hosts) -> Vec<HostEntry> {
        let entry = |h: &hosts_info::Host| HostEntry {
            index: h.index,
            paired: h.paired,
            name: h.name.clone(),
            current: h.index == hosts.current,
        };
        hosts.hosts.iter().map(entry).collect()
    }
}

/// Live values read from (or last written to) the device.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct HardwareState {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dpi: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wheel_mode: Option<WheelMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub smart_shift_threshold: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub smart_shift_torque: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub smooth_scrolling: Option<bool>,
    #[serde(skip)]
    pub invert_scroll: Option<bool>,
    #[serde(skip)]
    pub thumbwheel_invert: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub haptics: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub haptics_level: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub report_rate: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_host: Option<u8>,
    pub hosts: Vec<HostEntry>,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct DeviceSnapshot {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub maker: Option<String>,
    /// `mouse`, `trackball`, `keyboard`, ...
    pub kind: String,
    /// Speaks no language of its own: it is heard through its event nodes.
    pub plain: bool,
    pub online: bool,
    /// Initialization is still running.
    pub busy: bool,
    pub connection: Connection,
    pub battery: Option<Charge>,
    pub firmware: Vec<Firmware>,
    pub capabilities: Capabilities,
    pub state: HardwareState,
    pub controls: Vec<Control>,
    /// Id of the application profile currently in effect.
    pub active_profile: Option<String>,
    /// Something is wrong with it, in a sentence.
    pub error: Option<String>,
}

impl DeviceSnapshot {
    /// The same one, not connected.
    pub fn away(self) -> DeviceSnapshot {
        DeviceSnapshot { online: false, busy: false, active_profile: None, error: None, ..self }
    }

    /// As Mouse Master sets a mouse up that it sees for the first time: the gesture button does gestures, since it
    /// does nothing by itself.
    pub fn first_bindings(&self) -> Bindings {
        let gesture = self.controls.iter().filter(|c| c.role.as_deref() == Some("gesture") && c.gestures);
        let buttons = gesture.map(|c| (c.key.clone(), Action::Gestures(Default::default()))).collect();
        Bindings { buttons, ..Default::default() }
    }

    /// Brings settings into the range that this mouse knows.
    pub fn fit(&self, s: &mut DeviceSettings) {
        if let Some(c) = &self.capabilities.dpi {
            s.dpi = s.dpi.map(|v| c.snap(v));
            s.slow_dpi = s.slow_dpi.map(|v| c.snap(v));
            s.dpi_presets = s.dpi_presets.iter().map(|v| c.snap(*v)).collect();
            s.dpi_presets.sort_unstable();
            s.dpi_presets.dedup();
        }
        s.dpi_presets.truncate(8);
        s.smart_shift_threshold = s.smart_shift_threshold.map(|t| t.clamp(1, SMARTSHIFT_MAX_THRESHOLD));
        s.smart_shift_torque = s.smart_shift_torque.map(|t| t.clamp(1, 100));
        s.haptics_level = s.haptics_level.map(|l| l.min(100));
        s.pointer_speed = s.pointer_speed.map(|v| v.clamp(0.1, 3.0));
        s.scroll_speed = s.scroll_speed.map(|v| v.clamp(0.1, 10.0));
    }
}
