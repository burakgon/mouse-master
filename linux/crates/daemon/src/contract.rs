//! The words of `contract/types.ts` that the service hears and says.

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::actions::Action;
use crate::config::{Config, DeviceConfig};
use crate::conflicts::Conflict;
use crate::devices::snapshot::DeviceSnapshot;
use crate::env::Desktop;

#[derive(Debug, Deserialize)]
#[serde(tag = "cmd", rename_all = "kebab-case", rename_all_fields = "camelCase")]
pub enum Request {
    Hello { flag: Option<bool> },
    State,
    Monitor { flag: bool },
    SetDeviceConfig { device: String, device_config: Box<DeviceConfig> },
    SetGeneral { general: Map<String, Value> },
    SetConfig { name: String },
    SwitchHost { device: String, host: u8 },
    SetHostName { device: String, host: u8, name: String },
    RunAction { device: Option<String>, action: Action },
    PlayHaptic { device: String, name: String },
    ResetDevice { device: String },
    ForgetDevice { device: String },
    Allow {},
    QuitConflict { name: String },
    CheckUpdates,
    InstallUpdate,
    SeenNews,
    Quit,
}

#[derive(Debug, Default, Serialize)]
pub struct Reply {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<State>,
}

#[derive(Debug, Serialize)]
#[serde(tag = "event", rename_all = "kebab-case")]
pub enum Message<'a> {
    State { state: Box<State> },
    Button { device: &'a str, control: &'a str, pressed: bool },
    Gesture { device: &'a str, control: &'a str, gesture: &'a str },
    Motion { device: &'a str, dx: i32, dy: i32 },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    pub agent_version: &'static str,
    pub os: &'static str,
    pub desktop: Desktop,
    pub devices: Vec<Arc<DeviceSnapshot>>,
    pub config: Config,
    pub permissions: Permissions,
    pub active_app: Option<AppInFront>,
    /// Only said where the desktop keeps it to itself.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub follows_apps: Option<bool>,
    pub conflicts: Vec<Conflict>,
    /// Not said by a copy that can't be replaced.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub update: Option<Update>,
    pub news: Option<String>,
    pub actions: Vec<&'static str>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Update {
    pub phase: Phase,
    pub available: bool,
    pub latest_version: Option<String>,
    pub notes: Option<String>,
    #[serde(rename = "pageURL")]
    pub page_url: Option<String>,
    /// How much of it is here, from 0 to 1.
    pub progress: f32,
    /// In a sentence for people.
    pub error: Option<String>,
    /// In milliseconds since 1970.
    pub checked_at: Option<u64>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    #[default]
    Idle,
    Checking,
    Downloading,
    Ready,
    Installing,
}

#[derive(Debug, Serialize)]
pub struct Permissions {
    pub hear: bool,
    pub press: bool,
}

#[derive(Debug, Serialize)]
pub struct AppInFront {
    #[serde(rename = "bundleID")]
    pub id: String,
    pub name: String,
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use serde_json::json;

    use super::*;

    const TYPES: &str = include_str!("../../../../contract/types.ts");
    const EXAMPLE: &str = include_str!("../../../../contract/examples/linux.json");

    /// The names of the fields of an interface in types.ts.
    fn fields(interface: &str) -> BTreeSet<&'static str> {
        let start = TYPES.find(&format!("export interface {interface} {{\n")).unwrap_or_else(|| panic!("{interface}"));
        let body = TYPES[start..].lines().skip(1).take_while(|l| *l != "}");
        let name = |l: &'static str| {
            let l = l.strip_prefix("  ")?;
            let name = l.split([':', '?']).next()?;
            (!name.is_empty() && name.chars().all(char::is_alphanumeric)).then_some(name)
        };
        body.filter_map(name).collect()
    }

    fn keys(v: &Value) -> BTreeSet<&str> {
        v.as_object().unwrap().keys().map(String::as_str).collect()
    }

    /// What is written in a value, in the words of an interface, and nothing that isn't in there. `never`: what is never
    /// said here.
    fn speaks(interface: &str, v: &Value, never: &[&str]) {
        let (known, said) = (fields(interface), keys(v));
        let made_up: Vec<_> = said.difference(&known).collect();
        assert!(made_up.is_empty(), "{interface} has no {made_up:?}");
        let left_out: Vec<_> = known.difference(&said).filter(|f| !never.contains(f)).collect();
        assert!(left_out.is_empty(), "{interface}: {left_out:?} is never said");
    }

    /// A missing field is as if it were off, and 7 is 7.0.
    fn plain(v: &Value) -> Value {
        match v {
            Value::Object(map) => {
                let kept = map.iter().map(|(k, v)| (k.clone(), plain(v)));
                Value::Object(
                    kept.filter(|(_, v)| !matches!(v, Value::Null | Value::Bool(false)) && *v != json!([])).collect(),
                )
            }
            Value::Array(list) => list.iter().map(plain).collect(),
            Value::Number(n) => json!(n.as_f64()),
            other => other.clone(),
        }
    }

    #[test]
    fn the_example_is_understood_and_said_the_same_way() {
        let example: Value = serde_json::from_str(EXAMPLE).unwrap();
        let config: Config = serde_json::from_value(example["config"].clone()).unwrap();
        assert_eq!(plain(&serde_json::to_value(&config).unwrap()), plain(&example["config"]));
        // By way of the file it stays the same as well.
        let file = Config::parse(&toml::to_string_pretty(&config).unwrap()).unwrap();
        assert_eq!(file, config);
        for device in example["devices"].as_array().unwrap() {
            let snapshot: DeviceSnapshot = serde_json::from_value(device.clone()).unwrap();
            assert_eq!(plain(&serde_json::to_value(&snapshot).unwrap()), plain(device));
        }
    }

    #[test]
    fn every_field_is_one_of_the_contract() {
        let example: Value = serde_json::from_str(EXAMPLE).unwrap();
        let device = &example["devices"][0];
        let mut snapshot: DeviceSnapshot = serde_json::from_value(device.clone()).unwrap();
        speaks("Device", &json!(snapshot), &[]);
        speaks("Control", &json!(snapshot.controls[0]), &[]);
        let caps = &mut snapshot.capabilities;
        (caps.pointer_speed, caps.onboard, caps.report_rates) = (true, true, vec![1000]);
        speaks("Capabilities", &json!(caps), &["scrollAcceleration", "scrollDirection"]);
        snapshot.state.report_rate = Some(1000);
        speaks("HardwareState", &json!(snapshot.state), &[]);

        let settings = json!({
            "dpi": 1000, "dpiPresets": [800], "slowDpi": 400, "pointerSpeed": 1.5, "reportRate": 1000, "hostMode": true,
            "wheelMode": "free-spin", "smartShift": true, "smartShiftThreshold": 10, "smartShiftTorque": 50,
            "smoothScroll": true, "scrollDirection": "natural", "invertScroll": true, "scrollSpeed": 2.0,
            "scrollAcceleration": 1.0, "thumbwheelInvert": true, "haptics": true, "hapticsLevel": 60
        });
        let config: DeviceConfig =
            serde_json::from_value(json!({ "title": "Desk", "look": "master", "settings": settings,
            "bindings": { "thumbwheel": { "type": "native" }, "thumbwheelTap": { "type": "none" } },
            "profiles": [{ "dpi": 400 }] }))
            .unwrap();
        assert_eq!(json!(config.settings), settings);
        speaks("DeviceSettings", &json!(config.settings), &[]);
        speaks("DeviceConfig", &json!(config), &[]);
        speaks("Bindings", &json!(config.bindings), &[]);
        speaks("AppProfile", &json!(config.profiles[0]), &[]);
        speaks("General", &json!(Config::default().general), &[]);
        speaks("Config", &json!(Config::default()), &[]);

        let state = State {
            agent_version: "2.0.0",
            os: "linux",
            desktop: Desktop::Kde,
            devices: Vec::new(),
            config: Config::default(),
            permissions: Permissions { hear: true, press: true },
            active_app: Some(AppInFront { id: "org.gimp.GIMP".into(), name: "GIMP".into() }),
            follows_apps: Some(false),
            conflicts: Vec::new(),
            update: Some(Update::default()),
            news: None,
            actions: Vec::new(),
        };
        // The window adds the start itself.
        speaks("AgentState", &json!(state), &["systemNaturalScrolling", "start"]);
        speaks(
            "Permissions",
            &json!(state.permissions),
            &["accessibility", "inputMonitoring", "inputMonitoringNeeded"],
        );
        speaks("Update", &json!(state.update), &[]);
        let phases = TYPES.lines().find_map(|l| l.strip_prefix("  phase: ")).unwrap();
        let ours = [Phase::Idle, Phase::Checking, Phase::Downloading, Phase::Ready, Phase::Installing];
        assert_eq!(phases, format!("{};", ours.map(|p| json!(p).to_string().replace('"', "'")).join(" | ")));
    }

    #[test]
    fn every_request_is_understood() {
        let start = TYPES.find("export type Request =").unwrap();
        let end = TYPES.find("export type HostRequest =").unwrap();
        let cmds: Vec<_> = TYPES[start..end].split("cmd: '").skip(1).map(|c| c.split('\'').next().unwrap()).collect();
        assert!(cmds.len() >= 18, "{cmds:?}");
        for cmd in cmds {
            let request = json!({ "cmd": cmd, "flag": true, "device": "d", "host": 1, "name": "n", "general": {},
                "action": { "type": "none" }, "deviceConfig": { "settings": {}, "bindings": { "buttons": {} }, "profiles": [] } });
            serde_json::from_value::<Request>(request).unwrap_or_else(|e| panic!("{cmd}: {e}"));
        }
        assert!(serde_json::from_value::<Request>(json!({ "cmd": "dance" })).is_err());
    }

    #[test]
    fn messages_have_the_names_of_the_contract() {
        let button = Message::Button { device: "d", control: "back", pressed: true };
        assert_eq!(json!(button), json!({ "event": "button", "device": "d", "control": "back", "pressed": true }));
        for event in ["state", "button", "gesture", "motion"] {
            assert!(TYPES.contains(&format!("{{ event: '{event}';")), "{event}");
        }
    }
}
